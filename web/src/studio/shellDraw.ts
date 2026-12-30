import type { Ring } from "./roomShape";
import type { Shell, ShellRoom } from "./shell";

type Pt = [number, number];

const INK = "#16202c";
const TINT: Partial<Record<string, string>> = {
  lift: "#e3e8ee",
  shaft: "#e3e8ee",
  staircase: "#edf0f3",
  menwc: "#e2f1f5",
  womenwc: "#e2f1f5",
  accessible: "#e2f1f5",
  wc: "#e2f1f5",
  electrical: "#f7efdd",
  it: "#f7efdd",
  storeroom: "#f3f0ea",
  lobby: "#f8f9f4",
  reception: "#f8f9f4",
};

const metres = (value: number) => value.toFixed(value < 10 ? 2 : 1);

/** Splits a name over lines so it fits the width beside its own label point. */
export function wrapName(name: string, limit: number) {
  const lines: string[] = [];
  for (const word of name.split(" ")) {
    const last = lines[lines.length - 1];
    if (last !== undefined && `${last} ${word}`.length <= limit) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

export function roomNote(room: ShellRoom) {
  return [`${room.area.toFixed(1)} m²`, `${metres(room.size[0])} × ${metres(room.size[1])} m`];
}

/** Paints the structure: walls, columns, glazing, doors, stairs, fixtures, and centred room names. */
export function paintShell(ctx: CanvasRenderingContext2D, shell: Shell, scale: number, ox = 0, oy = 0) {
  const at = ([x, y]: Pt): Pt => [ox + x * scale, oy + y * scale];
  const trace = (ring: Ring) => {
    ring.forEach((point, index) => {
      const [x, y] = at(point);
      if (index) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.closePath();
  };
  const paint = (rings: Ring[], fill: string | null, stroke: string | null = null, width = 1) => {
    ctx.beginPath();
    rings.forEach(trace);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill("evenodd");
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.stroke();
    }
  };
  const line = (a: Pt, b: Pt) => {
    ctx.beginPath();
    ctx.moveTo(...at(a));
    ctx.lineTo(...at(b));
    ctx.stroke();
  };
  const fine = Math.max(0.8, scale * 0.012);
  ctx.save();
  ctx.lineJoin = "round";
  for (const ring of shell.outline) paint([ring], "#ffffff");
  for (const room of shell.rooms) paint([room.ring, ...room.holes], TINT[room.kind] ?? "#fbfcfd");

  ctx.strokeStyle = "#8a97a5";
  ctx.lineWidth = fine;
  for (const stair of shell.stairs) for (const [a, b] of stair.treads) line(a, b);
  for (const room of shell.rooms) {
    if (room.kind !== "lift" && room.kind !== "shaft") continue;
    const [c, s] = [Math.cos(room.angle), Math.sin(room.angle)];
    const uv = room.ring.map(([x, y]) => [x * c + y * s, y * c - x * s]);
    const [u0, u1, v0, v1] = [Math.min(...uv.map((p) => p[0])), Math.max(...uv.map((p) => p[0])), Math.min(...uv.map((p) => p[1])), Math.max(...uv.map((p) => p[1]))];
    const back = (u: number, v: number): Pt => [u * c - v * s, u * s + v * c];
    ctx.save();
    ctx.beginPath();
    trace(room.ring);
    ctx.clip();
    line(back(u0, v0), back(u1, v1));
    line(back(u0, v1), back(u1, v0));
    ctx.restore();
    if (room.kind === "lift") paint([room.ring], null, INK, fine * 1.4);
  }
  for (const fixture of shell.fixtures) paint([fixture.ring], "#ffffff", "#2f7d92", fine * 1.2);
  for (const ring of shell.glass) paint([ring], "#bfe3ee", "#3b8aa3", fine);
  for (const wall of shell.walls) paint([wall.ring, ...wall.holes], wall.kind === "base" ? INK : "#46566a", wall.kind === "base" ? INK : "#46566a", fine * 0.5);
  for (const ring of shell.columns) paint([ring], "#05090e");

  for (const door of shell.doors) {
    const outer = door.kind === "entry" ? "#0b8f5a" : door.kind === "exit" ? "#c2410c" : null;
    ctx.strokeStyle = outer ?? "#5b6b7c";
    ctx.lineWidth = fine * (outer ? 2 : 1.3);
    for (const { hinge, jamb, tip } of door.leaves) {
      line(hinge, tip);
      const [x, y] = at(hinge);
      const [a0, a1] = [Math.atan2(tip[1] - hinge[1], tip[0] - hinge[0]), Math.atan2(jamb[1] - hinge[1], jamb[0] - hinge[0])];
      const turn = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
      ctx.beginPath();
      ctx.arc(x, y, Math.hypot(tip[0] - hinge[0], tip[1] - hinge[1]) * scale, a0, a0 + turn, turn < 0);
      ctx.stroke();
    }
    if (!door.leaves.length) {
      const [dx, dy] = [(Math.cos(door.angle) * door.width) / 2, (Math.sin(door.angle) * door.width) / 2];
      line([door.at[0] - dx, door.at[1] - dy], [door.at[0] + dx, door.at[1] + dy]);
    }
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const write = (lines: Array<{ text: string; bold: boolean }>, size: number, [x, y]: Pt) => {
    const step = size * 1.2;
    lines.forEach((item, index) => {
      ctx.font = `${item.bold ? 700 : 500} ${item.bold ? size : size * 0.82}px Arial, sans-serif`;
      ctx.lineWidth = size * 0.28;
      ctx.strokeStyle = "rgba(255,255,255,0.92)";
      const row = y + (index - (lines.length - 1) / 2) * step;
      ctx.strokeText(item.text, x, row);
      ctx.fillStyle = item.bold ? INK : "#4a5968";
      ctx.fillText(item.text, x, row);
    });
  };
  for (const room of shell.rooms) {
    const roomy = Math.min(room.size[0], room.size[1]);
    const size = Math.max(0.16, Math.min(0.5, roomy * 0.13)) * scale;
    const names = wrapName(room.name, Math.max(6, Math.floor((Math.max(room.size[0], roomy) * 0.75 * scale) / (size * 0.56))));
    const notes = room.kind === "lift" || room.kind === "shaft" || room.area < 3 ? [] : roomNote(room);
    write([...names.map((text) => ({ text, bold: true })), ...notes.map((text) => ({ text, bold: false }))], size, at(room.at));
    for (const zone of room.zones ?? []) write([{ text: zone.name, bold: true }], size, at(zone.at));
  }
  for (const door of shell.doors) {
    if (door.kind !== "entry" && door.kind !== "exit") continue;
    const size = 0.3 * scale;
    const [x, y] = at(door.at);
    ctx.font = `700 ${size}px Arial, sans-serif`;
    ctx.lineWidth = size * 0.3;
    ctx.strokeStyle = "#ffffff";
    ctx.strokeText(door.kind.toUpperCase(), x, y);
    ctx.fillStyle = door.kind === "entry" ? "#0b8f5a" : "#c2410c";
    ctx.fillText(door.kind.toUpperCase(), x, y);
  }
  ctx.restore();
}
