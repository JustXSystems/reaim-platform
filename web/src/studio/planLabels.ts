import { asset } from "@/lib/paths";
import { isRoom } from "./catalog";
import { countFixtures, FIXTURE_KINDS, fixtureName, hasFixtures, totalFixtures, type FixtureCounts } from "./fixtures";
import { pointInPolygon } from "./roomShape";
import type { Entity, RoomKind, Underlay } from "./types";

export type PlanLabel = {
  text: string;
  x: number;
  y: number;
};

type BoxedLabel = PlanLabel & { x0: number; x1: number; y0: number; y1: number; confidence: number };

type OcrWord = { text: string; confidence?: number; bbox: { x0: number; x1: number; y0: number; y1: number } };
type OcrLine = { words?: OcrWord[] };
type OcrParagraph = { lines?: OcrLine[] };
type OcrBlock = { paragraphs?: OcrParagraph[] };

const SKIP = /^(DRAWING|WIDTH|DEPTH|SCALE|ORIGINAL|CAD|SAMPLE|PAGE|NORTH|N|FIG|SHEET|TYPICAL|FLOOR|PLAN|M|OF)$/i;
// Text recognition mixes up i, l, and 1, so the product name on a sheet is matched loosely.
const TITLE = /\b(WIDTH|DEPTH|SCALE|DRAWING|ORIGINAL CAD|CAD SAMPLE|V[IL1]{1,3}D[IL1]{1,3}T|REAIM)\b/i;
const SUFFIX = /^(DESKS?|FLOOR|ROOMS?|AREA|SPACE|HALL|[0-9]{1,2})$/i;
const TITLE_WC = /\b(TOILET|WASHROOM|RESTROOM)/;
const ACCESS_WORD = /^(ACCESSIBLE|DISABLED|HANDICAP|HANDICAPPED|DIFFERENTLY|ABLED|DIVYANG|PWD|UNISEX|WASH|HAND|WATER|EUROPEAN)$/i;

