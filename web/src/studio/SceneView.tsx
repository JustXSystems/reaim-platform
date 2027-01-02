"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import * as THREE from "three";
import { clamp, isRoom } from "./catalog";
import { formatPlanArea, type PlanUnits } from "./planUnits";
import { pointInPolygon, roomArea } from "./roomShape";
import { applyStudioRenderer, disposeStudioScene, makeStudioEnvironment, populateStudioScene, studioExposure } from "./sceneGraph";
import { shellRoomOf } from "./shell";
import type { LayoutDoc, Look } from "./types";

type CameraId = "desk" | "rec" | "meet" | "cabin" | "pantry" | "lounge" | "air";

type OrbitState = {
  theta: number;
  phi: number;
  radius: number;
  tx: number;
  ty: number;
  tz: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  dragging: boolean;
  lastX: number;
  lastY: number;
  pinch: number;
  pointers: Map<number, [number, number]>;
};

function placeCamera(camera: THREE.PerspectiveCamera, preset: CameraId, current: OrbitState, width: number, height: number) {
  const aspect = width / Math.max(height, 1);
  camera.aspect = aspect;
  camera.fov = preset === "air" ? 38 : width < height ? 75 : 62;
  camera.updateProjectionMatrix();
  if (preset === "air") {
    const rise = Math.sin(current.phi);
    camera.position.set(
      current.tx + current.radius * rise * Math.sin(current.theta),
      current.ty + current.radius * Math.cos(current.phi),
      current.tz + current.radius * rise * Math.cos(current.theta),
    );
    camera.lookAt(current.tx, current.ty, current.tz);
    return;
  }
  camera.position.set(current.x, current.y, current.z);
  camera.rotation.set(current.pitch, current.yaw, 0, "YXZ");
}

function sceneRooms(doc: LayoutDoc) {
  if (doc.shell) {
    return doc.shell.rooms
      .filter((room) => room.kind !== "shaft")
      .map((room) => {
        const entity = doc.ents.find((item) => isRoom(item) && shellRoomOf(doc.shell, item) === room);
        return { name: entity?.name || room.name, area: room.area, at: room.at };
      });
  }
  return doc.ents.filter(isRoom).map((entity) => ({
    name: entity.name || "Room",
    area: roomArea(entity),
    at: [entity.x + (entity.w ?? 0) / 2, entity.y + (entity.d ?? 0) / 2] as [number, number],
  }));
}

function frameCamera(doc: LayoutDoc, preset: CameraId, current: OrbitState, aspect: number) {
  if (preset === "air") {
    current.theta = 0.5;
    current.phi = 0.78;
    current.radius = Math.max(doc.W / Math.min(aspect, 1.7), doc.D) * 1.85;
    current.tx = 0;
    current.ty = 0;
    current.tz = 0.4;
    return;
  }
  const look = (x: number, y: number, z: number, lx: number, lz: number, pitch = -0.08) => {
    current.x = x - doc.W / 2;
    current.y = y;
    current.z = z - doc.D / 2;
    current.yaw = Math.atan2(x - lx, z - lz);
    current.pitch = pitch;
  };
  const { shell } = doc;
  if (shell) {
    // Stand inside the real room, against the far end of its long side.
    const kinds: Partial<Record<CameraId, string>> = { rec: "reception", meet: "meeting", cabin: "cabin", pantry: "pantry", lounge: "lounge" };
    const room = shell.rooms.find((item) => item.kind === kinds[preset]) ?? shell.rooms.find((item) => item.kind === "reception") ?? shell.rooms[0];
    if (room) {
      const [dx, dy] = [Math.cos(room.angle), Math.sin(room.angle)];
      let back = 0;
      while (back < 12 && pointInPolygon([room.at[0] + dx * (back + 0.8), room.at[1] + dy * (back + 0.8)], room.ring)) back += 0.2;
      return look(room.at[0] + dx * back, 1.65, room.at[1] + dy * back, room.at[0] - dx, room.at[1] - dy, -0.1);
    }
  }
  const find = (kind: string) => doc.ents.find((entity) => entity.k === kind && "w" in entity && "d" in entity);
  if (preset === "rec") {
    const room = find("reception");
    if (room && room.w && room.d) return look(room.x + room.w * 0.32, 1.6, room.y + 1.6, room.x - room.w * 0.2, room.y - 2.4);
  }
  if (preset === "meet") {
    const room = find("meeting");
    if (room && room.w && room.d) return look(room.x + room.w / 2 - 0.4, 1.65, room.y + room.d / 2 - 0.35, room.x - room.w * 0.25, room.y - 0.6, -0.16);
  }
  if (preset === "cabin" || preset === "pantry" || preset === "lounge") {
    const room = find(preset);
    if (room && room.w && room.d) {
      const north = room.door === "n";
      return look(
        room.x + room.w / 2 - 0.4,
        1.65,
        room.y + (north ? -1 : 1) * (room.d / 2 - 0.4),
        room.x - room.w * 0.2,
        room.y + (north ? 1 : -1) * room.d * 0.2,
        -0.2,
      );
    }
  }
  look(doc.W - 1, 1.75, doc.D - 4.7, doc.W * 0.3, doc.D * 0.42, -0.13);
}

