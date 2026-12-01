import { render, screen, fireEvent } from "@testing-library/react";
import { vi } from "vitest";
import { CalendarList } from "./CalendarList";
import type { DbCalendar } from "@/services/db/calendars";

function makeCalendar(overrides: Partial<DbCalendar> = {}): DbCalendar {
  return {
    id: "cal-1",
    account_id: "acc-1",
    provider: "google",
    remote_id: "remote-1",
    display_name: "Work",
    color: "#4285f4",
    is_primary: 0,
    is_visible: 1,
    sync_token: null,
    ctag: null,
    created_at: 1700000000,
    updated_at: 1700000000,
    ...overrides,
  };
}

const accountEmails = new Map([
  ["acc-1", "one@example.com"],
  ["acc-2", "two@example.com"],
]);

function renderList(
  calendars: DbCalendar[],
  props: Partial<React.ComponentProps<typeof CalendarList>> = {},
) {
  return render(
    <CalendarList
      calendars={calendars}
      accountEmails={accountEmails}
      defaultCalendarId=""
      onSetDefault={vi.fn()}
      onVisibilityChange={vi.fn()}
      {...props}
    />,
  );
}

describe("CalendarList", () => {
  it("renders every calendar name", () => {
    const calendars = [
      makeCalendar({ id: "cal-1", display_name: "Work" }),
      makeCalendar({ id: "cal-2", display_name: "Personal" }),
      makeCalendar({ id: "cal-3", display_name: "Holidays" }),
    ];

    renderList(calendars);

    expect(screen.getAllByText("Work").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Personal").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Holidays").length).toBeGreaterThan(0);
  });

  it("groups calendars under their account address", () => {
    const calendars = [
      makeCalendar({ id: "cal-1", display_name: "Work", account_id: "acc-1" }),
      makeCalendar({ id: "cal-2", display_name: "Shared", account_id: "acc-2" }),
    ];

    renderList(calendars);

    expect(screen.getByText("one@example.com")).toBeInTheDocument();
    expect(screen.getByText("two@example.com")).toBeInTheDocument();
    expect(screen.getByText("2 total")).toBeInTheDocument();
  });

  it('shows "Primary" for the primary calendar', () => {
    const calendars = [
      makeCalendar({ id: "cal-1", display_name: "Main", is_primary: 1 }),
      makeCalendar({ id: "cal-2", display_name: "Secondary", is_primary: 0 }),
    ];

    renderList(calendars);

    expect(screen.getAllByText("Primary")).toHaveLength(1);
  });

  it("marks the default write target", () => {
    const calendars = [
      makeCalendar({ id: "cal-1", display_name: "Work" }),
      makeCalendar({ id: "cal-2", display_name: "Personal" }),
    ];

    renderList(calendars, { defaultCalendarId: "cal-2" });

    expect(screen.getByText("Write target")).toBeInTheDocument();
    expect(screen.getByRole("combobox")).toHaveValue("cal-2");
  });

  it("toggles visibility through the colour swatch", () => {
    const onVisibilityChange = vi.fn();
    const calendars = [
      makeCalendar({ id: "cal-1", display_name: "Work", is_visible: 1 }),
      makeCalendar({ id: "cal-2", display_name: "Personal", is_visible: 0 }),
    ];

    renderList(calendars, { onVisibilityChange });

    fireEvent.click(screen.getByTitle("Hide"));
    expect(onVisibilityChange).toHaveBeenCalledWith("cal-1", false);

    fireEvent.click(screen.getByTitle("Show"));
    expect(onVisibilityChange).toHaveBeenCalledWith("cal-2", true);
  });

  it("applies the calendar colour to the swatch", () => {
    const calendars = [
      makeCalendar({ id: "cal-1", display_name: "Work", color: "#e63946", is_visible: 1 }),
    ];

    renderList(calendars);

    const swatch = screen.getByTitle("Hide");
    expect(swatch.style.backgroundColor).toBe("rgb(230, 57, 70)");
  });

  it('falls back to "Calendar" when display_name is null', () => {
    renderList([makeCalendar({ id: "cal-1", display_name: null })]);

    expect(screen.getAllByText("Calendar").length).toBeGreaterThan(0);
  });

  it("sets the default write target from the picker", () => {
    const onSetDefault = vi.fn();
    const calendars = [
      makeCalendar({ id: "cal-1", display_name: "Work" }),
      makeCalendar({ id: "cal-2", display_name: "Personal" }),
    ];

    renderList(calendars, { onSetDefault });

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "cal-1" } });
    expect(onSetDefault).toHaveBeenCalledWith("cal-1");
  });

  it("offers a delete action for non-primary calendars", () => {
    const onDeleteCalendar = vi.fn();
    const calendars = [
      makeCalendar({ id: "cal-1", display_name: "Work", is_primary: 0 }),
      makeCalendar({ id: "cal-2", display_name: "Main", is_primary: 1 }),
    ];

    renderList(calendars, { onDeleteCalendar });

    const buttons = screen.getAllByTitle("Delete calendar");
    expect(buttons).toHaveLength(1);

    fireEvent.click(buttons[0]!);
    expect(onDeleteCalendar).toHaveBeenCalledWith(expect.objectContaining({ id: "cal-1" }));
  });

  it("hides the delete action when no handler is provided", () => {
    renderList([makeCalendar({ id: "cal-1", display_name: "Work", is_primary: 0 })]);

    expect(screen.queryByTitle("Delete calendar")).toBeNull();
  });
});