import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm");
const destDir = join(root, "public/vendor/libredwg");
mkdirSync(destDir, { recursive: true });
copyFileSync(source, join(destDir, "libredwg-web.wasm"));
