import assert from "node:assert/strict";
import { describe, test } from "node:test";
import "./canvasEnv";
import * as THREE from "three";
import { defaultContext, effectiveExits } from "../src/compliance/context";
import { compliantPlan } from "../src/compliance/generate";
import { deriveBrief } from "../src/knowledge/rules";
import { billOfQuantities, clashes, metrics, walk } from "../src/studio/analysis";
import { buildShell } from "../src/studio/cadShell";
import { roomsFromShell } from "../src/studio/cadRooms";
import { clone, isRoom } from "../src/studio/catalog";
import { createStudioState, parseProjectFile, sanitizeDoc, slimState, structureOptions } from "../src/studio/document";
import { drawPlan, thumbnailSvg } from "../src/studio/draw";
import { planDxf } from "../src/studio/exportPlan";
import { pointInPolygon, polygonArea, type Ring } from "../src/studio/roomShape";
import { disposeStudioScene, populateStudioScene } from "../src/studio/sceneGraph";
import { floorArea, shellRoomOf, type Shell } from "../src/studio/shell";
import { labelBox, outlineDimensions, shellLabels } from "../src/studio/shellLabels";
import { sheetSvg, wipeSheetSvg } from "../src/studio/sheet";
import type { LayoutDoc, Look } from "../src/studio/types";
import { planVerifyReport } from "../src/studio/verifyPlan";

type Pt = [number, number];
const look: Look = { floor: "oak", acc: "sage", light: "neutral" };
const box = (x0: number, y0: number, x1: number, y1: number): Ring => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const base = (ring: Ring) => ({ layer: "N-EXISTING", ring, solid: false });
const swing = (hinge: Pt, r: number, from: number, to: number, group: number) => {
  const points = Array.from({ length: 33 }, (_, step): Pt => [hinge[0] + r * Math.cos(from + ((to - from) * step) / 32), hinge[1] + r * Math.sin(from + ((to - from) * step) / 32)]);
  return [
    { kind: "open" as const, layer: "N-DOOR", points, arc: { x: hinge[0], y: hinge[1], r }, group },
    { kind: "open" as const, layer: "N-DOOR", points: [hinge, points[32]], group },
  ];
};

/** An L-shaped building, 16 × 12 m with the bottom right corner missing, and one outside door in the top wall. */
function building(): Shell {
  const built = buildShell({
    W: 16,
    D: 12,
    paths: [
      { kind: "wall", layer: "N-PRTN-GYP", points: [[7.95, 0.2], [7.95, 3]] },
      { kind: "wall", layer: "N-PRTN-GYP", points: [[8.05, 0.2], [8.05, 3]] },
      { kind: "wall", layer: "N-PRTN-GYP", points: [[7.95, 4], [7.95, 6]] },
      { kind: "wall", layer: "N-PRTN-GYP", points: [[8.05, 4], [8.05, 6]] },
      ...swing([8, 3], 1, Math.PI / 2, 0, 1),
      ...swing([3, 0.1], 1, Math.PI / 2, 0, 2),
    ],
    labels: [{ text: "RECEPTION", x: 4, y: 6 }, { text: "MEETING & REVIEW", x: 12, y: 3 }],
    hatches: [box(0, 0, 3, 0.2), box(4, 0, 16, 0.2), box(0, 0, 0.2, 12), box(0, 11.8, 8, 12), box(7.8, 6, 8, 12), box(7.8, 6, 16, 6.2), box(15.8, 0, 16, 6.2)].map(base).concat([{ layer: "N-EXISTING", ring: box(3, 8, 3.5, 8.5), solid: true }]),
  } as never);
  assert.ok(built);
  return built.shell;
}
const shell = building();
const plan = (): LayoutDoc => ({ W: shell.W, D: shell.D, ents: roomsFromShell(shell), fin: "signature", notes: ["Converted from ell.dwg."], shell, fit: 0 });
const missing: Pt = [12, 9];

