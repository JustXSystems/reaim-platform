import { createCanvas } from "@napi-rs/canvas";

const root = globalThis as typeof globalThis & { document?: Document };

if (!root.document) {
  root.document = {
    createElement(tag: string) {
      if (tag !== "canvas") throw new Error(`Unsupported element ${tag}`);
      return createCanvas(1, 1) as unknown as HTMLCanvasElement;
    },
  } as Document;
}

export async function canvasFromImage(file: string) {
  const { loadImage } = await import("@napi-rs/canvas");
  const image = await loadImage(file);
  const canvas = createCanvas(image.width, image.height);
  canvas.getContext("2d").drawImage(image, 0, 0);
  return canvas as unknown as HTMLCanvasElement;
}
