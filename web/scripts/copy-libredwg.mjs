import { copyFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const library = join(root, "node_modules/@mlightcad/libredwg-web");
const { version } = JSON.parse(readFileSync(join(library, "package.json"), "utf8"));
const vendor = join(root, "public/vendor/libredwg");
rmSync(vendor, { recursive: true, force: true });
mkdirSync(join(vendor, version), { recursive: true });
copyFileSync(join(library, "wasm/libredwg-web.wasm"), join(vendor, version, "libredwg-web.wasm"));
