import { isRoom, OPTIONS } from "./catalog";
import { drawPlan } from "./draw";
import type { LayoutDoc, Look, OptionId } from "./types";

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

export function sheetSvg(doc: LayoutDoc, look: Look, meta: { proj: string; by: string }, option: OptionId, white = false) {
  const paper = white ? "#ffffff" : "#143254";
  const ink = white ? "#101722" : "#edf0f2";
  const muted = white ? "#4c5a68" : "#a9bfd6";
  const line = white ? "#24323e" : "#edf0f2";
  const rooms = doc.ents.filter(isRoom);
  const scale = [50, 75, 100, 125, 150, 200, 250, 300, 400].find((value) => (doc.W * 1000) / value <= 254 && (doc.D * 1000) / value <= 171) || 500;
  const k = 1000 / scale;
  const planW = doc.W * k;
  const planH = doc.D * k;
  const ox = 42 + (260 - planW) / 2;
  const oy = 42 + Math.max(0, (171 - planH) / 2);
  const open = doc.W * doc.D - rooms.reduce((sum, room) => sum + room.w * room.d, 0);
  const date = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

  let schedule = "";
  rooms.forEach((room, index) => {
    const y = 28 + index * 6.2;
    schedule += `<text x="308" y="${y}" font-size="3.2">${index + 1}</text><text x="316" y="${y}" font-size="3.2">${escapeHtml(room.name || "Room")}</text><text x="382" y="${y}" font-size="3.2" text-anchor="end">${room.w.toFixed(2)} × ${room.d.toFixed(2)}</text><text x="408" y="${y}" font-size="3.2" text-anchor="end">${(room.w * room.d).toFixed(1)}</text>`;
  });
  const totalY = 28 + rooms.length * 6.2;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="420mm" height="297mm" viewBox="0 0 420 297" font-family="Arial, sans-serif">
    <rect width="420" height="297" fill="${paper}"/>
    <rect x="8" y="8" width="404" height="281" fill="none" stroke="${line}" stroke-width=".5"/>
    <path d="M302 8V289M8 227H302M302 203H412" fill="none" stroke="${line}" stroke-width=".5"/>
    <g transform="translate(${ox} ${oy}) scale(${k})">${drawPlan(doc, look, { dimensions: true })}</g>
    <text x="12" y="236" font-size="4.2" fill="${ink}" font-weight="700">Furniture key</text>
    <text x="12" y="246" font-size="3.2" fill="${muted}">${doc.ents.filter((entity) => entity.k === "desk").length} workstations · option ${option} ${OPTIONS[option]}</text>
    <text x="306" y="17" font-size="4.2" fill="${ink}" font-weight="700">Room schedule</text>
    <text x="308" y="23" font-size="3" fill="${muted}">No</text><text x="316" y="23" font-size="3" fill="${muted}">Room</text><text x="382" y="23" font-size="3" fill="${muted}" text-anchor="end">Size, m</text><text x="408" y="23" font-size="3" fill="${muted}" text-anchor="end">Area</text>
    <g fill="${ink}">${schedule}</g>
    <text x="316" y="${totalY}" font-size="3.2" fill="${ink}">Open workspace</text>
    <text x="408" y="${totalY}" font-size="3.2" fill="${ink}" text-anchor="end">${open.toFixed(1)}</text>
    <text x="316" y="${totalY + 7}" font-size="3.2" fill="${ink}" font-weight="700">Total floor</text>
    <text x="408" y="${totalY + 7}" font-size="3.2" fill="${ink}" text-anchor="end" font-weight="700">${(doc.W * doc.D).toFixed(1)}</text>
    <text x="306" y="213" font-size="6" fill="${ink}" font-weight="700">ReAIM AI</text>
    <text x="306" y="226" font-size="2.7" fill="${muted}">Project</text>
    <text x="306" y="232" font-size="4.4" fill="${ink}" font-weight="700">${escapeHtml(meta.proj)}</text>
    <text x="306" y="244" font-size="2.7" fill="${muted}">Drawing</text>
    <text x="306" y="250" font-size="3.6" fill="${ink}">Furniture layout, option ${option}</text>
    <text x="306" y="260" font-size="2.7" fill="${muted}">Scale</text>
    <text x="306" y="266" font-size="3.6" fill="${ink}">1:${scale} at A3</text>
    <text x="361" y="260" font-size="2.7" fill="${muted}">Date</text>
    <text x="361" y="266" font-size="3.6" fill="${ink}">${date}</text>
    <text x="306" y="278" font-size="2.7" fill="${muted}">Drawn by</text>
    <text x="306" y="284" font-size="3.4" fill="${ink}">${escapeHtml(meta.by || "ReAIM AI studio")}</text>
    <text x="361" y="284" font-size="3.2" fill="#f0b66c">Not for construction</text>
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

export function planSvg(doc: LayoutDoc, look: Look) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2.4 -2.4 ${doc.W + 4.8} ${doc.D + 5}" font-family="sans-serif">${drawPlan(doc, look, { dimensions: true })}</svg>`;
}
