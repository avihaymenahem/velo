import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { Sidebar } from "./Sidebar";
import { useAccountStore } from "@/stores/accountStore";
import { useLabelStore } from "@/stores/labelStore";
import { getUnreadInboxCountForAccount } from "@/services/db/threads";
import type { Account } from "@/stores/accountStore";

vi.mock("@dnd-kit/core", () => ({
  useDroppable: () => ({
    setNodeRef: vi.fn(),
    isOver: false,
  }),
}));

vi.mock("@/services/db/settings", () => ({
  getSetting: vi.fn().mockResolvedValue(null),
  setSetting: vi.fn().mockResolvedValue(undefined),
  getSecureSetting: vi.fn().mockResolvedValue(null),
  setSecureSetting: vi.fn().mockResolvedValue(undefined),
  getAllSettings: vi.fn().mockResolvedValue({}),
}));

vi.mock("@/services/db/labels", () => ({
  getLabelsForAccount: vi.fn().mockResolvedValue([]),
  deleteLabel: vi.fn().mockResolvedValue(undefined),
  updateLabelSortOrder: vi.fn().mockResolvedValue(undefined),
  upsertLabel: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/services/gmail/tokenManager", () => ({
  getGmailClient: vi.fn(),
}));

vi.mock("@/services/db/smartFolders", () => ({
  getSmartFolders: vi.fn().mockResolvedValue([]),
  insertSmartFolder: vi.fn().mockResolvedValue(undefined),
  updateSmartFolder: vi.fn().mockResolvedValue(undefined),
  deleteSmartFolder: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/services/search/smartFolderQuery", () => ({
  getSmartFolderUnreadCount: vi.fn().mockResolvedValue(0),
}));

vi.mock("@/services/db/connection", () => ({
  getDb: vi.fn().mockResolvedValue({ select: vi.fn().mockResolvedValue([]), execute: vi.fn().mockResolvedValue([]) }),
}));

vi.mock("@/services/db/threadPriorities", () => ({
  getNeedsActionUnreadCount: vi.fn().mockResolvedValue(0),
}));

vi.mock("@/services/db/threads", () => ({
  getUnreadInboxCountForAccount: vi.fn().mockResolvedValue(0),
}));

vi.mock("@/router/navigate", () => ({
  navigateToLabel: vi.fn(),
}));

vi.mock("@/hooks/useRouteNavigation", () => ({
  useActiveLabel: () => "inbox",
  useActiveCategory: () => "All",
}));

function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: "a1",
    email: "user@example.com",
    displayName: null,
    avatarUrl: null,
    isActive: true,
    ...overrides,
  };
}

const testLabels = [
  { id: "folder-Work", accountId: "a1", name: "Work", type: "user", colorBg: null, colorFg: null, sortOrder: 0 },
  { id: "folder-Receipts", accountId: "a1", name: "Receipts", type: "user", colorBg: null, colorFg: null, sortOrder: 1 },
];

function setActiveAccount(account: Account) {
  useAccountStore.setState({ accounts: [account], activeAccountId: account.id });
}

describe("Sidebar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useLabelStore.setState({ labels: [...testLabels] });
    (getUnreadInboxCountForAccount as ReturnType<typeof vi.fn>).mockResolvedValue(0);
  });

  it("shows Folders title without add button for IMAP accounts", () => {
    setActiveAccount(makeAccount({ provider: "imap" }));

    render(<Sidebar collapsed={false} onAddAccount={() => {}} />);

    expect(screen.getByText("Folders")).toBeInTheDocument();
    expect(screen.queryByText("Labels")).not.toBeInTheDocument();
    // No "+" add-label button
    expect(screen.queryByTitle("Add label")).not.toBeInTheDocument();
  });

  it("shows Labels title with add button for Gmail accounts", () => {
    setActiveAccount(makeAccount({ provider: "gmail_api" }));

    render(<Sidebar collapsed={false} onAddAccount={() => {}} />);

    expect(screen.getByText("Labels")).toBeInTheDocument();
    expect(screen.queryByText("Folders")).not.toBeInTheDocument();
    expect(screen.getByTitle("Add label")).toBeInTheDocument();
  });

  it("hides label edit pencil for IMAP accounts", () => {
    setActiveAccount(makeAccount({ provider: "imap" }));

    render(<Sidebar collapsed={false} onAddAccount={() => {}} />);

    expect(screen.queryAllByTitle("Edit label")).toHaveLength(0);
  });

  it("shows label edit pencil on hover for Gmail accounts", () => {
    setActiveAccount(makeAccount({ provider: "gmail_api" }));

    render(<Sidebar collapsed={false} onAddAccount={() => {}} />);

    expect(screen.queryAllByTitle("Edit label").length).toBeGreaterThan(0);
  });

  it("shows inbox unread badge count", async () => {
    setActiveAccount(makeAccount({ provider: "imap" }));
    (getUnreadInboxCountForAccount as ReturnType<typeof vi.fn>).mockResolvedValue(7);

    render(<Sidebar collapsed={false} onAddAccount={() => {}} />);

    expect(await screen.findByText("7")).toBeInTheDocument();
  });

  it("does not show inbox badge when unread count is zero", () => {
    setActiveAccount(makeAccount({ provider: "gmail_api" }));

    render(<Sidebar collapsed={false} onAddAccount={() => {}} />);

    // Nav items still render (Inbox present), but no unread count badge
    expect(screen.getByText("Inbox")).toBeInTheDocument();
    // needs-action and tasks badges are mocked to 0 as well
    const badges = screen.queryAllByText(/^\d+$/);
    expect(badges).toHaveLength(0);
  });
});
