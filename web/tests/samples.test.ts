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
  kind: "image" | "pdf" | "dxf";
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
  });
});
