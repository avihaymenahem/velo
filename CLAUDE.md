# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
# Development — starts Tauri app with Vite dev server (port 1420)
npm run tauri dev

# Build production app
npm run tauri build

# Vite dev server only (no Tauri)
npm run dev

# Run all tests (single run)
npm run test

# Run tests in watch mode
npm run test:watch

# Run a single test file
npx vitest run src/stores/uiStore.test.ts

# Type-check only (no emit)
npx tsc --noEmit

# Rust backend only (from src-tauri/)
cargo build
cargo test
```

## Architecture

Tauri v2 desktop app: Rust backend + React 19 frontend communicating via Tauri IPC.

### Three-layer data flow

1. **Rust backend** (`src-tauri/`): System tray, minimize-to-tray (hide on close), splash screen, OAuth localhost server (port 17248, PKCE), single-instance enforcement, autostart support, IMAP/SMTP client modules. Tauri commands: `start_oauth_server`, `close_splashscreen`, `set_tray_tooltip`, `open_devtools`, plus 11 IMAP commands (`imap_test_connection`, `imap_list_folders`, `imap_fetch_messages`, `imap_fetch_new_uids`, `imap_fetch_message_body`, `imap_set_flags`, `imap_move_messages`, `imap_delete_messages`, `imap_get_folder_status`, `imap_fetch_attachment`, `imap_append_message`) and 2 SMTP commands (`smtp_send_email`, `smtp_test_connection`). Rust IMAP uses `async-imap` + `mail-parser`, SMTP uses `lettre`. Plugins: sql (SQLite), notification, opener, log, dialog, fs, http, single-instance, autostart, deep-link (`mailto:` scheme), global-shortcut. Windows-specific: sets AUMID for proper notification identity.

2. **Service layer** (`src/services/`): All business logic. Plain async functions (not classes, except `GmailClient`).
   - `db/` — SQLite queries via `getDb()` singleton from `connection.ts`. Version-tracked migrations in `migrations.ts`. FTS5 full-text search on messages (trigram tokenizer). 36 service files covering accounts, messages, threads, labels, contacts, filters, templates, signatures, attachments, scheduled emails, image allowlist, search, settings, AI cache, bundle rules, calendar events, follow-up reminders, notification VIPs, thread categories, send-as aliases, smart folders, quick steps, link scan results, phishing allowlist, folder sync state, smart label rules, thread priorities, sender reply stats, and sender priority overrides.
   - `email/` — `EmailProvider` abstraction unifying Gmail API and IMAP/SMTP behind a single interface. `providerFactory.ts` returns appropriate provider based on `account.provider` field ("gmail_api" or "imap"). `gmailProvider.ts` wraps existing GmailClient. `imapSmtpProvider.ts` delegates to Rust IMAP/SMTP Tauri commands and implements IMAP move semantics (server move + local row delete, `addLabel` = move to the label's backing folder).
   - `gmail/` — `GmailClient` class auto-refreshes tokens 5min before expiry, retries on 401. `tokenManager.ts` caches clients per account in a Map. `syncManager.ts` orchestrates sync (60s interval) for both Gmail and IMAP accounts via the EmailProvider abstraction. `sync.ts` does initial sync (365 days, configurable via `sync_period_days` setting) and delta sync via Gmail History API; falls back to full sync if history expired (~30 days). `authParser.ts` parses SPF/DKIM/DMARC from `Authentication-Results` headers. `sendAs.ts` fetches send-as aliases from Gmail API.
   - `imap/` — IMAP-specific services. `tauriCommands.ts` wraps Rust IMAP Tauri commands. `imapSync.ts` orchestrates IMAP initial sync (batch fetch, 50 messages/batch) and delta sync via UIDVALIDITY/last_uid tracking — folders are processed in priority order (INBOX → Sent/Drafts/Junk → user → Trash/Archive, `folderMapper.ts` `getFolderSyncPriority`) and delta results are streamed into the DB per folder (`DELTA_FLUSH_MIN_BATCH`), so new INBOX mail never waits behind a slow folder resync; `syncImapFolderNow` performs on-demand single-folder sync for lazy folders. `folderMapper.ts` maps IMAP folders (special-use flags + well-known names) to Gmail-style labels. `lazySync.ts` fires on-demand sync when the user opens an unsynced folder. `autoFileService.ts` AI-files new INBOX threads into folder-* labels (local labels only, never server moves; `ai_auto_file` setting). `autoDiscovery.ts` provides pre-configured server settings for 7 major providers (Outlook, Yahoo, iCloud, AOL, Zoho, FastMail, GMX). `imapConfigBuilder.ts` builds IMAP/SMTP configs from account records. `messageHelper.ts` handles IMAP message utilities.
   - `threading/` — JWZ threading algorithm (`threadBuilder.ts`) for grouping IMAP messages into conversation threads using Message-ID, References, and In-Reply-To headers. Supports incremental threading, phantom containers for missing references, and subject-based merging.
   - `ai/` — `aiService.ts` provides thread summaries, smart replies, AI compose, text transform, auto-categorization, smart label classification, task extraction, batch prioritization (urgent/action/fyi/low), and a daily digest of low-priority mail. `providerManager.ts` manages built-in providers (`providers/claudeProvider.ts`, `providers/openaiProvider.ts`, `providers/geminiProvider.ts`, `providers/ollamaProvider.ts`, `providers/copilotProvider.ts`) plus a custom OpenAI-compatible provider (`providers/customProvider.ts`) for any base URL + model (GLM, DeepSeek, Kimi, Qwen, the local magpie gateway with model-list fetching...). `askInbox.ts` enables natural language inbox queries. `llmGateway.ts` is the single privacy choke point every outbound AI request passes through (`callLlm(feature, systemPrompt, {meta, body})`): it resolves a per-feature data level (L0 metadata-only / L1 redacted body / L2 raw body; defaults via `FEATURE_DEFAULT_LEVELS`, overridden by settings `ai_data_level` / `ai_feature_level_{feature}`), applies `redactionEngine.ts` (pure local redaction of API keys, OTP codes, Chinese ID cards, Luhn bank cards, phone numbers, high-entropy secrets, and user custom terms → `⟨TYPE_n⟩` placeholders) at L1, and audits every call (success or failure) to the `ai_audit_log` table via `db/aiAudit.ts`. Trusted senders (phishing/image allowlist-style) upgrade L1→L2 only. `aiService.ts` and `writingStyleService.ts` must route all AI calls through `callLlm` — never call providers directly. `categorizationManager.ts` auto-sorts threads into Primary/Updates/Promotions/Social/Newsletters. `writingStyleService.ts` analyzes user writing style from sent emails and generates auto-draft replies. `taskExtraction.ts` extracts tasks from email threads via AI. `errors.ts` and `types.ts` define shared AI types. `providers/jetProvider.ts` is a separate local decision provider (not part of the chat `AiProvider` union): it calls a self-hosted jet-0.6b typed-decision server (`jet_base_url`, default `http://127.0.0.1:10000`, `POST /v1/systemone`) for categorization, priority triage and smart-label matching, and falls back to the chat provider on low confidence. Results cached locally via `db/aiCache.ts`.
   - `google/` — `calendar.ts` handles Google Calendar API (list calendars, fetch events, create events, token refresh).
   - `calendar/` — Google Calendar + CalDAV providers and calendar business logic. `providerFactory.ts` picks by account (`googleCalendarProvider.ts` REST via GmailClient with nextPageToken pagination; `caldavProvider.ts` via DAVClient). `icalHelper.ts` generates/parses VEVENT incl. RRULE/VALARM. `calendarActions.ts` is the optimistic CRUD layer (local upsert with temp `local-{uuid}` id → provider call → reconcile/rollback + toast; emits `velo-calendar-events-changed`). `icsImport.ts` turns .ics attachments into event drafts. `naturalLanguageEvents.ts` parses free-text into drafts via `callLlm("calendar_parse")` (L2, user-authored text). `eventReminderManager.ts` fires OS notifications ahead of events with `reminder_minutes` set. DB helpers in `db/calendars.ts` / `db/calendarEvents.ts`.
   - `composer/` — `draftAutoSave.ts` auto-saves drafts every 3 seconds (debounced). Watches composer state changes via Zustand subscribe.
   - `search/` — `searchParser.ts` parses Gmail-style operators (`from:`, `to:`, `subject:`, `has:attachment`, `is:unread/read/starred`, `before:`, `after:`, `label:`). `searchQueryBuilder.ts` builds SQL queries from parsed operators.
   - `filters/` — `filterEngine.ts` auto-applies filters to incoming messages during sync. Criteria use AND logic (case-insensitive substring matching). Actions: applyLabel, archive, trash, star, markRead.
   - `categorization/` — `ruleEngine.ts` applies rule-based categorization (pattern matching on sender/subject) before falling back to AI.
   - `priority/` — `priorityRules.ts` is the zero-AI fast path (VIP senders → urgent, Promotions/Social/Newsletters → low, frequent contacts → action); `prioritizeManager.ts` sends the rest to the AI batch (guarded by `is_manual`), runs after every sync via the unified hook in `syncManager.ts`, and builds/caches the daily digest of low-priority mail.
   - `snooze/` — Background interval checkers for snooze unsnooze and scheduled sends.
   - `followup/` — `followupManager.ts` checks for follow-up reminders (threads with no reply after user-set delay).
   - `bundles/` — `bundleManager.ts` manages newsletter bundling with delivery schedules.
   - `notifications/` — `notificationManager.ts` provides OS notifications via tauri-plugin-notification with VIP sender filtering.
   - `contacts/` — `gravatar.ts` fetches Gravatar profile images for contacts.
   - `attachments/` — `cacheManager.ts` handles local attachment caching with size limits. `preCacheManager.ts` background pre-caches recent small attachments (<5MB, 7 days) every 15 minutes.
   - `unsubscribe/` — `unsubscribeManager.ts` handles one-click unsubscribe (RFC 8058 List-Unsubscribe-Post and mailto: fallback).
   - `quickSteps/` — Custom action chain executor with 18 action types. `executor.ts` runs action sequences on threads. `defaults.ts` provides preset templates. `types.ts` defines action chain schema.
   - `queue/` — `queueProcessor.ts` processes offline operation queue every 30s. Compacts redundant ops, retries with exponential backoff (60s→300s→900s→3600s), marks permanently failed ops.
   - `tasks/` — `taskManager.ts` handles recurring task logic: `parseRecurrenceRule`, `calculateNextOccurrence` (daily/weekly/monthly/yearly), `handleRecurringTaskCompletion` (completes current, creates next).
   - `smartLabels/` — AI-powered auto-labeling. `smartLabelService.ts` two-phase matching (criteria fast path + AI classification). `smartLabelManager.ts` sync integration orchestrator. `backfillService.ts` batch-applies to existing inbox emails.
   - Root-level services: `emailActions.ts` (centralized offline-aware email action service — optimistic UI, local DB updates, offline queueing), `badgeManager.ts` (taskbar badge count), `deepLinkHandler.ts` (`mailto:` protocol handling), `globalShortcut.ts` (system-wide compose shortcut).

