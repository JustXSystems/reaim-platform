import { readFile } from "node:fs/promises";
import path from "node:path";

const studioCandidates = [
  path.join(process.cwd(), "..", "prototype", "design-studio.html"),
  path.join(process.cwd(), "prototype", "design-studio.html"),
];

export async function GET() {
  for (const file of studioCandidates) {
    try {
      const html = await readFile(/* turbopackIgnore: true */ file, "utf8");
      return new Response(html, {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    } catch {
      continue;
    }
  }

  return new Response("Layout Studio prototype was not found.", { status: 404 });
}