export type SceneViewHandle = {
  reset: () => void;
};

export const SceneView = forwardRef<
  SceneViewHandle,
  {
    doc: LayoutDoc;
    look: Look;
    mode?: "3d" | "render";
    camera?: CameraId;
    canvasRef?: { current: HTMLCanvasElement | null };
    units?: PlanUnits;
    labels?: boolean;
  }
>(function SceneView({ doc, look, mode = "3d", camera: preset = "air", canvasRef, units = "m", labels = false }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const tagsRef = useRef<HTMLDivElement>(null);
  const labelState = useRef({ doc, units, labels });
  labelState.current = { doc, units, labels };
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const envRef = useRef<THREE.Texture | null>(null);
  const framed = useRef({ mode: "", preset: "", reset: 0 });
  const floor = useRef({ W: doc.W, D: doc.D });
  const [resetCount, setResetCount] = useState(0);
  floor.current = { W: doc.W, D: doc.D };

  useImperativeHandle(ref, () => ({
    reset: () => setResetCount((count) => count + 1),
  }));
  const state = useRef<OrbitState>({
    theta: 0.5,
    phi: 0.78,
    radius: 30,
    tx: 0,
    ty: 0,
    tz: 0.4,
    x: 0,
    y: 1.6,
    z: 0,
    yaw: 0,
    pitch: -0.08,
    dragging: false,
    lastX: 0,
    lastY: 0,
    pinch: 0,
    pointers: new Map<number, [number, number]>(),
  });

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    applyStudioRenderer(renderer);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(node.clientWidth, node.clientHeight);
    node.replaceChildren(renderer.domElement);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    rendererRef.current = renderer;
    if (canvasRef) canvasRef.current = renderer.domElement;

    const camera = new THREE.PerspectiveCamera(38, node.clientWidth / Math.max(node.clientHeight, 1), 0.05, 300);
    cameraRef.current = camera;
    sceneRef.current = new THREE.Scene();
    envRef.current = makeStudioEnvironment(renderer);

    let frame = 0;
    const paintTags = () => {
      const overlay = tagsRef.current;
      const camera = cameraRef.current;
      const { doc: currentDoc, units: currentUnits, labels: showLabels } = labelState.current;
      if (!overlay) return;
      if (!showLabels || !camera) {
        overlay.replaceChildren();
        return;
      }
      const width = overlay.clientWidth;
      const height = overlay.clientHeight;
      if (!width || !height) return;
      const used: Array<[number, number, number]> = [];
      const nodes: HTMLSpanElement[] = [];
      for (const room of [...sceneRooms(currentDoc)].sort((left, right) => right.area - left.area)) {
        const point = new THREE.Vector3(room.at[0] - currentDoc.W / 2, 2.6, room.at[1] - currentDoc.D / 2);
        point.project(camera);
        if (point.z < -1 || point.z > 1) continue;
        const x = ((point.x + 1) / 2) * width;
        const y = ((1 - point.y) / 2) * height;
        const text = `${room.name} · ${formatPlanArea(room.area, currentUnits)}`;
        const bw = text.length * 6.4 + 18;
        if (x < bw / 2 || y < 10 || x > width - bw / 2 || y > height - 10) continue;
        if (used.some((item) => Math.abs(item[0] - x) < (item[2] + bw) / 2 && Math.abs(item[1] - y) < 20)) continue;
        used.push([x, y, bw]);
        const tag = document.createElement("span");
        tag.textContent = text;
        tag.style.left = `${x | 0}px`;
        tag.style.top = `${y | 0}px`;
        nodes.push(tag);
        if (used.length > 45) break;
      }
      overlay.replaceChildren(...nodes);
    };
    const draw = () => {
      frame = requestAnimationFrame(draw);
      if (sceneRef.current && cameraRef.current) renderer.render(sceneRef.current, cameraRef.current);
      paintTags();
    };
    draw();

    const onResize = () => {
      const width = node.clientWidth;
      const height = node.clientHeight;
      renderer.setSize(width, height);
      placeCamera(camera, preset, state.current, width, height);
    };
    const observer = new ResizeObserver(onResize);
    observer.observe(node);

    const zoomBy = (factor: number) => {
      const current = state.current;
      if (preset === "air") {
        current.radius = clamp(current.radius * factor, 5, 90);
      } else {
        const step = (1 - factor) * 6;
        current.x = clamp(current.x - Math.sin(current.yaw) * step, -floor.current.W / 2 + 0.4, floor.current.W / 2 - 0.4);
        current.z = clamp(current.z - Math.cos(current.yaw) * step, -floor.current.D / 2 + 0.4, floor.current.D / 2 - 0.4);
      }
      placeCamera(camera, preset, current, node.clientWidth, node.clientHeight);
    };

    const down = (event: PointerEvent) => {
      const current = state.current;
      renderer.domElement.setPointerCapture(event.pointerId);
      current.pointers.set(event.pointerId, [event.clientX, event.clientY]);
      if (current.pointers.size === 2) {
        const [a, b] = [...current.pointers.values()];
        current.pinch = Math.hypot(a[0] - b[0], a[1] - b[1]);
        current.dragging = false;
        return;
      }
      current.dragging = true;
      current.lastX = event.clientX;
      current.lastY = event.clientY;
    };
    const move = (event: PointerEvent) => {
      const current = state.current;
      if (current.pointers.has(event.pointerId)) current.pointers.set(event.pointerId, [event.clientX, event.clientY]);
      if (current.pointers.size === 2 && current.pinch) {
        const [a, b] = [...current.pointers.values()];
        const length = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (length) zoomBy(current.pinch / length);
        current.pinch = length;
        return;
      }
      if (!current.dragging) return;
      if (preset === "air") {
        current.theta -= (event.clientX - current.lastX) * 0.006;
        current.phi = clamp(current.phi - (event.clientY - current.lastY) * 0.005, 0.08, 1.45);
      } else {
        current.yaw += (event.clientX - current.lastX) * 0.004;
        current.pitch = clamp(current.pitch + (event.clientY - current.lastY) * 0.003, -0.7, 0.7);
      }
      current.lastX = event.clientX;
      current.lastY = event.clientY;
      placeCamera(camera, preset, current, node.clientWidth, node.clientHeight);
    };
    const up = (event: PointerEvent) => {
      const current = state.current;
      current.pointers.delete(event.pointerId);
      if (current.pointers.size < 2) current.pinch = 0;
      current.dragging = false;
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomBy(Math.exp(clamp(event.deltaY, -120, 120) * 0.0015));
    };
    renderer.domElement.addEventListener("pointerdown", down);
    renderer.domElement.addEventListener("pointermove", move);
    renderer.domElement.addEventListener("pointerup", up);
    renderer.domElement.addEventListener("pointercancel", up);
    renderer.domElement.addEventListener("wheel", wheel, { passive: false });
    placeCamera(camera, preset, state.current, node.clientWidth, node.clientHeight);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      renderer.domElement.removeEventListener("pointerdown", down);
      renderer.domElement.removeEventListener("pointermove", move);
      renderer.domElement.removeEventListener("pointerup", up);
      renderer.domElement.removeEventListener("pointercancel", up);
      renderer.domElement.removeEventListener("wheel", wheel);
      if (sceneRef.current) disposeStudioScene(sceneRef.current, true);
      envRef.current?.dispose();
      envRef.current = null;
      renderer.dispose();
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      framed.current = { mode: "", preset: "", reset: 0 };
      if (canvasRef) canvasRef.current = null;
      node.replaceChildren();
    };
  }, [canvasRef, mode, preset]);

  useEffect(() => {
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const renderer = rendererRef.current;
    const node = host.current;
    if (!scene || !camera || !renderer || !node) return;
    disposeStudioScene(scene, true);
    populateStudioScene(scene, doc, look, mode, { interior: mode === "render" && preset !== "air" });
    if (envRef.current) scene.environment = envRef.current;
    renderer.toneMappingExposure = studioExposure(mode === "render" && preset !== "air");
    renderer.shadowMap.needsUpdate = true;
    const current = state.current;
    if (framed.current.mode !== mode || framed.current.preset !== preset || framed.current.reset !== resetCount) {
      framed.current = { mode, preset, reset: resetCount };
      frameCamera(doc, preset, current, node.clientWidth / Math.max(node.clientHeight, 1));
    }
    placeCamera(camera, preset, current, node.clientWidth, node.clientHeight);
  }, [doc, look, mode, preset, resetCount]);

  if (!labels) return <div ref={host} style={{ width: "100%", height: "100%" }} />;
  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <div ref={host} style={{ width: "100%", height: "100%" }} />
      <div ref={tagsRef} className="tags" aria-hidden="true" style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "hidden" }} />
    </div>
  );
});