3. **UI layer** (`src/components/`, `src/stores/`): Eleven Zustand stores (`uiStore`, `accountStore`, `threadStore`, `composerStore`, `labelStore`, `contextMenuStore`, `shortcutStore`, `smartFolderStore`, `taskStore`, `calendarStore`, `toastStore`) — simple synchronous state, no middleware. Components subscribe directly via hooks.

### Component organization

14 groups, ~100 component files:
- `layout/` — Sidebar, EmailList, ReadingPane, TitleBar
- `email/` — ThreadView, ThreadCard, MessageItem, EmailRenderer, ActionBar, AttachmentList, SnoozeDialog, ContactSidebar, FollowUpDialog, InlineAttachmentPreview, InlineReply, SmartReplySuggestions, ThreadSummary, AuthBadge, AuthWarningBanner, PhishingBanner, LinkConfirmDialog, CategoryTabs, MoveToFolderDialog, DigestCard
- `composer/` — Composer (TipTap v3 rich text editor), AddressInput, EditorToolbar, AttachmentPicker, ScheduleSendDialog, SignatureSelector, TemplatePicker, UndoSendToast, AiAssistPanel, FromSelector
- `search/` — CommandPalette, SearchBar, ShortcutsHelp, AskInbox
- `settings/` — SettingsPage, FilterEditor, LabelEditor, SignatureEditor, TemplateEditor, ContactEditor, SubscriptionManager, QuickStepEditor, SmartFolderEditor, AiPrivacySettings (AI data privacy panel: global/per-feature L0/L1/L2 levels, redaction toggles + custom terms, audit log viewer), `accounts/` (two-pane account editor: AccountsSettingsSection list → AccountDetail tabs General / Send-As Aliases / Calendar / Server, plus AliasEditor for manual identities with send-a-test-message verification and CalendarPanel for per-account CalDAV + default write calendar)
- `accounts/` — AddAccount, AddImapAccount, AccountSwitcher, SetupClientId
- `calendar/` — CalendarPage (URL-driven via `/calendar?view=day|week|month&date=YYYY-MM-DD`; merged across every account), CalendarToolbar (with natural-language quick-add input), TimeGrid (shared week/day time grid: absolute time positioning, overlap columns, now-line, drag create/move/resize with 15-min snap), MonthView (all-day/multi-day lane bars, per-day chips, day list popover), WeekView/DayView (thin TimeGrid wrappers), MiniMonth (mini month navigator with event dots), EventForm (shared create/edit form: all-day, repeat, reminder, attendees w/ contacts autocomplete), QuickCreatePopover, DayEventsPopover, AnchoredPopover, EventCard, EventDetailModal, CalendarList (with "new events go to" target), colors.ts, CalendarReauthBanner
- `attachments/` — AttachmentLibrary, AttachmentGridItem, AttachmentListItem
- `tasks/` — TasksPage, TaskItem, TaskQuickAdd, TaskSidebar, AiTaskExtractDialog
- `help/` — HelpPage, HelpSidebar, HelpSearchBar, HelpCard, HelpCardGrid, HelpTooltip
- `labels/` — LabelForm
- `dnd/` — DndProvider (@dnd-kit drag-and-drop: threads → sidebar labels)
- `ui/` — EmptyState, Skeleton, ContextMenu, ContextMenuPortal, OfflineBanner, illustrations/ (InboxClearIllustration, NoAccountIllustration, NoSearchResultsIllustration, ReadingPaneIllustration, GenericEmptyIllustration)

