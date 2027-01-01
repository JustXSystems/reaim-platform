import * as THREE from "three";
import { ACCENTS, clamp, furnitureSpec, isRoom, onFloor } from "./catalog";
import { doorAt, rect, stretchOf, turn } from "./geometry";
import {
  canvasTexture,
  cityTextureCanvas,
  contactShadowCanvas,
  floorTextureCanvas,
  screenTextureCanvas,
  weaveTextureCanvas,
} from "./sceneTextures";
import type { Ring } from "./roomShape";
import { shellRoomOf, type Shell } from "./shell";
import type { LayoutDoc, Look } from "./types";

export type StudioSceneOptions = {
  interior?: boolean;
  top?: "3d" | "render";
};

type Shape = "b" | "c" | "s";
type PartBag = Record<string, { shape: Shape; material: string; matrices: THREE.Matrix4[] }>;

const LIGHT_COLORS = {
  warm: "#ffd6a3",
  neutral: "#fff1df",
  cool: "#e2efff",
} as const;

const SUN_COLORS = {
  warm: "#ffcf94",
  neutral: "#ffe6c4",
  cool: "#eef4ff",
} as const;

export function studioExposure(interior: boolean) {
  return interior ? 0.74 : 0.62;
}

export function applyStudioRenderer(renderer: THREE.WebGLRenderer) {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
}

export function makeStudioEnvironment(renderer: THREE.WebGLRenderer) {
  const room = new THREE.Scene();
  const panel = (
    color: number,
    intensity: number,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    side: THREE.Side = THREE.FrontSide,
  ) => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side }),
    );
    mesh.position.set(x, y, z);
    room.add(mesh);
  };
  panel(0xdfe6ea, 0.82, 20, 8, 20, 0, 3, 0, THREE.BackSide);
  panel(0xffffff, 5.4, 12, 0.1, 1.4, 0, 6.8, -3);
  panel(0xffffff, 5.4, 12, 0.1, 1.4, 0, 6.8, 3);
  panel(0xdcefff, 2.8, 0.1, 5, 14, -9.8, 3, 0);
  panel(0xfff4e4, 1.6, 8, 0.08, 8, 0, -0.9, 0);
  const generator = new THREE.PMREMGenerator(renderer);
  const texture = generator.fromScene(room, 0.03).texture;
  generator.dispose();
  room.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.geometry.dispose();
    const material = node.material;
    if (Array.isArray(material)) material.forEach((item) => item.dispose());
    else material.dispose();
  });
  return texture;
}

function material(
  color: string,
  roughness = 0.7,
  metalness = 0,
  extra: THREE.MeshStandardMaterialParameters = {},
  interior = false,
) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    envMapIntensity: interior ? 0.4 : 0.34,
    ...extra,
  });
}

const shapeOf = (doc: LayoutDoc, ring: Ring, holes: Ring[] = []) => {
  const points = (loop: Ring) => loop.map(([x, y]) => new THREE.Vector2(x - doc.W / 2, doc.D / 2 - y));
  const shape = new THREE.Shape(points(ring));
  shape.holes.push(...holes.map((hole) => new THREE.Path(points(hole))));
  return shape;
};

