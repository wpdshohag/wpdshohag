/**
 * Stands in for disk.native.ts in the browser preview and in tests. It keeps nothing safe, so it is never part of the app.
 * Values are copied through JSON, as the real one does.
 */
type Kind = "me" | "snapshot" | "queue" | "draft";
const memory = new Map<string, string>();
const box = typeof localStorage === "undefined" ? { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v), removeItem: (k: string) => void memory.delete(k), keys: () => [...memory.keys()] }
  : { getItem: (k: string) => localStorage.getItem(k), setItem: (k: string, v: string) => localStorage.setItem(k, v), removeItem: (k: string) => localStorage.removeItem(k), keys: () => Object.keys(localStorage) };

const place = (kind: Kind, id: string) => `${kind}/${id}`;
export async function read<T>(kind: Kind, id: string): Promise<T | undefined> {
  const text = box.getItem(place(kind, id));
  return text === null ? undefined : (JSON.parse(text) as T);
}
export async function readAll<T>(kind: Kind): Promise<T[]> {
  return box.keys().filter((key) => key.startsWith(`${kind}/`)).map((key) => JSON.parse(box.getItem(key)!) as T);
}
export async function ids(kind: Kind): Promise<string[]> {
  return box.keys().filter((key) => key.startsWith(`${kind}/`)).map((key) => key.slice(kind.length + 1));
}
export async function write(kind: Kind, id: string, value: unknown) { box.setItem(place(kind, id), JSON.stringify(value)); }
export async function remove(kind: Kind, id: string) { box.removeItem(place(kind, id)); }

export const preference = (key: string) => box.getItem(`preference/${key}`);
export const prefer = (key: string, value: string | null) => { if (value === null) box.removeItem(`preference/${key}`); else box.setItem(`preference/${key}`, value); };

export const readToken = () => box.getItem("token");
export const writeToken = (token: string | null) => { if (token === null) box.removeItem("token"); else box.setItem("token", token); };