### Multi-window support

Thread pop-out windows via `ThreadWindow.tsx`. Entry point in `main.tsx` checks URL params (`?thread=...&account=...`) to render `<ThreadWindow />` or `<App />`. Window label format: `thread-{threadId}`. Tauri capabilities allow `thread-*` wildcard. Default size: 800x700. Splash screen window (400x300, no decorations, always on top) shown during initialization.

### Startup sequence (App.tsx)

1. `runMigrations()`
2. Restore persisted settings: theme, color theme, sidebar, contact sidebar, reading pane position, read filter, email list width, email density, default reply mode, mark-as-read behavior, send & archive, font scale, inbox view mode, phishing detection, sidebar nav config
3. Load custom keyboard shortcuts (`shortcutStore.loadKeyMap()`)
4. `getAllAccounts()` → `initializeClients()` (Gmail API clients) / create IMAP providers → `fetchSendAsAliases()` per Gmail account
5. `startBackgroundSync()` (60s interval), `backfillUncategorizedThreads()`
6. `startSnoozeChecker()` + `startScheduledSendChecker()` + `startFollowUpChecker()` + `startBundleChecker()` (60s intervals) + `startQueueProcessor()` (30s) + `startPreCacheManager()` (15min) + `startEventReminderChecker()` (60s)
7. Initialize network status detection (`online`/`offline` window events → `uiStore.setOnline()`, triggers queue flush on reconnect)
8. `initNotifications()` (request OS permission)
9. `initGlobalShortcut()` (system-wide compose shortcut)
10. `initDeepLinkHandler()` (`mailto:` protocol)
11. `updateBadgeCount()` (taskbar badge)
12. `close_splashscreen` → show main window
13. Cleanup on unmount: stop all background checkers (including queue processor, pre-cache manager), unregister shortcuts, deep link handler

