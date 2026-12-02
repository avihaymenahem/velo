import { beforeEach, describe, it, expect, vi } from "vitest";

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

const mockDecideNotification = vi.fn();
vi.mock("../ai/aiService", () => ({
  decideNotification: (...args: unknown[]) => mockDecideNotification(...args),
}));

import { shouldNotifyForMessage, shouldNotifyForNewMessage } from "./notificationManager";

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

describe("shouldNotifyForNewMessage", () => {
  const categories = new Set(["Primary"]);
  const base = {
    accountId: "acc-1",
    threadId: "thread-1",
    fromAddress: "sender@example.com",
    subject: "Hello",
    snippet: "Body",
    threadCategory: "Primary",
    threadPriority: null,
    smartEnabled: true,
    allowedCategories: categories,
    vipSenders: new Set<string>(),
    useJet: false,
  };

  beforeEach(() => {
    mockDecideNotification.mockReset();
  });

  it("always notifies VIP senders, even for a disallowed category", async () => {
    const result = await shouldNotifyForNewMessage({
      ...base,
      vipSenders: new Set(["vip@example.com"]),
      fromAddress: "VIP@example.com",
      threadCategory: "Promotions",
      threadPriority: "low",
    });

    expect(result).toBe(true);
    expect(mockDecideNotification).not.toHaveBeenCalled();
  });

  it("notifies everything when smart notifications are off", async () => {
    expect(
      await shouldNotifyForNewMessage({
        ...base,
        smartEnabled: false,
        threadCategory: "Promotions",
      }),
    ).toBe(true);
  });

  it("applies the category gate without Jet", async () => {
    expect(
      await shouldNotifyForNewMessage({ ...base, threadCategory: "Promotions" }),
    ).toBe(false);
  });

  it("notifies when Jet says notify inside an allowed category", async () => {
    mockDecideNotification.mockResolvedValue({
      category: "Primary",
      notify: "notify",
      confidence: 0.9,
    });

    expect(await shouldNotifyForNewMessage({ ...base, useJet: true })).toBe(true);
    expect(mockDecideNotification).toHaveBeenCalledTimes(1);
  });

  it("stays silent when Jet says silent inside an allowed category", async () => {
    mockDecideNotification.mockResolvedValue({
      category: "Primary",
      notify: "silent",
      confidence: 0.9,
    });

    expect(await shouldNotifyForNewMessage({ ...base, useJet: true })).toBe(false);
  });

  it("uses Jet's predicted category to gate a thread with no stored category", async () => {
    mockDecideNotification.mockResolvedValue({
      category: "Promotions",
      notify: "notify",
      confidence: 0.9,
    });

    expect(
      await shouldNotifyForNewMessage({ ...base, threadCategory: null, useJet: true }),
    ).toBe(false);
  });

  it("falls back to the pure rules when Jet is unavailable", async () => {
    mockDecideNotification.mockResolvedValue(null);

    expect(await shouldNotifyForNewMessage({ ...base, useJet: true })).toBe(true);
    expect(
      await shouldNotifyForNewMessage({ ...base, useJet: true, threadPriority: "fyi" }),
    ).toBe(false);
  });

  it("falls back to the pure rules when the Jet call throws", async () => {
    mockDecideNotification.mockRejectedValue(new Error("server down"));

    expect(await shouldNotifyForNewMessage({ ...base, useJet: true })).toBe(true);
  });
});