/** Raises the drawn building to height: walls, columns, glazing, doors, stairs, lifts, and fixtures in their true shapes. */
function raiseShell(scene: THREE.Scene, doc: LayoutDoc, shell: Shell, mats: Record<string, THREE.Material>, full: boolean, add: (...args: [Shape, string, number, number, number, number, number, number, number?, number?]) => void) {
  const tall = full ? 2.8 : 1.3;
  const raise = (shapes: THREE.Shape[], base: number, height: number, name: string) => {
    if (!shapes.length) return;
    const geometry = new THREE.ExtrudeGeometry(shapes, { depth: height, bevelEnabled: false });
    geometry.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, mats[name]);
    mesh.position.y = base;
    mesh.castShadow = name !== "glass";
    mesh.receiveShadow = name !== "glass";
    mesh.userData.kind = "structure";
    if (name === "glass") mesh.renderOrder = 2;
    scene.add(mesh);
  };
  const walls = (kind: "base" | "partition") => shell.walls.filter((wall) => wall.kind === kind).map((wall) => shapeOf(doc, wall.ring, wall.holes));
  raise(walls("base"), 0, tall, "shell");
  raise(walls("partition"), 0, tall, "wall");
  raise(shell.columns.map((ring) => shapeOf(doc, ring)), 0, tall + 0.02, "column");
  raise(shell.glass.map((ring) => shapeOf(doc, ring)), 0.05, tall - 0.05, "glass");
  raise(shell.glass.map((ring) => shapeOf(doc, ring)), 0, 0.05, "dark");
  for (const [kind, height] of [["wc", 0.42], ["urinal", 0.6], ["basin", 0.85], ["other", 0.6]] as const) raise(shell.fixtures.filter((fixture) => fixture.kind === kind).map((fixture) => shapeOf(doc, fixture.ring)), 0, height, "white");
  raise(shell.rooms.filter((room) => room.kind === "lift").map((room) => shapeOf(doc, room.ring)), 0, 0.03, "metal");
  raise(shell.rooms.filter((room) => room.kind === "shaft").map((room) => shapeOf(doc, room.ring)), 0, 0.03, "dark");

  const between = (name: string, [ax, ay]: readonly number[], [bx, by]: readonly number[], base: number, thickness: number, height: number) =>
    add("b", name, (ax + bx) / 2, (ay + by) / 2, base, Math.hypot(bx - ax, by - ay), thickness, height, 0, -Math.atan2(by - ay, bx - ax));
  // The drawing does not say which way a flight climbs, so treads are marked on the floor and not raised.
  for (const stair of shell.stairs) for (const [a, b] of stair.treads) between("dark", a, b, 0, 0.05, 0.04);
  const head = 2.1;
  for (const door of shell.doors) {
    const [dx, dy] = [(Math.cos(door.angle) * door.width) / 2, (Math.sin(door.angle) * door.width) / 2];
    const [from, to] = [[door.at[0] - dx, door.at[1] - dy], [door.at[0] + dx, door.at[1] + dy]];
    if (full && door.kind !== "shaft") between("wall", from, to, head, 0.1, tall - head);
    for (const leaf of door.leaves) between("wood", leaf.hinge, leaf.tip, 0.01, 0.045, Math.min(head, tall) - 0.03);
    if (!door.leaves.length) between("glass", from, to, 0.02, 0.03, Math.min(head, tall) - 0.04);
  }
}

function glassMaterial(interior: boolean) {
  return new THREE.MeshPhysicalMaterial({
    color: "#cfe6ee",
    roughness: 0.05,
    metalness: 0,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    envMapIntensity: interior ? 0.9 : 0.78,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
    side: THREE.DoubleSide,
  });
}