### Cross-component communication

Custom window events: `velo-sync-done`, `velo-toggle-command-palette`, `velo-toggle-shortcuts-help`, `velo-toggle-ask-inbox`, `velo-move-to-folder`, `velo-calendar-shortcut` (keyboard → calendar page actions), `velo-calendar-events-changed` (optimistic CRUD → DB-only reload; distinct from `velo-calendar-sync-done` which triggers full network sync). Tray emits `tray-check-mail` via Tauri event system. `single-instance-args` event for deep link forwarding. Toasts via `toastStore` (`showToast(message, {tone, actionLabel, onAction})`), rendered by `ui/Toast`.

### Keyboard shortcuts

`useKeyboardShortcuts` hook in App.tsx — Superhuman-style keys. Skips when input/textarea/contentEditable is focused. Supports two-key sequences (only `g` prefix currently) with 1s timeout via refs. Shortcut definitions in `src/constants/shortcuts.ts`. Customizable via `shortcutStore` (persisted to SQLite settings).

| Key | Action |
|-----|--------|
| `j` / `k` | Navigate threads down/up |
| `o` / `Enter` | Open thread |
| `e` | Archive |
| `s` | Star/unstar |
| `p` | Pin/unpin |
| `m` | Mute/unmute thread |
| `c` | Compose new email |
| `r` | Reply |
| `a` | Reply all |
| `f` | Forward |
| `u` | Unsubscribe |
| `t` | Create task from email (AI) |
| `v` | Move to folder/label |
| `#` / `Delete` / `Backspace` | Trash (permanent delete if already in trash) |
| `!` | Report spam / Not spam (context-aware) |
| `/` or `Ctrl+K` | Command palette / search |
| `?` | Shortcuts help |
| `Escape` | Close composer → clear multi-select → deselect thread (hierarchical) |
| `Ctrl+Shift+E` | Toggle sidebar |
| `Ctrl+Enter` | Send email (in composer) |
| `Ctrl+A` | Select all threads |
| `Ctrl+Shift+A` | Select all threads from current position |
| `g` then `i` | Go to Inbox |
| `g` then `s` | Go to Starred |
| `g` then `t` | Go to Sent |
| `g` then `d` | Go to Drafts |
| `g` then `p` | Go to Primary |
| `g` then `u` | Go to Updates |
| `g` then `o` | Go to Promotions |
| `g` then `c` | Go to Social |
| `g` then `n` | Go to Newsletters |
| `g` then `k` | Go to Tasks |
| `g` then `a` | Go to Attachments |

