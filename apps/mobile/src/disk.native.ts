import * as SecureStore from "expo-secure-store";
import { openDatabaseSync } from "expo-sqlite";

type Kind = "me" | "snapshot" | "queue" | "draft";

/** One table is enough: every record is read and written whole. A sale counts as kept only when it has reached the disk. */
const db = openDatabaseSync("dokanos.db");
db.execSync(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = FULL;
  CREATE TABLE IF NOT EXISTS records (kind TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (kind, id)) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS preferences (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
`);

export async function read<T>(kind: Kind, id: string): Promise<T | undefined> {
  const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM records WHERE kind = ? AND id = ?", kind, id);
  return row ? (JSON.parse(row.value) as T) : undefined;
}
export async function readAll<T>(kind: Kind): Promise<T[]> {
  return (await db.getAllAsync<{ value: string }>("SELECT value FROM records WHERE kind = ?", kind)).map((row) => JSON.parse(row.value) as T);
}
export async function ids(kind: Kind): Promise<string[]> {
  return (await db.getAllAsync<{ id: string }>("SELECT id FROM records WHERE kind = ?", kind)).map((row) => row.id);
}
export async function write(kind: Kind, id: string, value: unknown) {
  await db.runAsync("INSERT INTO records (kind, id, value) VALUES (?, ?, ?) ON CONFLICT (kind, id) DO UPDATE SET value = excluded.value", kind, id, JSON.stringify(value));
}
export async function remove(kind: Kind, id: string) { await db.runAsync("DELETE FROM records WHERE kind = ? AND id = ?", kind, id); }

/** Small choices such as the language. They are needed before the first screen, so they are read at once. */
export const preference = (key: string) => db.getFirstSync<{ value: string }>("SELECT value FROM preferences WHERE key = ?", key)?.value ?? null;
export const prefer = (key: string, value: string | null) => {
  if (value === null) db.runSync("DELETE FROM preferences WHERE key = ?", key);
  else db.runSync("INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, value);
};

/** The sign-in token is encrypted with a key that the phone itself guards. */
const TOKEN = "dokanos.token";
export function readToken(): string | null {
  // A phone moved to another by copying cannot decrypt it. The person then signs in again.
  try { return SecureStore.getItem(TOKEN); } catch { return null; }
}
export const writeToken = (token: string | null) => {
  if (token === null) void SecureStore.deleteItemAsync(TOKEN).catch(() => {});
  else SecureStore.setItem(TOKEN, token);
};
