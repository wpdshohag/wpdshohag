import { gzipSync } from "node:zlib";
import { expect, test } from "vitest";
import { readBackupHead } from "./backup";

const head = { dokanos_backup: 1, made_at: "2026-12-23T00:00:00Z", shop: { name: "রহিম স্টোর" }, counts: { products: 1, customers: 2, sales: 3 } };
const file = (text: string) => new Blob([new Uint8Array(gzipSync(text))]);

test("the first line says whose backup it is", async () => {
  expect(await readBackupHead(file(`${JSON.stringify(head)}\n["products",["id"]]\n`))).toEqual(head);
});

test("anything else is not taken for a backup", async () => {
  expect(await readBackupHead(new Blob(["name,price\n"]))).toBeNull();
  expect(await readBackupHead(file("{}\n"))).toBeNull();
  expect(await readBackupHead(file("no line end"))).toBeNull();
});