Calendar page (active only when Calendar view is open):

| Key | Action |
|-----|--------|
| `t` | Go to today |
| `←` / `→` | Previous / next period |
| `d` / `w` / `m` | Switch to day / week / month view |
| `n` | New event |

Multi-select: click to toggle, Shift+click for range. All keyboard actions work on multi-selected threads.

## Styling

Tailwind CSS v4 — uses `@import "tailwindcss"`, `@theme {}` for custom properties, and `@custom-variant dark` in `src/styles/globals.css`. Dark mode toggles via `<html class="dark">` which swaps CSS custom properties. Font scaling via `font-scale-{small|default|large|xlarge}` classes on `<html>`.

**Semantic color tokens**: `bg-bg-primary/secondary/tertiary/hover/selected`, `text-text-primary/secondary/tertiary`, `border-border-primary/secondary`, `bg-accent/accent-hover/accent-light`, `bg-danger/warning/success`, `bg-sidebar-bg`, `text-sidebar-text`.

**Glass effects**: `.glass-panel`, `.glass-modal`, `.glass-backdrop` utility classes with blur and shadow properties.

**Color themes**: 8 accent color presets (Indigo, Rose, Emerald, Amber, Sky, Violet, Orange, Slate) defined in `src/constants/themes.ts`. Each has light & dark variants. Applied via CSS custom properties, independent of light/dark mode.

**Background**: Animated gradient blobs (5 blobs with radial gradients, keyframe animations). Light mode uses blue→purple→pink→orange→cyan gradient; dark mode uses darker blues/purples.

**Icons**: `lucide-react` icon library.

## Testing

Vitest + jsdom. Setup file: `src/test/setup.ts` (imports `@testing-library/jest-dom/vitest`). Config: `globals: true` (no imports needed for `describe`, `it`, `expect`). Tests are colocated with source files (e.g., `uiStore.test.ts` next to `uiStore.ts`). Zustand test pattern: `useStore.setState()` in beforeEach, assert via `.getState()`.

158 test files across stores (8), services (90), utils (16), components (36), constants (3), router (1), hooks (2), i18n (1), and config (1).

## Database

SQLite via Tauri SQL plugin. 30 migrations (version-tracked in `_migrations` table, transactional). Custom `splitStatements()` handles BEGIN...END blocks in triggers.

Key tables (40 total): `accounts` (with `provider` "gmail_api"|"imap", IMAP/SMTP host/port/security fields, `auth_method`, encrypted `imap_password`, optional `imap_username`), `messages` (with FTS5 index `messages_fts`, `auth_results`, `message_id_header`, `references_header`, `in_reply_to_header`, `imap_uid`, `imap_folder`), `threads` (with `is_pinned`, `is_muted`), `thread_labels`, `labels` (with `imap_folder_path`, `imap_special_use`), `contacts` (frequency-ranked for autocomplete, with `first_contacted_at`), `attachments` (with `cached_at`, `cache_size`, `imap_part_id`), `filter_rules` (criteria/actions as JSON), `scheduled_emails` (status: pending/sent/failed), `templates` (with optional keyboard shortcut), `signatures`, `image_allowlist`, `settings` (key-value store), `ai_cache`, `ai_audit_log` (outbound AI call audit: feature, data level, redaction count, destination, is_local, chars_sent — no content), `thread_categories`, `thread_priorities` (urgent/action/fyi/low + reason + `is_manual` override flag), `sender_priority_overrides` (per-sender default priority; checked before all rules including VIP), `calendar_events` (with `calendar_id`, `remote_event_id`, `etag`, `ical_data`, `uid`, `rrule`, `reminder_minutes`), `follow_up_reminders`, `notification_vips`, `unsubscribe_actions`, `bundle_rules`, `bundled_threads`, `send_as_aliases`, `smart_folders`, `link_scan_results`, `phishing_allowlist`, `quick_steps`, `folder_sync_state` (IMAP UIDVALIDITY/last_uid/modseq tracking per folder), `pending_operations` (offline action queue with retry/backoff), `local_drafts` (offline draft persistence), `writing_style_profiles` (AI writing style per account), `tasks` (full task management with priorities, subtasks, recurrence), `task_tags` (custom task tag colors), `smart_label_rules` (AI auto-labeling rules with optional criteria), `_migrations`.

