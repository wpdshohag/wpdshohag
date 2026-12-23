/**
 * Writes out/sw.js after a build. It keeps every page and script of this build on the device, so the app opens
 * without internet. It never touches /api: shop data is handled by lib/offline.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const out = join(import.meta.dirname, "..", "out");
const files = readdirSync(out, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(out, join(entry.parentPath, entry.name)).split(sep).join("/"))
  .filter((file) => !["sw.js", "_not-found.html", "404.html"].includes(file) && !file.startsWith("_not-found"))
  // The platform panel is for our own staff. Shops do not download it, and it never works without internet.
  .filter((file) => !/^admin[./]/.test(file))
  // Nor do they need the pictures of the front page.
  .filter((file) => !/^(landing\/|welcome[./])/.test(file))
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

const template = readFileSync(join(import.meta.dirname, "sw-template.js"), "utf8");
writeFileSync(join(out, "sw.js"), template.replace("__VERSION__", hash.digest("hex").slice(0, 16)).replace("[/*FILES*/]", JSON.stringify(list)));
console.log(`Service worker lists ${list.length} files.`);
