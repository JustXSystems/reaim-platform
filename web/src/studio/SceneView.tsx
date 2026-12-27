"use client";

import { useEffect, useRef } from "react";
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

export function SceneView({
  doc,
  look,
  mode = "3d",
  camera: preset = "air",
  canvasRef,
}: {
  doc: LayoutDoc;
  look: Look;
  mode?: "3d" | "render";
  camera?: "desk" | "rec" | "meet" | "cabin" | "pantry" | "lounge" | "air";
  canvasRef?: { current: HTMLCanvasElement | null };
}) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(node.clientWidth, node.clientHeight);
    renderer.shadowMap.enabled = true;
    node.replaceChildren(renderer.domElement);
    if (canvasRef) canvasRef.current = renderer.domElement;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(mode === "render" ? "#cfe0ea" : "#d7dee6");
    const camera = new THREE.PerspectiveCamera(mode === "render" ? 50 : 42, node.clientWidth / Math.max(node.clientHeight, 1), 0.05, 300);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8aa0b5, 1.1));
    const sun = new THREE.DirectionalLight(0xfff2dd, 1.2);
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
          const segments = opening == null ? [[start, stop]] : [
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

    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      renderer.render(scene, camera);
    };
    draw();

    const onResize = () => {
      const width = node.clientWidth;
      const height = node.clientHeight;
      camera.aspect = width / Math.max(height, 1);
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    };
    const observer = new ResizeObserver(onResize);
    observer.observe(node);

    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let theta = 0.7;
    let phi = mode === "render" ? 0.18 : 0.85;
    let radius = mode === "render" ? 8 : Math.max(doc.W, doc.D) * 1.3;
    const pointers = new Map<number, [number, number]>();
    let pinch = 0;
    const zoomBy = (factor: number) => {
      radius = Math.min(90, Math.max(mode === "render" ? 2 : 8, radius * factor));
      place();
    };
    const roomKind = { rec: "reception", meet: "meeting", cabin: "cabin", pantry: "pantry", lounge: "lounge" } as const;
    const place = () => {
      if (preset === "air") {
        camera.position.set(Math.sin(theta) * Math.cos(phi) * radius, Math.sin(phi) * radius, Math.cos(theta) * Math.cos(phi) * radius);
        camera.lookAt(0, 0.4, 0);
        return;
      }
      if (preset !== "desk") {
        const room = doc.ents.find((entity) => entity.k === roomKind[preset] && isRoom(entity));
        if (room && isRoom(room)) {
          camera.position.set(room.x - doc.W / 2, 1.65, room.y - doc.D / 2 + 0.4);
          camera.lookAt(room.x - doc.W / 2, 1.4, room.y - doc.D / 2 - 1.2);
          return;
        }
      }
      camera.position.set(Math.sin(theta) * radius, 1.6, Math.cos(theta) * radius);
      camera.lookAt(0, 1.4, 0);
    };
    place();
    const down = (event: PointerEvent) => {
      pointers.set(event.pointerId, [event.clientX, event.clientY]);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = Math.hypot(a[0] - b[0], a[1] - b[1]);
        dragging = false;
        return;
      }
      dragging = true;
      lastX = event.clientX;
      lastY = event.clientY;
    };
    const move = (event: PointerEvent) => {
      if (pointers.has(event.pointerId)) pointers.set(event.pointerId, [event.clientX, event.clientY]);
      if (pointers.size === 2 && pinch) {
        const [a, b] = [...pointers.values()];
        const length = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (length) zoomBy(pinch / length);
        pinch = length;
        return;
      }
      if (!dragging) return;
      theta -= (event.clientX - lastX) * 0.006;
      if (preset === "air") phi = Math.min(1.4, Math.max(0.15, phi - (event.clientY - lastY) * 0.005));
      lastX = event.clientX;
      lastY = event.clientY;
      place();
    };
    const up = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      if (pointers.size < 2) pinch = 0;
      dragging = false;
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomBy(Math.exp(event.deltaY * 0.0015));
    };
    renderer.domElement.addEventListener("pointerdown", down);
    renderer.domElement.addEventListener("pointermove", move);
    renderer.domElement.addEventListener("pointerup", up);
    renderer.domElement.addEventListener("pointercancel", up);
    renderer.domElement.addEventListener("wheel", wheel, { passive: false });

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      renderer.dispose();
      if (canvasRef) canvasRef.current = null;
      node.replaceChildren();
    };
  }, [canvasRef, doc, look, mode, preset]);

  return <div ref={host} style={{ width: "100%", height: "100%" }} />;
}