## Key Gotchas

- **Tauri SQL plugin config**: `preload` in tauri.conf.json must be an array `["sqlite:velo.db"]` — NOT an object/map
- **Tauri Emitter trait**: Must `use tauri::Emitter;` to call `.emit()` on windows
- **Tauri capabilities**: Any new plugin needs explicit permissions added to `src-tauri/capabilities/default.json`. Windows allow `"main"`, `"splashscreen"`, and `"thread-*"` wildcard
- **Tauri window config**: Custom titlebar — macOS uses `titleBarStyle: "Overlay"`, Windows/Linux removes decorations programmatically in Rust setup. 1200x800 default, 800x600 minimum. Splash screen: 400x300, no decorations, center, always on top
- **Single instance**: `tauri-plugin-single-instance` must be first plugin registered. Forwards args for deep linking
- **Minimize-to-tray**: Use `.on_window_event()` on the Builder, not `window.on_window_event()`
- **Windows WebView2**: `Chrome_WidgetWin_0` error on close is benign — ignore it
- **Windows AUMID**: Set explicitly in Rust for proper notification identity (`com.velomail.app`)
- **OAuth (Gmail)**: Localhost server tries ports 17248-17251. PKCE flow, no client secret. Client ID stored in SQLite settings table, configured by user in Settings
- **IMAP message IDs**: Format is `imap-{accountId}-{folder}-{uid}` — not the RFC Message-ID header
- **IMAP security mapping**: UI shows "SSL/TLS", "STARTTLS", "None" but config stores "ssl", "starttls", "none"
- **IMAP UIDVALIDITY**: If UIDVALIDITY changes on a folder, all cached UIDs are invalid — triggers full resync of that folder
- **IMAP folders vs labels**: IMAP has no native labels; folders are mapped to Gmail-style labels via `folderMapper.ts` using special-use flags and well-known name matching. The sidebar adapts to the active account's provider: IMAP accounts show a "Folders" section title (no "+" create button, no per-label pencil edit, context menu only offers "Sync this folder" — Gmail-only label CRUD is omitted via `canEdit`/`onEdit`/`onDelete` props), and CategoryTabs render an "AI" marker (`aiGenerated` prop, set by `EmailList` for IMAP accounts) since the five categories are AI-assigned, not server-native. The Inbox nav item shows a per-account unread badge (`getUnreadInboxCountForAccount` in `db/threads.ts`) refreshed on account switch and `velo-sync-done`
- **IMAP move semantics**: Server-side moves (archive/trash/spam/moveToFolder, and drag-to-folder which arrives as `addLabel`) give the message a NEW UID in the destination folder. After a successful server move, `imapSmtpProvider` deletes the moved messages' local rows (`deleteMessagesByAccountAndIds` in `db/messages.ts` — attachments first, FKs not enforced on this connection) so sync's label re-derivation can't resurrect stale INBOX labels and delta sync re-imports the copy under its new ID. Messages already in the destination folder are NOT deleted — their UIDs are ≤ the folder's last synced UID, so delta sync would never re-import them. `addLabel` resolves the label's `imap_folder_path` and moves the thread's messages there (skipping Sent/Drafts copies and virtual special-use folders `\Flagged`/`\All`/`\Important`); `removeLabel` is a deliberate no-op (single-copy model — a standalone remove has no IMAP equivalent)
- **IMAP passwords**: Encrypted with AES-256-GCM in SQLite (same crypto as OAuth tokens)
- **IMAP username**: Optional `imap_username` column on accounts — when set, used as login username for IMAP/SMTP instead of email. Falls back to email when null
- **IMAP auto-discovery**: Pre-configured for Outlook/Hotmail, Yahoo, iCloud, AOL, Zoho, FastMail, GMX, 163/126/yeah.net, QQ, and qiye.163.com. Chinese providers (163 Enterprise, 163/126, QQ, Tencent Exmail, Alibaba Enterprise Mail) are also offered as "Common Providers" quick-pick buttons in the add-account wizard (`providerPresets` in `autoDiscovery.ts`) — these require a webmail-generated client authorization code instead of the login password (hints in `errorHints.ts`). NetEase only lets clients fetch the last 30 days of mail by default; a one-time banner (`ImapFetchRangeBanner`) tells users how to change it
- **Provider abstraction**: All sync/send operations go through `EmailProvider` interface — use `getEmailProvider(account)` from `providerFactory.ts`, never call Gmail or IMAP APIs directly from components
- **Offline mode**: All email modify operations (archive, trash, star, read, send, labels, drafts) go through `emailActions.ts` which applies optimistic UI updates, local DB changes, and queues operations when offline. Never call `getGmailClient()` directly for modify operations — use the convenience wrappers (`archiveThread`, `trashThread`, `starThread`, etc.). Queue processor runs every 30s, compacts redundant ops, uses exponential backoff retries. Conflict detection in delta sync skips threads with pending local ops
- **Network detection**: `uiStore.isOnline` tracks connectivity via `navigator.onLine` + window `online`/`offline` events. Queue flush triggers automatically on reconnect
- **CSP**: Allows connections to googleapis.com, anthropic.com, openai.com, generativelanguage.googleapis.com, gravatar.com, googleusercontent.com
- **TypeScript strict mode**: `noUnusedLocals`, `noUnusedParameters`, `noUncheckedIndexedAccess` are all enabled. Target ES2021, bundler module resolution, `moduleDetection: "force"`
- **Path alias**: `@/*` maps to `src/*`
- **Email HTML rendering**: DOMPurify sanitization, rendered in sandboxed iframe (`allow-same-origin` only). Strips remote images by default (uses `data-blocked-src` attributes), allowlist per sender
- **Thread deletion**: Two-stage — first trash, then permanent delete from DB if already in trash
- **Snooze**: Removes INBOX label and adds SNOOZED label (not just a flag)
- **Draft auto-save**: 3-second debounce, not configurable
- **Gmail History API**: Expires after ~30 days, triggers automatic full sync fallback
- **Vite HMR**: Uses port 1421 when `TAURI_DEV_HOST` is set
- **Vite build**: Multi-page — `index.html` (main app) + `splashscreen.html`
- **Filter engine**: AND logic for criteria, merges actions when multiple filters match same message
- **AI providers**: API keys stored in SQLite settings table. Provider selected per-feature in settings. Results cached in `ai_cache` table
- **AI privacy gate**: Every outbound AI request must go through `callLlm(feature, systemPrompt, {meta, body})` in `services/ai/llmGateway.ts` — never call providers directly for AI content. Data levels: L0 metadata-only (body dropped), L1 redacted body (local `redactionEngine.ts` replaces API keys/OTP/ID cards/bank cards/phones/high-entropy secrets/custom terms with `⟨TYPE_n⟩`), L2 raw. Level resolution: `ai_feature_level_{feature}` > `ai_data_level` > `FEATURE_DEFAULT_LEVELS` (background automations L0, email-body features L1, user-authored text L2). Redaction toggles: `ai_redact_api_keys`/`ai_redact_otp`/`ai_redact_id_cards`/`ai_redact_bank_cards`/`ai_redact_phones`/`ai_redact_entropy` (`"false"` = off), custom terms via `ai_redact_custom_terms` (comma-separated). Every call audited to `ai_audit_log` (fire-and-forget, never blocks the call)
- **Local decision model (Jet)**: `ai_decision_provider=jet` enables `providers/jetProvider.ts`, which calls a local jet-0.6b server over Tauri's Rust-side HTTP plugin (no CSP or capability change needed). It sends ONE email per request — batching multiple emails in one `state` collapses all answers — and `noul` instructions must be declarative statements, not questions. Confidence thresholds `jet_category_confidence` (0.5), `jet_priority_confidence` (0.45) and `jet_smart_label_threshold` (0.5) gate fallback to the chat provider; timeouts / `JET_UNAVAILABLE` also fall back. Priority `reason` is always `null` because Jet returns a choice, not prose. Direct API model name is `jet-0.6b` (not magpie's `systemone/jet-0.6b`).
- **Deep links**: `mailto:` scheme registered via tauri-plugin-deep-link. Opens compose window with pre-filled recipient
- **Autostart**: Uses `--hidden` flag to start minimized to tray
- **Phishing detection**: 10 heuristic rules (IP URLs, homograph, suspicious TLDs, URL shorteners, display/href mismatch, suspicious paths, brand impersonation, dangerous protocols, free email impostor, subdomain spoofing). Sensitivity configurable (low/default/high). Results cached in `link_scan_results`
- **Auth display**: SPF/DKIM/DMARC parsed from `Authentication-Results` header. Aggregate verdict: pass/fail/warning/unknown. Stored in `messages.auth_results` column
- **Mute threads**: Sets `is_muted` flag, auto-archives. Muted threads suppressed from notifications during delta sync
- **Send-as aliases**: Fetched from Gmail `/settings/sendAs` API on account init (Gmail only). `FromSelector` shown in composer when account has multiple aliases
- **Smart folders**: Saved search queries with dynamic tokens (`__LAST_7_DAYS__`, `__LAST_30_DAYS__`, `__TODAY__`). Managed via `smartFolderStore`
- **Quick steps**: Custom action chains with 18 action types. Executor in `services/quickSteps/executor.ts`
- **Split inbox**: Category tabs (Primary/Updates/Promotions/Social/Newsletters) with backfill service for existing threads
- **Thread priorities**: Four levels (`urgent`/`action`/`fyi`/`low`) in `thread_priorities`; rows with `is_manual=1` are never overwritten by rule/AI batch writes. Auto-prioritization + auto-categorization both run via the unified fire-and-forget hook in `syncManager.ts`'s `syncAccountInternal` (covers Gmail AND IMAP accounts). Rule order in `prioritizeManager.ts`: `sender_priority_overrides` (user-taught, beats VIP) → `priorityRules.ts` (VIP → bulk categories → never-replied broadcast senders [received ≥5, replied 0, from `senderReplyStats.ts`] → Updates→fyi with security-subject guard → frequent contact [only if user has replied]) → AI batch (LLM meta lines + Jet state carry `Replied:yes/no`). Bulk FYI buttons live in the needs-action multi-select bar (EmailList); "Remember Sender Priority" submenu in ThreadMenu (single-thread) and default-priority select in ContactSidebar. The `needs-action` pseudo-label maps to unread urgent/action INBOX threads; notifications are gated to urgent/action. Controlled by the `ai_auto_prioritize` setting; the daily digest is cached in `ai_cache` under type `daily_digest` keyed per day
- **Calendar**: All event mutations go through `services/calendar/calendarActions.ts` (optimistic local upsert with temp `local-{uuid}` google_event_id → provider call → reconcile or rollback + toast); never call providers directly from components. View/date state lives in the URL (`/calendar?view=&date=`, `validateSearch` in routeTree.tsx). `velo-calendar-events-changed` reloads from DB only; `velo-calendar-sync-done` triggers full network sync. Editing a recurring event edits the whole series (Google returns expanded instances via `singleEvents=true`, but per-instance exceptions are not supported yet). `parseVEvent` returns `null` when no VEVENT is found — callers must handle it
- **IMAP lazy sync**: With `imap_lazy_sync` (default ON), initial sync only fetches eager folders (priority ≤ 1: INBOX + subfolders, Sent, Drafts, Junk — see `getFolderSyncPriority` in `folderMapper.ts`); labels are still created for ALL folders so the sidebar shows everything, and lazy folders have no `folder_sync_state` row (that absence IS the lazy marker). New non-eager folders are skipped in delta sync too. When the user opens a `folder-*` label, `ensureFolderSynced` (services/imap/lazySync.ts, wired in EmailList) fires `syncImapFolderNow` (imapSync.ts) in the background — it dedupes concurrent calls per account:folder, writes the sync state on completion, and dispatches `velo-sync-done` so the sidebar clears its spinner. "Sync this folder" context-menu items call `syncFolderOnDemand` and fall back to a full `triggerSync` when the label isn't folder-backed. Once synced, a folder joins normal delta sync permanently. `syncImapFolderNow` errors are non-fatal (logged) for ensure, but propagated as `false` for on-demand. FTS5 search only covers synced folders: while a search is active, `UnsyncedFoldersBanner` (components/ui, rendered at the top of EmailList) shows how many folders are still unsynced and offers "Sync all folders" (`syncAllUnsyncedFolders` in lazySync.ts, sequential per-folder syncs)
- **AI auto-file (IMAP)**: `autoFileService.autoFileNewThreads(accountId)` runs post-sync for IMAP accounts (hooked after `prioritizeNewThreads` in `syncManager.ts`), gated by `ai_auto_file` (default OFF). It classifies recent unfiled INBOX threads into the account's `folder-*` labels via `classifyThreadsBySmartLabels` (Jet first, chat-LLM fallback) and applies them with `addThreadLabels` — LOCAL LABELS ONLY, never server moves (IMAP single-copy model; a wrong filing is undone by removing the label). Every processed thread is marked in `ai_cache` (type `auto_file`), including no-match ones, so it is never reprocessed; classification failures cache nothing and retry next sync
- **Help page**: In-app help at `/help/$topic` with 13 categories, searchable cards, and contextual `HelpTooltip` component. All content in `src/constants/helpContent.ts`. After adding a new feature, run `/document-feature` to add its help card
