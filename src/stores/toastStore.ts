import { create } from "zustand";

export type ToastTone = "default" | "success" | "error";

export interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastState {
  toasts: ToastItem[];
  showToast: (toast: Omit<ToastItem, "id" | "tone"> & { tone?: ToastTone }) => string;
  dismissToast: (id: string) => void;
}

const DISMISS_MS: Record<ToastTone, number> = {
  default: 4000,
  success: 4000,
  error: 6000,
};

function randomId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],

  showToast: ({ tone = "default", ...rest }) => {
    const id = randomId();
    set((state) => ({
      // Keep the stack short — newest wins.
      toasts: [...state.toasts.slice(-2), { id, tone, ...rest }],
    }));
    const delay = DISMISS_MS[tone] ?? DISMISS_MS.default;
    setTimeout(() => {
      set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
    }, delay);
    return id;
  },

  dismissToast: (id) =>
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));

/** Module-level helper so non-React code (services) can raise toasts. */
export function showToast(
  message: string,
  opts: { tone?: ToastTone; actionLabel?: string; onAction?: () => void } = {},
): string {
  return useToastStore.getState().showToast({ message, ...opts });
}
