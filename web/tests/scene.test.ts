import "./canvasEnv";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { generateOptions } from "../src/studio/layout";
import { disposeStudioScene, populateStudioScene } from "../src/studio/sceneGraph";
import { floorTextureCanvas } from "../src/studio/sceneTextures";
import type { Brief, Look } from "../src/studio/types";

const look: Look = { floor: "oak", acc: "sage", light: "neutral" };
const brief: Brief = { W: 30, D: 18, ws: 48, meet: 3, cab: 3, booth: 2, budget: 16_000_000, density: 140 };

function pixels(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d");
  assert.ok(context);
  return context.getImageData(0, 0, canvas.width, canvas.height).data;
}

describe("studio 3D scene", () => {
  test("oak, carpet, tile and terrazzo floors draw distinct textures", () => {
    const oak = pixels(floorTextureCanvas("oak"));
    const carpet = pixels(floorTextureCanvas("carpet"));
    const tiles = pixels(floorTextureCanvas("tiles"));
    const terrazzo = pixels(floorTextureCanvas("terrazzo"));
    assert.notDeepEqual([...oak.slice(0, 64)], [...carpet.slice(0, 64)]);
    assert.notDeepEqual([...tiles.slice(0, 64)], [...terrazzo.slice(0, 64)]);
    assert.equal(floorTextureCanvas("oak").width, 512);
  });

  test("3D view builds a textured floor, windowed shell and instanced furniture", () => {
    const doc = generateOptions(brief, 1).B;
    const scene = new THREE.Scene();
    populateStudioScene(scene, doc, look, "3d");
    const kinds = scene.children.map((child) => child.userData.kind).filter(Boolean);
    assert.ok(kinds.includes("floor"));
    assert.ok(kinds.includes("ground"));
    assert.ok(scene.children.some((child) => child instanceof THREE.InstancedMesh));
    assert.ok(scene.children.some((child) => child instanceof THREE.DirectionalLight && child.castShadow));
    const floor = scene.children.find((child) => child.userData.kind === "floor") as THREE.Mesh;
    const material = floor.material as THREE.MeshStandardMaterial;
    assert.ok(material.map);
    disposeStudioScene(scene);
  });

  test("interior render adds a ceiling and skyline", () => {
    const doc = generateOptions(brief, 1).B;
    const scene = new THREE.Scene();
    populateStudioScene(scene, doc, look, "render", { interior: true });
    assert.ok(scene.children.some((child) => child instanceof THREE.InstancedMesh && child.userData.ceil));
    assert.ok(scene.children.some((child) => child.userData.kind === "skyline"));
    disposeStudioScene(scene);
  });
});
