import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({ resolve: { alias: { "@web": fileURLToPath(new URL("../web/lib", import.meta.url)) } } });
