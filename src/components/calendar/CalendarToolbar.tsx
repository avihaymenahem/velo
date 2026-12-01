import { useState } from "react";
import { ChevronLeft, ChevronRight, Plus, CalendarDays, Sparkles, Loader2 } from "lucide-react";
import { useT, type TFunction } from "@/i18n";

export type CalendarView = "day" | "week" | "month";

interface CalendarToolbarProps {
  currentDate: Date;
  view: CalendarView;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  onViewChange: (view: CalendarView) => void;
  onCreateEvent: () => void;
  onToggleCalendarList?: () => void;
  showCalendarListButton?: boolean;
  /** AI quick add: parse free text ("Friday 3pm coffee") into an event draft */
  onAiAdd?: (text: string) => void;
  aiBusy?: boolean;
}

export function CalendarToolbar({
  currentDate,
  view,
  onPrev,
  onNext,
  onToday,
  onViewChange,
  onCreateEvent,
  onToggleCalendarList,
  showCalendarListButton,
  onAiAdd,
  aiBusy,
}: CalendarToolbarProps) {
  const t = useT();
  const [aiText, setAiText] = useState("");
  const title = formatTitle(currentDate, view, t);

  const submitAi = () => {
    const trimmed = aiText.trim();
    if (!trimmed || aiBusy) return;
    onAiAdd?.(trimmed);
    setAiText("");
  };

  return (
    <div className="flex items-center justify-between px-6 py-3 border-b border-border-primary">
      <div className="flex items-center gap-3">
        <h2 className="text-lg font-semibold text-text-primary">{title}</h2>
        <div className="flex items-center gap-1">
          <button
            onClick={onPrev}
            className="p-1.5 text-text-secondary hover:text-text-primary hover:bg-bg-hover rounded transition-colors"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            onClick={onToday}
            className="px-2.5 py-1 text-xs font-medium text-text-secondary hover:text-text-primary hover:bg-bg-hover rounded transition-colors"
          >
            {t("Today")}
          </button>
          <button
            onClick={onNext}
            className="p-1.5 text-text-secondary hover:text-text-primary hover:bg-bg-hover rounded transition-colors"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2">
        {onAiAdd && (
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 w-56 rounded-md border border-border-primary bg-bg-secondary focus-within:border-accent transition-colors">
            {aiBusy ? (
              <Loader2 size={14} className="text-accent animate-spin shrink-0" />
            ) : (
              <Sparkles size={14} className="text-accent shrink-0" />
            )}
            <input
              value={aiText}
              onChange={(e) => setAiText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  submitAi();
                }
              }}
              placeholder={t("Add event: Friday 3pm coffee")}
              disabled={aiBusy}
              className="w-full text-xs bg-transparent text-text-primary placeholder:text-text-tertiary outline-none"
            />
          </div>
        )}
        {showCalendarListButton && onToggleCalendarList && (
          <button
            onClick={onToggleCalendarList}
            className="p-1.5 text-text-secondary hover:text-text-primary hover:bg-bg-hover rounded transition-colors"
            title={t("Toggle calendar list")}
          >
            <CalendarDays size={16} />
          </button>
        )}
        <div className="flex bg-bg-tertiary rounded-md p-0.5">
          {(["day", "week", "month"] as CalendarView[]).map((v) => (
            <button
              key={v}
              onClick={() => onViewChange(v)}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors capitalize ${
                view === v
                  ? "bg-bg-primary text-text-primary shadow-sm"
                  : "text-text-tertiary hover:text-text-secondary"
              }`}
            >
              {t(v)}
            </button>
          ))}
        </div>
        <button
          onClick={onCreateEvent}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-accent hover:bg-accent-hover rounded-md transition-colors"
        >
          <Plus size={14} />
          {t("Create")}
        </button>
      </div>
    </div>
  );
}

function formatTitle(date: Date, view: CalendarView, t: TFunction): string {
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const monthName = (i: number) => t(months[i] ?? "");
  if (view === "month") {
    return `${monthName(date.getMonth())} ${date.getFullYear()}`;
  }
  if (view === "week") {
    const start = new Date(date);
    start.setDate(start.getDate() - start.getDay());
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    if (start.getMonth() === end.getMonth()) {
      return `${monthName(start.getMonth())} ${start.getDate()}-${end.getDate()}, ${start.getFullYear()}`;
    }
    return `${monthName(start.getMonth()).slice(0, 3)} ${start.getDate()} - ${monthName(end.getMonth()).slice(0, 3)} ${end.getDate()}, ${end.getFullYear()}`;
  }
  return date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}