export function populateStudioScene(
  scene: THREE.Scene,
  doc: LayoutDoc,
  look: Look,
  mode: "3d" | "render",
  options: StudioSceneOptions = {},
) {
  const top = options.top;
  const interior = Boolean(options.interior) && !top;
  const detailed = top ? top === "render" : mode === "render";
  const topRender = top === "render";
  const light = LIGHT_COLORS[look.light] ?? LIGHT_COLORS.neutral;
  const textures: THREE.Texture[] = [];
  const keep = (texture: THREE.Texture) => {
    textures.push(texture);
    return texture;
  };

  scene.background = new THREE.Color(detailed ? "#cfe0ea" : "#dde4e9");
  scene.userData.exposure = studioExposure(interior);
  scene.userData.textures = textures;

  const kit = {
    box: new THREE.BoxGeometry(1, 1, 1),
    cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 24),
    sph: new THREE.SphereGeometry(0.5, 20, 14),
  };
  scene.userData.kit = kit;

  const accent = ACCENTS[look.acc];
  const mats: Record<string, THREE.Material> = {
    wood: material("#d9b98a", 0.5, 0, {}, interior),
    dwood: material("#7d5a3c", 0.45, 0, {}, interior),
    dark: material("#2a3139", 0.42, 0.38, {}, interior),
    fab: material(accent, 0.94, 0, {}, interior),
    scr: material("#0c1118", 0.18, 0.22, {}, interior),
    white: material("#f4f4f1", 0.45, 0, {}, interior),
    seat: material("#3b4650", 0.85, 0, {}, interior),
    leaf: material("#4f8a5f", 0.88, 0, {}, interior),
    leaf2: material("#6aa673", 0.88, 0, {}, interior),
    pot: material("#d8d2c6", 0.8, 0, {}, interior),
    amb: material("#d9913a", 0.82, 0, {}, interior),
    metal: material("#c5ced6", 0.28, 0.9, {}, interior),
    wall: material("#eceae5", 0.88, 0, {}, interior),
    shell: material("#e6e5e1", 0.86, 0, {}, interior),
    glass: glassMaterial(interior),
    column: material("#aab2ba", 0.8, 0, {}, interior),
    lamp: new THREE.MeshBasicMaterial({ color: light }),
    ceil: material("#f4f4f1", 0.9, 0, {}, interior),
    paper: material("#f7f4ea", 0.9, 0, {}, interior),
    red: material("#b4503f", 0.6, 0, {}, interior),
    blue: material("#3d6690", 0.6, 0, {}, interior),
    rug: material("#8f9aa6", 1, 0, {}, interior),
    rug2: material("#cfc6b4", 1, 0, {}, interior),
    gold: material("#c9a25c", 0.32, 0.82, {}, interior),
    green: material("#2f8f5b", 0.6, 0, {}, interior),
  };

  if (detailed) {
    const woodMap = keep(canvasTexture(floorTextureCanvas("oak")));
    woodMap.wrapS = woodMap.wrapT = THREE.RepeatWrapping;
    const darkWood = keep(woodMap.clone());
    darkWood.needsUpdate = true;
    (mats.wood as THREE.MeshStandardMaterial).map = woodMap;
    (mats.wood as THREE.MeshStandardMaterial).color.set("#fff1da");
    (mats.dwood as THREE.MeshStandardMaterial).map = darkWood;
    (mats.dwood as THREE.MeshStandardMaterial).color.set("#a98466");
    const weave = keep(canvasTexture(weaveTextureCanvas(), false));
    weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
    for (const name of ["fab", "seat"] as const) {
      const item = mats[name] as THREE.MeshStandardMaterial;
      item.bumpMap = weave;
      item.bumpScale = 0.006;
    }
  }

  const bag: PartBag = {};
  const dummy = new THREE.Object3D();
  const add: (
    shape: Shape,
    materialName: string,
    x: number,
    y: number,
    base: number,
    width: number,
    depth: number,
    height: number,
    rotation?: number,
    yaw?: number,
  ) => void = (
    shape,
    materialName,
    x,
    y,
    base,
    width,
    depth,
    height,
    rotation = 0,
    yaw,
  ) => {
    if (width <= 0 || depth <= 0 || height <= 0) return;
    dummy.position.set(x - doc.W / 2, base + height / 2, y - doc.D / 2);
    dummy.rotation.set(0, yaw ?? (-rotation * Math.PI) / 2, 0);
    dummy.scale.set(width, height, depth);
    dummy.updateMatrix();
    const key = `${shape}:${materialName}`;
    (bag[key] ??= { shape, material: materialName, matrices: [] }).matrices.push(dummy.matrix.clone());
  };

  const height = 2.8;
  const fitted = new Set(doc.fit !== undefined ? doc.ents.filter((e) => /^f\d+$/.test(e.id)).map((e) => e.id) : []);
  const roomWall = new Map(doc.ents.filter(isRoom).map((e) => [e.id, e.wall]));
  const lowered = new Set<string>();
  for (const entity of doc.ents) {
    if (isRoom(entity)) continue;
    if (entity.on !== undefined && lowered.has(entity.on)) continue;
    const spec = furnitureSpec(entity);
    // Overhead services would hide the floor from above.
    if (spec.layer === "service" && spec.mount === "ceiling" && !interior) continue;
    const [sx, sy] = stretchOf(entity);
    const lift = spec.mount ? (entity.z ?? 0) : 0;
    if (spec.mount === "wall" && fitted.has(entity.id)) {
      // Items would float where the cutaway view lowers their wall.
      const behind = [entity.y, doc.W - entity.x, doc.D - entity.y, entity.x][Math.round(entity.r) % 4];
      const facade = !doc.shell && behind < 0.3;
      const low = facade && !(interior || topRender) && (entity.r === 1 || entity.r === 2);
      const cutaway = !detailed && !facade && entity.on !== undefined && roomWall.get(entity.on) === "solid";
      if ((low || cutaway) && Math.max(...spec.p.map((p) => p[4] + p[7])) > (low ? 0.4 : 1.35)) {
        lowered.add(entity.id);
        continue;
      }
    }
    for (const part of spec.p) {
      const [x, y] = turn(spec.stretch ? part[2] * sx : part[2], part[3] * sy, entity.r);
      const heightScale = !detailed && part[1] === "wall" ? 0.5 : 1;
      add(
        (part[0] === "c" || part[0] === "s" ? part[0] : "b") as Shape,
        part[1],
        entity.x + x,
        entity.y + y,
        part[4] + lift,
        part[5] * sx,
        part[6] * sy,
        part[7] * heightScale,
        entity.r,
      );
    }
  }

  for (const entity of doc.ents) {
    if (!isRoom(entity) || entity.wall === "open" || shellRoomOf(doc.shell, entity)) continue;
    const box = rect(entity);
    const door = doorAt(entity);
    const glass = entity.wall === "glass";
    const wallHeight = glass ? 2.7 : detailed ? 2.8 : 1.3;
    if (entity.poly && entity.poly.length >= 3) {
      for (let index = 0; index < entity.poly.length; index += 1) {
        const [x0, y0] = entity.poly[index];
        const [x1, y1] = entity.poly[(index + 1) % entity.poly.length];
        const length = Math.hypot(x1 - x0, y1 - y0);
        if (length < 0.08) continue;
        const [ux, uy] = [(x1 - x0) / length, (y1 - y0) / length];
        const wall = (name: string, from: number, to: number, base: number, partHeight: number, thickness: number) => {
          if (to - from > 0.02) add("b", name, x0 + (ux * (from + to)) / 2, y0 + (uy * (from + to)) / 2, base, to - from, thickness, partHeight, 0, -Math.atan2(uy, ux));
        };
        const along = (door.x - x0) * ux + (door.y - y0) * uy;
        const opens = along > 0 && along < length && Math.abs((door.y - y0) * ux - (door.x - x0) * uy) < 0.02;
        const half = (entity.dw ?? 0.9) / 2;
        const [left, right] = [Math.max(0, along - half), Math.min(length, along + half)];
        for (const [from, to] of opens ? [[0, left], [right, length]] : [[0, length]]) {
          wall(glass ? "glass" : "wall", from, to, glass ? 0.05 : 0, glass ? wallHeight - 0.1 : wallHeight, glass ? 0.03 : 0.12);
          if (glass) wall("dark", from, to, 0, 0.06, 0.06);
        }
        if (glass) wall("dark", 0, length, wallHeight - 0.06, 0.06, 0.06);
        else if (opens && detailed) wall("wall", left, right, 2.1, wallHeight - 2.1, 0.12);
      }
      continue;
    }
    const sides: Array<["n" | "s" | "e" | "w", boolean, number, number, number]> = [
      ["n", true, box.y, box.x, box.x + box.w],
      ["s", true, box.y + box.d, box.x, box.x + box.w],
      ["w", false, box.x, box.y, box.y + box.d],
      ["e", false, box.x + box.w, box.y, box.y + box.d],
    ];
    for (const [side, horizontal, across, start, stop] of sides) {
      if (across < 0.15 || across > (horizontal ? doc.D : doc.W) - 0.15) continue;
      const opening = side === entity.door ? (horizontal ? door.x : door.y) : null;
      const segments = opening == null ? [[start, stop]] : [[start, opening - 0.45], [opening + 0.45, stop]];
      const wall = (name: string, from: number, to: number, base: number, partHeight: number, thickness: number) => {
        if (horizontal) add("b", name, (from + to) / 2, across, base, to - from, thickness, partHeight);
        else add("b", name, across, (from + to) / 2, base, thickness, to - from, partHeight);
      };
      for (const [from, to] of segments) {
        if (to - from < 0.05) continue;
        if (glass) {
          wall("glass", from, to, 0.05, wallHeight - 0.1, 0.03);
          wall("dark", from, to, 0, 0.06, 0.06);
          const count = Math.max(1, Math.round((to - from) / 1.2));
          for (let i = 0; i <= count; i += 1) {
            const x = from + ((to - from) * i) / count;
            wall("dark", x - 0.02, x + 0.02, 0, wallHeight, 0.05);
          }
        } else {
          wall("wall", from, to, 0, wallHeight, 0.12);
        }
      }
      if (glass) wall("dark", start, stop, wallHeight - 0.06, 0.06, 0.06);
      else if (side === entity.door && detailed && opening != null) wall("wall", opening - 0.45, opening + 0.45, 2.1, wallHeight - 2.1, 0.12);
    }
  }

  const facade = (
    horizontal: boolean,
    across: number,
    start: number,
    stop: number,
    fullHeight: boolean,
    gap?: [number, number],
  ) => {
    const wall = (name: string, from: number, to: number, base: number, partHeight: number, thickness: number) => {
      if (horizontal) add("b", name, (from + to) / 2, across, base, to - from, thickness, partHeight);
      else add("b", name, across, (from + to) / 2, base, thickness, to - from, partHeight);
    };
    const spans = gap ? [[start, gap[0]], [gap[1], stop]] : [[start, stop]];
    if (!fullHeight) {
      for (const [from, to] of spans) wall("shell", from, to, 0, 0.35, 0.2);
      return;
    }
    for (const [from, to] of spans) {
      wall("shell", from, to, 0, 0.55, 0.2);
      wall("shell", from, to, 2.5, 0.3, 0.2);
      const count = Math.max(1, Math.round((to - from) / 3));
      for (let i = 0; i <= count; i += 1) {
        const x = clamp(from + ((to - from) * i) / count, from + 0.15, to - 0.15);
        wall("shell", x - 0.15, x + 0.15, 0.55, 1.95, 0.2);
      }
      wall("glass", from, to, 0.55, 1.95, 0.03);
    }
    if (gap) wall("shell", gap[0], gap[1], 2.5, 0.3, 0.2);
  };

  const exit: [number, number] = [doc.W / 2 - 0.9, doc.W / 2 + 0.9];
  if (doc.shell) raiseShell(scene, doc, doc.shell, mats, detailed, add);
  else {
    facade(true, -0.1, -0.2, doc.W + 0.2, true);
    facade(false, -0.1, 0, doc.D, true);
    facade(true, doc.D + 0.1, -0.2, doc.W + 0.2, interior || topRender, exit);
    facade(false, doc.W + 0.1, 0, doc.D, interior || topRender);
  }

  if (interior && doc.shell) {
    const voids = doc.shell.rooms.filter((room) => room.kind === "shaft" && /courtyard/i.test(room.name)).map((room) => room.ring);
    const ceiling = new THREE.Mesh(new THREE.ExtrudeGeometry(doc.shell.outline.map((ring) => shapeOf(doc, ring, voids)), { depth: 0.1, bevelEnabled: false }).rotateX(-Math.PI / 2), mats.ceil);
    ceiling.position.y = height;
    ceiling.castShadow = ceiling.receiveShadow = true;
    ceiling.userData.ceil = true;
    scene.add(ceiling);
  } else if (interior) {
    add("b", "ceil", doc.W / 2, doc.D / 2, height, doc.W + 0.4, doc.D + 0.4, 0.1);
  }

  if (detailed) addRenderDetail(doc, add, scene, mats, interior, keep);
  else addStudioFoliage(doc, add);

  const geometry = { b: kit.box, c: kit.cyl, s: kit.sph };
  for (const group of Object.values(bag)) {
    const mesh = new THREE.InstancedMesh(geometry[group.shape], mats[group.material] ?? mats.white, group.matrices.length);
    group.matrices.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = group.material !== "glass" && group.material !== "lamp";
    mesh.receiveShadow = group.material !== "lamp" && group.material !== "glass";
    mesh.frustumCulled = false;
    mesh.userData.ceil = group.material === "ceil";
    if (group.material === "glass") mesh.renderOrder = 2;
    scene.add(mesh);
  }

  const floorMap = keep(canvasTexture(floorTextureCanvas(look.floor)));
  floorMap.wrapS = floorMap.wrapT = THREE.RepeatWrapping;
  const tile = look.floor === "oak" || look.floor === "tiles" ? 2.4 : 2;
  // A plate of any shape carries its texture in metres.
  if (doc.shell) floorMap.repeat.set(1 / tile, 1 / tile);
  else floorMap.repeat.set(doc.W / tile, doc.D / tile);
  const floor = new THREE.Mesh(
    doc.shell ? new THREE.ShapeGeometry(doc.shell.outline.map((ring) => shapeOf(doc, ring, doc.shell!.rooms.filter((room) => room.kind === "shaft" && /courtyard/i.test(room.name)).map((room) => room.ring)))) : new THREE.PlaneGeometry(doc.W, doc.D),
    new THREE.MeshStandardMaterial({
      map: floorMap,
      color: "#d6d2cc",
      roughness: look.floor === "carpet" ? 1 : look.floor === "tiles" ? 0.25 : look.floor === "terrazzo" ? 0.38 : 0.42,
      metalness: look.floor === "tiles" || look.floor === "terrazzo" ? 0.08 : 0,
      envMapIntensity: 0.36,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.userData.kind = "floor";
  scene.add(floor);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(400, 400),
    material(detailed ? "#aeb8b4" : "#d3dbe1", 1, 0, {}, interior),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.06;
  ground.receiveShadow = true;
  ground.userData.kind = "ground";
  scene.add(ground);

  scene.add(new THREE.HemisphereLight(light, "#8d8a84", interior ? 0.42 : 0.24));
  const sun = new THREE.DirectionalLight("#fff0d8", interior ? 3.55 : 2.45);
  sun.position.set(-doc.W * 0.5, interior ? 11 : 24, -doc.D * 0.75);
  sun.castShadow = true;
  sun.shadow.mapSize.set(detailed ? 4096 : 2048, detailed ? 4096 : 2048);
  const bound = Math.hypot(doc.W, doc.D) / 2 + 2;
  Object.assign(sun.shadow.camera, { left: -bound, right: bound, top: bound, bottom: -bound, near: 1, far: 90 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 3;
  scene.add(sun);

  if (detailed && !interior) {
    const fill = new THREE.DirectionalLight("#dfe9f5", 0.55);
    fill.position.set(doc.W * 0.4, 16, doc.D * 0.55);
    scene.add(fill);
  }

  if (topRender) {
    sun.color.set(SUN_COLORS[look.light] ?? SUN_COLORS.neutral);
    sun.intensity = 2.1;
    sun.position.set(-doc.W * 0.5, 17, -doc.D * 0.62);
    for (let x = 0; x < 3; x += 1) {
      for (let y = 0; y < 2; y += 1) {
        const lamp = new THREE.PointLight(light, 1.1, doc.W * 0.42, 2);
        lamp.position.set(doc.W * (x / 3 - 1 / 3), 2.6, doc.D * (y / 2 - 0.25));
        scene.add(lamp);
      }
    }
  }
}

function addStudioFoliage(doc: LayoutDoc, add: (...args: [Shape, string, number, number, number, number, number, number, number?]) => void) {
  for (const entity of doc.ents) {
    if (entity.k !== "plant") continue;
    for (let i = 0; i < 16; i += 1) {
      const angle = i * 2.15;
      const radius = 0.08 + (i % 4) * 0.055;
      const [x, y] = turn(Math.cos(angle) * radius, Math.sin(angle) * radius, entity.r);
      add("s", i % 2 ? "leaf" : "leaf2", entity.x + x, entity.y + y, 0.48 + (i % 6) * 0.09, 0.26, 0.26, 0.18, entity.r);
    }
  }
}

function addRenderDetail(
  doc: LayoutDoc,
  add: (...args: [Shape, string, number, number, number, number, number, number, number?]) => void,
  scene: THREE.Scene,
  mats: Record<string, THREE.Material>,
  interior: boolean,
  keep: (texture: THREE.Texture) => THREE.Texture,
) {
  const screen = keep(canvasTexture(screenTextureCanvas()));
  const scr = mats.scr as THREE.MeshStandardMaterial;
  scr.emissive.set("#ffffff");
  scr.emissiveMap = screen;
  scr.emissiveIntensity = 0.55;
  scr.map = screen;

  const shadowMap = keep(canvasTexture(contactShadowCanvas()));
  const shadowMaterial = new THREE.MeshBasicMaterial({ map: shadowMap, transparent: true, opacity: 0.38, depthWrite: false });

  for (const entity of doc.ents) {
    if (!onFloor(entity)) continue;
    const spec = furnitureSpec(entity);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shadowMaterial.clone());
    shadow.rotation.set(-Math.PI / 2, 0, (-entity.r * Math.PI) / 2);
    shadow.position.set(entity.x - doc.W / 2, 0.018, entity.y - doc.D / 2);
    shadow.scale.set((entity.len || spec.w) * 1.15, spec.d * 1.15, 1);
    if (!spec.part) scene.add(shadow);

    const at = (shape: Shape, materialName: string, x: number, y: number, base: number, width: number, depth: number, height: number) => {
      const [u, v] = turn(x, y, entity.r);
      add(shape, materialName, entity.x + u, entity.y + v, base, width, depth, height, entity.r);
    };
    const chairX = (x: number, y: number) => {
      for (const offset of [-0.27, 0.27]) {
        at("b", "dark", x + offset, y, 0.5, 0.04, 0.04, 0.17);
        at("b", "dark", x + offset, y, 0.67, 0.06, 0.3, 0.035);
      }
      for (let arm = 0; arm < 5; arm += 1) {
        const angle = arm * 1.2566;
        at("c", "dark", x + Math.cos(angle) * 0.25, y + Math.sin(angle) * 0.25, 0, 0.07, 0.07, 0.06);
      }
    };
    if (entity.k === "desk") chairX(0, 0.32);
    if (entity.k === "exec") chairX(0, -0.85);
    if (entity.k === "recep") {
      for (let k = 0; k < 24; k += 1) at("b", "wood", -1.35 + k * 0.117, 0.663, 0.05, 0.045, 0.02, 0.95);
    }
    if (entity.k === "plant") {
      for (let k = 0; k < 22; k += 1) {
        const angle = k * 2.4;
        const radius = 0.14 + (k % 4) * 0.07;
        at("s", k % 2 ? "leaf" : "leaf2", Math.cos(angle) * radius, Math.sin(angle) * radius, 0.6 + (k % 7) * 0.13, 0.2, 0.2, 0.13);
      }
    }
  }

  if (!interior) return;
  const city = keep(canvasTexture(cityTextureCanvas()));
  const radius = Math.hypot(doc.W, doc.D) + 12;
  const skyline = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, 26, 48, 1, true),
    new THREE.MeshBasicMaterial({ map: city, side: THREE.BackSide }),
  );
  skyline.position.y = 7;
  skyline.userData.kind = "skyline";
  scene.add(skyline);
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
  applyStudioRenderer(renderer);
  renderer.toneMappingExposure = studioExposure(false);
  renderer.setPixelRatio(1);
  renderer.setSize(pixelW, pixelH, false);
  const scene = new THREE.Scene();
  scene.environment = makeStudioEnvironment(renderer);
  populateStudioScene(scene, doc, look, mode, { top: mode });
  const camera = new THREE.OrthographicCamera(-view.w / 2, view.w / 2, view.h / 2, -view.h / 2, 1, 120);
  const cz = 0.7;
  camera.position.set(0, 60, cz);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, cz);
  renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL("image/png");
  disposeStudioScene(scene);
  renderer.dispose();
  return url;
}

