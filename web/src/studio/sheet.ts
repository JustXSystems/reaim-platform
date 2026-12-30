import { complianceNotes } from "@/compliance/export";
import type { ComplianceReport, ExitPoint } from "@/compliance/types";
import { FURNITURE, furnitureSpec, isRoom, onFloor, OPTIONS } from "./catalog";
import { drawPlan } from "./draw";
import { doorAt, rect, stretchOf } from "./geometry";
import { roomArea } from "./roomShape";
import type { Entity, FurnitureKind, LayoutDoc, Look, OptionId, PlanLayers } from "./types";

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function lineSymbol(kind: FurnitureKind, length?: number) {
  const parts = FURNITURE[kind].p;
  const light = parts.filter((part) => part[1] !== "dark");
  return (light.length ? light : parts.slice(0, 1))
    .map((part) => {
      const width = length ? (part[5] / 2.4) * length : part[5];
      if (part[0] === "b") {
        return `<rect x="${part[2] - width / 2}" y="${part[3] - part[6] / 2}" width="${width}" height="${part[6]}" rx="${part[1] === "seat" || part[1] === "fab" ? 0.05 : 0}"/>`;
      }
      return `<circle cx="${part[2]}" cy="${part[3]}" r="${part[5] / 2}"/>`;
    })
    .join("");
}

const SHEET_SCREENS = new Set<string>(["monitor", "dualmonitor"]);
const onSheet = (entity: Entity) => onFloor(entity) || (Boolean(furnitureSpec(entity)?.mount) && !furnitureSpec(entity).layer);

/** Sheet furniture, with flat and fastened items drawn as single outlines behind it. */
function sheetItems(doc: LayoutDoc, paper: string, ink: string, width: number) {
  const items = doc.ents.filter((entity) => !isRoom(entity) && onSheet(entity));
  let markup = "";
  for (const entity of items) {
    if (onFloor(entity)) continue;
    const box = rect(entity);
    markup += furnitureSpec(entity).mount === "mat"
      ? `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.d}" fill="none" stroke="${ink}" stroke-width="${width * 0.7}" stroke-dasharray=".15 .1"/>`
      : `<g transform="translate(${entity.x} ${entity.y}) rotate(${entity.r * 90}) scale(${stretchOf(entity).join(" ")})" fill="${paper}" stroke="${ink}" stroke-width="${width}">${lineSymbol(entity.k as FurnitureKind)}</g>`;
  }
  for (const entity of items) {
    if (!onFloor(entity)) continue;
    const stretched = entity.len && furnitureSpec(entity).stretch;
    markup += `<g transform="translate(${entity.x} ${entity.y}) rotate(${entity.r * 90})${stretched ? ` scale(${stretchOf(entity)[0]} 1)` : ""}" fill="${paper}" stroke="${ink}" stroke-width="${width}">${lineSymbol(entity.k as FurnitureKind, stretched ? undefined : entity.len)}</g>`;
  }
  // Screens show which way each desk faces.
  for (const entity of doc.ents) {
    if (!SHEET_SCREENS.has(entity.k)) continue;
    const box = rect(entity);
    const w = entity.r & 1 ? 0.05 : box.w;
    const d = entity.r & 1 ? box.d : 0.05;
    markup += `<rect x="${(entity.x - w / 2).toFixed(2)}" y="${(entity.y - d / 2).toFixed(2)}" width="${w.toFixed(2)}" height="${d.toFixed(2)}" fill="${ink}"/>`;
  }
  return markup;
}

export type SheetCompliance = { report: ComplianceReport; exits: ExitPoint[] };

