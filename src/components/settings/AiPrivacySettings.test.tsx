import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";

const mockSettings: Record<string, string | null> = {};
const mockGetSetting = vi.fn((key: string) => Promise.resolve(mockSettings[key] ?? null));
const mockSetSetting = vi.fn((_key: string, _value: string) => Promise.resolve());

vi.mock("@/services/db/settings", () => ({
  getSetting: (key: string) => mockGetSetting(key),
  setSetting: (key: string, value: string) => mockSetSetting(key, value),
  getSecureSetting: vi.fn(() => Promise.resolve(null)),
  setSecureSetting: vi.fn(() => Promise.resolve()),
  getAllSettings: vi.fn(() => Promise.resolve({})),
}));

const mockAuditEntries = [
  {
    id: "1",
    feature: "summary",
    data_level: "L1",
    redaction_count: 2,
    destination: "claude",
    is_local: 0,
    chars_sent: 1234,
    success: 1,
    error: null,
    created_at: 1764000000,
  },
  {
    id: "2",
    feature: "daily_digest",
    data_level: "L0",
    redaction_count: 0,
    destination: "ollama",
    is_local: 1,
    chars_sent: 50,
    success: 0,
    error: "network down",
    created_at: 1764000100,
  },
];
const mockGetRecentAuditEntries = vi.fn(() => Promise.resolve(mockAuditEntries));
const mockClearAuditLog = vi.fn(() => Promise.resolve());

vi.mock("@/services/db/aiAudit", () => ({
  getRecentAuditEntries: (limit: number) => mockGetRecentAuditEntries(limit),
  clearAuditLog: () => mockClearAuditLog(),
}));

import { AiPrivacySettings } from "./AiPrivacySettings";

