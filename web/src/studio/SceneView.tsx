"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import * as THREE from "three";
import { isRoom } from "./catalog";
import { populateStudioScene } from "./sceneGraph";
import type { LayoutDoc, Look } from "./types";

type CameraId = "desk" | "rec" | "meet" | "cabin" | "pantry" | "lounge" | "air";

function disposeScene(scene: THREE.Scene) {
  while (scene.children.length) {
    const child = scene.children[0];
    scene.remove(child);
    child.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        node.geometry.dispose();
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        for (const item of materials) item.dispose();
      }
    });
  }
}

function placeCamera(
  camera: THREE.PerspectiveCamera,
  preset: CameraId,
  current: {
    theta: number;
    phi: number;
    radius: number;
    yaw: number;
    pitch: number;
    eye: THREE.Vector3;
  },
) {
  if (preset === "air") {
    camera.position.set(
      Math.sin(current.theta) * Math.cos(current.phi) * current.radius,
      Math.sin(current.phi) * current.radius,
      Math.cos(current.theta) * Math.cos(current.phi) * current.radius,
    );
    camera.lookAt(0, 0.4, 0);
    return;
  }
  camera.position.copy(current.eye);
  camera.lookAt(
    current.eye.x + Math.sin(current.yaw) * Math.cos(current.pitch),
    current.eye.y + Math.sin(current.pitch),
    current.eye.z + Math.cos(current.yaw) * Math.cos(current.pitch),
  );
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
  }
>(function SceneView({ doc, look, mode = "3d", camera: preset = "air", canvasRef }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const framed = useRef({ mode: "", preset: "", reset: 0 });
  const [resetCount, setResetCount] = useState(0);

  useImperativeHandle(ref, () => ({
    reset: () => setResetCount((count) => count + 1),
  }));
  const state = useRef({
    theta: 0.7,
    phi: 0.85,
    radius: 18,
    yaw: Math.PI,
    pitch: -0.08,
    eye: new THREE.Vector3(0, 1.6, 0),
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
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(node.clientWidth, node.clientHeight);
    renderer.shadowMap.enabled = true;
    node.replaceChildren(renderer.domElement);
    rendererRef.current = renderer;
    if (canvasRef) canvasRef.current = renderer.domElement;

    const camera = new THREE.PerspectiveCamera(42, node.clientWidth / Math.max(node.clientHeight, 1), 0.05, 300);
    cameraRef.current = camera;
    sceneRef.current = new THREE.Scene();

    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      if (sceneRef.current && cameraRef.current) renderer.render(sceneRef.current, cameraRef.current);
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

    const zoomBy = (factor: number) => {
      const current = state.current;
      if (preset === "air" || mode !== "render") {
        current.radius = Math.min(90, Math.max(mode === "render" ? 2 : 8, current.radius * factor));
      } else {
        const forward = new THREE.Vector3(Math.sin(current.yaw), Math.sin(current.pitch), Math.cos(current.yaw)).normalize();
        current.eye.addScaledVector(forward, (1 - factor) * 2.4);
        current.eye.y = Math.min(2.4, Math.max(1.2, current.eye.y));
      }
      placeCamera(camera, preset, current);
    };

    const down = (event: PointerEvent) => {
      const current = state.current;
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
        current.phi = Math.min(1.4, Math.max(0.15, current.phi - (event.clientY - current.lastY) * 0.005));
      } else {
        current.yaw -= (event.clientX - current.lastX) * 0.006;
        current.pitch = Math.min(0.7, Math.max(-0.7, current.pitch - (event.clientY - current.lastY) * 0.005));
      }
      current.lastX = event.clientX;
      current.lastY = event.clientY;
      placeCamera(camera, preset, current);
    };
    const up = (event: PointerEvent) => {
      const current = state.current;
      current.pointers.delete(event.pointerId);
      if (current.pointers.size < 2) current.pinch = 0;
      current.dragging = false;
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
    placeCamera(camera, preset, state.current);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      renderer.domElement.removeEventListener("pointerdown", down);
      renderer.domElement.removeEventListener("pointermove", move);
      renderer.domElement.removeEventListener("pointerup", up);
      renderer.domElement.removeEventListener("pointercancel", up);
      renderer.domElement.removeEventListener("wheel", wheel);
      if (sceneRef.current) disposeScene(sceneRef.current);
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
    if (!scene || !camera) return;
    disposeScene(scene);
    populateStudioScene(scene, doc, look, mode);
    camera.fov = mode === "render" ? 50 : 42;
    camera.updateProjectionMatrix();
    const current = state.current;
    if (framed.current.mode !== mode || framed.current.preset !== preset || framed.current.reset !== resetCount) {
      framed.current = { mode, preset, reset: resetCount };
      current.theta = 0.7;
      current.phi = mode === "render" ? 0.18 : 0.85;
      current.radius = mode === "render" ? 8 : Math.max(doc.W, doc.D) * 1.3;
      current.yaw = Math.PI;
      current.pitch = -0.08;
      const roomKind = { rec: "reception", meet: "meeting", cabin: "cabin", pantry: "pantry", lounge: "lounge" } as const;
      if (preset !== "air" && preset !== "desk") {
        const room = doc.ents.find((entity) => entity.k === roomKind[preset] && isRoom(entity));
        if (room && isRoom(room)) current.eye.set(room.x - doc.W / 2, 1.65, room.y - doc.D / 2 + 0.4);
        else current.eye.set(Math.sin(current.theta) * current.radius, 1.6, Math.cos(current.theta) * current.radius);
      } else if (preset === "desk") {
        current.eye.set(Math.sin(current.theta) * current.radius, 1.6, Math.cos(current.theta) * current.radius);
      }
    }
    placeCamera(camera, preset, current);
  }, [doc, look, mode, preset, resetCount]);

  return <div ref={host} style={{ width: "100%", height: "100%" }} />;
});
