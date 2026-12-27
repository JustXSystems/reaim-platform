"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { isRoom } from "./catalog";
import { populateStudioScene } from "./sceneGraph";
import type { LayoutDoc, Look } from "./types";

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
    populateStudioScene(scene, doc, look, mode);
    const camera = new THREE.PerspectiveCamera(mode === "render" ? 50 : 42, node.clientWidth / Math.max(node.clientHeight, 1), 0.05, 300);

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
