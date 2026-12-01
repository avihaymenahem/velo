import { vi, describe, it, expect, beforeEach } from "vitest";
import { isIcsAttachment, loadIcsDraft } from "./icsImport";
import { generateVEvent } from "./icalHelper";
import { getEmailProvider } from "@/services/email/providerFactory";
import type { DbAttachment } from "@/services/db/attachments";

vi.mock("@/services/email/providerFactory", () => ({
  getEmailProvider: vi.fn(),
}));

const mockedGetEmailProvider = vi.mocked(getEmailProvider);

function icsAttachment(text: string): DbAttachment {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  mockedGetEmailProvider.mockResolvedValue({
    fetchAttachment: vi.fn().mockResolvedValue({ data: btoa(binary) }),
  } as never);

  return {
    id: "att-1",
    message_id: "msg-1",
    account_id: "acct-1",
    filename: "invite.ics",
    mime_type: "text/calendar",
    size: bytes.length,
    gmail_attachment_id: "gmail-1",
    content_id: null,
    is_inline: 0,
  } as DbAttachment;
}

beforeEach(() => {
  mockedGetEmailProvider.mockReset();
  vi.spyOn(crypto, "randomUUID").mockReturnValue("test-uuid" as ReturnType<typeof crypto.randomUUID>);
});

describe("isIcsAttachment", () => {
  it("matches .ics filenames and calendar mime types", () => {
    expect(isIcsAttachment({ filename: "invite.ics", mime_type: null })).toBe(true);
    expect(isIcsAttachment({ filename: "INVITE.ICS", mime_type: null })).toBe(true);
    expect(isIcsAttachment({ filename: null, mime_type: "text/calendar" })).toBe(true);
    expect(isIcsAttachment({ filename: null, mime_type: "application/ics" })).toBe(true);
  });

  it("rejects ordinary attachments", () => {
    expect(isIcsAttachment({ filename: "report.pdf", mime_type: "application/pdf" })).toBe(false);
    expect(isIcsAttachment({ filename: null, mime_type: null })).toBe(false);
  });
});

describe("loadIcsDraft", () => {
  it("turns the first VEVENT into a prefilled draft", async () => {
    const ics = generateVEvent(
      {
        summary: "Quarterly review",
        description: "Bring slides",
        location: "Room 402",
        startTime: "2026-12-10T09:00:00Z",
        endTime: "2026-12-10T10:30:00Z",
        attendees: [{ email: "wang@example.com" }],
        recurrence: "FREQ=MONTHLY",
        reminderMinutes: 20,
      },
      "ics-uid-1",
    );

    const draft = await loadIcsDraft("acct-1", "msg-1", icsAttachment(ics));

    expect(mockedGetEmailProvider).toHaveBeenCalledWith("acct-1");
    expect(draft).not.toBeNull();
    expect(draft!.summary).toBe("Quarterly review");
    expect(draft!.description).toBe("Bring slides");
    expect(draft!.location).toBe("Room 402");
    expect(draft!.attendees).toEqual([{ email: "wang@example.com" }]);
    expect(draft!.recurrence).toBe("FREQ=MONTHLY");
    expect(draft!.reminderMinutes).toBe(20);
    // Start/end map to local datetime strings for the form
    expect(draft!.startTime).toMatch(/^2026-12-10T\d{2}:\d{2}$/);
    expect(draft!.endTime).toMatch(/^2026-12-10T\d{2}:\d{2}$/);
  });

  it("maps all-day VEVENTs to date-only strings", async () => {
    const ics = generateVEvent(
      {
        summary: "Offsite",
        startTime: "2026-12-25T00:00:00",
        endTime: "2026-12-26T00:00:00",
        isAllDay: true,
      },
      "ics-uid-2",
    );

    const draft = await loadIcsDraft("acct-1", "msg-1", icsAttachment(ics));

    expect(draft!.isAllDay).toBe(true);
    expect(draft!.startTime).toBe("2026-12-25");
    // DTEND is exclusive in iCal; the draft end field is the inclusive last day.
    expect(draft!.endTime).toBe("2026-12-25");
  });

  it("returns null when the file has no VEVENT", async () => {
    const draft = await loadIcsDraft("acct-1", "msg-1", icsAttachment("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n"));

    expect(draft).toBeNull();
  });
});
