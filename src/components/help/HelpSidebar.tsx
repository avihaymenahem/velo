import { useI18nStore } from "@/i18n";
import { HELP_CATEGORIES } from "@/constants/helpContent";
import { HELP_CATEGORIES_ZH } from "@/constants/helpContent.zh-CN";
import { navigateToHelp } from "@/router/navigate";

interface HelpSidebarProps {
  activeTopic: string;
}

export function HelpSidebar({ activeTopic }: HelpSidebarProps) {
  const language = useI18nStore((s) => s.language);
  const categories = language === "zh-CN" ? HELP_CATEGORIES_ZH : HELP_CATEGORIES;
  return (
    <nav className="w-48 border-r border-border-primary py-2 overflow-y-auto shrink-0 bg-bg-primary/30">
      {categories.map((category) => {
        const Icon = category.icon;
        const isActive = activeTopic === category.id;
        return (
          <button
            key={category.id}
            onClick={() => navigateToHelp(category.id)}
            className={`flex items-start gap-2.5 w-full px-4 py-2 text-[0.8125rem] text-left transition-colors ${
              isActive
                ? "bg-bg-selected text-accent font-medium"
                : "text-text-secondary hover:bg-bg-hover hover:text-text-primary"
            }`}
          >
            <Icon size={15} className="shrink-0 mt-0.5" />
            <span>{category.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
