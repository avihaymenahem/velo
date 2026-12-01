import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, X } from "lucide-react";
import { useThreadStore } from "@/stores/threadStore";
import { useLabelStore } from "@/stores/labelStore";
import { useT } from "@/i18n";
import { parseSearchQuery } from "@/services/search/searchParser";
import {
  getOperatorValue,
  toggleHasAttachment,
  toggleIsFlag,
  toggleSender,
  toggleLabel,
  toggleAfter,
  clearFilterTokens,
} from "@/services/search/searchFilterTokens";

type OpenMenu = "sender" | "label" | null;

interface ChipProps {
  active: boolean;
  onClick: () => void;
  title?: string;
  children: ReactNode;
}

function Chip({ active, onClick, title, children }: ChipProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={title}
      className={`inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 text-xs transition-colors ${
        active
          ? "border-accent bg-accent-light text-accent-hover"
          : "border-border-primary bg-bg-secondary text-text-secondary hover:bg-bg-tertiary"
      }`}
    >
      {children}
    </button>
  );
}

interface MenuOption {
  key: string;
  label: string;
  sublabel?: string;
  onSelect: () => void;
}

function DropdownMenu({ options, emptyLabel }: { options: MenuOption[]; emptyLabel: string }) {
  return (
    <div className="absolute left-0 top-full z-20 mt-1 max-h-64 w-60 overflow-y-auto rounded-md border border-border-primary bg-bg-primary py-1 shadow-lg">
      {options.length === 0 ? (
        <div className="px-3 py-2 text-xs text-text-tertiary">{emptyLabel}</div>
      ) : (
        options.map((option) => (
          <button
            key={option.key}
            type="button"
            onClick={option.onSelect}
            className="flex w-full flex-col items-start gap-0.5 px-3 py-1.5 text-left text-xs hover:bg-bg-hover"
          >
            <span className="w-full truncate text-text-primary">{option.label}</span>
            {option.sublabel && (
              <span className="w-full truncate text-[11px] text-text-tertiary">{option.sublabel}</span>
            )}
          </button>
        ))
      )}
    </div>
  );
}

function formatDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function daysAgo(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return formatDate(date);
}

export function SearchFilterChips() {
  const t = useT();
  const query = useThreadStore((s) => s.searchQuery);
  const results = useThreadStore((s) => s.searchResults);
  const availableLabels = useLabelStore((s) => s.labels);
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const handleClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [openMenu]);

  const parsed = useMemo(() => parseSearchQuery(query), [query]);
  const activeSender = getOperatorValue(query, "from");
  const activeLabel = getOperatorValue(query, "label");
  const activeAfter = getOperatorValue(query, "after");

  const senders = useMemo(() => {
    const map = new Map<string, { address: string; name: string; count: number }>();
    for (const thread of results) {
      const address = thread.fromAddress?.trim();
      if (!address) continue;
      const key = address.toLowerCase();
      const existing = map.get(key);
      if (existing) existing.count += 1;
      else map.set(key, { address, name: thread.fromName || address, count: 1 });
    }
    return [...map.values()].sort((a, b) => b.count - a.count).slice(0, 8);
  }, [results]);

  const labels = useMemo(() => {
    const resultLabelIds = new Set<string>();
    for (const thread of results) {
      for (const id of thread.labelIds) resultLabelIds.add(id);
    }
    return availableLabels.filter((label) => resultLabelIds.has(label.id)).slice(0, 8);
  }, [results, availableLabels]);

  const apply = (nextQuery: string) => useThreadStore.getState().setSearchQuery(nextQuery);

  const activeSenderLabel =
    senders.find((sender) => sender.address.toLowerCase() === activeSender?.toLowerCase())?.name ??
    activeSender;

  const today = formatDate(new Date());
  const last7 = daysAgo(6);
  const last30 = daysAgo(29);

  const hasAnyFilter = Boolean(
    parsed.hasAttachment ||
      parsed.isUnread ||
      parsed.isStarred ||
      parsed.from ||
      parsed.label ||
      parsed.before !== undefined ||
      parsed.after !== undefined,
  );

  const senderOptions: MenuOption[] = senders.map((sender) => ({
    key: sender.address,
    label: sender.name,
    sublabel: sender.address,
    onSelect: () => {
      apply(toggleSender(query, sender.address));
      setOpenMenu(null);
    },
  }));

  const labelOptions: MenuOption[] = labels.map((label) => ({
    key: label.id,
    label: label.name,
    onSelect: () => {
      apply(toggleLabel(query, label.name));
      setOpenMenu(null);
    },
  }));

  return (
    <div ref={containerRef} className="flex flex-wrap items-center gap-1.5">
      <Chip active={Boolean(parsed.hasAttachment)} onClick={() => apply(toggleHasAttachment(query))}>
        {t("Has attachments")}
      </Chip>
      <Chip active={Boolean(parsed.isUnread)} onClick={() => apply(toggleIsFlag(query, "unread"))}>
        {t("Unread")}
      </Chip>
      <Chip active={Boolean(parsed.isStarred)} onClick={() => apply(toggleIsFlag(query, "starred"))}>
        {t("Starred")}
      </Chip>
      <Chip active={activeAfter === today} onClick={() => apply(toggleAfter(query, today))}>
        {t("Today")}
      </Chip>
      <Chip active={activeAfter === last7} onClick={() => apply(toggleAfter(query, last7))}>
        {t("Last 7 days")}
      </Chip>
      <Chip active={activeAfter === last30} onClick={() => apply(toggleAfter(query, last30))}>
        {t("Last 30 days")}
      </Chip>

      <div className="relative">
        <Chip
          active={Boolean(activeSender)}
          title={activeSender ?? undefined}
          onClick={() => {
            if (activeSender) apply(toggleSender(query, activeSender));
            setOpenMenu(openMenu === "sender" ? null : "sender");
          }}
        >
          <span className="max-w-[140px] truncate">
            {activeSender ? activeSenderLabel : t("From")}
          </span>
          {activeSender ? <X size={11} /> : <ChevronDown size={12} />}
        </Chip>
        {openMenu === "sender" && (
          <DropdownMenu options={senderOptions} emptyLabel={t("No senders in these results")} />
        )}
      </div>

      <div className="relative">
        <Chip
          active={Boolean(activeLabel)}
          title={activeLabel ?? undefined}
          onClick={() => {
            if (activeLabel) apply(toggleLabel(query, activeLabel));
            setOpenMenu(openMenu === "label" ? null : "label");
          }}
        >
          <span className="max-w-[140px] truncate">{activeLabel ?? t("Label")}</span>
          {activeLabel ? <X size={11} /> : <ChevronDown size={12} />}
        </Chip>
        {openMenu === "label" && (
          <DropdownMenu options={labelOptions} emptyLabel={t("No labels in these results")} />
        )}
      </div>

      {hasAnyFilter && (
        <button
          type="button"
          onClick={() => apply(clearFilterTokens(query))}
          className="h-7 shrink-0 px-2 text-xs text-text-tertiary underline-offset-2 hover:text-text-secondary hover:underline"
        >
          {t("Clear filters")}
        </button>
      )}
    </div>
  );
}