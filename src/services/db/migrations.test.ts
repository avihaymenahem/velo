import { describe, it, expect } from "vitest";
import { MIGRATIONS, splitStatements } from "./migrations";

describe("splitStatements", () => {
  it("splits simple statements", () => {
    const result = splitStatements("CREATE TABLE foo (id INT); CREATE TABLE bar (id INT);");
    expect(result).toHaveLength(2);
    expect(result[0]).toBe("CREATE TABLE foo (id INT)");
    expect(result[1]).toBe("CREATE TABLE bar (id INT)");
  });

  it("keeps trigger body intact", () => {
    const sql = `
      CREATE TRIGGER messages_ai AFTER INSERT ON messages BEGIN
        INSERT INTO messages_fts(rowid, subject) VALUES (new.rowid, new.subject);
      END;
    `;
    const result = splitStatements(sql);
    expect(result).toHaveLength(1);
    expect(result[0]).toContain("BEGIN");
    expect(result[0]).toContain("END");
    expect(result[0]).toContain("INSERT INTO messages_fts");
  });

  it("handles multiple triggers", () => {
    const sql = `
      CREATE TABLE foo (id INT);

      CREATE TRIGGER t1 AFTER INSERT ON foo BEGIN
        INSERT INTO bar VALUES (new.id);
      END;

      CREATE TRIGGER t2 AFTER DELETE ON foo BEGIN
        DELETE FROM bar WHERE id = old.id;
      END;
    `;
    const result = splitStatements(sql);
    expect(result).toHaveLength(3);
    expect(result[0]).toContain("CREATE TABLE");
    expect(result[1]).toContain("CREATE TRIGGER t1");
    expect(result[2]).toContain("CREATE TRIGGER t2");
  });

  it("handles trigger with multiple statements inside BEGIN...END", () => {
    const sql = `
      CREATE TRIGGER t1 AFTER UPDATE ON messages BEGIN
        INSERT INTO fts(fts, rowid, subject) VALUES ('delete', old.rowid, old.subject);
        INSERT INTO fts(rowid, subject) VALUES (new.rowid, new.subject);
      END;
    `;
    const result = splitStatements(sql);
    expect(result).toHaveLength(1);
    expect(result[0]).toContain("BEGIN");
    expect(result[0]).toContain("END");
  });

  it("handles empty input", () => {
    expect(splitStatements("")).toHaveLength(0);
    expect(splitStatements("   ")).toHaveLength(0);
  });

  it("does not match END inside words like BACKEND", () => {
    const sql = "CREATE TABLE backend (id INT); CREATE TABLE foo (id INT);";
    const result = splitStatements(sql);
    expect(result).toHaveLength(2);
  });

  it("does not split on a semicolon inside a -- line comment", () => {
    const sql = `
      -- source = 'gmail'; hand-added identities are never overwritten.
      ALTER TABLE send_as_aliases ADD COLUMN source TEXT NOT NULL DEFAULT 'gmail';
    `;
    const result = splitStatements(sql);
    expect(result).toHaveLength(1);
    expect(result[0]).toContain("hand-added identities are never overwritten");
    expect(result[0]).toContain("ALTER TABLE send_as_aliases");
  });

  it("does not split on a semicolon inside a /* */ block comment", () => {
    const sql = `
      /* column source; one of 'gmail' or 'manual' */
      ALTER TABLE send_as_aliases ADD COLUMN source TEXT NOT NULL DEFAULT 'gmail';
      ALTER TABLE send_as_aliases ADD COLUMN verification_error TEXT;
    `;
    const result = splitStatements(sql);
    expect(result).toHaveLength(2);
    expect(result[0]).toContain("column source; one of");
    expect(result[1]).toContain("verification_error");
  });

  it("does not split on a semicolon inside a quoted string", () => {
    const sql = `
      INSERT INTO settings (key, value) VALUES ('greeting', 'hello; world');
      INSERT INTO settings (key, value) VALUES ('other', 'x');
    `;
    const result = splitStatements(sql);
    expect(result).toHaveLength(2);
    expect(result[0]).toContain("'hello; world'");
  });

  it("ignores BEGIN and END words inside comments and strings", () => {
    const sql = `
      -- this trigger mentions BEGIN and END but only in a comment
      INSERT INTO settings (key, value) VALUES ('note', 'BEGIN; END');
      CREATE TABLE foo (id INT);
    `;
    const result = splitStatements(sql);
    expect(result).toHaveLength(2);
    expect(result[0]).toContain("'BEGIN; END'");
    expect(result[1]).toContain("CREATE TABLE foo");
  });

  it("does not split on a double-quoted identifier containing a semicolon", () => {
    const sql = `INSERT INTO t ("odd;name") VALUES (1); INSERT INTO t (b) VALUES (2);`;
    const result = splitStatements(sql);
    expect(result).toHaveLength(2);
  });

  it("splits every migration's SQL without leaving comment fragments behind", () => {
    // Regression guard for the v28 bug: a `;` inside a -- comment used to be
    // treated as a statement boundary, so the comment's tail became its own
    // statement and aborted the migration run with a syntax error.
    for (const migration of MIGRATIONS) {
      for (const statement of splitStatements(migration.sql)) {
        // Strip comments: whatever remains must be plausible SQL, not
        // leftover prose like "hand-added identities are never overwritten".
        const withoutLineComments = statement
          .split("\n")
          .filter((line) => !line.trim().startsWith("--"))
          .join("\n");
        const trimmed = withoutLineComments.replace(/\/\*[\s\S]*?\*\//g, "").trim();
        if (trimmed.length === 0) continue; // comment-only statement is a no-op
        // A real statement must start with a SQL keyword, not lowercase prose.
        expect(trimmed, `migration v${migration.version} produced a bad statement`).toMatch(
          /^[A-Za-z]/,
        );
        expect(trimmed.split(/\s+/)[0]).toMatch(/^[A-Za-z]+$/);
      }
    }
  });
});
