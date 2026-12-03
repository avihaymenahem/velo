import { useEffect, useLayoutEffect, useRef, useState } from "react";

interface AnchoredPopoverProps {
  x: number;
  y: number;
  width?: number;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Small floating panel anchored to screen coordinates. Clamps itself to
 * stay inside the window, closes on outside click and Escape.
 */
export function AnchoredPopover({
  x,
  y,
  width = 320,
  onClose,
  children,
}: AnchoredPopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const rect = ref.current?.getBoundingClientRect();
    const h = rect?.height ?? 200;
    const left = Math.max(8, Math.min(x, window.innerWidth - width - 8));
    const top = Math.max(8, Math.min(y, window.innerHeight - h - 8));
    setPos({ left, top });
    // Only reposition on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <>
      <div
        className="fixed inset-0 z-40"
        onMouseDown={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div
        ref={ref}
        style={{ left: pos.left, top: pos.top, width }}
        className="fixed z-50 bg-bg-primary border border-border-primary rounded-lg shadow-xl"
      >
        {children}
      </div>
    </>
  );
}
