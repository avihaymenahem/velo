import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock the router module before importing navigate functions
const mockNavigate = vi.fn();
const mockState = {
  location: { pathname: "/mail/inbox", search: {} },
  matches: [] as Array<{ routeId: string; params: Record<string, string> }>,
};

vi.mock("./index", () => ({
  router: {
    navigate: (...args: unknown[]) => mockNavigate(...args),
    get state() {
      return mockState;
    },
  },
}));

import {
  navigateToLabel,
  navigateToThread,
  navigateToSettings,
  navigateBack,
  getActiveLabel,
  getSelectedThreadId,
} from "./navigate";

describe("navigate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.location = { pathname: "/mail/inbox", search: {} };
    mockState.matches = [];
  });

  describe("navigateToLabel", () => {
    it("should navigate to system labels via /mail/$label", () => {
      navigateToLabel("inbox");
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/mail/$label",
        params: { label: "inbox" },
        search: {},
      });
    });

    it("should navigate to starred", () => {
      navigateToLabel("starred");
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/mail/$label",
        params: { label: "starred" },
        search: {},
      });
    });

    it("should navigate to settings", () => {
      navigateToLabel("settings");
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/settings/$tab",
        params: { tab: "general" },
      });
    });

    it("should navigate to calendar", () => {
      navigateToLabel("calendar");
      expect(mockNavigate).toHaveBeenCalledWith({ to: "/calendar" });
    });

    it("should navigate to smart folders", () => {
      navigateToLabel("smart-folder:folder-1");
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/smart-folder/$folderId",
        params: { folderId: "folder-1" },
      });
    });

    it("should navigate to smart folder with thread", () => {
      navigateToLabel("smart-folder:folder-1", { threadId: "t-1" });
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/smart-folder/$folderId/thread/$threadId",
        params: { folderId: "folder-1", threadId: "t-1" },
      });
    });

    it("should navigate to custom labels via /label/$labelId", () => {
      navigateToLabel("Label_123");
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/label/$labelId",
        params: { labelId: "Label_123" },
      });
    });

    it("should navigate to custom label with thread", () => {
      navigateToLabel("Label_123", { threadId: "t-1" });
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/label/$labelId/thread/$threadId",
        params: { labelId: "Label_123", threadId: "t-1" },
      });
    });

    it("should pass category as search param for system labels", () => {
      navigateToLabel("inbox", { category: "Updates" });
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/mail/$label",
        params: { label: "inbox" },
        search: { category: "Updates" },
      });
    });

    it("should navigate to system label with thread and category", () => {
      navigateToLabel("inbox", { category: "Social", threadId: "t-1" });
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/mail/$label/thread/$threadId",
        params: { label: "inbox", threadId: "t-1" },
        search: { category: "Social" },
      });
    });
  });

  describe("navigateToThread", () => {
    it("should append thread to /mail/$label route", () => {
      mockState.location.pathname = "/mail/inbox";
      mockState.matches = [{ routeId: "/mail/$label", params: { label: "inbox" } }];
      navigateToThread("thread-abc");
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/mail/$label/thread/$threadId",
        params: { label: "inbox", threadId: "thread-abc" },
        search: {},
      });
    });

    it("should append thread to /label/$labelId route", () => {
      mockState.location.pathname = "/label/Label_5";
      mockState.matches = [{ routeId: "/label/$labelId", params: { labelId: "Label_5" } }];
      navigateToThread("thread-abc");
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/label/$labelId/thread/$threadId",
        params: { labelId: "Label_5", threadId: "thread-abc" },
        search: {},
      });
    });

    it("should append thread to /smart-folder/$folderId route", () => {
      mockState.location.pathname = "/smart-folder/sf-1";
      mockState.matches = [{ routeId: "/smart-folder/$folderId", params: { folderId: "sf-1" } }];
      navigateToThread("thread-abc");
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/smart-folder/$folderId/thread/$threadId",
        params: { folderId: "sf-1", threadId: "thread-abc" },
        search: {},
      });
    });

    it("should fallback to inbox when on unknown route", () => {
      mockState.location.pathname = "/settings/general";
      mockState.matches = [{ routeId: "/settings/$tab", params: { tab: "general" } }];
      navigateToThread("thread-abc");
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/mail/$label/thread/$threadId",
        params: { label: "inbox", threadId: "thread-abc" },
      });
    });

    it("should preserve search params when navigating to thread", () => {
      mockState.location.pathname = "/mail/inbox";
      mockState.location.search = { category: "Updates" };
      mockState.matches = [{ routeId: "/mail/$label", params: { label: "inbox" } }];
      navigateToThread("thread-abc");
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/mail/$label/thread/$threadId",
        params: { label: "inbox", threadId: "thread-abc" },
        search: { category: "Updates" },
      });
    });

    it("should use the decoded labelId for label ids containing slashes (IMAP folders)", () => {
      // Regression: IMAP folder labels have ids like "folder-INBOX/SSL证书".
      // The pathname keeps the id URL-encoded (%2F), so the id must come from
      // the decoded route match params — not from the raw pathname.
      mockState.location.pathname = "/label/folder-INBOX%2FSSL证书";
      mockState.matches = [
        { routeId: "/label/$labelId", params: { labelId: "folder-INBOX/SSL证书" } },
      ];
      navigateToThread("thread-abc");
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/label/$labelId/thread/$threadId",
        params: { labelId: "folder-INBOX/SSL证书", threadId: "thread-abc" },
        search: {},
      });
    });

    it("should keep the decoded labelId when switching threads from a thread route", () => {
      mockState.location.pathname = "/label/folder-INBOX%2FSSL证书/thread/t-1";
      mockState.matches = [
        { routeId: "/label/$labelId", params: { labelId: "folder-INBOX/SSL证书" } },
        { routeId: "/label/$labelId/thread/$threadId", params: { labelId: "folder-INBOX/SSL证书", threadId: "t-1" } },
      ];
      navigateToThread("thread-abc");
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/label/$labelId/thread/$threadId",
        params: { labelId: "folder-INBOX/SSL证书", threadId: "thread-abc" },
        search: {},
      });
    });

    it("should fallback to inbox when matches are empty on a label route", () => {
      mockState.location.pathname = "/label/Label_5";
      mockState.matches = [];
      navigateToThread("thread-abc");
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/mail/$label/thread/$threadId",
        params: { label: "inbox", threadId: "thread-abc" },
      });
    });
  });

  describe("navigateToSettings", () => {
    it("should navigate to settings with default tab", () => {
      navigateToSettings();
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/settings/$tab",
        params: { tab: "general" },
      });
    });

    it("should navigate to settings with specific tab", () => {
      navigateToSettings("ai");
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/settings/$tab",
        params: { tab: "ai" },
      });
    });
  });

  describe("navigateBack", () => {
    it("should go to parent /mail/$label from /mail/$label/thread/$threadId", () => {
      mockState.location.pathname = "/mail/inbox/thread/t-1";
      mockState.location.search = {};
      mockState.matches = [
        { routeId: "/mail/$label/thread/$threadId", params: { label: "inbox", threadId: "t-1" } },
      ];
      navigateBack();
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/mail/$label",
        params: { label: "inbox" },
        search: {},
      });
    });

    it("should go to parent /label/$labelId from thread route", () => {
      mockState.location.pathname = "/label/Label_5/thread/t-1";
      mockState.location.search = {};
      mockState.matches = [
        { routeId: "/label/$labelId/thread/$threadId", params: { labelId: "Label_5", threadId: "t-1" } },
      ];
      navigateBack();
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/label/$labelId",
        params: { labelId: "Label_5" },
        search: {},
      });
    });

    it("should go to parent /smart-folder/$folderId from thread route", () => {
      mockState.location.pathname = "/smart-folder/sf-1/thread/t-1";
      mockState.location.search = {};
      mockState.matches = [
        { routeId: "/smart-folder/$folderId/thread/$threadId", params: { folderId: "sf-1", threadId: "t-1" } },
      ];
      navigateBack();
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/smart-folder/$folderId",
        params: { folderId: "sf-1" },
        search: {},
      });
    });

    it("should go to inbox when not on a thread route", () => {
      mockState.location.pathname = "/calendar";
      mockState.matches = [{ routeId: "/calendar", params: {} }];
      navigateBack();
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/mail/$label",
        params: { label: "inbox" },
      });
    });

    it("should preserve search params when navigating back", () => {
      mockState.location.pathname = "/mail/inbox/thread/t-1";
      mockState.location.search = { category: "Social" };
      mockState.matches = [
        { routeId: "/mail/$label/thread/$threadId", params: { label: "inbox", threadId: "t-1" } },
      ];
      navigateBack();
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/mail/$label",
        params: { label: "inbox" },
        search: { category: "Social" },
      });
    });

    it("should use the decoded labelId when going back from a slash-containing label thread route", () => {
      // Regression: IMAP folder labels have ids like "folder-INBOX/SSL证书",
      // URL-encoded as %2F in the pathname. Going back to the list must pass
      // the decoded id, otherwise the list shows 0 conversations.
      mockState.location.pathname = "/label/folder-INBOX%2FSSL证书/thread/t-1";
      mockState.location.search = {};
      mockState.matches = [
        { routeId: "/label/$labelId/thread/$threadId", params: { labelId: "folder-INBOX/SSL证书", threadId: "t-1" } },
      ];
      navigateBack();
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/label/$labelId",
        params: { labelId: "folder-INBOX/SSL证书" },
        search: {},
      });
    });
  });

  describe("getActiveLabel", () => {
    it("should return label from mail route", () => {
      mockState.matches = [
        { routeId: "/mail/$label", params: { label: "starred" } },
      ];
      expect(getActiveLabel()).toBe("starred");
    });

    it("should return label from mail thread route", () => {
      mockState.matches = [
        { routeId: "/mail/$label/thread/$threadId", params: { label: "sent", threadId: "t-1" } },
      ];
      expect(getActiveLabel()).toBe("sent");
    });

    it("should return labelId from custom label route", () => {
      mockState.matches = [
        { routeId: "/label/$labelId", params: { labelId: "Label_42" } },
      ];
      expect(getActiveLabel()).toBe("Label_42");
    });

    it("should return smart-folder: prefix from smart folder route", () => {
      mockState.matches = [
        { routeId: "/smart-folder/$folderId", params: { folderId: "sf-1" } },
      ];
      expect(getActiveLabel()).toBe("smart-folder:sf-1");
    });

    it("should return 'settings' from settings route", () => {
      mockState.matches = [
        { routeId: "/settings/$tab", params: { tab: "general" } },
      ];
      expect(getActiveLabel()).toBe("settings");
    });

    it("should return 'calendar' from calendar route", () => {
      mockState.matches = [{ routeId: "/calendar", params: {} }];
      expect(getActiveLabel()).toBe("calendar");
    });

    it("should return 'inbox' as fallback", () => {
      mockState.matches = [];
      expect(getActiveLabel()).toBe("inbox");
    });
  });

  describe("getSelectedThreadId", () => {
    it("should return threadId from route params", () => {
      mockState.matches = [
        { routeId: "/mail/$label/thread/$threadId", params: { label: "inbox", threadId: "t-42" } },
      ];
      expect(getSelectedThreadId()).toBe("t-42");
    });

    it("should return null when no thread in route", () => {
      mockState.matches = [
        { routeId: "/mail/$label", params: { label: "inbox" } },
      ];
      expect(getSelectedThreadId()).toBeNull();
    });

    it("should return null when no matches", () => {
      mockState.matches = [];
      expect(getSelectedThreadId()).toBeNull();
    });
  });
});
