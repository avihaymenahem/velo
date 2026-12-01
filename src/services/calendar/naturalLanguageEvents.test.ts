import { vi, describe, it, expect, beforeEach } from "vitest";
import { parseNaturalLanguageEvent } from "./naturalLanguageEvents";
import { callLlm } from "@/services/ai/llmGateway";

vi.mock("@/services/ai/llmGateway", () => ({
  callLlm: vi.fn(),
}));

const mockedCallLlm = vi.mocked(callLlm);

beforeEach(() => {
  mockedCallLlm.mockReset();
});

describe("parseNaturalLanguageEvent", () => {
  it("returns null when the model reply is not JSON", async () => {
    mockedCallLlm.mockResolvedValue({ text: "Sorry, I cannot help with that.", level: "L2", redactionCount: 0 });

    const draft = await parseNaturalLanguageEvent("coffee friday", new Date("2026-11-30T09:00:00"));

    expect(draft).toBeNull();
  });

  it("parses a plain JSON reply with all fields", async () => {
    mockedCallLlm.mockResolvedValue({
      text: '{"summary":"1:1 with Wang","isAllDay":false,"start":"2026-12-04T15:00:00","end":"2026-12-04T16:00:00","location":"Meeting room 2","description":null,"attendees":["wang@example.com"],"recurrence":"weekly","reminderMinutes":10}',
      level: "L2",
      redactionCount: 0,
    });

    const draft = await parseNaturalLanguageEvent("friday 3pm 1:1 with wang", new Date("2026-11-30T09:00:00"));

    expect(draft).toEqual({
      summary: "1:1 with Wang",
      description: undefined,
      location: "Meeting room 2",
      isAllDay: false,
      startTime: "2026-12-04T15:00",
      endTime: "2026-12-04T16:00",
      attendees: [{ email: "wang@example.com" }],
      recurrence: "FREQ=WEEKLY",
      reminderMinutes: 10,
    });
  });

  it("extracts JSON from markdown fences", async () => {
    mockedCallLlm.mockResolvedValue({
      text: 'Here is your event:\n```json\n{"summary":"Dentist","start":"2026-12-01T09:00:00","end":"2026-12-01T09:30:00"}\n```',
      level: "L2",
      redactionCount: 0,
    });

    const draft = await parseNaturalLanguageEvent("dentist monday morning", new Date("2026-11-30T09:00:00"));

    expect(draft?.summary).toBe("Dentist");
    expect(draft?.startTime).toBe("2026-12-01T09:00");
    expect(draft?.endTime).toBe("2026-12-01T09:30");
  });

  it("defaults the end time to one hour after start", async () => {
    mockedCallLlm.mockResolvedValue({
      text: '{"summary":"Standup","start":"2026-12-01T10:00:00"}',
      level: "L2",
      redactionCount: 0,
    });

    const draft = await parseNaturalLanguageEvent("standup", new Date("2026-11-30T09:00:00"));

    expect(draft?.endTime).toBe("2026-12-01T11:00");
  });

  it("keeps an all-day event on the same day when no end is given", async () => {
    mockedCallLlm.mockResolvedValue({
      text: '{"summary":"Conference","isAllDay":true,"start":"2026-12-05"}',
      level: "L2",
      redactionCount: 0,
    });

    const draft = await parseNaturalLanguageEvent("conference saturday", new Date("2026-11-30T09:00:00"));

    expect(draft?.isAllDay).toBe(true);
    expect(draft?.startTime).toBe("2026-12-05");
    expect(draft?.endTime).toBe("2026-12-05");
  });

  it("returns null for an invalid start date", async () => {
    mockedCallLlm.mockResolvedValue({
      text: '{"summary":"Broken","start":"not-a-date"}',
      level: "L2",
      redactionCount: 0,
    });

    expect(await parseNaturalLanguageEvent("whenever", new Date())).toBeNull();
  });

  it("filters attendees without an @ and drops unknown recurrence", async () => {
    mockedCallLlm.mockResolvedValue({
      text: '{"summary":"Party","start":"2026-12-05T20:00:00","attendees":["alice@example.com","bob"],"recurrence":"fortnightly"}',
      level: "L2",
      redactionCount: 0,
    });

    const draft = await parseNaturalLanguageEvent("party", new Date("2026-11-30T09:00:00"));

    expect(draft?.attendees).toEqual([{ email: "alice@example.com" }]);
    expect(draft?.recurrence).toBeUndefined();
  });

  it("falls back to the input text as summary when the model omits it", async () => {
    mockedCallLlm.mockResolvedValue({
      text: '{"start":"2026-12-01T10:00:00"}',
      level: "L2",
      redactionCount: 0,
    });

    const draft = await parseNaturalLanguageEvent("quick sync with the team", new Date("2026-11-30T09:00:00"));

    expect(draft?.summary).toBe("quick sync with the team");
  });
});
