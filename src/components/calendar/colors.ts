/**
 * Calendar color helpers. Calendars carry a `color` field (usually "#rrggbb"
 * from the provider); events fall back to the app accent when missing.
 */

export function calendarColor(color: string | null | undefined): string {
  if (color && /^#[0-9a-fA-F]{6}$/.test(color)) return color;
  return "var(--color-accent)";
}

/** `color` with alpha for block backgrounds; falls back to accent-light. */
export function calendarColorAlpha(
  color: string | null | undefined,
  alpha: number,
): string {
  if (color && /^#[0-9a-fA-F]{6}$/.test(color)) {
    const r = parseInt(color.slice(1, 3), 16);
    const g = parseInt(color.slice(3, 5), 16);
    const b = parseInt(color.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return "var(--color-accent-light)";
}
