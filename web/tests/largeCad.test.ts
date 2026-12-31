import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import "./canvasEnv";
import { drawingFromDatabase, type CadDatabase, type CadEntity } from "../src/studio/cadDatabase";
import { convertLean, type LibreDwgInstance } from "../src/studio/dwgLean";
import { warmDwg } from "../src/studio/importDwg";
import { readDxf } from "../src/studio/importDxf";
import { cadFormat, tooLarge } from "../src/studio/importPlan";
import { convertUnderlay } from "../src/studio/tracePlan";
import type { Underlay } from "../src/studio/types";

const root = process.cwd();
const line = (layer: string, x0: number, y0: number, x1: number, y1: number) => ({ type: "LINE", layer, startPoint: { x: x0, y: y0 }, endPoint: { x: x1, y: y1 } }) as CadEntity;
const box = (layer: string, x0: number, y0: number, x1: number, y1: number) => [line(layer, x0, y0, x1, y0), line(layer, x1, y0, x1, y1), line(layer, x1, y1, x0, y1), line(layer, x0, y1, x0, y0)];
const name = (text: string, x: number, y: number) => ({ type: "TEXT", layer: "A-TEXT", text, startPoint: { x, y }, textHeight: 0.3 }) as CadEntity;

/** Two rooms with 200 mm walls, and any number of short furniture lines inside them. */
function office(furniture: number, layer = "0"): CadDatabase {
  const entities = [...box("A-WALL", -0.2, -0.2, 12.2, 8.2), ...box("A-WALL", 0, 0, 5.9, 8), ...box("A-WALL", 6.1, 0, 12, 8), name("MEETING ROOM", 1, 4), name("CABIN", 8, 4)];
  for (let index = 0; index < furniture; index += 1) {
    const [x, y] = [1 + (index % 97) / 25, 1 + (index % 89) / 20];
    entities.push(line(layer, x, y, x + 0.1 + (index % 7) / 20, y + 0.05));
  }
  return { header: { INSUNITS: 6 }, entities, tables: { BLOCK_RECORD: { entries: [] } } };
}

describe("large CAD files", () => {
  it("accepts drawings up to 100 MB and still limits pictures", () => {
    assert.equal(tooLarge(100 * 1024 * 1024, true), null);
    assert.match(tooLarge(100 * 1024 * 1024 + 1, true)!, /over 100 MB/);
    assert.match(tooLarge(41_000_000, false)!, /over 40 MB/);
    assert.equal(cadFormat("PLAN.DWG", ""), "dwg");
    assert.equal(cadFormat("plan.dxf", ""), "dxf");
    assert.equal(cadFormat("plan.pdf", "application/pdf"), null);
  });

  it("reads a DWG the same way with and without the parts that are never drawn", async () => {
    const libredwg = await warmDwg();
    const file = readFileSync(join(root, "public/samples/dwg/dwg-compact-suite.dwg"));
    const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
    const read = (convert: (source: LibreDwgInstance, data: number) => CadDatabase) => {
      const data = libredwg.dwg_read_data(bytes, 0)!;
      try {
        const { canvas, ...drawing } = drawingFromDatabase(convert(libredwg, data));
        return { ...drawing, size: [canvas.width, canvas.height] };
      } finally {
        libredwg.dwg_free(data);
      }
    };
    assert.deepEqual(read(convertLean), read((source, data) => source.convert(data)));
  });

  it("finds rooms drawn after more lines than used to be read", () => {
    const plan = office(190_000);
    // Walls come last, where the old limit of 180,000 lines silently lost them.
    plan.entities.push(...plan.entities.splice(0, 14));
    const { shell } = drawingFromDatabase(plan).cad;
    assert.deepEqual(shell?.rooms.map((room) => room.name).sort(), ["Cabin", "Meeting Room"]);
    assert.ok(!shell?.issues.some((issue) => /This file holds/.test(issue)), shell?.issues.join());
  });

  it("keeps every wall when there is too much detail, and says what it left out", () => {
    const { shell } = drawingFromDatabase(office(5000), { detail: 1000, lines: 100_000 }).cad;
    assert.equal(shell?.rooms.length, 2);
    assert.match(shell!.issues[0], /^This file holds 5,012 lines\. The smallest 4,000 /);
  });

  it("says when repeated blocks were not read to the end", () => {
    const { shell } = drawingFromDatabase(office(5000), { detail: 100_000, lines: 2000 }).cad;
    assert.equal(shell?.rooms.length, 2);
    assert.match(shell!.issues[0], /^This file holds more than 2,000 lines/);
  });

  it("knows a table drawn as a wall by the chair blocks around it", () => {
    const plan = office(0);
    const chair = (x: number, y: number) => ({ type: "INSERT", layer: "N-CHAIR-1", name: "CHAIR - A", insertionPoint: { x, y }, xScale: 1, yScale: 1, rotation: 0 }) as CadEntity;
    plan.tables.BLOCK_RECORD.entries.push({ name: "CHAIR - A", basePoint: { x: 0, y: 0 }, entities: box("0", -0.2, -0.2, 0.2, 0.2) } as never);
    plan.entities.push({ type: "LWPOLYLINE", layer: "A-WALL", flag: 1, vertices: [[2, 2], [3.4, 2], [3.4, 6], [2, 6]].map(([x, y]) => ({ x, y })) } as never);
    const walls = drawingFromDatabase(plan).cad;
    assert.ok(!walls.shell?.issues.some((issue) => /read as a table/.test(issue)));
    plan.entities.push(...[2.5, 3.5, 4.5, 5.5].flatMap((y) => [chair(1.6, y), chair(3.8, y)]));
    const { cad } = drawingFromDatabase(plan);
    assert.ok(cad.shell?.issues.some((issue) => /in Meeting Room is drawn as a wall with 8 chairs/.test(issue)), cad.shell?.issues.join(" | "));
    assert.ok(!cad.fittings?.some((fitting) => fitting.kind === "seat"), "seats were saved with the project");
  });

  it("saves the structure with a project and not the furniture around it", async () => {
    const { cad } = drawingFromDatabase(office(20_000));
    assert.equal(cad.paths.length, 12);
    assert.ok(JSON.stringify(cad).length < 100_000);
    const under = { src: "", name: "office", o: "B", W: cad.W, D: cad.D, x: 0, y: 0, w: cad.W, h: cad.D, op: 0.3, cad: { ...cad, paths: [] } } as Underlay;
    assert.equal((await convertUnderlay(under)).rooms, 2);
  });

  it("reads a DXF whatever its line endings and however it ends", () => {
    const text = readFileSync(join(root, "public/samples/dxf/dxf-compact-suite.dxf"), "utf8").replace(/\r\n/g, "\n");
    const rooms = (source: string) => readDxf(source).cad.shell?.rooms.map((room) => [room.name, room.area]);
    assert.ok(rooms(text)?.length);
    assert.deepEqual(rooms(text.replace(/\n/g, "\r\n")), rooms(text));
    assert.deepEqual(rooms(text.trimEnd()), rooms(text));
  });
});