function cleanText(text: string) {
  return text.replace(/[^A-Za-z0-9 .'-]+/g, " ").replace(/\s+/g, " ").trim();
}

export function classifyLabel(text: string): { kind: RoomKind; name: string; wall?: "glass" | "solid" | "open" } | null {
  const raw = cleanText(text);
  if (!raw || SKIP.test(raw) || TITLE.test(raw) || /^\d+([.,]\d+)?\s*m$/i.test(raw)) return null;
  if (/\bSLAB\b|\bLVL\b|\bLEVEL\b|\bPARAPET\b/.test(raw.toUpperCase())) return null;
  const key = raw.toUpperCase();
  if (/RECEPTION|WAITING|LOBBY|ARRIVAL/.test(key)) return { kind: "reception", name: title(raw), wall: "open" };
  if (/BOARD/.test(key) && !/SWITCH|SKIRTING|DADO|DASH/.test(key)) return { kind: "board", name: title(raw), wall: "glass" };
  if (/SCHEDULER|EXHAUST|SHAFT|SLEEVE/.test(key)) return null;
  if (/\b(LED|LAMP|LUX)\b/.test(key) || (/\bLIGHTS?\b/.test(key) && !/MEETING|CONFERENCE|ROOM|OFFICE|CABIN/.test(key))) return null;
  if (/MEETING|CONSULT|HUDDLE|CONFERENCE/.test(key)) return { kind: "meeting", name: title(raw), wall: "glass" };
  if (/CABIN|OFFICE/.test(key)) return { kind: "cabin", name: title(raw), wall: "glass" };
  if (/PANTRY|KITCHEN|CAFE/.test(key)) return { kind: "pantry", name: title(raw), wall: "solid" };
  if (/LOUNGE|ATRIUM/.test(key)) return { kind: "lounge", name: title(raw), wall: "open" };
  if (hasFixtures(text)) {
    const counts = countFixtures([text]);
    const named = TITLE_WC.test(key) && !counts.accessible && totalFixtures(counts) === 1 && !/\d/.test(key);
    return { kind: "wc", name: named ? title(raw) : fixtureName(counts), wall: "solid" };
  }
  if (/EWC|WC|WASH|TOILET|RESTROOM/.test(key)) return { kind: "wc", name: /\bEWC\b/.test(key) ? "EWC" : title(raw) === "Wc" ? "WC" : title(raw), wall: "solid" };
  if (/STAIR/.test(key)) return { kind: "other", name: title(raw), wall: "solid" };
  if (/CORE|IT\b|SERVER|LIFT/.test(key)) return { kind: "it", name: title(raw), wall: "solid" };
  if (/\b(?:STORE|STORAGE|LAB)\b/.test(key)) return { kind: "storeroom", name: title(raw), wall: "solid" };
  if (/OPEN|DESK|WORKSPACE|SHOP|HALL/.test(key)) return { kind: "other", name: title(raw), wall: "open" };
  if (/STAFF|TREATMENT|FOCUS|TRAINING/.test(key)) {
    if (/TRAINING/.test(key)) return { kind: "training", name: title(raw), wall: "solid" };
    if (/FOCUS/.test(key)) return { kind: "focus", name: title(raw), wall: "glass" };
    return { kind: "other", name: title(raw), wall: "solid" };
  }
  if (/CHANGE|WELLNESS|FACULTY|\bBMS\b|TRANSPORT|SHOWER/.test(key)) return { kind: "other", name: title(raw), wall: "solid" };
  if (/^[A-Z0-9][A-Z0-9 .'-]{1,24}$/.test(key) && /[A-Z]{3,}/.test(key)) return { kind: "other", name: title(raw) };
  return null;
}

const ACRONYMS = /^(?:AHU|A\.H\.U|BMS|ID|IT|WC|EWC|UPS|PHE|HVAC|FHR|FHC|ELV|HR|LAN|MEP|DG|HT|LT|ICRES|CCTV)$/;

/** Tidies a printed room name without losing its abbreviations, counts, or punctuation. */
export function roomTitle(value: string) {
  const text = value.replace(/\s+/g, " ").replace(/\s*-\s*(?=\d)/g, " - ").trim();
  const mixed = /[a-z]/.test(text);
  return text.replace(/[A-Za-z][A-Za-z.'\u2019]*/g, (word) => {
    const upper = word.toUpperCase();
    // A short word without a vowel is an abbreviation, apart from the usual shortened words.
    if (ACRONYMS.test(upper) || (/^[B-DF-HJ-NP-TV-XZ]{2,4}$/.test(upper) && !/^(?:RM|DR|MR|MRS|ST|NR|DN)$/.test(upper)) || (mixed && word.length > 1 && word === upper)) return upper;
    return upper[0] + word.slice(1).toLowerCase();
  }).replace(/\bAt&t\b/gi, "AT&T");
}

function title(value: string) {
  return value
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
    .replace(/\bWc\b/g, "WC")
    .replace(/\bIt\b/g, "IT");
}

export function applyPlanLabels(entities: Entity[], labels: PlanLabel[], underlay: Underlay, imageWidth: number, imageHeight: number) {
  const rooms = entities.filter(isRoom);
  const used = new Set<string>();
  for (const room of rooms) {
    const hits = labels
      .map((label) => {
        const x = (label.x / Math.max(imageWidth, 1)) * underlay.w + underlay.x;
        const y = (label.y / Math.max(imageHeight, 1)) * underlay.h + underlay.y;
        return { label, x, y, classified: classifyLabel(label.text) };
      })
      .filter((item) => item.classified && (room.poly && room.poly.length >= 3 ? pointInPolygon([item.x, item.y], room.poly, 0.25) : Math.abs(item.x - room.x) <= room.w / 2 + 0.2 && Math.abs(item.y - room.y) <= room.d / 2 + 0.2))
      .sort((left, right) => Math.hypot(left.x - room.x, left.y - room.y) - Math.hypot(right.x - room.x, right.y - room.y));
    const openName = (text: string) => /cafe|cafeteria|lobby|reception|training|recreation|atrium/i.test(text);
    const ranked = room.w * room.d >= 80 && hits.some((item) => openName(item.label.text)) ? hits.filter((item) => openName(item.label.text) || item.classified?.kind === "reception" || item.classified?.kind === "training" || item.classified?.kind === "lounge") : hits;
    const hit = ranked.find((item) => !used.has(`${item.label.text}@${item.label.x},${item.label.y}`)) ?? hits.find((item) => !used.has(`${item.label.text}@${item.label.x},${item.label.y}`));
    if (!hit?.classified) continue;
    const fixtures = hits.filter((item) => item.classified!.kind === "wc");
    if (hit.classified.kind === "wc" && fixtures.length > 1) {
      for (const item of fixtures) used.add(`${item.label.text}@${item.label.x},${item.label.y}`);
      const counts = countFixtures(fixtures.map((item) => item.label.text));
      room.k = "wc";
      room.wall = "solid";
      room.name = totalFixtures(counts) ? fixtureName(counts) : hit.classified.name;
      continue;
    }
    used.add(`${hit.label.text}@${hit.label.x},${hit.label.y}`);
    room.k = hit.classified.kind;
    room.name = hit.classified.name;
    if (hit.classified.wall) room.wall = hit.classified.wall;
  }
  return entities;
}

/** Counts every sanitary fixture and staircase labelled inside the cropped drawing. */
export function drawingFixtures(underlay: Underlay): Partial<FixtureCounts> & { stairs?: number } {
  const { labels, imageWidth, imageHeight } = underlay;
  if (!labels?.length || !imageWidth || !imageHeight) return {};
  const placed = labels
    .map((label) => ({ text: label.text, x: (label.x / imageWidth) * underlay.w + underlay.x, y: (label.y / imageHeight) * underlay.h + underlay.y }))
    .filter((label) => label.x >= -0.3 && label.y >= -0.3 && label.x <= underlay.W + 0.3 && label.y <= underlay.D + 0.3);
  const counts = countFixtures(placed.filter((label) => classifyLabel(label.text)?.kind === "wc").map((label) => label.text));
  const out: Partial<FixtureCounts> & { stairs?: number } = {};
  for (const kind of FIXTURE_KINDS) if (counts[kind]) out[kind] = Math.min(200, counts[kind]);
  const stairs: typeof placed = [];
  for (const label of placed) {
    if (/\bstair/i.test(label.text) && !/lobby|pressur/i.test(label.text) && !stairs.some((other) => Math.hypot(other.x - label.x, other.y - label.y) < 4)) stairs.push(label);
  }
  if (stairs.length) out.stairs = Math.min(40, stairs.length);
  return out;
}

/** Keeps the room and fixture labels read straight from a CAD file. */
export function cadLabels(labels: PlanLabel[]) {
  return labels
    .filter((label) => {
      const found = label.text.length <= 36 ? classifyLabel(label.text) : null;
      return found && (found.kind !== "other" || Boolean(found.wall));
    })
    .slice(0, 400);
}

export function parsePlanSize(text: string) {
  const source = text.replace(/,/g, ".");
  const metres = (raw?: string) => {
    if (!raw) return undefined;
    let value = Number(raw);
    if (!Number.isFinite(value)) return undefined;
    if (value > 200 && !raw.includes(".") && value / 100 >= 2 && value / 100 <= 200) value /= 100;
    return value >= 2 && value <= 200 ? Math.round(value * 100) / 100 : undefined;
  };
  const widthHit = source.match(/WIDTH\s*[:=]?\s*(\d+(?:\.\d+)?)\s*m?/i);
  const depthHit = source.match(/DEPTH\s*[:=]?\s*(\d+(?:\.\d+)?)\s*m?/i);
  const pair = source.match(/(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\s*m\b/i);
  let width = metres(widthHit?.[1]);
  let depth = metres(depthHit?.[1]);
  if (!width) width = metres(pair?.[1]);
  if (!depth) depth = metres(pair?.[2]);
  const dims = [...source.matchAll(/(\d+(?:\.\d+)?)\s*m\b/gi)].map((match) => metres(match[1])).filter((value): value is number => Boolean(value));
  const unique = [...new Set(dims)].sort((left, right) => right - left);
  if (!width && unique[0]) width = unique[0];
  if (!depth && unique.length > 1) depth = unique.find((value) => value !== width) ?? unique[1];
  return { width, depth };
}

async function readPdfPage(pdf: ArrayBuffer, pageNumber: number) {
  const browser = !(typeof process !== "undefined" && process.versions?.node) && typeof window !== "undefined";
  const pdfjs = browser ? await import("pdfjs-dist") : await import("pdfjs-dist/legacy/build/pdf.mjs");
  if (browser) pdfjs.GlobalWorkerOptions.workerSrc = asset("/vendor/pdfjs/pdf.worker.min.mjs");
  const document = await pdfjs.getDocument({ data: pdf.slice(0), disableWorker: !browser } as never).promise;
  return document.getPage(pageNumber);
}

export async function readPdfLabels(pdf: ArrayBuffer, pageNumber: number, width: number, height: number) {
  void height;
  const page = await readPdfPage(pdf, pageNumber);
  const viewport = page.getViewport({ scale: width / Math.max(page.getViewport({ scale: 1 }).width, 1) });
  const content = await page.getTextContent();
  const labels: BoxedLabel[] = [];
  for (const item of content.items) {
    if (!("str" in item)) continue;
    const text = String(item.str || "").trim();
    if (!text) continue;
    const point = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
    const itemWidth = "width" in item ? Number(item.width) * viewport.scale : Math.max(12, text.length * 7);
    const itemHeight = Math.max(10, Math.hypot(item.transform[2], item.transform[3]) * viewport.scale);
    labels.push({
      text,
      x: point[0] + itemWidth / 2,
      y: point[1],
      x0: point[0],
      x1: point[0] + itemWidth,
      y0: point[1] - itemHeight,
      y1: point[1] + 2,
      confidence: 99,
    });
  }
  return mergeNearby(labels).map(({ text, x, y }) => ({ text, x, y }));
}

export async function readPdfSize(pdf: ArrayBuffer, pageNumber: number) {
  const page = await readPdfPage(pdf, pageNumber);
  const content = await page.getTextContent();
  const text = content.items.map((item) => ("str" in item ? String(item.str || "") : "")).join(" ");
  return parsePlanSize(text);
}

function isNodeRuntime() {
  return typeof process !== "undefined" && Boolean(process.versions?.node);
}

async function withNodeTesseractEnv<T>(run: () => Promise<T>) {
  if (!isNodeRuntime()) return run();
  const root = globalThis as typeof globalThis & { document?: Document };
  const documentRef = root.document;
  try {
    // Tesseract.js treats any document object as a browser and then rewrites
    // the Node worker path against window.location. Linux Node rejects that URL.
    if (documentRef) Reflect.deleteProperty(root, "document");
    return await run();
  } finally {
    if (documentRef) root.document = documentRef;
  }
}

async function readImageOcr(src: string | HTMLCanvasElement) {
  const prepared = await prepareReadingImage(src);
  return withNodeTesseractEnv(async () => {
    const { createWorker } = await import("tesseract.js");
    const worker = await createWorker("eng", 1, tesseractOptions());
    try {
      const reading = ocrImageSource(prepared.image);
      const first = await recognizePage(worker, reading, "3");
      const sparse = await recognizePage(worker, reading, "11");
      const words = mergeWords([...first.words, ...sparse.words]).map((word) => ({
        ...word,
        x: word.x / prepared.scale,
        y: word.y / prepared.scale,
        x0: word.x0 / prepared.scale,
        x1: word.x1 / prepared.scale,
        y0: word.y0 / prepared.scale,
        y1: word.y1 / prepared.scale,
      }));
      return { labels: mergeNearby(words).map(({ text, x, y }) => ({ text, x, y })), size: parsePlanSize(`${first.text}\n${sparse.text}`) };
    } finally {
      await worker.terminate();
    }
  });
}

export async function readImageLabels(src: string | HTMLCanvasElement) {
  return (await readImageOcr(src)).labels;
}

export async function readImageSize(src: string | HTMLCanvasElement) {
  return (await readImageOcr(src)).size;
}

export async function readImageReading(src: string | HTMLCanvasElement) {
  return readImageOcr(src);
}

function tesseractOptions() {
  if (isNodeRuntime()) return undefined;
  return {
    workerPath: asset("/vendor/tesseract/worker.min.js"),
    corePath: asset("/vendor/tesseract/core"),
    langPath: asset("/vendor/tesseract/lang"),
    gzip: true,
    workerBlobURL: false,
  };
}

async function recognizePage(worker: { setParameters: (params: Record<string, string>) => Promise<unknown>; recognize: (image: never, options?: object, output?: object) => Promise<{ data: { text?: string; blocks?: OcrBlock[] | null } }> }, image: string | HTMLCanvasElement | Uint8Array, psm: string) {
  await worker.setParameters({ tessedit_pageseg_mode: psm });
  const result = await worker.recognize(image as never, {}, { text: true, blocks: true });
  const words: BoxedLabel[] = [];
  for (const block of result.data.blocks || []) {
    for (const paragraph of block.paragraphs || []) {
      for (const line of paragraph.lines || []) {
        for (const word of line.words || []) {
          const text = cleanText(word.text);
          if (!text) continue;
          const confidence = word.confidence ?? 0;
          const classified = Boolean(classifyLabel(text) || SUFFIX.test(text));
          if (confidence < 42 && !(classified && confidence >= 28)) continue;
          words.push({
            text,
            x: (word.bbox.x0 + word.bbox.x1) / 2,
            y: (word.bbox.y0 + word.bbox.y1) / 2,
            x0: word.bbox.x0,
            x1: word.bbox.x1,
            y0: word.bbox.y0,
            y1: word.bbox.y1,
            confidence,
          });
        }
      }
    }
  }
  return { text: result.data.text || "", words };
}

function mergeWords(words: BoxedLabel[]) {
  const kept: BoxedLabel[] = [];
  for (const word of words.sort((left, right) => right.confidence - left.confidence)) {
    const duplicate = kept.find((item) => Math.hypot(item.x - word.x, item.y - word.y) < 14 && item.text.toUpperCase() === word.text.toUpperCase());
    if (!duplicate) kept.push(word);
  }
  return kept;
}

function ocrImageSource(image: string | HTMLCanvasElement) {
  const canvas = image as HTMLCanvasElement & { toBuffer?: (type: string) => Uint8Array };
  return typeof canvas?.toBuffer === "function" ? canvas.toBuffer("image/png") : image;
}

async function prepareReadingImage(src: string | HTMLCanvasElement) {
  if (typeof document === "undefined" || (typeof src === "string" && typeof Image === "undefined")) return { image: src, scale: 1 };
  const image = typeof src === "string" ? await loadImage(src) : src;
  const width = "naturalWidth" in image ? image.naturalWidth || image.width : image.width;
  const height = "naturalHeight" in image ? image.naturalHeight || image.height : image.height;
  const longest = Math.max(width, height, 1);
  const scale = longest < 2400 ? Math.min(2, 3200 / longest) : 1;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d")!;
  context.imageSmoothingEnabled = scale > 1;
  context.imageSmoothingQuality = "high";
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image as CanvasImageSource, 0, 0, canvas.width, canvas.height);
  sharpen(context, canvas.width, canvas.height);
  return { image: canvas, scale };
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The drawing image could not be read."));
    image.src = src;
  });
}

function sharpen(context: CanvasRenderingContext2D, width: number, height: number) {
  const pixels = context.getImageData(0, 0, width, height);
  const data = pixels.data;
  for (let i = 0; i < data.length; i += 4) {
    const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const value = gray < 196 ? Math.max(0, gray - 28) : Math.min(255, gray + 18);
    data[i] = data[i + 1] = data[i + 2] = value;
  }
  context.putImageData(pixels, 0, 0);
}

function mergeNearby(labels: BoxedLabel[]) {
  const next = labels
    .map((label) => ({ ...label }))
    .sort((left, right) => left.y - right.y || left.x - right.x);
  for (let i = 0; i < next.length; i += 1) {
    for (let j = i + 1; j < next.length; j += 1) {
      const line = Math.max(10, (next[i].y1 - next[i].y0 + next[j].y1 - next[j].y0) / 2);
      if (Math.abs(next[i].y - next[j].y) > line * 0.7) continue;
      const gap = next[j].x0 - next[i].x1;
      if (gap > Math.max(18, line * 1.15) || next[j].x1 < next[i].x0) continue;
      if (!canMerge(next[i].text, next[j].text)) continue;
      next[i] = {
        text: `${next[i].text} ${next[j].text}`.replace(/\s+/g, " ").trim(),
        x: (next[i].x0 + next[j].x1) / 2,
        y: (next[i].y + next[j].y) / 2,
        x0: Math.min(next[i].x0, next[j].x0),
        x1: Math.max(next[i].x1, next[j].x1),
        y0: Math.min(next[i].y0, next[j].y0),
        y1: Math.max(next[i].y1, next[j].y1),
        confidence: Math.min(next[i].confidence, next[j].confidence),
      };
      next.splice(j, 1);
      j -= 1;
    }
  }
  return next.filter((label) => classifyLabel(label.text));
}

function canMerge(left: string, right: string) {
  const first = cleanText(left);
  const second = cleanText(right);
  if (!first || !second) return false;
  if (SUFFIX.test(second) && (classifyLabel(first) || /^[A-Z]{2,}$/i.test(first))) return true;
  if (/^\d{1,2}( ?x| ?nos?\.?)?$/i.test(first) && hasFixtures(second)) return true;
  if (ACCESS_WORD.test(first.split(" ").at(-1) ?? "") && /^(WC|EWC|TOILET|WASHROOM|WASH|BASINS?|CLOSETS?|RESTROOM|ABLED|UNISEX)/i.test(second)) return true;
  if (/^(x|nos?\.?)$/i.test(second) && (hasFixtures(first) || /^\d{1,2}$/.test(first))) return true;
  if (/\d\s*(nos?\.?)$/i.test(first) && !hasFixtures(first) && hasFixtures(second)) return true;
  if (/\s(x|\d{1,2})$/i.test(first) && hasFixtures(first) && /^(nos?\.?|\d{1,3})$/i.test(second)) return true;
  if (classifyLabel(first) || classifyLabel(second)) return false;
  return true;
}
