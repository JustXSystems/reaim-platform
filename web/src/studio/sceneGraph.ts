import * as THREE from "three";
import { ACCENTS, furnitureSpec, isRoom } from "./catalog";
import { doorAt, rect } from "./geometry";
import type { LayoutDoc, Look } from "./types";

const MATERIALS: Record<string, { color: string; roughness: number; metalness?: number; opacity?: number }> = {
  wood: { color: "#d9b98a", roughness: 0.5 },
  dwood: { color: "#7d5a3c", roughness: 0.45 },
  dark: { color: "#2a3139", roughness: 0.45, metalness: 0.4 },
  fab: { color: "#629d87", roughness: 0.95 },
  scr: { color: "#0c1118", roughness: 0.2, metalness: 0.2 },
  white: { color: "#f4f4f1", roughness: 0.45 },
  seat: { color: "#3b4650", roughness: 0.85 },
  leaf: { color: "#4f8a5f", roughness: 0.9 },
  leaf2: { color: "#6aa673", roughness: 0.9 },
  pot: { color: "#d8d2c6", roughness: 0.8 },
  amb: { color: "#d9913a", roughness: 0.85 },
  metal: { color: "#c5ced6", roughness: 0.3, metalness: 0.9 },
  wall: { color: "#eceae5", roughness: 0.9 },
  glass: { color: "#cfe6ee", roughness: 0.05, opacity: 0.28 },
};

function materialFor(name: string, accent: string) {
  const spec = MATERIALS[name] ?? MATERIALS.white;
  return new THREE.MeshStandardMaterial({
    color: name === "fab" ? accent : spec.color,
    roughness: spec.roughness,
    metalness: spec.metalness ?? 0,
    transparent: spec.opacity != null,
    opacity: spec.opacity ?? 1,
    depthWrite: spec.opacity == null,
  });
}

function addPart(
  scene: THREE.Scene,
  shape: string,
  material: THREE.Material,
  x: number,
  y: number,
  base: number,
  width: number,
  depth: number,
  height: number,
  rotation: number,
  floorW: number,
  floorD: number,
) {
  if (width <= 0 || depth <= 0 || height <= 0) return;
  const geometry =
    shape === "c"
      ? new THREE.CylinderGeometry(0.5, 0.5, 1, 20)
      : shape === "s"
        ? new THREE.SphereGeometry(0.5, 16, 12)
        : new THREE.BoxGeometry(1, 1, 1);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x - floorW / 2, base + height / 2, y - floorD / 2);
  mesh.rotation.y = (-rotation * Math.PI) / 2;
  mesh.scale.set(width, height, depth);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
}

const LIGHT_COLORS = {
  warm: { sky: 0xffe2c4, ground: 0x8a7460, sun: 0xffd6a3 },
  neutral: { sky: 0xffffff, ground: 0x8aa0b5, sun: 0xfff1df },
  cool: { sky: 0xe8f2ff, ground: 0x7f93a8, sun: 0xe2efff },
} as const;

