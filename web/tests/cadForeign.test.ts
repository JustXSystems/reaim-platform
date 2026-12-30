import assert from "node:assert/strict";
import { describe, test } from "node:test";
import "./canvasEnv";
import { drawingFromDatabase, type CadBlock, type CadEntity, type CadLayer } from "../src/studio/cadDatabase";
import { cleanCadText, isWallLayer } from "../src/studio/cadDraw";
import type { Ring } from "../src/studio/roomShape";

type Pt = [number, number];
const at = ([x, y]: Pt) => ({ x, y });
const close = (actual: number, expected: number, slack: number, what: string) => assert.ok(Math.abs(actual - expected) <= slack, `${what}: ${actual.toFixed(3)} instead of ${expected}`);
const box = (x0: number, y0: number, x1: number, y1: number): Ring => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

const line = (layer: string, a: Pt, b: Pt) => ({ type: "LINE", layer, startPoint: at(a), endPoint: at(b) }) as CadEntity;
const loop = (layer: string, ring: Ring) => ring.map((point, index) => line(layer, point as Pt, ring[(index + 1) % ring.length] as Pt));
const text = (value: string, x: number, y: number, size = 0.3) => ({ type: "TEXT", layer: "TXT", text: value, startPoint: { x, y }, textHeight: size }) as CadEntity;
const swing = (layer: string, x: number, y: number, radius: number) => ({ type: "ARC", layer, center: { x, y }, radius, startAngle: 0, endAngle: Math.PI / 2 }) as CadEntity;
const solid = (layer: string, ring: Ring) => ({ type: "HATCH", layer, solidFill: 1, boundaryPaths: [{ vertices: ring.map((point) => at(point as Pt)), isClosed: true }] }) as CadEntity;

/** A 12 by 8 m building with two rooms and a door between them, drawn as wall faces only. */
const building = (wall: string, door: string, dx = 0, k = 1) => {
  const move = (ring: Ring): Ring => ring.map(([x, y]) => [(x + dx) * k, y * k]);
  return [
    ...loop(wall, move(box(0, 0, 12, 8))),
    ...loop(wall, move(box(0.2, 0.2, 11.8, 7.8))),
    ...loop(wall, move(box(5.95, 0.2, 6.05, 3))),
    ...loop(wall, move(box(5.95, 3.9, 6.05, 7.8))),
    swing(door, (6 + dx) * k, 3 * k, 0.9 * k),
    line(door, [(6 + dx) * k, 3 * k], [(6 + dx) * k, 3.9 * k]),
    text("CABIN 1", (2 + dx) * k, 4 * k, 0.3 * k),
    text("MEETING", (8 + dx) * k, 4 * k, 0.3 * k),
  ];
};
const open = (entities: CadEntity[], unit = 6, blocks: CadBlock[] = [], layers: CadLayer[] = []) => {
  const { shell } = drawingFromDatabase({ header: { INSUNITS: unit }, entities, tables: { BLOCK_RECORD: { entries: blocks }, LAYER: { entries: layers } } }).cad;
  assert.ok(shell, "no structure was read");
  return shell;
};
const twoRooms = (shell: ReturnType<typeof open>) => {
  assert.equal(shell.outline.length, 1, "the building came out in pieces");
  close(shell.gross, 96, 1, "gross area");
  for (const [name, area] of [["Cabin 1", 5.75 * 7.6], ["Meeting", 5.75 * 7.6]] as const) {
    const room = shell.rooms.find((item) => item.name === name);
    assert.ok(room, `${name} is missing from ${shell.rooms.map((item) => item.name).join(", ")}`);
    close(room.area, area, 0.8, name);
  }
};
const byShape = (shell: ReturnType<typeof open>) => shell.issues.some((issue) => /recognised by their shape/.test(issue));

describe("drawings from other offices", () => {
  test("walls drawn as two faces are read without any filled hatches", () => {
    const shell = open(building("A-WALL", "A-DOOR"));
    twoRooms(shell);
    assert.equal(byShape(shell), false);
  });

  test("a few filled columns do not make outlined walls disappear", () => {
    twoRooms(open([...building("A-WALL", "A-DOOR"), solid("A-COLUMN", box(2, 2, 2.4, 2.4)), solid("A-COLUMN", box(9, 2, 9.4, 2.4))]));
  });

  test("a building placed as one block on a hatch layer is still opened", () => {
    const walls = building("A-WALL", "A-DOOR");
    const extra = Array.from({ length: 40 }, (_, index) => line("A-WALL", [index * 0.2, 0], [index * 0.2 + 0.2, 0]));
    const insert = { type: "INSERT", layer: "N-HATCH", name: "PLAN", insertionPoint: { x: 0, y: 0 } } as CadEntity;
    twoRooms(open([insert], 6, [{ name: "PLAN", basePoint: { x: 0, y: 0 }, entities: [...walls, ...extra] }]));
  });

  test("lines on a frozen layer are left out", () => {
    const hidden = loop("OLD-WALL", box(14, 0, 24, 8));
    twoRooms(open([...building("A-WALL", "A-DOOR"), ...hidden], 6, [], [{ name: "OLD-WALL", frozen: true }]));
  });

  test("the main plan is chosen when a sheet holds two", () => {
    const shell = open([...building("A-WALL", "A-DOOR"), ...loop("A-WALL", box(40, 0, 48, 6)), ...loop("A-WALL", box(40.2, 0.2, 47.8, 5.8))]);
    twoRooms(shell);
    assert.ok(shell.issues.some((issue) => /holds 2 separate plans/.test(issue)), shell.issues.join(" | "));
  });

  test("walls and doors are found by shape when layer names mean nothing", () => {
    const shell = open(building("K101", "K102"));
    twoRooms(shell);
    assert.equal(shell.doors.length, 1);
    assert.ok(byShape(shell), "the import must say that it recognised walls by shape");
  });

  test("walls and doors are found when everything is on one layer", () => {
    const desk = loop("0", box(2, 5.5, 3.4, 6.2));
    const shell = open([...building("0", "0"), ...desk]);
    twoRooms(shell);
    assert.ok(byShape(shell));
  });

  test("a missing or impossible unit is worked out from the doors", () => {
    const other = { ...swing("A-DOOR", 6000, 3900, 900), startAngle: -Math.PI / 2, endAngle: 0 } as CadEntity;
    for (const unit of [0, 1, 6]) twoRooms(open([...building("A-WALL", "A-DOOR", 0, 1000), other], unit));
  });
});

describe("CAD text and layer names", () => {
  test("paragraph settings are dropped and line breaks become spaces", () => {
    assert.equal(cleanCadText("\\pxqc;CABIN"), "CABIN");
    assert.equal(cleanCadText("MEETING\\PROOM"), "MEETING ROOM");
    assert.equal(cleanCadText("{\\fArial|b0|i0;\\pxqc;GENTS\\PTOILET}"), "GENTS TOILET");
  });

  test("a bound layer is judged by its own name, not by the file it came from", () => {
    assert.equal(isWallLayer("FURNITURE LAYOUT$0$A-WALL"), true);
    assert.equal(isWallLayer("WALL PLAN$0$FURNITURE"), false);
    assert.equal(isWallLayer("PLAN|MUROS"), true);
    assert.equal(isWallLayer("WALL LIGHT"), false);
  });
});