describe("AiPrivacySettings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(mockSettings)) delete mockSettings[key];
  });

  it("renders the three privacy sections and an empty log", async () => {
    mockGetRecentAuditEntries.mockImplementationOnce(() => Promise.resolve([]));
    render(<AiPrivacySettings />);
    expect(screen.getByText("AI Data Privacy")).toBeTruthy();
    expect(screen.getByText("Local Redaction")).toBeTruthy();
    expect(screen.getByText("AI Request Log")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("No requests yet.")).toBeTruthy());
  });

  it("defaults the global level to per-feature defaults", async () => {
    render(<AiPrivacySettings />);
    const globalSelect = await screen.findByRole("combobox");
    expect(globalSelect).toHaveValue("");
    expect(screen.getByText("Per-feature defaults (recommended)")).toBeTruthy();
    expect(screen.getByText("L1 · Redacted body")).toBeTruthy();
  });

  it("loads stored settings on mount", async () => {
    mockGetRecentAuditEntries.mockImplementationOnce(() => Promise.resolve([]));
    mockSettings["ai_data_level"] = "L2";
    mockSettings["ai_feature_level_summary"] = "L0";
    mockSettings["ai_redact_otp"] = "false";
    render(<AiPrivacySettings />);
    const globalSelect = await screen.findByRole("combobox");
    await waitFor(() => expect(globalSelect).toHaveValue("L2"));
    fireEvent.click(screen.getByRole("button", { name: /Per-Feature Levels/ }));
    // The summary row's select, found by its label (not by list index).
    const summarySelect = screen
      .getByText("Thread summaries")
      .parentElement?.querySelector("select");
    expect(summarySelect).toBeTruthy();
    await waitFor(() => expect(summarySelect).toHaveValue("L0"));
    expect(screen.getByText(/1 customized/)).toBeTruthy();
    const otpLabel = screen.getByText("Redact verification codes");
    const otpToggle = otpLabel.parentElement?.parentElement?.querySelector("button");
    expect(otpToggle).toBeTruthy();
    expect((otpToggle as HTMLButtonElement).className).not.toContain("bg-accent");
  });

  it("expands the per-feature list with each feature and its effective default", async () => {
    mockGetRecentAuditEntries.mockImplementationOnce(() => Promise.resolve([]));
    render(<AiPrivacySettings />);
    fireEvent.click(await screen.findByRole("button", { name: /Per-Feature Levels/ }));
    expect(screen.getByText("Thread summaries")).toBeTruthy();
    expect(screen.getByText("Ask Inbox")).toBeTruthy();
    expect(screen.getByText("Auto-categorize inbox")).toBeTruthy();
    const selects = await screen.findAllByRole("combobox");
    expect(selects.length).toBe(14); // global + 13 features
    expect(screen.getAllByText("Default: L0 · Metadata only").length).toBe(3);
    expect(screen.getAllByText("Default: L1 · Redacted body").length).toBe(8);
    expect(screen.getAllByText("Default: L2 · Full body").length).toBe(2);
  });

  it("saves the global level and reflects it in feature defaults", async () => {
    render(<AiPrivacySettings />);
    const globalSelect = await screen.findByRole("combobox");
    fireEvent.change(globalSelect, { target: { value: "L2" } });
    await waitFor(() => expect(mockSetSetting).toHaveBeenCalledWith("ai_data_level", "L2"));
    fireEvent.click(screen.getByRole("button", { name: /Per-Feature Levels/ }));
    await screen.findAllByRole("combobox");
    await waitFor(() =>
      expect(screen.getAllByText("Default: L2 · Full body").length).toBe(13),
    );
  });

  it("saves a per-feature override and shows the customized count", async () => {
    mockGetRecentAuditEntries.mockImplementationOnce(() => Promise.resolve([]));
    render(<AiPrivacySettings />);
    fireEvent.click(await screen.findByRole("button", { name: /Per-Feature Levels/ }));
    // The summary row's select, found by its label (not by list index).
    const summarySelect = screen
      .getByText("Thread summaries")
      .parentElement?.querySelector("select");
    expect(summarySelect).toBeTruthy();
    fireEvent.change(summarySelect!, { target: { value: "L0" } });
    await waitFor(() =>
      expect(mockSetSetting).toHaveBeenCalledWith("ai_feature_level_summary", "L0"),
    );
    expect(screen.getByText(/1 customized/)).toBeTruthy();
  });

  it("toggles a redaction detector off", async () => {
    render(<AiPrivacySettings />);
    await screen.findByText("Redact verification codes");
    const otpLabel = screen.getByText("Redact verification codes");
    const otpToggle = otpLabel.parentElement?.parentElement?.querySelector("button");
    fireEvent.click(otpToggle as HTMLButtonElement);
    await waitFor(() => expect(mockSetSetting).toHaveBeenCalledWith("ai_redact_otp", "false"));
  });

  it("saves custom sensitive terms", async () => {
    render(<AiPrivacySettings />);
    const input = await screen.findByPlaceholderText("e.g. project-codename, client-name");
    fireEvent.change(input, { target: { value: "alpha, beta" } });
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() =>
      expect(mockSetSetting).toHaveBeenCalledWith("ai_redact_custom_terms", "alpha, beta"),
    );
  });

  it("renders audit entries with level, redaction count and destination", async () => {
    render(<AiPrivacySettings />);
    await waitFor(() => expect(screen.getByText("Redacted 2 items")).toBeTruthy());
    expect(screen.getByText("claude")).toBeTruthy();
    expect(screen.getByText("Local")).toBeTruthy();
    expect(screen.getByText("Thread summaries")).toBeTruthy();
    expect(screen.getByText("Daily digest")).toBeTruthy();
    expect(screen.getByText(/1234 chars/)).toBeTruthy();
    expect(screen.getByText("network down")).toBeTruthy();
  });

  it("clears the audit log", async () => {
    render(<AiPrivacySettings />);
    await waitFor(() => expect(screen.getByText("claude")).toBeTruthy());
    fireEvent.click(screen.getByText("Clear Log"));
    await waitFor(() => expect(mockClearAuditLog).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText("No requests yet.")).toBeTruthy());
  });
});