export function disposeStudioScene(scene: THREE.Scene, keepEnvironment = false) {
  const kit = scene.userData.kit as { box: THREE.BufferGeometry; cyl: THREE.BufferGeometry; sph: THREE.BufferGeometry } | undefined;
  const textures = (scene.userData.textures as THREE.Texture[] | undefined) ?? [];
  const seen = new Set<THREE.Material>();
  while (scene.children.length) {
    const child = scene.children[0];
    scene.remove(child);
    child.traverse((node) => {
      if (node instanceof THREE.InstancedMesh) node.dispose();
      if (node instanceof THREE.DirectionalLight || node instanceof THREE.SpotLight || node instanceof THREE.PointLight) {
        node.shadow.map?.dispose();
      }
      if (!(node instanceof THREE.Mesh) && !(node instanceof THREE.InstancedMesh)) return;
      if (node.geometry && node.geometry !== kit?.box && node.geometry !== kit?.cyl && node.geometry !== kit?.sph) {
        node.geometry.dispose();
      }
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const item of materials) {
        if (!item || seen.has(item)) continue;
        seen.add(item);
        item.dispose();
      }
    });
  }
  kit?.box.dispose();
  kit?.cyl.dispose();
  kit?.sph.dispose();
  for (const texture of textures) texture.dispose();
  if (scene.environment && !keepEnvironment) scene.environment.dispose();
  scene.environment = null;
  scene.userData = {};
}
