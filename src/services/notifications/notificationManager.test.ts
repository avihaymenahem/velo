import { describe, it, expect, vi } from "vitest";

vi.mock("@tauri-apps/plugin-notification", () => ({
  isPermissionGranted: vi.fn(() => false),
  requestPermission: vi.fn(() => Promise.resolve("denied")),
  sendNotification: vi.fn(),
  registerActionTypes: vi.fn(() => Promise.resolve()),
  onAction: vi.fn(),
}));

vi.mock("@tauri-apps/api/webviewWindow", () => ({
  WebviewWindow: {
    getByLabel: vi.fn(() => Promise.resolve(null)),
  },
}));

vi.mock("../db/settings", () => ({
  getSetting: vi.fn(() => Promise.resolve(null)),
  setSetting: vi.fn(() => Promise.resolve()),
}));

vi.mock("../../stores/composerStore", () => ({
  useComposerStore: { getState: vi.fn(() => ({})) },
}));

vi.mock("../../router/navigate", () => ({
  navigateToLabel: vi.fn(),
}));

import { shouldNotifyForMessage } from "./notificationManager";

describe("shouldNotifyForMessage", () => {
  const categories = new Set(["Primary"]);

  it("always notifies for urgent and action priorities", () => {
    expect(shouldNotifyForMessage(false, categories, new Set(), "Promotions", null, "urgent")).toBe(true);
    expect(shouldNotifyForMessage(false, categories, new Set(), "Promotions", null, "action")).toBe(true);
  });

  it("suppresses fyi and low priorities even with smart notifications off", () => {
    expect(shouldNotifyForMessage(false, categories, new Set(), "Primary", null, "fyi")).toBe(false);
    expect(shouldNotifyForMessage(false, categories, new Set(), "Primary", null, "low")).toBe(false);
  });

  it("falls back to smart-notification logic when no priority is set", () => {
    // Smart off → notify everything
    expect(shouldNotifyForMessage(false, categories, new Set(), "Primary", null, null)).toBe(true);
    // Smart on, allowed category → notify
    expect(shouldNotifyForMessage(true, categories, new Set(), "Primary", null, null)).toBe(true);
    // Smart on, disallowed category → skip
    expect(shouldNotifyForMessage(true, categories, new Set(), "Promotions", null, null)).toBe(false);
    // VIP sender always notifies
    expect(
      shouldNotifyForMessage(true, categories, new Set(["vip@example.com"]), "Promotions", "VIP@example.com", null),
    ).toBe(true);
  });

  it("treats a missing category as Primary", () => {
    expect(shouldNotifyForMessage(true, categories, new Set(), null, null, null)).toBe(true);
  });
});
