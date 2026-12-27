"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { ACCENTS, isRoom, ROOMS } from "./catalog";
import { rect } from "./geometry";
import type { LayoutDoc, Look } from "./types";

export function SceneView({
  doc,
  look,
  mode = "3d",
  canvasRef,
}: {
  doc: LayoutDoc;
  look: Look;
  mode?: "3d" | "render";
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
    const camera = new THREE.PerspectiveCamera(42, node.clientWidth / Math.max(node.clientHeight, 1), 0.1, 200);
    camera.position.set(doc.W * 0.7, Math.max(doc.W, doc.D) * 0.7, doc.D * 0.9);
    camera.lookAt(0, 0, 0);

    scene.add(new THREE.HemisphereLight(0xffffff, 0x8aa0b5, 1.1));
    const sun = new THREE.DirectionalLight(0xfff2dd, 1.2);
    sun.position.set(12, 18, 8);
    sun.castShadow = true;
    scene.add(sun);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(doc.W, doc.D),
      new THREE.MeshStandardMaterial({ color: look.floor === "oak" ? "#c8a36a" : look.floor === "carpet" ? "#6d7680" : "#d8d2c6" }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const accent = new THREE.Color(ACCENTS[look.acc]);
    for (const entity of doc.ents) {
      const box = rect(entity);
      if (isRoom(entity)) {
        const room = new THREE.Mesh(
          new THREE.BoxGeometry(box.w, 2.7, box.d),
          new THREE.MeshStandardMaterial({
            color: ROOMS[entity.k].c,
            transparent: true,
            opacity: entity.wall === "open" ? 0.18 : 0.35,
          }),
        );
        room.position.set(entity.x - doc.W / 2, 1.35, entity.y - doc.D / 2);
        scene.add(room);
        continue;
      }
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(box.w * 0.92, entity.k === "plant" ? 1.1 : entity.k.startsWith("p") ? 2.4 : 0.8, box.d * 0.92),
        new THREE.MeshStandardMaterial({ color: entity.k === "plant" ? "#629d87" : accent }),
      );
      mesh.position.set(entity.x - doc.W / 2, entity.k.startsWith("p") ? 1.2 : 0.4, entity.y - doc.D / 2);
      mesh.castShadow = true;
      scene.add(mesh);
    }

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
    const place = () => {
      if (mode === "render") {
        camera.position.set(Math.sin(theta) * radius, 1.6, Math.cos(theta) * radius);
        camera.lookAt(0, 1.4, 0);
        return;
      }
      camera.position.set(Math.sin(theta) * Math.cos(phi) * radius, Math.sin(phi) * radius, Math.cos(theta) * Math.cos(phi) * radius);
      camera.lookAt(0, 0.4, 0);
    };
    place();
    const down = (event: PointerEvent) => {
      dragging = true;
      lastX = event.clientX;
      lastY = event.clientY;
    };
    const move = (event: PointerEvent) => {
      if (!dragging) return;
      theta -= (event.clientX - lastX) * 0.006;
      phi = Math.min(1.4, Math.max(0.15, phi - (event.clientY - lastY) * 0.005));
      lastX = event.clientX;
      lastY = event.clientY;
      place();
    };
    const up = () => {
      dragging = false;
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      radius = Math.min(90, Math.max(mode === "render" ? 2 : 8, radius * Math.exp(event.deltaY * 0.0015)));
      place();
    };
    renderer.domElement.addEventListener("pointerdown", down);
    renderer.domElement.addEventListener("pointermove", move);
    renderer.domElement.addEventListener("pointerup", up);
    renderer.domElement.addEventListener("wheel", wheel, { passive: false });

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      renderer.dispose();
      if (canvasRef) canvasRef.current = null;
      node.replaceChildren();
    };
  }, [canvasRef, doc, look, mode]);

  return <div ref={host} style={{ width: "100%", height: "100%" }} />;
}
