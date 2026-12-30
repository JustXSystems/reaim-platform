import type { Ring } from "./roomShape";
import type { Shell } from "./shell";
import { doorMarks, LINE_STEP, NOTE_SCALE, shellLabels } from "./shellLabels";
import { crossOf, PLAN_INK, roomTint } from "./shellSvg";

type Pt = [number, number];

const INK = PLAN_INK.base;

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
  for (const room of shell.rooms) paint([room.ring, ...room.holes], roomTint(room.kind));

  ctx.strokeStyle = "#8a97a5";
  ctx.lineWidth = fine;
  for (const stair of shell.stairs) for (const [a, b] of stair.treads) line(a, b);
  for (const room of shell.rooms) {
    if (room.kind !== "lift" && room.kind !== "shaft") continue;
    for (const [a, b] of crossOf(room)) line(a, b);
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
  const write = (text: string, x: number, y: number, size: number, bold: boolean, fill: string) => {
    ctx.font = `${bold ? 700 : 500} ${size}px Arial, sans-serif`;
    ctx.lineWidth = size * 0.28;
    ctx.strokeStyle = "rgba(255,255,255,0.92)";
    ctx.strokeText(text, x, y);
    ctx.fillStyle = fill;
    ctx.fillText(text, x, y);
  };
  for (const label of shellLabels(shell, { max: 0.5, min: 0.16 })) {
    const [x, y] = at([label.x, label.y]);
    label.lines.forEach((item, index) => {
      const row = y + (index - (label.lines.length - 1) / 2) * label.size * LINE_STEP * scale;
      write(item.text, x, row, label.size * scale * (item.bold ? 1 : NOTE_SCALE), item.bold, item.bold ? PLAN_INK.text : PLAN_INK.note);
    });
  }
  for (const mark of doorMarks(shell)) write(mark.kind.toUpperCase(), ...at(mark.text), 0.4 * scale, true, PLAN_INK[mark.kind]);
  ctx.restore();
}
