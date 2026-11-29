import { useState } from "react";
import { ShieldCheck, ShieldAlert, ShieldX, ShieldQuestion } from "lucide-react";
import type { AuthResult } from "@/services/gmail/authParser";
import { useT } from "@/i18n";

interface AuthBadgeProps {
  authResults: string | null;
}

export function AuthBadge({ authResults }: AuthBadgeProps) {
  const t = useT();
  const [showTooltip, setShowTooltip] = useState(false);

  if (!authResults) return null;

  let parsed: AuthResult;
  try {
    parsed = JSON.parse(authResults) as AuthResult;
  } catch {
    return null;
  }

  const { aggregate, spf, dkim, dmarc } = parsed;

  const tooltipLines = [
    `SPF: ${spf.result}${spf.detail ? ` (${spf.detail})` : ""}`,
    `DKIM: ${dkim.result}${dkim.detail ? ` (${dkim.detail})` : ""}`,
    `DMARC: ${dmarc.result}${dmarc.detail ? ` (${dmarc.detail})` : ""}`,
  ].join("\n");

  const iconProps = { size: 14, className: "shrink-0" };

  let icon: React.ReactNode;
  let colorClass: string;
  let label: string;

  switch (aggregate) {
    case "pass":
      icon = <ShieldCheck {...iconProps} />;
      colorClass = "text-success";
      label = t("Authentication passed");
      break;
    case "warning":
      icon = <ShieldAlert {...iconProps} />;
      colorClass = "text-warning";
      label = t("Authentication warning");
      break;
    case "fail":
      icon = <ShieldX {...iconProps} />;
      colorClass = "text-danger";
      label = t("Authentication failed");
      break;
    default:
      icon = <ShieldQuestion {...iconProps} />;
      colorClass = "text-text-tertiary";
      label = t("Authentication unknown");
      break;
  }

  return (
    <span
      className={`relative inline-flex items-center ${colorClass}`}
      onMouseEnter={() => setShowTooltip(true)}
      onMouseLeave={() => setShowTooltip(false)}
      aria-label={label}
      role="img"
    >
      {icon}
      {showTooltip && (
        <span className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1 px-2 py-1.5 text-xs rounded-md bg-bg-tertiary text-text-primary border border-border-secondary shadow-md whitespace-pre z-50 pointer-events-none">
          {tooltipLines}
        </span>
      )}
    </span>
  );
}
