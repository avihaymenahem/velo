import { describe, it, expect, vi, beforeEach } from "vitest";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

// Use dynamic import so the mock is in place
const { withTransaction, getDb } = await import("./connection");

describe("withTransaction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "db_transaction_begin") return 1;
      return undefined;
    });
  });

  it("opens a transaction, runs the callback, then commits", async () => {
    const order: string[] = [];
    invokeMock.mockImplementation(async (cmd: string) => {
      order.push(cmd);
      if (cmd === "db_transaction_begin") return 1;
      return undefined;
    });

    await withTransaction(async (db) => {
      order.push("callback");
      await db.execute("INSERT INTO t VALUES (1)");
    });

    expect(order).toEqual([
      "db_transaction_begin",
      "callback",
      "db_transaction_execute",
      "db_transaction_commit",
    ]);
  });

  it("rolls back on callback error", async () => {
    const order: string[] = [];
    invokeMock.mockImplementation(async (cmd: string) => {
      order.push(cmd);
      if (cmd === "db_transaction_begin") return 1;
      return undefined;
    });

    await expect(
      withTransaction(async () => {
        throw new Error("callback failed");
      }),
    ).rejects.toThrow("callback failed");

    expect(order).toEqual(["db_transaction_begin", "db_transaction_rollback"]);
  });

  it("handles ROLLBACK failure gracefully (already rolled back)", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "db_transaction_begin") return 1;
      if (cmd === "db_transaction_rollback") {
        throw new Error("no transaction is active");
      }
      return undefined;
    });

    await expect(
      withTransaction(async () => {
        throw new Error("original error");
      }),
    ).rejects.toThrow("original error");
  });

  it("serialises concurrent transactions via mutex", async () => {
    const log: string[] = [];
    let seq = 0;
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "db_transaction_begin") {
        log.push("begin");
        return ++seq;
      }
      if (cmd === "db_transaction_commit") {
        log.push("commit");
      }
      return undefined;
    });

    const tx1 = withTransaction(async () => {
      log.push("tx1-work");
      await new Promise((r) => setTimeout(r, 10));
      log.push("tx1-done");
    });
    const tx2 = withTransaction(async () => {
      log.push("tx2-work");
    });

    await Promise.all([tx1, tx2]);

    expect(log).toEqual([
      "begin",
      "tx1-work",
      "tx1-done",
      "commit",
      "begin",
      "tx2-work",
      "commit",
    ]);
  });

  it("unblocks next transaction even if current one fails", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "db_transaction_begin") return 1;
      if (cmd === "db_transaction_rollback") {
        throw new Error("no transaction is active");
      }
      return undefined;
    });

    const tx1 = withTransaction(async () => {
      throw new Error("tx1 failed");
    }).catch(() => {
      /* expected */
    });

    let tx2Ran = false;
    const tx2 = withTransaction(async () => {
      tx2Ran = true;
    });

    await Promise.all([tx1, tx2]);

    expect(tx2Ran).toBe(true);
  });
});

describe("getDb", () => {
  it("returns the same instance on repeated calls", async () => {
    const db1 = await getDb();
    const db2 = await getDb();
    expect(db1).toBe(db2);
  });

  it("routes writes made inside withTransaction through the transaction handle", async () => {
    const commands: string[] = [];
    invokeMock.mockImplementation(async (cmd: string) => {
      commands.push(cmd);
      if (cmd === "db_transaction_begin") return 1;
      return undefined;
    });

    await withTransaction(async () => {
      const db = await getDb();
      await db.execute("INSERT INTO t VALUES (1)");
    });

    expect(commands).toEqual([
      "db_transaction_begin",
      "db_transaction_execute",
      "db_transaction_commit",
    ]);

    // The active transaction is cleared again, so autocommit writes resume.
    const outside = await getDb();
    await outside.execute("INSERT INTO t VALUES (2)");
    expect(commands[commands.length - 1]).toBe("db_execute");
  });
});
