/**
 * Settings components: SettingsPage (all tabs), FilterEditor, LabelEditor,
 * SignatureEditor, TemplateEditor, ContactEditor, SubscriptionManager,
 * QuickStepEditor, SmartFolderEditor, SmartLabelEditor, CalDavSettings,
 * LabelForm. Keys shared with accounts components also live here
 * (the merged dictionary is global, so a key only needs one home).
 */
export const settings: Record<string, string> = {
  // Settings tabs (rendered via t(tab.label))
  "General": "通用",
  "Notifications": "通知",
  "Composing": "写邮件",
  "Mail Rules": "邮件规则",
  "People": "联系人",
  "Shortcuts": "快捷键",
  "AI": "AI",
  "About": "关于",

  // Quick step action type labels (rendered via t(m.label) from
  // services/quickSteps/types.ts) that aren't covered elsewhere
  "Remove Star": "取消星标",
  "Remove Label": "移除标签",

  // Section titles & rows — General tab
  "Appearance": "外观",
  "Language": "语言",
  "Theme": "主题",
  "Light": "浅色",
  "Dark": "深色",
  "Accent color": "主题色",
  "Font size": "字体大小",
  "Small": "小",
  "Large": "大",
  "Extra Large": "特大",
  "Email density": "邮件列表密度",
  "Compact": "紧凑",
  "Spacious": "宽松",
  "Inbox view mode": "收件箱视图模式",
  "Unified": "统一",
  "Split (Categories)": "分类标签页",
  "Reading pane": "阅读窗格",
  "Right": "右侧",
  "Bottom": "底部",
  "Off": "关闭",
  "Show": "显示",
  "Hide": "隐藏",
  "Sidebar": "侧边栏",
  "Move up": "上移",
  "Move down": "下移",
  "Inbox is always visible": "收件箱始终可见",
  "Reset to defaults": "恢复默认",
  "Reduce motion": "减少动效",
  "Disable animated background effects (fixes flickering on some GPUs)":
    "禁用动态背景效果（修复部分 GPU 上的闪烁问题）",

  // General tab — Network (global proxy)
  "Network": "网络",
  "Proxy": "代理",
  "Auto": "自动",
  "Custom": "自定义",
  "Test": "测试",
  "Auto: follow system proxy settings; direct when none is configured":
    "自动：跟随系统代理设置，未配置时直连",
  "Off: provider requests and update checks go direct":
    "已关闭：未单独设置代理的模型厂商请求和检查更新都直连",
  "Custom: provider requests and update checks go through the proxy below":
    "自定义：未单独设置代理的模型厂商请求和检查更新都通过下方代理",
  "Proxy available · {ms}ms": "代理可用 · {ms}ms",
  "Connected · {ms}ms": "连接可用 · {ms}ms",
  "Proxy unavailable": "代理不可用",
  "Proxy address": "代理地址",
  "Supports http:// and https:// proxy addresses": "支持 http:// 和 https:// 代理地址",
  "Applies to AI provider requests and app update checks. Mail traffic (Gmail / IMAP) is not proxied.":
    "作用于未单独设置代理的模型厂商的 API 请求与应用更新检查；Gmail / IMAP 收发邮件不走此代理。",

  // Composing tab
  "Behavior": "行为",
  "Default reply action": "默认回复方式",
  "Sending": "发送",
  "Instantly": "立即",
  "Manually": "手动",
  "Send and archive": "发送并归档",
  "Undo send delay": "撤回发送延迟",
  "After 2 seconds": "2 秒后",
  "10 seconds": "10 秒",
  "30 seconds": "30 秒",
  "5 seconds": "5 秒",
  "Signatures": "签名",
  "Set as default": "设为默认",

  // Mail rules tab
  "Filters": "过滤器",
  "Filters automatically apply actions to new incoming emails during sync.":
    "过滤器会在同步时自动对新收到的邮件执行操作。",
  "Labels": "标签",
  "Create, rename, recolor, delete, or reorder your Gmail labels.":
    "创建、重命名、重新着色、删除或重新排序你的 Gmail 标签。",
  "IMAP accounts organize mail with server folders. Create, rename, or delete folders directly on your mail server — in the app, drag threads onto a folder in the sidebar to move them.":
    "IMAP 账户通过服务器文件夹管理邮件。请在邮件服务器上直接创建、重命名或删除文件夹；在应用内，将会话拖到侧边栏的文件夹即可移动。",
  "Quick Steps": "快速操作",
  "Quick steps let you chain multiple actions together into a single click. Apply them from the right-click menu on any thread.":
    "快速操作可将多个动作串联为一键完成。在任意会话上右键即可应用。",
  "Automatically archive threads after sending a reply": "回复发送后自动归档该会话",
  "Provider": "服务商",
  "Links": "链接",
  "GitHub Repository": "GitHub 仓库",
  "Connect to a local Ollama or LMStudio server. No API key required.":
    "连接本地 Ollama 或 LMStudio 服务器。无需 API 密钥。",
  "Smart Folders": "智能文件夹",
  "Smart folders are saved searches that automatically show matching emails. Use search operators like":
    "智能文件夹是保存的搜索条件，会自动显示匹配的邮件。可使用搜索运算符，如",
  "Smart Labels": "智能标签",
  "Describe what emails should get a label using plain English. AI automatically labels matching emails during sync.":
    "用自然语言描述哪些邮件应获得此标签。同步时 AI 会自动为匹配的邮件打上标签。",

  // Action Rules
  "Action Rules": "待处理规则",
  "Decide how each inbox email is sorted into Urgent, Action, FYI, or Low. Needs Action shows only unread Urgent and Action mail.":
    "决定每封收件箱邮件如何归入紧急、待办、了解或低优先级。「需要处理」只显示未读的紧急与待办邮件。",
  "Edit rule graph": "编辑规则图",
  "Apply to inbox": "应用到收件箱",
  "Applying…": "应用中…",
  "Re-graded {count} emails ({skipped} kept manual)": "已重新分级 {count} 封邮件（{skipped} 封保留手动设置）",
  "Apply failed": "应用失败",
  "Add an account first": "请先添加账户",
  "Rules are managed in Mail Rules → Action Rules.": "规则由「邮件规则 → 待处理规则」管理。",
  "Open Action Rules": "打开待处理规则",
  "Reset to default": "恢复默认",
  "Test run": "试跑",
  "Confirm & save": "确认保存并启用",
  "Save (runs a test first)": "保存（先试跑）",
  "Fix the errors before saving": "保存前请先修复错误",
  "Restored the built-in rules": "已恢复内置规则",
  "Test run failed": "试跑失败",
  "Saved and enabled": "已保存并启用",
  "Save failed": "保存失败",
  "Condition": "条件",
  "Priority": "优先级",
  "AI fallback": "AI 兜底",
  "Start": "开始",
  "Select a node to edit it. Drag from a condition's TRUE/FALSE handles to connect branches.":
    "选择一个节点进行编辑。从条件节点的 TRUE/FALSE 连接点拖出以连接分支。",
  "Checks": "检查",
  "No problems found": "未发现问题",
  "Label": "标签",
  "Match": "匹配方式",
  "All checks (AND)": "全部条件（AND）",
  "Any check (OR)": "任一条件（OR）",
  "Comma-separated values": "逗号分隔的值",
  "Add check": "添加条件",
  "Reason (shown on the thread)": "原因（显示在会话上）",
  "Test run · most recent {count} emails": "试跑 · 最近 {count} 封邮件",
  "{changed} would change priority": "{changed} 封的优先级会改变",
  "Back to editing": "返回修改",
  "Rule hits": "规则命中",
  "Samples": "样例",
  "Subject": "主题",
  "From": "发件人",
  "Result": "结果",
  "Reason": "原因",
  "(no subject)": "（无主题）",
  "AI decides": "AI 判定",
  "sender rule": "发件人规则",
  "Show fewer": "收起",
  "Show all {count}": "显示全部 {count} 条",
  "Subject contains": "主题包含",
  "Subject matches (regex)": "主题匹配（正则）",
  "From equals": "发件人等于",
  "Domain equals": "域名等于",
  "Category is": "分类为",
  "Is VIP sender": "是 VIP 发件人",
  "Is frequent contact": "是高频联系人",
  "Received at least N": "收件数至少",

  // People tab
  "Contact": "联系人",
  "Contacts": "联系人",
  "Contacts are automatically added when you send or receive emails. Edit display names or remove contacts below.":
    "发送或接收邮件时会自动添加联系人。可在下方编辑显示名称或删除联系人。",
  "Display name": "显示名称",
  "Delete contact": "删除联系人",
  "No contacts yet": "暂无联系人",
  "No matching contacts": "没有匹配的联系人",
  "Search contacts...": "搜索联系人...",
  "{count} contacts total": "共 {count} 位联系人",

  // Accounts tab (in SettingsPage)
  "Mail Accounts": "邮件账户",
  "No mail accounts connected": "未连接邮件账户",
  "Calendar Accounts": "日历账户",
  "Calendar (CalDAV)": "日历（CalDAV）",
  "Connect a CalDAV calendar server to enable calendar features for this IMAP account.":
    "连接 CalDAV 日历服务器，为该 IMAP 账户启用日历功能。",
  "App-specific password": "应用专用密码",
  "CalDAV Server URL": "CalDAV 服务器 URL",
  "Connected": "已连接",
  "Connected!": "已连接！",
  "Testing...": "测试中...",
  "Test Connection": "测试连接",

  // Shortcuts tab
  "Click a shortcut to rebind it. Press any key or key combination to set.":
    "点击快捷键进行重绑。按下任意键或组合键即可设置。",
  "Press key...": "按键...",
  "Press keys...": "按组合键...",
  "Change": "修改",
  "Reset all": "全部重置",
  "Reset to {key}": "重置为 {key}",
  "Global Shortcut": "全局快捷键",
  "Quick compose": "快捷写邮件",
  "Open compose window from any app": "从任意应用打开写邮件窗口",

  // AI tab
  "AI Provider": "AI 服务商",
  "Choose which AI provider to use for summarization, compose assistance, and smart categorization.":
    "选择用于摘要、撰写辅助和智能分类的 AI 服务商。",
  "Claude (Anthropic)": "Claude (Anthropic)",
  "OpenAI": "OpenAI",
  "Gemini (Google)": "Gemini (Google)",
  "GitHub Copilot": "GitHub Copilot",
  "Local AI (Ollama / LMStudio)": "本地 AI（Ollama / LMStudio）",
  "Custom (OpenAI-compatible)": "自定义（OpenAI 兼容）",
  "Any OpenAI-compatible API or gateway: DeepSeek, Zhipu (GLM), Kimi, Qwen, magpie and more. Enter a base URL, API key and model name.":
    "任何 OpenAI 兼容 API 或网关：DeepSeek、智谱 GLM、Kimi、Qwen、magpie 等。填入 Base URL、API 密钥和模型名称即可。",
  "Fetching models...": "正在获取模型列表…",
  "Fetch model list": "获取模型列表",
  "Fetches /v1/models — works with magpie and other OpenAI-compatible gateways": "从 /v1/models 拉取模型目录（支持 magpie 等网关）",
  "Could not fetch the model list. Check the base URL and that the gateway is running.":
    "获取模型列表失败，请检查地址以及网关是否在运行。",
  "Local model gateway — fills the URL, key and model list automatically": "本地模型网关——自动填入地址、密钥并拉取模型列表",
  "Custom OpenAI-Compatible API": "自定义 OpenAI 兼容 API",
  "Base URL": "Base URL",
  "Common presets:": "常用预设：",
  "API Key (optional for local servers)": "API 密钥（本地服务可留空）",
  "Local Server": "本地服务器",
  "API Key": "API 密钥",
  "Anthropic API Key": "Anthropic API 密钥",
  "OpenAI API Key": "OpenAI API 密钥",
  "Google AI API Key": "Google AI API 密钥",
  "GitHub Personal Access Token": "GitHub 个人访问令牌",
  "Model": "模型",
  "Model Name": "模型名称",
  "Uses {model}.": "使用 {model}。",
  "Uses {model}. Requires a GitHub PAT with models:read permission.":
    "使用 {model}。需要具有 models:read 权限的 GitHub 个人访问令牌。",
  "Save Key": "保存密钥",
  "Saved!": "已保存！",
  "Features": "功能",
  "Enable AI features": "启用 AI 功能",
  "Master toggle for all AI functionality": "所有 AI 功能的总开关",
  "Auto-summarize threads": "自动摘要会话",
  "Show AI summaries on multi-message threads": "在多邮件会话中显示 AI 摘要",
  "Auto-categorize inbox": "自动分类收件箱",
  "Auto-prioritize inbox": "自动优先级分级",
  "Auto-file inbox (IMAP folders)": "自动归档收件箱（IMAP 目录）",
  "Let AI assign new inbox threads to your IMAP folders — local labels only, mail is never moved on the server":
    "由 AI 将新的收件箱会话归入你的 IMAP 目录 — 仅添加本地标签，绝不移动服务器上的邮件",
  "Lazy folder sync (IMAP)": "懒同步目录（IMAP）",
  "Only INBOX, Sent, Drafts and Junk sync automatically; other folders sync when you open them":
    "仅自动同步收件箱、已发送、草稿箱和垃圾邮件；其它目录在点开时才同步",
  "Flag urgent and action-needed emails so you can triage at a glance": "自动标记紧急与待办邮件，一眼分诊收件箱",
  "Use AI to refine rule-based categorization": "使用 AI 优化基于规则的分类",
  "Incoming emails are automatically sorted using rule-based heuristics (labels, sender domain, headers). When AI is enabled, it refines results for better accuracy.":
    "新收到的邮件会按基于规则的启发式方法自动分类（标签、发件人域名、邮件头）。启用 AI 后，会进一步优化结果以提高准确性。",
  "Enable auto-archive to skip the inbox for specific categories.":
    "为特定分类启用自动归档，跳过收件箱。",
  "Auto-archive {category}": "自动归档{category}",
  "Skip inbox for {category} emails": "{category}邮件跳过收件箱",
  "Auto-Draft Replies": "自动起草回复",
  "Auto-draft replies": "自动起草回复",
  "Pre-populate the reply editor with an AI-generated draft":
    "在回复编辑器中预填 AI 生成的草稿",
  "Writing style profile": "写作风格档案",
  "Analyze your sent emails to match your tone and voice":
    "分析你已发送的邮件，模仿你的语气和风格",
  "Learn writing style": "学习写作风格",
  "Analyzing...": "分析中...",
  "Reanalyze": "重新分析",
  "Reanalyze your writing style from recent sent emails":
    "从近期已发送邮件重新分析你的写作风格",

  // Notifications tab
  "Enable notifications": "启用通知",
  "Smart notifications": "智能通知",
  "Only notify for selected categories and VIP senders":
    "仅针对所选分类和 VIP 发件人发送通知",
  "Notify for categories": "按分类通知",
  "VIP Senders": "VIP 发件人",
  "These senders always trigger notifications regardless of category":
    "无论属于哪个分类，这些发件人的邮件始终触发通知",

  // Privacy & Security
  "Privacy & Security": "隐私与安全",
  "Block remote images": "屏蔽远程图片",
  "Hides tracking pixels and remote images until you choose to load them":
    "隐藏追踪像素和远程图片，直到你选择加载",
  "Phishing link detection": "钓鱼链接检测",
  "Scan message links for phishing indicators and show warnings":
    "扫描邮件中的链接是否含钓鱼特征并显示警告",
  "Detection sensitivity": "检测灵敏度",
  "Low (fewer warnings)": "低（较少警告）",
  "High (more warnings)": "高（更多警告）",

  // Sync & Offline
  "Sync": "同步",
  "Sync & Offline": "同步与离线",
  "Sync Period": "同步周期",
  "Sync emails from": "同步邮件范围",
  "Last 30 days": "最近 30 天",
  "Last 90 days": "最近 90 天",
  "Last 180 days": "最近 180 天",
  "Last 1 year": "最近 1 年",
  "Full resync": "完整重新同步",
  "Re-download all emails from scratch": "从头重新下载所有邮件",
  "Changes apply on the next full resync.": "更改将在下次完整重新同步时生效。",
  "Only this time range is fetched on the first sync; later syncs only fetch new mail. Changes apply on the next full resync.": "首次同步只拉取此时间范围内的邮件；之后仅同步新邮件。更改将在下次完整重新同步时生效。",
  "Sync now": "立即同步",
  "Resync": "重新同步",
  "Resyncing...": "正在重新同步...",
  "Check for new mail": "检查新邮件",
  "Pending operations": "待处理操作",
  "Changes waiting to sync to the server": "等待同步到服务器的更改",
  "Changes that could not be synced after multiple retries":
    "多次重试后仍无法同步的更改",
  "Failed operations": "失败的操作",
  "Failed": "失败",
  "Retry": "重试",
  "Storage": "存储",
  "Attachment cache": "附件缓存",
  "Max cache size": "缓存上限",
  "{size} MB used": "已用 {size} MB",
  "100 MB": "100 MB",
  "250 MB": "250 MB",
  "500 MB": "500 MB",
  "1 GB": "1 GB",
  "2 GB": "2 GB",
  "Clear Cache": "清除缓存",
  "Clearing...": "清除中...",
  "Calculating...": "计算中...",

  // Bundling & delivery
  "Bundling & Delivery Schedules": "聚合与定时送达",
  "Collapse categories into a single row in the inbox. Optionally set a delivery schedule to batch emails.":
    "将分类折叠为收件箱中的单行显示，并可选择设置定时送达以批量收取邮件。",
  "Categories": "分类",
  "Category Filters": "分类筛选",
  "Bundle": "聚合",
  "Schedule": "定时发送",
  "at": "于",

  // Subscriptions
  "Subscriptions": "订阅",
  "Loading subscriptions...": "正在加载订阅...",
  "No subscriptions detected yet. Subscriptions appear as emails are synced.":
    "尚未检测到订阅。订阅会随邮件同步陆续出现。",
  "No active account selected.": "未选择活动账户。",
  "No matching senders found.": "未找到匹配的发件人。",
  "Search senders...": "搜索发件人...",
  "{count} senders detected with unsubscribe headers.":
    "检测到 {count} 位带退订头的发件人。",
  "Unsubscribe ({count})": "退订（{count}）",
  "One-click": "一键退订",
  "View all detected newsletter and promotional senders. Unsubscribe using RFC 8058 one-click POST, mailto, or browser fallback.":
    "查看所有检测到的订阅类和营销类发件人。可通过 RFC 8058 一键 POST、mailto 或浏览器方式退订。",

  // Send-As aliases
  "Send-As Aliases": "发件别名",
  "These aliases are synced from your Gmail settings. You can select which alias to use as the default sender.":
    "这些别名从你的 Gmail 设置同步。可选择默认发件时使用的别名。",
  "No aliases found. Aliases are fetched from Gmail on startup.":
    "未找到别名。别名会在启动时从 Gmail 获取。",

  // Developer / advanced
  "Developer Tools": "开发者工具",
  "Open DevTools": "打开开发者工具",
  "Open the WebView developer tools inspector": "打开 WebView 开发者工具检查器",

  // Startup
  "Startup": "启动",
  "Launch at login": "登录时启动",
  "Start Velo automatically when you log in (minimized to tray)":
    "登录时自动启动 Velo（最小化到托盘）",

  // Software updates
  "Software updates": "软件更新",
  "Check for Updates": "检查更新",
  "Up to date": "已是最新",
  "v{version} available": "v{version} 可用",
  "Update & Restart": "更新并重启",
  "Checking...": "检查中...",

  // About tab
  "App Info": "应用信息",
  "App version": "应用版本",
  "Platform": "平台",
  "Tauri version": "Tauri 版本",
  "WebView version": "WebView 版本",
  "Website": "网站",
  "Velo Mail": "Velo Mail",
  "A fast, open-source desktop email client built with privacy in mind. Your emails stay on your machine — no cloud, no tracking.":
    "一款注重隐私的快速开源桌面邮件客户端。你的邮件保存在本机——没有云端，没有跟踪。",
  "License": "许可证",
  "Licensed under the Apache License, Version 2.0. You may obtain a copy of the License at":
    "基于 Apache License 2.0 许可。你可以在以下地址获取许可证副本：",
  "Copyright 2025 Velo Mail. You may use, distribute, and modify this software under the terms of the Apache 2.0 license. This software is distributed on an \"AS IS\" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND.":
    "版权所有 2025 Velo Mail。你可以在 Apache 2.0 许可证条款下使用、分发和修改本软件。本软件按“原样”分发，不附带任何形式的保证或条件。",
  "Version {version}": "版本 {version}",

  // OAuth (shared with accounts flow)
  "Google API": "Google API",
  "Google OAuth Client ID": "Google OAuth 客户端 ID",
  "Google OAuth Client Secret": "Google OAuth 客户端密钥",
  "Client ID": "客户端 ID",
  "Client Secret": "客户端密钥",

  // FilterEditor
  "+ Add filter": "+ 新建过滤器",
  "Filter name": "过滤器名称",
  "Match criteria": "匹配条件",
  "No criteria": "无匹配条件",
  "Optional filter criteria": "可选过滤条件",
  "Invalid criteria": "条件无效",
  "Invalid actions": "操作无效",
  "From contains...": "发件人包含...",
  "To contains...": "收件人包含...",
  "Subject contains...": "主题包含...",
  "Body contains...": "正文包含...",
  "Has attachment": "有附件",
  "has attachment": "有附件",
  "Mark as read": "标为已读",
  "Apply label": "应用标签",
  "Actions": "操作",

  // LabelEditor / LabelForm
  "+ Add label": "+ 新建标签",
  "Label name": "标签名称",
  "No color": "无颜色",
  "No user labels": "暂无用户标签",
  "No user labels found. Create a label first.": "未找到用户标签。请先创建标签。",
  "Failed to delete label": "删除标签失败",
  "Failed to save label": "保存标签失败",

  // SignatureEditor
  "+ Add signature": "+ 新建签名",
  "Signature name": "签名名称",
  "Write your signature...": "撰写你的签名...",
  "Edit HTML source": "编辑 HTML 源码",
  "HTML source": "HTML 源码",
  "Switch to visual editor": "切换到可视化编辑器",

  // TemplateEditor
  "+ Add template": "+ 新建模板",
  "Template name": "模板名称",
  "Write your template...": "撰写你的模板...",
  "Subject (optional)": "主题（可选）",
  "Shortcut (optional, e.g. /thanks)": "快捷键（可选，如 /thanks）",
  "Insert variable": "插入变量",

  // QuickStepEditor
  "+ Add quick step": "+ 新建快速操作",
  "Quick step name": "快速操作名称",
  "e.g. Archive, Star": "如：归档、加星标",
  "e.g. Ctrl+Shift+1": "如：Ctrl+Shift+1",
  "Description (optional)": "描述（可选）",
  "Icon (optional)": "图标（可选）",
  "Action chain": "操作链",
  "Add action": "添加操作",
  "Remove action": "移除操作",
  "Continue on error (run remaining actions even if one fails)":
    "出错时继续（即使某个操作失败也执行其余操作）",
  "Select label...": "选择标签...",
  "Select category...": "选择分类...",
  "Select duration...": "选择时长...",
  "Select a label...": "选择标签...",
  "Shortcut (optional)": "快捷键（可选）",
  "1 hour": "1 小时",
  "1 week": "1 周",
  "2 days": "2 天",
  "4 hours": "4 小时",

  // SmartFolderEditor
  "+ Add smart folder": "+ 新建智能文件夹",
  "Folder name": "文件夹名称",
  "Search query (e.g. is:unread from:boss)": "搜索查询（例如 is:unread from:boss）",
  "Icon name": "图标名称",
  "Color (optional)": "颜色（可选）",

  // SmartLabelEditor
  "+ Add smart label": "+ 新建智能标签",
  "AI Description": "AI 描述",
  "e.g., Job applications and career opportunities": "如：求职申请与职业机会",
  "Apply to existing emails": "应用到现有邮件",
  "Applying to existing emails...": "正在应用到现有邮件...",
  "Applied {count} labels to existing emails.": "已为现有邮件应用 {count} 个标签。",
  "Backfill failed. Check your AI provider settings.": "回填失败。请检查 AI 服务商设置。",

  // CalDavSettings / misc shared
  "Password / App Password": "密码 / 应用密码",
  "Username": "用户名",
  "Server URL": "服务器 URL",
  "Test your connection settings before adding the account.":
    "添加账户前请先测试连接设置。",
  "Done!": "完成！",
  "Done": "完成",
  "Waiting...": "等待中...",
  "Creating...": "创建中...",

  // AiPrivacySettings — AI data privacy panel
  "AI Data Privacy": "AI 数据隐私",
  "Data Level": "数据级别",
  "Per-feature defaults (recommended)": "按功能默认（推荐）",
  "Controls how much email content is sent to the AI provider. Lower levels share less.":
    "控制发送给 AI 服务商的邮件内容量，级别越低共享越少。",
  "Per-Feature Levels": "按功能设置级别",
  "{count} customized": "已自定义 {count} 项",
  "Default: {level}": "默认：{level}",
  "L0 · Metadata only": "L0 · 仅元数据",
  "L1 · Redacted body": "L1 · 脱敏正文",
  "L2 · Full body": "L2 · 完整正文",
  "Redaction only applies at L1 — sensitive values are masked before the body leaves this machine.":
    "脱敏仅在 L1 生效——敏感值在正文离开本机前被替换。",
  "Redact API keys and tokens": "脱敏 API 密钥与令牌",
  "API keys (ghp_…, sk-…, AKIA…), JWTs and Bearer tokens":
    "API 密钥（ghp_…、sk-…、AKIA…）、JWT 与 Bearer 令牌",
  "Redact verification codes": "脱敏验证码",
  "One-time verification and authorization codes": "一次性验证码与授权码",
  "Redact ID card numbers": "脱敏身份证号",
  "18-digit resident ID numbers": "18 位身份证号码",
  "Redact bank card numbers": "脱敏银行卡号",
  "Card numbers passing the Luhn checksum": "通过 Luhn 校验的银行卡号",
  "Redact phone numbers": "脱敏手机号",
  "Mobile numbers with or without the +86 prefix": "带或不带 +86 前缀的手机号",
  "Redact high-entropy secrets": "脱敏高熵密钥",
  "Long random-looking strings such as generated passwords": "长得像随机串的生成密码等",
  "Custom sensitive terms": "自定义敏感词",
  "Comma-separated. Every occurrence is replaced before sending.":
    "逗号分隔。发送前所有匹配项都会被替换。",
  "e.g. project-codename, client-name": "如：项目代号、客户名",
  "Terms saved": "敏感词已保存",
  "AI Request Log": "AI 请求日志",
  "No requests yet.": "暂无请求记录。",
  "Redacted {count} items": "已脱敏 {count} 处",
  "{chars} chars": "{chars} 字符",
  "Refresh": "刷新",
  "Local": "本地",
  "Clear Log": "清空日志",

  // AiPrivacySettings — per-feature display labels
  "Thread summaries": "会话摘要",
  "Quick reply suggestions": "快速回复建议",
  "Reply drafting": "回复撰写",
  "AI compose": "AI 撰写",
  "Text transform": "文本改写",
  "Ask Inbox": "问收件箱",
  "Task extraction": "任务提取",
  "Writing style analysis": "文风分析",
  "Daily digest": "每日摘要",
  "Smart label matching": "智能标签匹配",
  "Calendar quick add": "日历快速添加",

  // Settings › Accounts: list + detail shell
  "Pick an account to edit its name, send-as identities, calendar and server settings. A shared mailbox is just another account: add it with the same server and password.":
    "选择账户即可修改名称、发件身份、日历与服务器设置。公共邮箱就是另一个账户：用同一套服务器和密码添加即可。",
  "Select an account on the left.": "在左侧选择一个账户。",
  "Loading accounts...": "正在加载账户...",
  "Shared": "共享",
  "Server": "服务器",
  "Remove account": "移除账户",
  "Remove {account}? Its cached mail, aliases and calendars are deleted from this device.":
    "移除 {account}？本机缓存中的邮件、别名和日历都会删除。",
  "Account re-authorized.": "账户已重新授权。",
  "Resync started. This can take a few minutes.": "已开始重新同步，可能需要几分钟。",
  "Shown in the sidebar and on sent mail": "显示在侧边栏和发出的邮件里",
  "Applies to the next full resync of this account only.": "只对该账户下一次完整重新同步生效。",
  "Use the global setting ({days} days)": "使用全局设置（{days} 天）",
  "Shared mailbox": "共享邮箱",
  "A mailbox you use with others (e.g. support@). Grouped with the other addresses of the same server and never treated as your personal signature source.":
    "与他人共读的邮箱（如 support@）。会与同服务器的其他地址归为一组，也不会计入你的个人写作风格。",
  "IMAP server": "IMAP 服务器",
  "SMTP server": "SMTP 服务器",
  "SSL/TLS": "SSL/TLS",
  "STARTTLS": "STARTTLS",
  "Leave blank to keep the current password": "留空则保持原密码",
  "Accept invalid certificates": "接受无效证书",

  // Settings › Accounts: send-as identities
  "Add identity": "添加发件身份",
  "Sync from Gmail": "从 Gmail 同步",
  "Added here": "本机添加",
  "From Gmail": "来自 Gmail",
  "Verified": "已验证",
  "Not verified": "未验证",
  "Verification failed": "验证失败",
  "Aliases reloaded from Gmail": "已从 Gmail 重新读取别名",
  "Enter a valid email address": "请输入有效的邮箱地址",
  "Test message sent to {email}": "测试邮件已发送至 {email}",
  "Remove {email}? Mail sent from it will no longer be possible.": "移除 {email}？移除后无法再用该地址发信。",
  "Send a test message from this address": "从这个地址发一封测试邮件",
  "IMAP accounts have no alias API: add the addresses your server lets you send as. Velo verifies one by sending it a test message.":
    "IMAP 账户没有别名接口：把服务器允许你发信的地址加进来，Velo 会发一封测试邮件来验证。",
  "No send-as identities yet.": "还没有发件身份。",
  "Whether the address can send is decided by the server when you verify it.":
    "该地址能否发信由服务器决定，验证时会实际发一封测试信。",
  "Loading aliases...": "正在加载别名...",
  "Display name (optional)": "显示名称（可选）",
  "Reply-to address (optional)": "回复地址（可选）",
  "name@yourdomain.com": "name@yourdomain.com",

  // Settings › Accounts: calendar tab
  "Calendars in this account": "该账户的日历",
  "Calendars come from the Google account itself. Pick the one Velo should write new events to.":
    "日历来自 Google 账户本身。选一个 Velo 默认写入新事件的目标。",
  "Calendars come from the CalDAV server below. The calendar page merges them with your other accounts.":
    "日历来自下方的 CalDAV 服务器。日历页会把它和其他账户合并显示。",
  "No calendar connected for this account yet.": "该账户还没连接日历。",
  "Calendars appear after the next sync.": "下次同步后会出现日历。",
  "Hide on the calendar page": "在日历页隐藏",
  "Show on the calendar page": "在日历页显示",
  "New events go here": "新事件写入这里",
  "Use for new events": "设为默认写入",
  "The default is global: new events created from any account land in this calendar.":
    "默认写入是全局的：任何账户新建的事件都会落在该日历。",
  "Google": "Google",

  // Calendar page: merged accounts
  "New events go to": "新事件写入",
  "Write target": "写入目标",
  "Primary calendar of the first account": "第一个账户的主日历",
  "{count} total": "共 {count} 个",

  // Add IMAP account: shared mailbox + reuse server
  "This is a shared mailbox": "这是共享邮箱",
  "For addresses like support@ or hr@ that several people read. It signs in as its own account and sits next to your other addresses from the same server.":
    "适合 support@、hr@ 这类多人共读的地址。它会作为独立账户登录，并与同一服务器的其他地址排在一起。",
  "Copy settings from an existing account": "复用已有账户的设置",
  "Choose an account (optional)": "选择账户（可选）",
  "Fills in both servers and the password saved for that account.": "会填入该账户已保存的收发服务器和密码。",
};
