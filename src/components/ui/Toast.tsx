import { useRef } from "react";
import { CSSTransition } from "react-transition-group";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { useToastStore, type ToastItem } from "@/stores/toastStore";
import { useT } from "@/i18n";

function ToastEntry({ toast }: { toast: ToastItem }) {
  const t = useT();
  const { dismissToast } = useToastStore();
  const toastRef = useRef<HTMLDivElement>(null);
  const hasAction = Boolean(toast.actionLabel);

  const handleAction = () => {
    dismissToast(toast.id);
    toast.onAction?.();
  };

  return (
    <CSSTransition nodeRef={toastRef} in={true} timeout={200} classNames="toast" unmountOnExit appear>
      <div
        ref={toastRef}
        className="bg-text-primary text-bg-primary rounded-lg shadow-lg overflow-hidden min-w-56 max-w-md pointer-events-auto"
      >
        <div className="px-4 py-2.5 flex items-center gap-2.5">
          {toast.tone === "success" && <CheckCircle2 size={15} className="shrink-0 text-emerald-400" />}
          {toast.tone === "error" && <AlertCircle size={15} className="shrink-0 text-red-400" />}
          <span className="text-sm flex-1">{t(toast.message)}</span>
          {hasAction && (
            <button
              onClick={handleAction}
              className="text-sm font-medium text-accent hover:text-accent-hover underline shrink-0"
            >
              {t(toast.actionLabel!)}
            </button>
          )}
        </div>
      </div>
    </CSSTransition>
  );
}

export function Toast() {
  const toasts = useToastStore((s) => s.toasts);

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center gap-2 pointer-events-none">
      {toasts.map((toast) => (
        <ToastEntry key={toast.id} toast={toast} />
      ))}
    </div>
  );
}
