import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const catalogPath = join(root, "public/samples/catalog.json");

type Sample = {
  id: string;
  name: string;
  file: string;
  kind: "image" | "pdf" | "dxf" | "dwg";
  origin: "architect" | "cad";
  widthM: number;
  depthM: number;
};

function catalog() {
  return JSON.parse(readFileSync(catalogPath, "utf8")) as { samples: Sample[] };
}

function diskPath(file: string) {
  return join(root, "public", file.replace(/^\//, ""));
}

describe("commercial sample pack", () => {
  test("lists at least 30 construction plans with files on disk", () => {
    const samples = catalog().samples;
    assert.ok(samples.length >= 30, `expected at least 30 samples, found ${samples.length}`);
    const ids = new Set<string>();
    for (const sample of samples) {
      assert.ok(sample.id && sample.name && sample.file, "sample is missing identity fields");
      assert.equal(ids.has(sample.id), false, `duplicate sample ${sample.id}`);
      ids.add(sample.id);
      assert.ok(sample.widthM >= 2 && sample.widthM <= 200, `${sample.id} width`);
      assert.ok(sample.depthM >= 2 && sample.depthM <= 200, `${sample.id} depth`);
      assert.equal(existsSync(diskPath(sample.file)), true, `missing ${sample.file}`);
    }
  });

  test("includes architect images, PDF sheets, and CAD drawings", () => {
    const samples = catalog().samples;
    const kinds = new Set(samples.map((sample) => sample.kind));
    const origins = new Set(samples.map((sample) => sample.origin));
    assert.equal(kinds.has("image"), true);
    assert.equal(kinds.has("pdf"), true);
    assert.equal(origins.has("architect"), true);
    assert.equal(origins.has("cad"), true);
    assert.ok(samples.filter((sample) => sample.kind === "image").length >= 8);
    assert.ok(samples.filter((sample) => sample.kind === "pdf").length >= 4);
    assert.ok(samples.some((sample) => /\.(png|jpe?g|webp)$/i.test(sample.file)));
    assert.ok(samples.some((sample) => sample.file.endsWith(".pdf")));
    assert.ok(samples.some((sample) => sample.kind === "dwg" && sample.file.endsWith(".dwg")));
  });

  test("includes DXF CAD plans in metres with matching plate widths", () => {
    const samples = catalog().samples.filter((sample) => sample.kind === "dxf");
    assert.ok(samples.length >= 4, `expected DXF samples, found ${samples.length}`);
    for (const sample of samples) {
      const text = readFileSync(diskPath(sample.file), "utf8");
      assert.match(text, /\$INSUNITS\s+70\s+6/);
      assert.match(text, /\nWALL\n/);
      const lines = text.split(/\r?\n/);
      let minX = Infinity;
      let maxX = -Infinity;
      for (let index = 0; index + 1 < lines.length; index += 2) {
        const code = Number(lines[index]);
        const value = Number(lines[index + 1]);
        if (code === 10 || code === 11) {
          minX = Math.min(minX, value);
          maxX = Math.max(maxX, value);
        }
      }
      assert.ok(Math.abs(maxX - minX - sample.widthM) < 0.02, `${sample.id} DXF width ${maxX - minX}`);
    }
  });
});