export function populateStudioScene(scene: THREE.Scene, doc: LayoutDoc, look: Look, mode: "3d" | "render") {
  const light = LIGHT_COLORS[look.light] ?? LIGHT_COLORS.neutral;
  scene.background = new THREE.Color(mode === "render" ? "#cfe0ea" : "#d7dee6");
  scene.add(new THREE.HemisphereLight(light.sky, light.ground, 1.1));
  const sun = new THREE.DirectionalLight(light.sun, 1.2);
  sun.position.set(12, 18, 8);
  sun.castShadow = true;
  scene.add(sun);

  const floorColor = look.floor === "oak" ? "#c8a36a" : look.floor === "carpet" ? "#6d7680" : look.floor === "tiles" ? "#d8d2c6" : "#dcd9d2";
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(doc.W, doc.D), new THREE.MeshStandardMaterial({ color: floorColor, roughness: 0.85 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const accent = ACCENTS[look.acc];
  const cache = new Map<string, THREE.Material>();
  const material = (name: string) => {
    const key = name === "fab" ? `fab-${accent}` : name;
    if (!cache.has(key)) cache.set(key, materialFor(name, accent));
    return cache.get(key)!;
  };

  const wallHeight = mode === "render" ? 2.8 : 1.35;
  for (const entity of doc.ents) {
    if (isRoom(entity)) {
      if (entity.wall === "open") continue;
      const box = rect(entity);
      const door = doorAt(entity);
      const glass = entity.wall === "glass";
      const sides: Array<["n" | "s" | "e" | "w", boolean, number, number, number]> = [
        ["n", true, box.y, box.x, box.x + box.w],
        ["s", true, box.y + box.d, box.x, box.x + box.w],
        ["w", false, box.x, box.y, box.y + box.d],
        ["e", false, box.x + box.w, box.y, box.y + box.d],
      ];
      for (const [side, horizontal, across, start, stop] of sides) {
        if (across < 0.15 || across > (horizontal ? doc.D : doc.W) - 0.15) continue;
        const opening = side === entity.door ? (horizontal ? door.x : door.y) : null;
        const segments =
          opening == null
            ? [[start, stop]]
            : [
                [start, opening - 0.45],
                [opening + 0.45, stop],
              ];
        for (const [from, to] of segments) {
          if (to - from < 0.05) continue;
          const thickness = glass ? 0.04 : 0.12;
          const height = glass ? 2.7 : wallHeight;
          if (horizontal) addPart(scene, "b", material(glass ? "glass" : "wall"), (from + to) / 2, across, 0, to - from, thickness, height, 0, doc.W, doc.D);
          else addPart(scene, "b", material(glass ? "glass" : "wall"), across, (from + to) / 2, 0, thickness, to - from, height, 0, doc.W, doc.D);
        }
      }
      continue;
    }

    const spec = furnitureSpec(entity);
    for (const part of spec.p) {
      const [x, y] = [
        [part[2], part[3]],
        [-part[3], part[2]],
        [-part[2], -part[3]],
        [part[3], -part[2]],
      ][entity.r & 3] as [number, number];
      const width = entity.len ? (part[5] / 2.4) * entity.len : part[5];
      const heightScale = mode !== "render" && part[1] === "wall" ? 0.5 : 1;
      addPart(scene, part[0], material(part[1]), entity.x + x, entity.y + y, part[4], width, part[6], part[7] * heightScale, entity.r, doc.W, doc.D);
    }
  }

  const shell = material("wall");
  addPart(scene, "b", shell, doc.W / 2, 0, 0, doc.W, 0.16, wallHeight, 0, doc.W, doc.D);
  addPart(scene, "b", shell, 0, doc.D / 2, 0, 0.16, doc.D, wallHeight, 0, doc.W, doc.D);
  addPart(scene, "b", shell, doc.W, doc.D / 2, 0, 0.16, doc.D, wallHeight, 0, doc.W, doc.D);
  addPart(scene, "b", shell, doc.W / 4 - 0.45, doc.D, 0, doc.W / 2 - 0.9, 0.16, wallHeight, 0, doc.W, doc.D);
  addPart(scene, "b", shell, (doc.W * 3) / 4 + 0.45, doc.D, 0, doc.W / 2 - 0.9, 0.16, wallHeight, 0, doc.W, doc.D);
}

export function floorViewSize(doc: LayoutDoc) {
  return { w: doc.W + 4.8, h: doc.D + 6.2 };
}

export function captureTopView(doc: LayoutDoc, look: Look, mode: "3d" | "render", width: number, height: number) {
  const view = floorViewSize(doc);
  const aspect = view.w / view.h;
  let pixelW = Math.max(320, Math.round(width));
  let pixelH = Math.max(240, Math.round(pixelW / aspect));
  if (pixelH < height) {
    pixelH = Math.max(240, Math.round(height));
    pixelW = Math.max(320, Math.round(pixelH * aspect));
  }
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
  renderer.setPixelRatio(1);
  renderer.setSize(pixelW, pixelH, false);
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene();
  populateStudioScene(scene, doc, look, mode);
  const camera = new THREE.OrthographicCamera(-view.w / 2, view.w / 2, view.h / 2, -view.h / 2, 1, 120);
  const cz = 0.7;
  camera.position.set(0, 60, cz);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, cz);
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL("image/png");
  scene.traverse((node) => {
    if (node instanceof THREE.Mesh) {
      node.geometry.dispose();
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const item of materials) item.dispose();
    }
  });
  renderer.dispose();
  return url;
}
