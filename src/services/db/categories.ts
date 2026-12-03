import { getDb } from "./connection";

/** A first-class category record (global, not per-account). */
export interface Category {
  name: string;
  icon: string | null;
  color: string | null;
  position: number;
  archive: boolean;
  notify: boolean;
  description: string | null;
  isBuiltin: boolean;
  isDefault: boolean;
}

interface DbCategory {
  name: string;
  icon: string | null;
  color: string | null;
  position: number;
  archive: number;
  notify: number;
  description: string | null;
  is_builtin: number;
  is_default: number;
}

function rowToCategory(row: DbCategory): Category {
  return {
    name: row.name,
    icon: row.icon,
    color: row.color,
    position: row.position,
    archive: row.archive === 1,
    notify: row.notify === 1,
    description: row.description,
    isBuiltin: row.is_builtin === 1,
    isDefault: row.is_default === 1,
  };
}

export async function getCategories(): Promise<Category[]> {
  const db = await getDb();
  const rows = await db.select<DbCategory[]>(
    "SELECT * FROM categories ORDER BY position ASC, name ASC",
  );
  return rows.map(rowToCategory);
}

export async function countCategories(): Promise<number> {
  const db = await getDb();
  const rows = await db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM categories");
  return rows[0]?.n ?? 0;
}

export async function insertCategory(category: Category): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT OR IGNORE INTO categories
       (name, icon, color, position, archive, notify, description, is_builtin, is_default)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      category.name,
      category.icon,
      category.color,
      category.position,
      category.archive ? 1 : 0,
      category.notify ? 1 : 0,
      category.description,
      category.isBuiltin ? 1 : 0,
      category.isDefault ? 1 : 0,
    ],
  );
}

const PATCH_COLUMNS: Record<string, string> = {
  icon: "icon",
  color: "color",
  description: "description",
  archive: "archive",
  notify: "notify",
  position: "position",
  isDefault: "is_default",
  isBuiltin: "is_builtin",
};

export async function updateCategory(
  name: string,
  patch: Partial<Category>,
): Promise<void> {
  const db = await getDb();
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [key, column] of Object.entries(PATCH_COLUMNS)) {
    if (!(key in patch)) continue;
    const value = (patch as Record<string, unknown>)[key];
    sets.push(`${column} = $${values.length + 1}`);
    values.push(typeof value === "boolean" ? (value ? 1 : 0) : value);
  }
  if (sets.length === 0) return;
  values.push(name);
  await db.execute(
    `UPDATE categories SET ${sets.join(", ")} WHERE name = $${values.length}`,
    values,
  );
}

export async function renameCategoryRow(oldName: string, newName: string): Promise<void> {
  const db = await getDb();
  await db.execute("UPDATE categories SET name = $1 WHERE name = $2", [newName, oldName]);
}

export async function deleteCategoryRow(name: string): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM categories WHERE name = $1", [name]);
}

/** Mark exactly one category as the fallback default. */
export async function setDefaultCategory(name: string): Promise<void> {
  const db = await getDb();
  await db.execute("UPDATE categories SET is_default = 0", []);
  await db.execute("UPDATE categories SET is_default = 1 WHERE name = $1", [name]);
}

export async function getDefaultCategory(): Promise<string> {
  const db = await getDb();
  const rows = await db.select<{ name: string }[]>(
    "SELECT name FROM categories WHERE is_default = 1 LIMIT 1",
  );
  if (rows[0]?.name) return rows[0].name;
  const fallback = await db.select<{ name: string }[]>(
    "SELECT name FROM categories ORDER BY position ASC LIMIT 1",
  );
  return fallback[0]?.name ?? "Primary";
}