describe("an imported building in every view", () => {
  test("the building survives save, reload, project files, copies, and versions", () => {
    const state = createStudioState();
    state.opt = structureOptions(plan());
    state.vers = [{ name: "Import", ts: 1, opt: "B", doc: clone(state.opt.B), ap: {} }];
    const raw = JSON.stringify(slimState(state));
    const reloaded = createStudioState(undefined, JSON.parse(raw));
    const opened = parseProjectFile(JSON.stringify({ app: "reaim", format: 1, ...JSON.parse(raw) }));
    for (const doc of [reloaded.opt.A, reloaded.opt.B, reloaded.opt.C, reloaded.vers[0].doc, opened.opt!.B, opened.vers![0].doc]) {
      assert.deepEqual(doc.shell, shell);
      assert.ok(doc.ents.every(isRoom), "nothing is furnished before the user generates");
      assert.ok(doc.ents.every((room) => shellRoomOf(doc.shell, room)), "every room still matches the drawing");
    }
    const copy = clone(state.opt.B);
    assert.equal(copy.shell, state.opt.B.shell, "copies share the structure");
    assert.notEqual(copy.ents, state.opt.B.ents);
  });

  test("a damaged building is dropped without losing the layout", () => {
    const damaged = JSON.parse(JSON.stringify({ ...plan(), shell: { ...shell, outline: [[[0, 0], ["1", 2]]] } }));
    const doc = sanitizeDoc(damaged);
    assert.equal(doc.shell, undefined);
    assert.equal(doc.ents.length, plan().ents.length);
  });

  test("generated layouts keep the building", () => {
    const doc = compliantPlan(deriveBrief(shell.W, shell.D), "B", plan());
    assert.equal(doc.shell, shell);
  });

  test("areas come from the outline, not from the rectangle around it", () => {
    const doc = plan();
    const real = 16 * 12 - 8 * 5.8;
    assert.ok(Math.abs(floorArea(doc) - real) < 0.5, `${floorArea(doc)} instead of ${real}`);
    assert.equal(metrics(doc, look, {}, 1e7).A, floorArea(doc));
    const flooring = billOfQuantities(doc, look, {}).rows.find((row) => row.key.startsWith("floor_"));
    assert.equal(flooring?.q, floorArea(doc));
    assert.equal(planVerifyReport(doc).gross, floorArea(doc));
    assert.equal(floorArea({ W: 10, D: 5 }), 50);
  });

  test("the drawn outside door is the exit and the start of every walk", () => {
    const doc = plan();
    const exits = effectiveExits(defaultContext(), doc);
    assert.deepEqual(exits.map((exit) => [exit.assumed, exit.side]), [[false, "n"]]);
    const { C, g, nx } = walk(doc);
    const cost = (x: number, y: number) => C[Math.floor(y / g) * nx + Math.floor(x / g)];
    assert.ok(cost(3.5, 1) < cost(12, 3), "the far room is a longer walk");
    assert.ok(Number.isFinite(cost(12, 3)), "the partition door lets people through");
    assert.equal(cost(...missing), Infinity);
  });

  test("rooms that share walls are not reported as clashing", () => {
    assert.deepEqual(clashes(plan()), []);
  });

  test("plan, sheet, and wipe views draw the real outline and invent nothing", () => {
    const doc = plan();
    const views = {
      plan: drawPlan(doc, look, { dimensions: true }),
      thumbnail: thumbnailSvg(doc, "B", look),
      sheet: sheetSvg(doc, look, { proj: "Ell", by: "" }, "B"),
      wipe: wipeSheetSvg(doc, "B"),
    };
    for (const [name, markup] of Object.entries(views)) {
      assert.doesNotMatch(markup, /undefined|NaN/, name);
      assert.doesNotMatch(markup, />Entrance</, name);
      assert.doesNotMatch(markup, new RegExp(`<rect[^>]*width="${doc.W}" height="${doc.D}"`), `${name} fills the whole rectangle`);
    }
    for (const name of ["plan", "sheet", "wipe"] as const) {
      assert.match(views[name], />ENTRY</, name);
      assert.match(views[name], /Review/, name);
      assert.doesNotMatch(views[name], /Meeting & Review/, `${name} must escape names`);
    }
    assert.match(views.sheet, /Building structure/);
    assert.match(views.sheet, new RegExp(`>${shell.gross.toFixed(1)}<`));
    assert.doesNotMatch(views.sheet, /Open workspace/);
  });

  test("a plain floor keeps its sheet, grid, and entrance", () => {
    const { shell: dropped, ...rest } = plan();
    assert.ok(dropped);
    assert.match(drawPlan(rest, look), />Entrance</);
    assert.match(sheetSvg(rest, look, { proj: "Plain", by: "" }, "B"), /Open workspace/);
    assert.match(wipeSheetSvg(rest, "B"), />Entrance</);
  });

  test("names stay inside their rooms, off the columns, and off each other", () => {
    const labels = shellLabels(shell, { max: 0.55, min: 0.15 });
    assert.equal(labels.length, shell.rooms.length);
    const boxes = labels.map(labelBox);
    boxes.forEach((item, index) => {
      const corners: Pt[] = [[item.x0, item.y0], [item.x1, item.y0], [item.x1, item.y1], [item.x0, item.y1]];
      assert.ok(shell.rooms.some((room) => corners.every((corner) => pointInPolygon(corner, room.ring))), JSON.stringify(labels[index].lines));
      for (const ring of shell.columns) assert.equal(ring.some(([x, y]) => x > item.x0 && x < item.x1 && y > item.y0 && y < item.y1), false);
      for (const other of boxes.slice(index + 1)) assert.equal(item.x0 < other.x1 && other.x0 < item.x1 && item.y0 < other.y1 && other.y0 < item.y1, false);
    });
  });

  test("each long side of the outline is dimensioned from outside", () => {
    const sides = outlineDimensions(shell);
    const lengths = sides.map((side) => Math.round(side.metres * 10) / 10);
    for (const wanted of [16, 12]) assert.ok(lengths.some((value) => Math.abs(value - wanted) < 0.15), `${wanted} m is missing from ${lengths.join(", ")}`);
    for (const side of sides) assert.equal(shell.outline.some((ring) => pointInPolygon(side.text, ring)), false);
  });

  test("3D floors and walls follow the outline", () => {
    for (const mode of ["3d", "render"] as const) {
      const scene = new THREE.Scene();
      populateStudioScene(scene, plan(), look, mode, { interior: mode === "render" });
      const meshes = scene.children.filter((child): child is THREE.Mesh => child instanceof THREE.Mesh && !(child instanceof THREE.InstancedMesh));
      const floor = meshes.find((mesh) => mesh.userData.kind === "floor")!;
      const position = floor.geometry.getAttribute("position");
      const index = floor.geometry.getIndex()!;
      let area = 0;
      for (let at = 0; at < index.count; at += 3) area += polygonArea([0, 1, 2].map((corner): Pt => [position.getX(index.getX(at + corner)), position.getY(index.getX(at + corner))]));
      assert.ok(Math.abs(area - shell.gross) < 0.01, `${mode} floor ${area}`);
      const structure = meshes.filter((mesh) => mesh.userData.kind === "structure");
      assert.ok(structure.length >= 3, "walls, partitions, and columns");
      scene.updateMatrixWorld(true);
      const down = new THREE.Raycaster(new THREE.Vector3(3.25 - shell.W / 2, 20, 8.25 - shell.D / 2), new THREE.Vector3(0, -1, 0));
      assert.ok(down.intersectObjects(structure).length, "the column stands where the drawing has it");
      disposeStudioScene(scene);
    }
  });

  test("the DXF export carries the structure on its own layers", () => {
    const rows = planDxf(plan()).split("\n");
    const layers = new Set(rows.filter((_, index) => rows[index - 1] === "8"));
    for (const layer of ["SHELL", "WALL_BUILDING", "WALL_PARTITION", "COLUMNS", "DOORS", "ENTRY_EXIT", "ROOMS", "LABELS"]) assert.ok(layers.has(layer), layer);
    assert.ok(rows.includes("ARC"));
    // The door hinge at (8, 3) keeps its place with y pointing up.
    const arcs = rows.flatMap((row, index) => (row === "ARC" ? [[Number(rows[index + 4]), Number(rows[index + 6])]] : []));
    assert.ok(arcs.some(([x, y]) => Math.abs(x - 8) < 0.02 && Math.abs(y - (shell.D - 3)) < 0.02), JSON.stringify(arcs));
    assert.doesNotMatch(rows.join("\n"), /NaN|undefined/);
  });
});
