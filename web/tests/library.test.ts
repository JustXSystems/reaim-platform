import "./canvasEnv";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { kbHas, kbNum } from "../src/knowledge/runtime";
import { billOfQuantities, clashes } from "../src/studio/analysis";
import { clone, FURNITURE, LIBRARY, LIBRARY_GROUPS, libraryGroup, librarySearch, ROOMS } from "../src/studio/catalog";
import { sanitizeDoc } from "../src/studio/document";
import { drawPlan, libraryIcon, symbolMarkup } from "../src/studio/draw";
import { swapFurniture } from "../src/studio/editPlan";
import { planDxf } from "../src/studio/exportPlan";
import { FITOUT } from "../src/studio/fitout";
import { rect } from "../src/studio/geometry";
import { hasIcon } from "../src/studio/icons";
import { carried, followHost, nearestHost, settleMount } from "../src/studio/mounts";
import { disposeStudioScene, populateStudioScene } from "../src/studio/sceneGraph";
import { sheetSvg } from "../src/studio/sheet";
import type { Entity, FurnitureKind, LayoutDoc, Look } from "../src/studio/types";

const look: Look = { floor: "oak", acc: "sage", light: "neutral" };
const kinds = Object.keys(FURNITURE) as FurnitureKind[];
const doc = (...ents: Entity[]): LayoutDoc => ({ W: 20, D: 12, fin: "signature", notes: [], ents });
const room: Entity = { id: "r1", k: "meeting", x: 12, y: 4, r: 0, w: 6, d: 4, door: "s", wall: "solid", name: "Meeting" };
const desk: Entity = { id: "d1", k: "desk", x: 4, y: 4, r: 0 };
const everything = () => doc(...kinds.map((k, i) => ({ id: `i${i}`, k, x: 2 + (i % 14) * 1.2, y: 2 + (Math.floor(i / 14) % 8), r: i % 4 })));

describe("fit-out library", () => {
  test("covers the trades and minor accessories of a commercial fit-out", () => {
    assert.ok(LIBRARY.length > 250);
    assert.equal(new Set(LIBRARY).size, LIBRARY.length);
    for (const group of LIBRARY_GROUPS) assert.ok(LIBRARY.some((kind) => libraryGroup(kind) === group.id), group.id);
    for (const word of ["stapler", "mouse", "mug", "cushion", "dustbin", "extinguisher", "sprinkler", "socket", "cctv", "whiteboard", "soap", "thermostat", "blind", "men's", "women's", "lobby", "staircase", "sit-out", "emergency", "gondola", "classroom", "pharmacy", "kitchen", "consulting"]) {
      assert.ok(LIBRARY.some((kind) => librarySearch(kind).includes(word)), word);
    }
  });

  test("every item has a working icon, model, knowledge entry and cost treatment", () => {
    const rows = new Set(billOfQuantities(everything(), look, {}).rows.map((row) => row.key));
    for (const kind of Object.keys(ROOMS) as Array<keyof typeof ROOMS>) assert.match(libraryIcon(kind, look), /<svg/);
    for (const kind of kinds) {
      const spec = FURNITURE[kind];
      if (spec.icon) assert.ok(hasIcon(spec.icon), `${kind} icon ${spec.icon}`);
      if (spec.mount) assert.ok(spec.icon, `${kind} needs an icon`);
      assert.doesNotMatch(libraryIcon(kind, look) + symbolMarkup(kind, look), /undefined|NaN/, kind);
      for (const part of spec.p) assert.ok(part.slice(2).every(Number.isFinite) && part[5] > 0 && part[6] > 0 && part[7] > 0, kind);
      assert.equal(kbNum("dimensions", kind, "width"), spec.w, kind);
      assert.equal(kbNum("dimensions", kind, "depth"), spec.d, kind);
      assert.ok(kbHas("clearance", kind, "front"), kind);
      if (!spec.part) assert.ok(rows.has(kind), `${kind} is missing from the BOQ`);
      if (kind in FITOUT) assert.ok(spec.tag, kind);
    }
  });

  test("items the works rates already pay for add no cost", () => {
    const row = billOfQuantities(doc({ id: "s", k: "sprinkler", x: 3, y: 3, r: 0 }), look, {}).rows.find((item) => item.key === "sprinkler");
    assert.ok(row);
    assert.equal(row.q, 1);
    assert.equal(row.rate, 0);
  });

  test("accessories rest on surfaces, move with them and raise no clash", () => {
    const host = { ...desk };
    const layout = doc(host);
    const top = nearestHost(layout, 10, 6)!;
    const laptop = settleMount(layout, { id: "a1", k: "laptop", x: top.x, y: top.y, r: 0 });
    layout.ents.push(laptop, { id: "g1", k: "rug", x: 4, y: 4, r: 0, len: 4, dep: 3 });
    assert.equal(laptop.on, "d1");
    assert.equal(laptop.z, 0.75);
    assert.deepEqual(clashes(layout), []);
    assert.deepEqual(carried(layout, host).map((item) => item.id), ["a1"]);
    assert.equal(rect(layout.ents[2]).d, 3);
    assert.deepEqual(sanitizeDoc(clone(layout)).ents, clone(layout.ents));

    const before = { ...host };
    host.r = 1;
    followHost(layout, before);
    assert.ok(Math.abs(laptop.x - (4 + (before.y - top.y))) < 0.01);
    assert.equal(laptop.r, 1);
    assert.equal(swapFurniture(layout, "d1", "a1"), null);

    laptop.x = 12;
    settleMount(layout, laptop);
    assert.equal(laptop.on, undefined);
    assert.equal(laptop.z, undefined);
  });

  test("wall items snap to the nearest wall and face away from it", () => {
    const layout = doc({ ...room });
    const art = settleMount(layout, { id: "w1", k: "artwork", x: 11, y: 2.5, r: 3 });
    assert.equal(art.on, "r1");
    assert.equal(art.r, 0);
    assert.ok(art.y > 2 && art.y < 2.2);
    const outside = settleMount(layout, { id: "w2", k: "exitsign", x: 19.5, y: 6, r: 0 });
    assert.equal(outside.r, 1);
    assert.equal(outside.on, undefined);
  });

  test("every item draws in 2D, on the sheet, in DXF and in 3D", () => {
    const layout = everything();
    const all = drawPlan(layout, look, { layers: { kit: true, service: true } });
    const bare = drawPlan(layout, look, { layers: { kit: false, service: false } });
    assert.equal(all.match(/data-id=/g)?.length, kinds.length);
    assert.ok((bare.match(/data-id=/g)?.length ?? 0) < kinds.length);
    assert.doesNotMatch(all, /undefined|NaN/);
    assert.doesNotMatch(sheetSvg(layout, look, { proj: "Test", by: "" }, "B"), /undefined|NaN/);
    assert.match(planDxf(layout), /SERVICES_HVAC/);
    const scene = new THREE.Scene();
    populateStudioScene(scene, layout, look, "render", { interior: true });
    assert.ok(scene.children.some((child) => child instanceof THREE.InstancedMesh));
    disposeStudioScene(scene);
  });
});
