import * as THREE from "three";
import type { FloorId } from "./types";

export function makeCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function canvasTexture(canvas: HTMLCanvasElement, srgb = true) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function seeded(start = 7) {
  let seed = start;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

export function floorTextureCanvas(kind: FloorId | string) {
  const canvas = makeCanvas(512, 512);
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  const random = seeded();

  if (kind === "oak") {
    for (let row = 0; row < 8; row += 1) {
      for (let col = -1; col < 3; col += 1) {
        const x = col * 256 + ((row * 97) % 256);
        const lift = random() * 9;
        context.fillStyle = `hsl(${31 + random() * 4} 38% ${62 + lift}%)`;
        context.fillRect(x, row * 64, 256, 64);
        for (let grain = 0; grain < 9; grain += 1) {
          context.fillStyle = `hsla(28 40% 40%/${0.05 + random() * 0.07})`;
          context.fillRect(x, row * 64 + random() * 64, 256, 1 + random() * 2);
        }
        context.fillStyle = "hsla(28 30% 30%/.45)";
        context.fillRect(x, row * 64, 256, 1.5);
        context.fillRect(x, row * 64, 1.5, 64);
      }
    }
    return canvas;
  }

  if (kind === "carpet") {
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 4; x += 1) {
        context.fillStyle = `hsl(208 9% ${46 + ((x * 7 + y * 3) % 5) * 2}%)`;
        context.fillRect(x * 128, y * 128, 128, 128);
      }
    }
    for (let i = 0; i < 14000; i += 1) {
      context.fillStyle = `rgba(${random() > 0.5 ? "255,255,255" : "0,0,0"},.07)`;
      context.fillRect(random() * 512, random() * 512, 2, 2);
    }
    return canvas;
  }

  if (kind === "tiles") {
    context.fillStyle = "#a8a49c";
    context.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 4; x += 1) {
        context.fillStyle = `hsl(36 14% ${80 + random() * 5}%)`;
        context.fillRect(x * 128 + 2, y * 128 + 2, 124, 124);
        for (let i = 0; i < 120; i += 1) {
          context.fillStyle = `rgba(120,110,95,${0.03 + random() * 0.06})`;
          context.fillRect(x * 128 + 4 + random() * 116, y * 128 + 4 + random() * 116, 1 + random() * 5, 1 + random() * 2);
        }
      }
    }
    return canvas;
  }

  context.fillStyle = "#dcd9d2";
  context.fillRect(0, 0, 512, 512);
  const chips = ["#b9b2a4", "#8f8c85", "#c9a77d", "#f3f1ec", "#7f9188"];
  for (let i = 0; i < 1500; i += 1) {
    context.fillStyle = chips[i % chips.length];
    context.beginPath();
    context.ellipse(random() * 512, random() * 512, 1 + random() * 5, 1 + random() * 4, random() * 3, 0, 7);
    context.fill();
  }
  return canvas;
}

export function weaveTextureCanvas() {
  return floorTextureCanvas("carpet");
}

export function screenTextureCanvas() {
  const canvas = makeCanvas(256, 160);
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  context.fillStyle = "#1d3a5c";
  context.fillRect(0, 0, 256, 160);
  context.fillStyle = "#eef2f6";
  context.fillRect(14, 14, 228, 132);
  context.fillStyle = "#3d6690";
  context.fillRect(14, 14, 228, 18);
  for (let i = 0; i < 6; i += 1) {
    context.fillStyle = i % 3 ? "#9aa7b3" : "#e8a44e";
    context.fillRect(26, 44 + i * 16, 70 + ((i * 47) % 130), 7);
  }
  return canvas;
}

export function contactShadowCanvas() {
  const canvas = makeCanvas(128, 128);
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  context.shadowColor = "#000";
  context.shadowBlur = 22;
  context.shadowOffsetX = 200;
  context.fillStyle = "#000";
  context.fillRect(-176, 24, 80, 80);
  return canvas;
}

export function cityTextureCanvas() {
  const canvas = makeCanvas(1024, 256);
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  const gradient = context.createLinearGradient(0, 0, 0, 256);
  gradient.addColorStop(0, "#8fbbe0");
  gradient.addColorStop(0.7, "#e8eef2");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 1024, 256);
  for (let i = 0; i < 70; i += 1) {
    const x = i * 15;
    const height = 40 + ((i * 53) % 90);
    context.fillStyle = `hsl(212 14% ${52 + ((i * 7) % 24)}%)`;
    context.fillRect(x, 200 - height, 22, height);
    context.fillStyle = "#ffffff55";
    for (let y = 206 - height; y < 196; y += 9) {
      for (let u = 3; u < 19; u += 6) context.fillRect(x + u, y, 3, 4);
    }
  }
  context.fillStyle = "#7f9a78";
  context.fillRect(0, 198, 1024, 58);
  return canvas;
}