function doorMarkup(room: LayoutDoc["ents"][number], paper: string, ink: string, width: number | string) {
  const door = doorAt(room);
  const leaf = room.dw ?? 0.9;
  const half = leaf / 2;
  const swing = (room.door === "s" || room.door === "e" ? -1 : 1) * (room.ds === "out" ? -1 : 1);
  const gap = door.h ? `<path d="M${door.x - half} ${door.y}h${leaf}" stroke="${paper}" stroke-width=".2"/>` : `<path d="M${door.x} ${door.y - half}v${leaf}" stroke="${paper}" stroke-width=".2"/>`;
  if (room.ds === "slide") return gap;
  return gap + (door.h
    ? `<path d="M${door.x - half} ${door.y}v${swing * leaf}A${leaf} ${leaf} 0 0 ${swing > 0 ? 0 : 1} ${door.x + half} ${door.y}" fill="none" stroke="${ink}" stroke-width="${width}"/>`
    : `<path d="M${door.x} ${door.y - half}h${swing * leaf}A${leaf} ${leaf} 0 0 ${swing > 0 ? 1 : 0} ${door.x} ${door.y + half}" fill="none" stroke="${ink}" stroke-width="${width}"/>`);
}

function wrap(value: string, size = 64) {
  const lines: string[] = [];
  let line = "";
  for (const word of value.split(" ")) {
    if (line && line.length + word.length + 1 > size) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

export function sheetSvg(doc: LayoutDoc, look: Look, meta: { proj: string; by: string }, option: OptionId, white = false, compliance?: SheetCompliance) {
  void look;
  const paper = white ? "#ffffff" : "#143254";
  const ink = white ? "#101722" : "#edf0f2";
  const muted = white ? "#5a6875" : "#a9bfd6";
  const accent = white ? "#8a5208" : "#f0b66c";
  const rooms = doc.ents.filter(isRoom);
  const scale = [50, 75, 100, 125, 150, 200, 250, 300, 400].find((value) => (doc.W * 1000) / value <= 254 && (doc.D * 1000) / value <= 171) || 500;
  const k = 1000 / scale;
  const planW = doc.W * k;
  const planH = doc.D * k;
  const ox = 42 + (254 - planW) / 2;
  const oy = 44 + Math.max(0, (171 - planH) / 2);
  const X = (value: number) => ox + value * k;
  const Y = (value: number) => oy + value * k;
  const open = doc.W * doc.D - rooms.reduce((sum, room) => sum + roomArea(room), 0);
  const date = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const mm = (value: number) => Math.round(value * 1000).toLocaleString("en-US");

  const gx = [0, 1, 2, 3, 4, 5].map((index) => (doc.W * index) / 5);
  const gy = [0, 1, 2, 3].map((index) => (doc.D * index) / 3);
  let grid = "";
  gx.forEach((value, index) => {
    grid += `<path d="M${X(value)} ${oy - 25}V${oy + planH + 3}" fill="none" stroke="${muted}" stroke-width=".13" stroke-dasharray="5 1.2 1 1.2"/>`;
    grid += `<circle cx="${X(value)}" cy="${oy - 28.5}" r="3.5" fill="${paper}" stroke="${ink}" stroke-width=".25"/>`;
    grid += `<text x="${X(value)}" y="${oy - 27.2}" font-size="3.8" fill="${ink}" text-anchor="middle">${"ABCDEF"[index]}</text>`;
  });
  gy.forEach((value, index) => {
    grid += `<path d="M${ox - 20} ${Y(value)}H${ox + planW + 3}" fill="none" stroke="${muted}" stroke-width=".13" stroke-dasharray="5 1.2 1 1.2"/>`;
    grid += `<circle cx="${ox - 24}" cy="${Y(value)}" r="3.5" fill="${paper}" stroke="${ink}" stroke-width=".25"/>`;
    grid += `<text x="${ox - 24}" y="${Y(value) + 1.3}" font-size="3.8" fill="${ink}" text-anchor="middle">${index + 1}</text>`;
  });

  const chain = (values: number[], at: number, vertical: boolean) => {
    const points = [...new Set(values.map((value) => Math.round(value * 100) / 100))].sort((left, right) => left - right);
    let markup = "";
    for (let index = 0; index < points.length; index += 1) {
      const current = vertical ? Y(points[index]) : X(points[index]);
      markup += vertical
        ? `<path d="M${at - 1.2} ${current + 1.2}l2.4 -2.4M${at - 1.6} ${current}h3.2" fill="none" stroke="${accent}" stroke-width=".3"/>`
        : `<path d="M${current - 1.2} ${at + 1.2}l2.4 -2.4M${current} ${at - 1.6}v3.2" fill="none" stroke="${accent}" stroke-width=".3"/>`;
      if (!index) continue;
      const previous = vertical ? Y(points[index - 1]) : X(points[index - 1]);
      const mid = (current + previous) / 2;
      markup += vertical
        ? `<path d="M${at} ${previous}V${current}" fill="none" stroke="${accent}" stroke-width=".16"/>`
        : `<path d="M${previous} ${at}H${current}" fill="none" stroke="${accent}" stroke-width=".16"/>`;
      if (Math.abs(current - previous) > 9) {
        markup += vertical
          ? `<text transform="translate(${at - 1} ${mid}) rotate(-90)" text-anchor="middle" font-size="3.1" fill="${accent}">${mm(points[index] - points[index - 1])}</text>`
          : `<text x="${mid}" y="${at - 1}" text-anchor="middle" font-size="3.1" fill="${accent}">${mm(points[index] - points[index - 1])}</text>`;
      }
    }
    return markup;
  };
  const topRooms = rooms.map(rect).filter((box) => box.y < 0.15 && box.x > -0.1 && box.x + box.w < doc.W + 0.1);
  let dims = chain(gx, oy - 13, false) + chain([0, doc.W], oy - 20, false) + chain(gy, ox - 8, true) + chain([0, doc.D], ox - 15, true);
  if (topRooms.length) dims += chain([0, doc.W, ...topRooms.flatMap((box) => [box.x, box.x + box.w])], oy - 6, false);

  let drawing = "";
  for (const room of rooms) {
    const box = rect(room);
    drawing += room.poly && room.poly.length >= 3
      ? `<polygon points="${room.poly.map(([x, y]) => `${x},${y}`).join(" ")}" fill="none" stroke="${room.wall === "open" ? muted : ink}" stroke-width="${room.wall === "glass" ? 0.11 : 0.14}" ${room.wall === "open" ? 'stroke-dasharray=".3 .2"' : ""}/>`
      : room.wall === "open"
        ? `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.d}" fill="none" stroke="${muted}" stroke-width="${0.25 / k}" stroke-dasharray=".3 .2"/>`
        : `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.d}" fill="none" stroke="${ink}" stroke-width="${room.wall === "glass" ? 0.11 : 0.14}"/>`;
    if (room.wall === "open") continue;
    drawing += doorMarkup(room, paper, ink, 0.2 / k);
  }
  drawing += sheetItems(doc, paper, ink, 0.15 / k);
  drawing += `<rect x="-.125" y="-.125" width="${doc.W + 0.25}" height="${doc.D + 0.25}" fill="none" stroke="${ink}" stroke-width=".25"/>`;

  let labels = "";
  rooms.forEach((room, index) => {
    const box = rect(room);
    labels += `<text x="${X(box.x) + 1.8}" y="${Y(box.y) + 4.6}" font-size="3.3" fill="${ink}" font-weight="600">${index + 1}  ${escapeHtml(room.name || "Room")}</text>`;
    labels += `<text x="${X(box.x) + 1.8}" y="${Y(box.y) + 8.2}" font-size="2.7" fill="${ink}">${box.w.toFixed(2)} × ${box.d.toFixed(2)}</text>`;
  });
  labels += `<text x="${X(doc.W / 2)}" y="${oy + planH + 6.5}" font-size="3.3" fill="${ink}" text-anchor="middle" font-weight="600">Entrance</text>`;
  compliance?.exits.forEach((exit, index) => {
    const vertical = exit.side === "e" || exit.side === "w";
    const half = exit.width / 2;
    drawing += vertical
      ? `<path d="M${exit.x} ${exit.y - half}V${exit.y + half}" stroke="${accent}" stroke-width=".4"/>`
      : `<path d="M${exit.x - half} ${exit.y}H${exit.x + half}" stroke="${accent}" stroke-width=".4"/>`;
    const dx = exit.side === "w" ? 6 : exit.side === "e" ? -6 : 0;
    const dy = exit.side === "n" ? 4 : exit.side === "s" ? -2 : 1;
    labels += `<text x="${X(exit.x) + dx}" y="${Y(exit.y) + dy}" font-size="2.4" fill="${accent}" text-anchor="middle" font-weight="700">EXIT ${index + 1}</text>`;
  });

  const counts = new Map<string, number>();
  let fittings = 0;
  for (const entity of doc.ents) {
    if (isRoom(entity)) continue;
    if (onSheet(entity)) counts.set(entity.k, (counts.get(entity.k) ?? 0) + 1);
    else fittings += 1;
  }
  // The key holds five columns; the rest stay in the bill of quantities.
  const kinds = (Object.keys(FURNITURE) as FurnitureKind[]).filter((kind) => counts.has(kind)).slice(0, 25);
  let key = `<text x="12" y="234" font-size="4.2" fill="${ink}" font-weight="600">Furniture key</text>`;
  if (counts.size > kinds.length) key += `<text x="46" y="234" font-size="2.7" fill="${muted}">+${counts.size - kinds.length} more in the BOQ</text>`;
  if (fittings) key += `<text x="296" y="234" font-size="2.7" fill="${muted}" text-anchor="end">${fittings} accessories and service points listed in the BOQ</text>`;
  kinds.forEach((kind, index) => {
    const column = Math.floor(index / 5);
    const x = 12 + column * 56;
    const y = 243 + (index % 5) * 9.2;
    const fit = 7.2 / Math.max(FURNITURE[kind].w * 0.62, FURNITURE[kind].d);
    key += `<g transform="translate(${x + 6} ${y}) scale(${fit})" fill="${paper}" stroke="${ink}" stroke-width="${0.16 / fit}">${lineSymbol(kind)}</g>`;
    key += `<text x="${x + 14}" y="${y + 1.2}" font-size="2.8" fill="${ink}">${escapeHtml(FURNITURE[kind].n)}</text>`;
    key += `<text x="${x + 52}" y="${y + 1.2}" font-size="2.8" fill="${ink}" text-anchor="end" font-weight="600">${counts.get(kind)}</text>`;
  });

  const checked = compliance ? complianceNotes(compliance.report).flatMap((note) => wrap(note)) : [];
  const rowH = Math.min(6.2, (checked.length ? 112 : 130) / Math.max(rooms.length + 2, 1));
  let schedule = `<text x="306" y="17" font-size="4.2" fill="${ink}" font-weight="700">Room schedule</text>`;
  schedule += `<text x="306" y="24" font-size="3" fill="${muted}">No</text><text x="314" y="24" font-size="3" fill="${muted}">Room</text><text x="384" y="24" font-size="3" fill="${muted}" text-anchor="end">Size, m</text><text x="408" y="24" font-size="3" fill="${muted}" text-anchor="end">Area</text>`;
  rooms.forEach((room, index) => {
    const y = 30 + index * rowH;
    schedule += `<text x="306" y="${y}" font-size="3.2" fill="${ink}">${index + 1}</text><text x="314" y="${y}" font-size="3.2" fill="${ink}">${escapeHtml(room.name || "Room")}</text><text x="384" y="${y}" font-size="3.2" fill="${ink}" text-anchor="end">${room.w.toFixed(2)} × ${room.d.toFixed(2)}</text><text x="408" y="${y}" font-size="3.2" fill="${ink}" text-anchor="end">${roomArea(room).toFixed(1)}</text>`;
  });
  const totalY = 30 + rooms.length * rowH;
  schedule += `<text x="314" y="${totalY}" font-size="3.2" fill="${ink}">Open workspace</text><text x="408" y="${totalY}" font-size="3.2" fill="${ink}" text-anchor="end">${open.toFixed(1)}</text>`;
  schedule += `<text x="314" y="${totalY + 7}" font-size="3.2" fill="${ink}" font-weight="700">Total floor</text><text x="408" y="${totalY + 7}" font-size="3.2" fill="${ink}" text-anchor="end" font-weight="700">${(doc.W * doc.D).toFixed(1)}</text>`;
  schedule += `<text x="306" y="${totalY + 16}" font-size="3.4" fill="${ink}" font-weight="600">Notes</text>`;
  const doorWidth = Math.round(Math.min(...rooms.filter((room) => room.wall !== "open").map((room) => room.dw ?? 0.9), 9) * 1000);
  ["Dimensions are in millimetres, room sizes in metres.", `Room doors ${doorWidth < 9000 ? doorWidth : 900} mm wide. Entrance 1800 mm.`, "Check all sizes on site before ordering."].forEach((note, index) => {
    schedule += `<text x="306" y="${totalY + 22 + index * 4.6}" font-size="2.7" fill="${muted}">${note}</text>`;
  });
  if (checked.length) {
    const top = totalY + 39;
    schedule += `<text x="306" y="${top}" font-size="3.4" fill="${ink}" font-weight="600">Building guidelines</text>`;
    checked.slice(0, Math.max(1, Math.floor((200 - top - 5) / 4.2) + 1)).forEach((note, index) => {
      schedule += `<text x="306" y="${top + 5 + index * 4.2}" font-size="2.6" fill="${muted}">${escapeHtml(note)}</text>`;
    });
  }

  const bar = scale >= 200 ? 10 : 5;
  const barW = bar * k;
  let scaleBar = "";
  for (let index = 0; index < 5; index += 1) {
    scaleBar += `<rect x="${12 + (barW * index) / 5}" y="219" width="${barW / 5}" height="1.6" fill="${index % 2 ? paper : ink}" stroke="${ink}" stroke-width=".2"/>`;
  }
  scaleBar += `<text x="12" y="217.4" font-size="2.8" fill="${ink}">0</text><text x="${12 + barW}" y="217.4" font-size="2.8" fill="${ink}" text-anchor="middle">${bar} m</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="420mm" height="297mm" viewBox="0 0 420 297" font-family="Arial, sans-serif">
    <rect width="420" height="297" fill="${paper}"/>
    <rect x="8" y="8" width="404" height="281" fill="none" stroke="${ink}" stroke-width=".5"/>
    <path d="M302 8V289M8 227H302M302 203H412" fill="none" stroke="${ink}" stroke-width=".5"/>
    ${grid}${dims}
    <g transform="translate(${ox} ${oy}) scale(${k})">${drawing}</g>
    ${labels}${key}${schedule}${scaleBar}
    <text x="306" y="213" font-size="6" fill="${ink}" font-weight="700">ReAIM AI</text>
    <text x="306" y="226" font-size="2.7" fill="${muted}">Project</text>
    <text x="306" y="232" font-size="4.4" fill="${ink}" font-weight="700">${escapeHtml(meta.proj)}</text>
    <text x="306" y="244" font-size="2.7" fill="${muted}">Drawing</text>
    <text x="306" y="250" font-size="3.6" fill="${ink}">Furniture layout, option ${option} ${OPTIONS[option]}</text>
    <text x="306" y="260" font-size="2.7" fill="${muted}">Scale</text>
    <text x="306" y="266" font-size="3.6" fill="${ink}">1:${scale} at A3</text>
    <text x="361" y="260" font-size="2.7" fill="${muted}">Drawing no.</text>
    <text x="361" y="266" font-size="3.6" fill="${ink}">A-101-${option}</text>
    <text x="306" y="276" font-size="2.7" fill="${muted}">Date</text>
    <text x="306" y="282" font-size="3.4" fill="${ink}">${date}</text>
    <text x="361" y="276" font-size="2.7" fill="${muted}">Drawn by</text>
    <text x="361" y="282" font-size="3.2" fill="${ink}">${escapeHtml(meta.by || "ReAIM AI studio")}</text>
    <text x="361" y="288" font-size="3.2" fill="${accent}">Not for construction</text>
  </svg>`;
}

export async function sheetPdf(svg: string) {
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace('width="420mm" height="297mm"', 'width="4200" height="2970"'))}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = 4200;
  canvas.height = 2970;
  canvas.getContext("2d")!.drawImage(image, 0, 0, 4200, 2970);
  const jpeg = new Uint8Array(await (await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!), "image/jpeg", 0.93))).arrayBuffer());
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const put = (value: string | Uint8Array) => {
    const bytes = typeof value === "string" ? encoder.encode(value) : value;
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (index: number, body: string, stream?: Uint8Array) => {
    offsets[index] = length;
    put(`${index} 0 obj\n${body}\n`);
    if (stream) {
      put("stream\n");
      put(stream);
      put("\nendstream\n");
    }
    put("endobj\n");
  };
  const pageW = 1190.551;
  const pageH = 841.89;
  const content = encoder.encode(`q ${pageW} 0 0 ${pageH} 0 0 cm /I Do Q`);
  put("%PDF-1.4\n");
  object(1, "<</Type/Catalog/Pages 2 0 R>>");
  object(2, "<</Type/Pages/Kids[3 0 R]/Count 1>>");
  object(3, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${pageW} ${pageH}]/Resources<</XObject<</I 5 0 R>>>>/Contents 4 0 R>>`);
  object(4, `<</Length ${content.length}>>`, content);
  object(5, `<</Type/XObject/Subtype/Image/Width 4200/Height 2970/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpeg.length}>>`, jpeg);
  const xref = length;
  put(`xref\n0 6\n0000000000 65535 f \n${[1, 2, 3, 4, 5].map((index) => `${String(offsets[index]).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(
    chunks.map((chunk) => chunk.slice()),
    { type: "application/pdf" },
  );
}

export function planSvg(doc: LayoutDoc, look: Look, layers?: PlanLayers) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2.4 -2.4 ${doc.W + 4.8} ${doc.D + 5}" font-family="sans-serif">${drawPlan(doc, look, { dimensions: true, layers })}</svg>`;
}

export async function svgPng(svg: string, width: number, height: number) {
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("The PNG could not be made.");
  return blob;
}

export function floorViewBox(doc: LayoutDoc) {
  return `-2.4 -2.4 ${doc.W + 4.8} ${doc.D + 6.2}`;
}

export function wipeSheetSvg(doc: LayoutDoc, option: OptionId, white = false) {
  const paper = white ? "#ffffff" : "#143254";
  const ink = white ? "#101722" : "#edf0f2";
  const muted = white ? "#5a6875" : "#a9bfd6";
  const accent = white ? "#8a5208" : "#f0b66c";
  const rooms = doc.ents.filter(isRoom);
  let markup = `<rect x="-300" y="-300" width="900" height="900" fill="${paper}"/>`;
  for (let x = 0, i = 0; x <= doc.W + 0.01; x += doc.W / 5, i += 1) {
    markup += `<line x1="${x}" x2="${x}" y1="-1.1" y2="${doc.D + 0.6}" stroke="${muted}" stroke-width=".03" stroke-dasharray=".5 .15 .1 .15"/><circle cx="${x}" cy="-1.55" r=".45" fill="${paper}" stroke="${ink}" stroke-width=".04"/><text x="${x}" y="-1.38" text-anchor="middle" font-size=".48" fill="${ink}">${"ABCDEF"[i]}</text>`;
  }
  for (let y = 0, i = 1; y <= doc.D + 0.01; y += doc.D / 3, i += 1) {
    markup += `<line y1="${y}" y2="${y}" x1="-1.1" x2="${doc.W + 0.6}" stroke="${muted}" stroke-width=".03" stroke-dasharray=".5 .15 .1 .15"/><circle cy="${y}" cx="-1.55" r=".45" fill="${paper}" stroke="${ink}" stroke-width=".04"/><text x="-1.55" y="${y + 0.17}" text-anchor="middle" font-size=".48" fill="${ink}">${i}</text>`;
  }
  markup += `<path d="M0 ${doc.D + 1.3}H${doc.W}M0 ${doc.D + 1.05}v.5M${doc.W} ${doc.D + 1.05}v.5M${doc.W + 1.2} 0V${doc.D}M${doc.W + 0.95} 0h.5M${doc.W + 0.95} ${doc.D}h.5" stroke="${accent}" stroke-width=".04" fill="none"/><text x="${doc.W / 2}" y="${doc.D + 1.95}" text-anchor="middle" font-size=".5" fill="${accent}">${Math.round(doc.W * 1000)} mm</text><text transform="translate(${doc.W + 1.8} ${doc.D / 2}) rotate(90)" text-anchor="middle" font-size=".5" fill="${accent}">${Math.round(doc.D * 1000)} mm</text>`;
  for (const room of rooms) {
    const box = rect(room);
    markup += room.poly && room.poly.length >= 3
      ? `<polygon points="${room.poly.map(([x, y]) => `${x},${y}`).join(" ")}" fill="none" stroke="${room.wall === "open" ? muted : ink}" stroke-width="${room.wall === "glass" ? 0.1 : 0.14}" ${room.wall === "open" ? 'stroke-dasharray=".3 .2"' : ""}/>`
      : room.wall === "open"
        ? `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.d}" fill="none" stroke="${muted}" stroke-width=".05" stroke-dasharray=".3 .2"/>`
        : `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.d}" fill="none" stroke="${ink}" stroke-width="${room.wall === "glass" ? 0.1 : 0.14}"/>`;
    if (room.wall === "open") continue;
    markup += doorMarkup(room, paper, ink, ".04");
  }
  markup += sheetItems(doc, paper, ink, 0.03);
  markup += `<rect x="-.125" y="-.125" width="${doc.W + 0.25}" height="${doc.D + 0.25}" fill="none" stroke="${ink}" stroke-width=".22"/>`;
  const window = (from: number, to: number, across: number, horizontal: boolean) => {
    const count = Math.max(1, Math.round((to - from) / 3));
    const span = (to - from) / count;
    for (let index = 0; index < count; index += 1) {
      const start = from + index * span + 0.2;
      const length = span - 0.4;
      if (horizontal) {
        markup += `<rect x="${start}" y="${across - 0.127}" width="${length}" height=".254" fill="${paper}"/>`;
        markup += `<rect x="${start}" y="${across - 0.125}" width="${length}" height=".25" fill="none" stroke="${ink}" stroke-width=".03"/>`;
        markup += `<rect x="${start}" y="${across - 0.02}" width="${length}" height=".04" fill="${ink}"/>`;
      } else {
        markup += `<rect y="${start}" x="${across - 0.127}" height="${length}" width=".254" fill="${paper}"/>`;
        markup += `<rect y="${start}" x="${across - 0.125}" height="${length}" width=".25" fill="none" stroke="${ink}" stroke-width=".03"/>`;
        markup += `<rect y="${start}" x="${across - 0.02}" height="${length}" width=".04" fill="${ink}"/>`;
      }
    }
  };
  window(0, doc.W, -0.125, true);
  window(0, doc.W / 2 - 0.9, doc.D + 0.125, true);
  window(doc.W / 2 + 0.9, doc.W, doc.D + 0.125, true);
  window(0, doc.D, -0.125, false);
  window(0, doc.D, doc.W + 0.125, false);
  markup += `<rect x="${doc.W / 2 - 0.9}" y="${doc.D - 0.02}" width="1.8" height=".3" fill="${paper}"/><path d="M${doc.W / 2 - 0.9} ${doc.D}v-.9A.9 .9 0 0 1 ${doc.W / 2} ${doc.D}A.9 .9 0 0 1 ${doc.W / 2 + 0.9} ${doc.D - 0.9}v.9" fill="none" stroke="${ink}" stroke-width=".05"/>`;
  rooms.forEach((room, index) => {
    const box = rect(room);
    markup += `<text x="${box.x + 0.28}" y="${box.y + 0.58}" font-size=".44" font-weight="600" fill="${ink}">${index + 1}  ${escapeHtml(room.name || "Room")}</text>`;
    markup += `<text x="${box.x + 0.28}" y="${box.y + 1.02}" font-size=".32" fill="${muted}">${box.w.toFixed(2)} × ${box.d.toFixed(2)}</text>`;
  });
  markup += `<text x="${doc.W / 2}" y="${doc.D + 0.72}" text-anchor="middle" font-size=".44" font-weight="600" fill="${ink}">Entrance</text>`;
  return `<svg viewBox="${floorViewBox(doc)}" aria-label="Blueprint option ${option}" font-family="Arial, sans-serif">${markup}</svg>`;
}
