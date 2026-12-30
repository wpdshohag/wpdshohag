/**
 * Writes out/sw.js after a build. It keeps every page and script of this build on the device, so the app opens
 * without internet. It never touches /api: shop data is handled by lib/offline.
 */
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const out = join(import.meta.dirname, "..", "out");

// The barcode reader for phones whose browser has none of its own, such as an iPhone. See components/scanner.tsx.
const reader = JSON.parse(readFileSync(join(import.meta.dirname, "..", "node_modules/zxing-wasm/package.json"), "utf8"));
mkdirSync(join(out, "scan"), { recursive: true });
copyFileSync(join(import.meta.dirname, "..", "node_modules/zxing-wasm/dist/reader/zxing_reader.wasm"), join(out, `scan/zxing_reader-${reader.version}.wasm`));

const files = readdirSync(out, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(out, join(entry.parentPath, entry.name)).split(sep).join("/"))
  .filter((file) => !["sw.js", "_not-found.html", "404.html"].includes(file) && !file.startsWith("_not-found"))
  // The platform panel is for our own staff. Shops do not download it, and it never works without internet.
  .filter((file) => !/^admin[./]/.test(file))
  // Nor do they need the pictures of the front page.
  .filter((file) => !/^(landing\/|(welcome|privacy|delete-account)[./])/.test(file))
  // The opening pictures are for iPhones, which fetch them once. The barcode reader is kept after its first use.
  .filter((file) => !/^(start|scan)\//.test(file))
  .sort();

const hash = createHash("sha256");
for (const file of files) hash.update(file).update(readFileSync(join(out, file)));

/** [address the browser asks for, file to download]. Files under /app are sent by the web server itself, without PHP. */
const list = files.map((file) => {
  const direct = `/app/${file}`;
  if (file.startsWith("_next/")) return [direct, direct];
  if (file.endsWith(".html")) return [file === "index.html" ? "/" : `/${file.slice(0, -5)}`, direct];
  return /\.(svg|png)$/.test(file) ? [direct, direct] : [`/${file}`, direct];
});

// Each page carries its version, so an open page can tell whether the version that just arrived is a newer one.
const version = hash.digest("hex").slice(0, 16);
for (const file of readdirSync(out, { recursive: true }).filter((name) => name.endsWith(".html"))) {
  const page = readFileSync(join(out, file), "utf8");
  if (!page.includes("<html ")) throw new Error(`${file} has no <html> to mark with the version.`);
  writeFileSync(join(out, file), page.replace("<html ", `<html data-version="${version}" `));
}

const template = readFileSync(join(import.meta.dirname, "sw-template.js"), "utf8");
writeFileSync(join(out, "sw.js"), template.replace("__VERSION__", version).replace("[/*FILES*/]", JSON.stringify(list)));
console.log(`Service worker lists ${list.length} files.`);
