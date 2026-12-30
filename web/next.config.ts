import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { NextConfig } from "next";

const libredwg = JSON.parse(readFileSync(join(process.cwd(), "node_modules/@mlightcad/libredwg-web/package.json"), "utf8")) as { version: string };

/** Set by `deploy/preprod.mjs`. The result runs without `node_modules`, behind a server that compresses responses itself. */
const packaged: NextConfig =
  process.env.REAIM_PACKAGE === "1"
    ? {
        output: "standalone",
        compress: false,
        images: { unoptimized: true },
        // Pages use no server-side image work, and the build machine may not run the server's system.
        outputFileTracingExcludes: { "/*": ["node_modules/@img/**/*", "node_modules/sharp/**/*"], "next-server": ["node_modules/@img/**/*", "node_modules/sharp/**/*"] },
      }
    : {};

const nextConfig: NextConfig = {
  ...packaged,
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || undefined,
  env: { NEXT_PUBLIC_LIBREDWG: libredwg.version },
  poweredByHeader: false,
  allowedDevOrigins: ["127.0.0.1"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
