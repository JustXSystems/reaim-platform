import { COMPLIANCE_COLUMNS, complianceNotes, complianceRows, packText } from "@/compliance/export";
import { summaryText } from "@/compliance/present";
import type { ComplianceReport, ExitPoint } from "@/compliance/types";
import { gstRate } from "./analysis";
import { furnitureSpec, isRoom } from "./catalog";
import { rect, stretchOf, turn } from "./geometry";
import { shellRoomOf } from "./shell";
import { doorMarks } from "./shellLabels";
import { crossOf } from "./shellSvg";
import type { BoqResult, LayoutDoc } from "./types";

function crc32(bytes: Uint8Array) {
  let crc = -1;
  for (const value of bytes) {
    crc ^= value;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

function zip(files: Record<string, string>) {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  let count = 0;
  const record = (signature: number, fields: Array<[number, number]>) => {
    const bytes = [...new Uint8Array(new Uint32Array([signature]).buffer)];
    for (const [value, size] of fields) {
      for (let index = 0; index < size; index += 1) bytes.push(Math.floor(value / 2 ** (8 * index)) & 255);
    }
    return new Uint8Array(bytes);
  };
  for (const [name, content] of Object.entries(files)) {
    const filename = encoder.encode(name);
    const data = encoder.encode(content);
    const crc = crc32(data);
    const core: Array<[number, number]> = [
      [20, 2],
      [2048, 2],
      [0, 2],
      [0, 2],
      [33, 2],
      [crc, 4],
      [data.length, 4],
      [data.length, 4],
      [filename.length, 2],
      [0, 2],
    ];
    const header = record(0x04034b50, core);
    parts.push(header, filename, data);
    directory.push(record(0x02014b50, [[20, 2], ...core, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]]), filename);
    offset += header.length + filename.length + data.length;
    count += 1;
  }
  const directorySize = directory.reduce((sum, part) => sum + part.length, 0);
  return new Blob([...parts, ...directory, record(0x06054b50, [[0, 2], [0, 2], [count, 2], [count, 2], [directorySize, 4], [offset, 4], [0, 2]])].map((part) => part.slice()));
}

export function planDxf(doc: LayoutDoc, compliance?: { report: ComplianceReport; exits: ExitPoint[] }) {
  const lines = ["0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", "6", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES"];
  const box = (layer: string, item: { x: number; y: number; w: number; d: number }) => {
    const points = [
      [item.x, item.y],
      [item.x + item.w, item.y],
      [item.x + item.w, item.y + item.d],
      [item.x, item.y + item.d],
    ];
    points.forEach((start, index) => {
      const end = points[(index + 1) % 4];
      lines.push("0", "LINE", "8", layer, "10", start[0].toFixed(3), "20", (doc.D - start[1]).toFixed(3), "11", end[0].toFixed(3), "21", (doc.D - end[1]).toFixed(3));
    });
  };
  const { shell } = doc;
  const line = (layer: string, [ax, ay]: readonly number[], [bx, by]: readonly number[]) => lines.push("0", "LINE", "8", layer, "10", ax.toFixed(3), "20", (doc.D - ay).toFixed(3), "11", bx.toFixed(3), "21", (doc.D - by).toFixed(3));
  const ring = (layer: string, points: Array<[number, number]>) => points.forEach((point, index) => line(layer, point, points[(index + 1) % points.length]));
  const text = (layer: string, x: number, y: number, height: number, value: string) => lines.push("0", "TEXT", "8", layer, "10", x.toFixed(3), "20", (doc.D - y).toFixed(3), "40", height.toFixed(2), "1", value.replace(/²/g, "2").replace(/×/g, "x").replace(/[^\x20-\x7e]/g, "?"));
  if (!shell) box("SHELL", { x: 0, y: 0, w: doc.W, d: doc.D });
  else {
    shell.outline.forEach((points) => ring("SHELL", points));
    for (const wall of shell.walls) [wall.ring, ...wall.holes].forEach((points) => ring(wall.kind === "base" ? "WALL_BUILDING" : "WALL_PARTITION", points));
    shell.columns.forEach((points) => ring("COLUMNS", points));
    shell.glass.forEach((points) => ring("GLAZING", points));
    shell.fixtures.forEach((fixture) => ring("SANITARY", fixture.ring));
    for (const stair of shell.stairs) for (const [a, b] of stair.treads) line("STAIRS", a, b);
    for (const room of shell.rooms) {
      if (room.kind !== "lift" && room.kind !== "shaft") continue;
      const layer = room.kind === "lift" ? "LIFTS" : "SHAFTS";
      ring(layer, room.ring);
      for (const [a, b] of crossOf(room)) line(layer, a, b);
      text("LABELS", room.at[0] - 0.4, room.at[1], 0.2, room.name);
    }
    for (const door of shell.doors) {
      const layer = door.kind === "entry" || door.kind === "exit" ? "ENTRY_EXIT" : "DOORS";
      for (const { hinge, jamb, tip } of door.leaves) {
        line(layer, hinge, tip);
        // DXF arcs run anticlockwise with y up, so the plan is mirrored here.
        const angle = ([x, y]: readonly number[]) => ((Math.atan2(hinge[1] - y, x - hinge[0]) * 180) / Math.PI + 360) % 360;
        const [a, b] = [angle(tip), angle(jamb)];
        const [from, to] = (b - a + 360) % 360 <= 180 ? [a, b] : [b, a];
        lines.push("0", "ARC", "8", layer, "10", hinge[0].toFixed(3), "20", (doc.D - hinge[1]).toFixed(3), "40", Math.hypot(tip[0] - hinge[0], tip[1] - hinge[1]).toFixed(3), "50", from.toFixed(2), "51", to.toFixed(2));
      }
      if (door.leaves.length) continue;
      const [dx, dy] = [(Math.cos(door.angle) * door.width) / 2, (Math.sin(door.angle) * door.width) / 2];
      line(layer, [door.at[0] - dx, door.at[1] - dy], [door.at[0] + dx, door.at[1] + dy]);
    }
    for (const mark of doorMarks(shell)) text("ENTRY_EXIT", mark.text[0] - 0.5, mark.text[1], 0.3, mark.kind.toUpperCase());
  }
  for (const entity of doc.ents) {
    if (isRoom(entity)) {
      const drawn = shellRoomOf(shell, entity);
      if (drawn) {
        ring("ROOMS", drawn.ring);
        const [x, y] = [drawn.at[0] - (entity.name || drawn.name).length * 0.08, drawn.at[1]];
        text("LABELS", x, y, 0.2, entity.name || drawn.name);
        text("LABELS", x, y + 0.32, 0.15, `${drawn.area.toFixed(1)} m², ${drawn.size.map((value) => value.toFixed(2)).join(" × ")} m`);
        continue;
      }
      if (entity.poly && entity.poly.length >= 3) {
        entity.poly.forEach((start, index) => {
          const end = entity.poly![(index + 1) % entity.poly!.length];
          lines.push("0", "LINE", "8", `ROOM_${(entity.wall || "solid").toUpperCase()}`, "10", start[0].toFixed(3), "20", (doc.D - start[1]).toFixed(3), "11", end[0].toFixed(3), "21", (doc.D - end[1]).toFixed(3));
        });
      } else {
        box(`ROOM_${(entity.wall || "solid").toUpperCase()}`, rect(entity));
      }
      lines.push("0", "TEXT", "8", "LABELS", "10", (rect(entity).x + 0.3).toFixed(3), "20", (doc.D - rect(entity).y - 0.6).toFixed(3), "40", "0.3", "1", String(entity.name || "Room").replace(/[^\x20-\x7e]/g, "?"));
      continue;
    }
    const spec = furnitureSpec(entity);
    if (spec.mount) {
      const layer = spec.layer === "service" ? `SERVICES_${spec.g.toUpperCase()}` : spec.layer === "kit" ? `FITTINGS_${spec.g.toUpperCase()}` : "FITTINGS";
      box(layer, rect(entity));
      continue;
    }
    const [sx] = stretchOf(entity);
    for (const part of spec.p) {
      const [x, y] = turn(spec.stretch ? part[2] * sx : part[2], part[3], entity.r);
      const width = part[5] * sx;
      const W = entity.r & 1 ? part[6] : width;
      const D = entity.r & 1 ? width : part[6];
      box(spec.part ? "PARTITIONS" : "FURNITURE", { x: entity.x + x - W / 2, y: entity.y + y - D / 2, w: W, d: D });
    }
  }
  if (compliance) {
    const ascii = (value: string) => value.replace(/[^\x20-\x7e]/g, "-");
    compliance.exits.forEach((exit, index) => {
      const vertical = exit.side === "e" || exit.side === "w";
      const half = exit.width / 2;
      const [ax, ay] = vertical ? [0, half] : [half, 0];
      lines.push("0", "LINE", "8", "EXITS", "10", (exit.x - ax).toFixed(3), "20", (doc.D - exit.y + ay).toFixed(3), "11", (exit.x + ax).toFixed(3), "21", (doc.D - exit.y - ay).toFixed(3));
      lines.push("0", "TEXT", "8", "EXITS", "10", exit.x.toFixed(3), "20", (doc.D - exit.y).toFixed(3), "40", "0.3", "1", `EXIT ${index + 1}`);
    });
    complianceNotes(compliance.report).forEach((note, index) => {
      lines.push("0", "TEXT", "8", "COMPLIANCE", "10", "0.000", "20", (-1.5 - index * 0.5).toFixed(3), "40", "0.3", "1", ascii(note));
    });
  }
  lines.push("0", "ENDSEC", "0", "EOF");
  return lines.join("\n");
}

export function boqWorkbook(project: string, option: string, quantity: BoqResult, compliance?: ComplianceReport) {
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const ns = "http://schemas.openxmlformats.org/";
  const escape = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
  const text = (ref: string, value: string, style = 0) => `<c r="${ref}" t="inlineStr" s="${style}"><is><t>${escape(value)}</t></is></c>`;
  const number = (ref: string, value: number, style: number) => `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
  const formula = (ref: string, expr: string, value: number, style: number) => `<c r="${ref}" s="${style}"><f>${expr}</f><v>${value}</v></c>`;
  let row = 1;
  let group = "";
  const rows: string[] = [];
  const add = (content: string) => {
    rows.push(`<row r="${row}">${content}</row>`);
    row += 1;
  };
  add(text("A1", `${project}: bill of quantities`, 1));
  add(text("A2", `Option ${option}. Rates are samples unless you changed them.`));
  row = 4;
  add(["Section", "Item", "Quantity", "Unit", "Rate, INR", "Amount, INR"].map((header, index) => text(`${"ABCDEF"[index]}4`, header, 1)).join(""));
  for (const item of quantity.rows) {
    add((item.g !== group ? text(`A${row}`, (group = item.g), 1) : "") + text(`B${row}`, item.name) + number(`C${row}`, Math.round(item.q * 1000) / 1000, 2) + text(`D${row}`, item.unit) + number(`E${row}`, item.rate, 3) + formula(`F${row}`, `C${row}*E${row}`, item.q * item.rate, 3));
  }
  const last = row - 1;
  add(text(`B${row}`, "Subtotal", 1) + formula(`F${row}`, `SUM(F5:F${last})`, quantity.sub, 4));
  add(text(`B${row}`, "GST") + number(`E${row}`, gstRate(), 5) + formula(`F${row}`, `F${row - 1}*E${row}`, quantity.gst, 3));
  add(text(`B${row}`, "Total", 1) + formula(`F${row}`, `F${row - 2}+F${row - 1}`, quantity.total, 4));

  const extra = compliance
    ? [
        [`${project}: compliance report`],
        [`Option ${option}. ${packText(compliance)}`],
        [summaryText(compliance)],
        [],
        COMPLIANCE_COLUMNS,
        ...complianceRows(compliance),
      ]
        .map((values, index) => `<row r="${index + 1}">${values.map((value, column) => (value ? text(`${"ABCDEFGHI"[column]}${index + 1}`, value, index === 0 || index === 4 ? 1 : 0) : "")).join("")}</row>`)
        .join("")
    : "";

  return zip({
    "[Content_Types].xml": `${xml}<Types xmlns="${ns}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>${extra ? '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' : ""}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    "_rels/.rels": `${xml}<Relationships xmlns="${ns}package/2006/relationships"><Relationship Id="rId1" Type="${ns}officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${xml}<workbook xmlns="${ns}spreadsheetml/2006/main" xmlns:r="${ns}officeDocument/2006/relationships"><sheets><sheet name="BOQ" sheetId="1" r:id="rId1"/>${extra ? '<sheet name="Compliance" sheetId="2" r:id="rId3"/>' : ""}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${xml}<Relationships xmlns="${ns}package/2006/relationships"><Relationship Id="rId1" Type="${ns}officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${ns}officeDocument/2006/relationships/styles" Target="styles.xml"/>${extra ? `<Relationship Id="rId3" Type="${ns}officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>` : ""}</Relationships>`,
    ...(extra ? { "xl/worksheets/sheet2.xml": `${xml}<worksheet xmlns="${ns}spreadsheetml/2006/main"><sheetData>${extra}</sheetData></worksheet>` } : {}),
    "xl/styles.xml": `${xml}<styleSheet xmlns="${ns}spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="6"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1"/><xf xfId="0" numFmtId="4" applyNumberFormat="1"/><xf xfId="0" numFmtId="4" applyNumberFormat="1"/><xf xfId="0" numFmtId="4" fontId="1" applyNumberFormat="1" applyFont="1"/><xf xfId="0" numFmtId="9" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    "xl/worksheets/sheet1.xml": `${xml}<worksheet xmlns="${ns}spreadsheetml/2006/main"><sheetData>${rows.join("")}</sheetData></worksheet>`,
  });
}
