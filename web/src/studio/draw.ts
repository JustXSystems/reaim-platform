import { ACCENTS, FURNITURE, furnitureSpec, isRoom, OPTION_COLORS, ROOMS, round1 } from "./catalog";
import { boxRing, doorAt, footprint, rect, ringText, solidBox, solidRing, stretchOf } from "./geometry";
import { roomArea } from "./roomShape";
import { iconMarkup, roomIcon } from "./icons";
import { formatPlanArea, formatPlanLength, formatPlanSize, type PlanUnits } from "./planUnits";
import { shellRoomOf, type ShellRoom } from "./shell";
import { coreMarkup, dimensionMarkup, floorMarkup, labelMarkup, PLAN_INK, ringPath, roomTint, structureMarkup } from "./shellSvg";
import type { Entity, EntityKind, LayoutDoc, Look, OptionId, PlanLayers, WalkResult } from "./types";

function colors(look: Look) {
  return {
    wood: "#e2cda9",
    dwood: "#b08d62",
    dark: "#5d6b78",
    fab: ACCENTS[look.acc],
    scr: "#26323f",
    white: "#fff",
    seat: "#8b99a6",
    leaf: "#7fb39b",
    leaf2: "#629d87",
    pot: "#c9b79c",
    amb: "#e8a44e",
    glass: "#9cc4d6",
    wall: "#2c3945",
    metal: "#c5ced6",
    lamp: "#ffe58a",
    paper: "#f7f4ea",
    red: "#c4503b",
    blue: "#3d6690",
    green: "#2f8f5b",
    rug: "#8f9aa6",
    rug2: "#e3dccd",
    gold: "#c9a25c",
  } as Record<string, string>;
}

export function symbolMarkup(kind: keyof typeof FURNITURE, look: Look, length?: number, depth?: number, outline = 0) {
  const palette = colors(look);
  const spec = FURNITURE[kind];
  const sx = length ? length / (spec.stretch ? spec.w : 2.4) : 1;
  const sy = depth ? depth / spec.d : 1;
  const line = outline ? ` stroke="#1c2836" stroke-width="${outline.toFixed(3)}"` : "";
  return spec.p
    .filter((part) => !part[8])
    .map((part) => {
      const width = part[5] * sx;
      const x = spec.stretch ? part[2] * sx : part[2];
      if (part[0] === "b") {
        const h = part[6] * sy;
        return `<rect x="${n3(x - width / 2)}" y="${n3(part[3] * sy - h / 2)}" width="${n3(width)}" height="${n3(h)}" rx="${n3(Math.min(0.05, h / 3))}" fill="${palette[part[1]]}"${line}/>`;
      }
      return `<circle cx="${n3(x)}" cy="${part[3]}" r="${n3(part[5] / 2)}" fill="${palette[part[1]]}"${outline ? line : ""}/>`;
    })
    .join("");
}

const n3 = (value: number) => Math.round(value * 1000) / 1000;

const SERVICE_COLORS: Record<string, string> = {
  elec: "#c77d0a", light: "#d9a400", hvac: "#2f8fb0", safety: "#c8443a", security: "#6a55b5", itav: "#2f6fb5", av: "#3c8d6d",
};

export const DEFAULT_LAYERS: PlanLayers = { kit: true, service: false };

export function layerVisible(entity: Entity, layers: PlanLayers = DEFAULT_LAYERS) {
  const layer = furnitureSpec(entity)?.layer;
  return !layer || layers[layer];
}

/** Draws mounted items in stacking order: flat, tucked, then everything above the furniture. */
export function mountedOrder(ents: Entity[], below: boolean, layers: PlanLayers = DEFAULT_LAYERS) {
  const pick = (mount: string) => ents.filter((entity) => furnitureSpec(entity)?.mount === mount && layerVisible(entity, layers));
  return below ? [...pick("mat"), ...pick("under")] : [...pick("surface"), ...pick("wall"), ...pick("opening"), ...pick("ceiling")];
}

const symbols = new WeakMap<object, { acc: string; markup: string }>();
function cachedSymbol(kind: keyof typeof FURNITURE, look: Look, outline: number) {
  const parts = FURNITURE[kind].p;
  const known = symbols.get(parts);
  if (known && known.acc === look.acc) return known.markup;
  const markup = symbolMarkup(kind, look, undefined, undefined, outline);
  symbols.set(parts, { acc: look.acc, markup });
  return markup;
}

/** One shape per accessory, for zoomed-out views of crowded floors. */
function simpleMarkup(entity: Entity, palette: Record<string, string>) {
  const parts = furnitureSpec(entity).p.filter((part) => !part[8]);
  const main = parts.reduce((a, b) => (b[5] * b[6] > a[5] * a[6] ? b : a), parts[0]);
  const fill = palette[main[1]];
  if (main[0] !== "b") return `<circle cx="${entity.x}" cy="${entity.y}" r="${n3(main[5] / 2)}" fill="${fill}"/>`;
  return `<polygon points="${ringText(boxRing(entity.x, entity.y, main[5], main[6], entity.r))}" fill="${fill}" stroke="#1c2836" stroke-width=".012"/>`;
}

function mountedMarkup(entity: Entity, look: Look, marked: string | null, through: boolean, simple?: Record<string, string>) {
  const spec = furnitureSpec(entity);
  if (simple && through && !marked && !spec.stretch && (spec.mount === "surface" || spec.mount === "under") && Math.max(spec.w, spec.d) < 1.2) return simpleMarkup(entity, simple);
  const kind = entity.k as keyof typeof FURNITURE;
  const box = rect(entity);
  const [sx, sy] = stretchOf(entity);
  const small = Math.max(box.w, box.d) < 0.4;
  const pad = small ? 0.04 : 0.02;
  let body: string;
  if (spec.mount === "ceiling" && !["baffle", "linearlight", "slotdiff", "tracklight", "hangsign"].includes(entity.k)) {
    const color = SERVICE_COLORS[spec.g] ?? "#b98a2e";
    const r = Math.max(0.16, Math.max(box.w, box.d) / 2);
    const ring = spec.layer === "service" && small;
    body = ring
      ? `<circle cx="${entity.x}" cy="${entity.y}" r="${r}" fill="${color}" fill-opacity=".9" stroke="#fff" stroke-width=".03"/><circle cx="${entity.x}" cy="${entity.y}" r=".06" fill="#fff"/>`
      : `<circle cx="${entity.x}" cy="${entity.y}" r="${r}" fill="${entity.k === "pendant" ? "#c9a25c" : color}" fill-opacity=".12" stroke="${color}" stroke-width=".035" stroke-dasharray=".1 .07" pointer-events="none"/>`;
    if (!ring) body += `<circle cx="${entity.x}" cy="${entity.y}" r=".09" fill="${color}" stroke="#fff" stroke-width=".02"/>`;
    return `<g data-id="${entity.id}"${!marked && through ? ' pointer-events="none"' : ""}><title>${escapeHtml(spec.n)}</title><circle cx="${entity.x}" cy="${entity.y}" r=".14" fill="transparent"/>${body}${marked ? `<circle cx="${entity.x}" cy="${entity.y}" r="${r + 0.06}" fill="#e8a44e" fill-opacity=".25" stroke="${marked}" stroke-width=".05"/>` : ""}</g>`;
  }
  if ((spec.mount === "wall" && Math.max(spec.w, spec.d) < 0.5) || (spec.layer === "service" && spec.mount === "mat")) {
    const color = SERVICE_COLORS[spec.g] ?? "#7a6a55";
    body = `<rect x="${n3(box.x + box.w / 2 - 0.14)}" y="${n3(box.y + box.d / 2 - 0.14)}" width=".28" height=".28" rx="${spec.g === "safety" ? 0.14 : 0.05}" fill="${color}" stroke="#fff" stroke-width=".035"/>`;
    if (entity.k === "exitsign") body = `<rect x="${entity.x - 0.42}" y="${entity.y - 0.17}" width=".84" height=".34" rx=".05" fill="#1f8a4c"/><text x="${entity.x}" y="${n3(entity.y + 0.09)}" text-anchor="middle" font-size=".25" font-weight="700" fill="#fff" font-family="Arial,sans-serif">EXIT</text>`;
  } else {
    const thin = spec.mount === "wall" || spec.mount === "ceiling" ? Math.max(1, 0.08 / spec.d) : 1;
    const outline = spec.stretch || sx !== 1 || sy !== 1 ? 0 : Math.min(0.014, Math.max(spec.w, spec.d) / 18);
    body = `<g transform="translate(${entity.x} ${entity.y}) rotate(${entity.r * 90})${thin > 1 ? ` scale(1 ${n3(thin)})` : ""}"${spec.mount === "ceiling" ? ' opacity=".55"' : spec.mount === "mat" && entity.k !== "roundrug" ? ' opacity=".8"' : ""}>${entity.len || entity.dep ? symbolMarkup(kind, look, entity.len, entity.dep, outline) : cachedSymbol(kind, look, outline)}</g>`;
  }
  const hitBox = spec.mount === "ceiling" ? "" : `<rect x="${n3(box.x - pad)}" y="${n3(box.y - pad)}" width="${n3(box.w + pad * 2)}" height="${n3(box.d + pad * 2)}" fill="transparent"/>`;
  const mark = marked ? `<rect x="${n3(box.x - 0.06)}" y="${n3(box.y - 0.06)}" width="${n3(box.w + 0.12)}" height="${n3(box.d + 0.12)}" rx=".04" fill="#e8a44e" fill-opacity=".2" stroke="${marked}" stroke-width=".05"/>` : "";
  return `<g data-id="${entity.id}"${!marked && through ? ' pointer-events="none"' : ""}><title>${escapeHtml(spec.n)}</title>${marked || !through ? hitBox || `<rect x="${n3(box.x - 0.05)}" y="${n3(box.y - 0.05)}" width="${n3(box.w + 0.1)}" height="${n3(box.d + 0.1)}" fill="transparent"/>` : ""}${body}${mark}</g>`;
}

/** Details built into the furniture itself. Loose objects are separate library items. */
function detailMarkup(kind: string, look: Look) {
  const palette = colors(look);
  const box = (x: number, y: number, w: number, h: number, fill: string) =>
    `<rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx=".015" fill="${fill}" stroke="#1c2836" stroke-width=".012"/>`;
  const dot = (x: number, y: number, r: number, fill: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="#1c2836" stroke-width=".012"/>`;
  const arms = (x: number, y: number) => box(x - 0.28, y, 0.06, 0.32, palette.dark) + box(x + 0.28, y, 0.06, 0.32, palette.dark);
  if (kind === "bench") return [-2.1, -0.7, 0.7, 2.1].map((x) => arms(x, 0.32)).join("");
  if (kind === "task") return arms(0, 0);
  if (kind === "credenza") return box(-0.45, 0, 0.7, 0.28, "none") + box(0.45, 0, 0.7, 0.28, "none");
  if (kind === "locker") return box(0, 0, 0.32, 0.36, "none") + dot(0.12, 0.08, 0.03, palette.dark);
  if (kind === "printer") return box(0.16, 0.18, 0.18, 0.1, palette.scr);
  if (kind === "filing") return box(0, 0.18, 0.18, 0.03, palette.dark);
  if (kind === "lockbank") return [-0.6, 0, 0.6].map((x) => box(x, 0, 0.5, 0.36, "none")).join("");
  if (kind === "coat") return box(0, 0, 0.36, 0.03, palette.dwood) + box(0, 0, 0.03, 0.36, palette.dwood);
  if (kind === "rack") return box(0, 0.28, 0.5, 0.04, palette.scr);
  if (kind === "desk") return arms(0, 0.32);
  if (kind === "exec") return arms(0, -0.85);
  if (kind === "acoustic") return box(0, 0, 1.4, 0.03, palette.fab);
  if (kind === "display") return box(0, 0, 1.1, 0.03, "#6f97bf");
  if (kind === "sofa") return box(-0.45, 0, 0.86, 0.56, "none") + box(0.45, 0, 0.86, 0.56, "none");
  if (kind === "fridge") return box(0, 0.18, 0.42, 0.03, palette.metal) + box(0, -0.16, 0.42, 0.03, palette.metal);
  if (kind === "water") return dot(0, 0, 0.1, palette.glass);
  if (kind === "stool") return dot(0, 0, 0.08, palette.dark);
  if (kind === "plant") return [0, 1, 2, 3, 4, 5].map((n) => `<ellipse cx=".17" rx=".15" ry=".07" fill="${n % 2 ? palette.leaf : palette.leaf2}" transform="rotate(${n * 60})"/>`).join("") + dot(0, 0, 0.05, palette.dwood);
  return "";
}

function floorPattern(width: number, depth: number, look: Look) {
  const floor = look.floor;
  const sx = floor === "oak" ? 1.2 : 0.6;
  const sy = floor === "oak" ? 0.3 : 0.6;
  let path = "";
  for (let y = sy; y < depth; y += sy) path += `M0 ${round1(y)}H${width}`;
  if (floor === "oak") {
    for (let j = 0; j * sy < depth; j += 1) {
      for (let x = ((j * 0.45) % sx) + 0.3; x < width; x += sx) {
        path += `M${x.toFixed(2)} ${(j * sy).toFixed(2)}v${Math.min(sy, depth - j * sy).toFixed(2)}`;
      }
    }
  } else if (floor !== "terrazzo") {
    for (let x = sx; x < width; x += sx) path += `M${round1(x)} 0V${depth}`;
  } else {
    for (let i = 0; i < width * depth * 3; i += 1) {
      path += `M${((i * 7.31) % width).toFixed(2)} ${((i * 3.77) % depth).toFixed(2)}h.04`;
    }
  }
  return `<path d="${path}" fill="none" stroke="#5d6b78" stroke-width="${floor === "terrazzo" ? 0.05 : 0.014}" opacity=".28" pointer-events="none"/>`;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

let clips = 0;

export function drawPlan(
  doc: LayoutDoc,
  look: Look,
  options: {
    selected?: string | null;
    extra?: string | null;
    clashes?: string[];
    dimensions?: boolean;
    walk?: WalkResult | false;
    underlay?: boolean;
    thumbnail?: boolean;
    option?: OptionId;
    layers?: PlanLayers;
    /** Attached accessories let clicks pass through to their host. */
    passive?: boolean;
    /** Display units for room areas and floor dimensions. */
    units?: PlanUnits;
    /** Room names and areas. Defaults to shown. */
    labels?: boolean;
  } = {},
) {
  const clashIds = new Set(options.clashes || []);
  const { W, D, shell } = doc;
  const drawn = new Map(doc.ents.filter(isRoom).flatMap((entity) => {
    const room = shellRoomOf(shell, entity);
    return room ? [[entity.id, room] as const] : [];
  }));
  const clip = `floor-${(clips += 1)}`;
  /** Keeps floor finishes and heat inside a building of any shape. */
  const voids = shell?.rooms.filter((room) => room.kind === "shaft" && /courtyard/i.test(room.name)).map((room) => room.ring) ?? [];
  const onPlate = (content: string) => (shell && content ? `<clipPath id="${clip}"><path d="${ringPath([...shell.outline, ...voids])}" clip-rule="evenodd"/></clipPath><g clip-path="url(#${clip})">${content}</g>` : content);
  let markup = "";
  const simple = options.passive && doc.ents.length > 1200 ? colors(look) : undefined;
  const mounted = (below: boolean) => {
    const shown = mountedOrder(doc.ents, below, options.layers ?? DEFAULT_LAYERS);
    const chosen = doc.ents.find((entity) => entity.id === options.selected);
    if (chosen && !shown.includes(chosen) && furnitureSpec(chosen)?.mount && ["mat", "under"].includes(furnitureSpec(chosen).mount!) === below) shown.push(chosen);
    return shown
      .map((entity) => mountedMarkup(entity, look, clashIds.has(entity.id) ? "#c4362b" : entity.id === options.selected || entity.id === options.extra ? "#d08a35" : null, Boolean(options.passive && (entity.on || (doc.fit !== undefined && /^f\d+$/.test(entity.id) && furnitureSpec(entity).layer)))), simple)
      .join("");
  };
  // Evenly spaced grid lines would be invented on a real building.
  if (!options.thumbnail && !shell) {
    for (let x = 0, i = 0; x <= W + 0.01; x += W / 5, i += 1) {
      markup += `<line x1="${x}" x2="${x}" y1="-1.1" y2="${D + 0.6}" stroke="#a9b5bf" stroke-width=".03" stroke-dasharray=".5 .15 .1 .15"/><circle cx="${x}" cy="-1.55" r=".45" fill="#fff" stroke="#6c7b88" stroke-width=".04"/><text x="${x}" y="-1.38" text-anchor="middle" font-size=".48" fill="#354550">${"ABCDEF"[i]}</text>`;
    }
    for (let y = 0, i = 1; y <= D + 0.01; y += D / 3, i += 1) {
      markup += `<line y1="${y}" y2="${y}" x1="-1.1" x2="${W + 0.6}" stroke="#a9b5bf" stroke-width=".03" stroke-dasharray=".5 .15 .1 .15"/><circle cy="${y}" cx="-1.55" r=".45" fill="#fff" stroke="#6c7b88" stroke-width=".04"/><text x="-1.55" y="${y + 0.17}" text-anchor="middle" font-size=".48" fill="#354550">${i}</text>`;
    }
  }
  if (!options.thumbnail) {
    if (options.dimensions) {
      markup += `<path d="M0 ${D + 1.3}H${W}M0 ${D + 1.05}v.5M${W} ${D + 1.05}v.5M${W + 1.2} 0V${D}M${W + 0.95} 0h.5M${W + 0.95} ${D}h.5" stroke="#354550" stroke-width=".04" fill="none"/><text x="${W / 2}" y="${D + 1.95}" text-anchor="middle" font-size=".55" fill="#354550">${formatPlanLength(W, options.units)}</text><text transform="translate(${W + 1.8} ${D / 2}) rotate(90)" text-anchor="middle" font-size=".55" fill="#354550">${formatPlanLength(D, options.units)}</text>`;
    }
  }
  if (shell && options.dimensions && !options.thumbnail) markup += dimensionMarkup(shell, "#354550", "#ffffff", 0.4, options.units === "ft" ? "ft" : "m");
  if (!options.underlay) markup += shell ? floorMarkup(shell, PLAN_INK) : `<rect width="${W}" height="${D}" fill="#fff"/>`;
  if (options.walk) {
    let heat = "";
    const { g, nx, ny, C } = options.walk;
    for (let j = 0; j < ny; j += 1) {
      for (let i = 0; i < nx; ) {
        const value = C[j * nx + i];
        const band = value === Infinity ? -1 : Math.min(9, Math.floor((value * g) / 5 / 3));
        let run = 1;
        while (i + run < nx) {
          const next = C[j * nx + i + run];
          if ((next === Infinity ? -1 : Math.min(9, Math.floor((next * g) / 5 / 3))) !== band) break;
          run += 1;
        }
        if (band >= 0) {
          heat += `<rect x="${i * g}" y="${j * g}" width="${Math.min(run * g, W - i * g)}" height="${Math.min(g, D - j * g) + 0.01}" fill="#e8a44e" opacity="${0.08 + band * 0.085}"/>`;
        }
        i += run;
      }
    }
    markup += onPlate(heat);
    for (const route of options.walk.routes || []) {
      if (route.points.length < 2) continue;
      markup += `<polyline points="${route.points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ")}" fill="none" stroke="#1d6f9a" stroke-width=".08" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>`;
    }
  }
  for (const entity of doc.ents) {
    if (!isRoom(entity)) continue;
    const box = rect(entity);
    const selected = options.selected === entity.id || options.extra === entity.id;
    const bad = clashIds.has(entity.id);
    const own = drawn.get(entity.id);
    if (own) {
      const d = ringPath([own.ring, ...own.holes]);
      markup += `<g data-id="${entity.id}"><title>${escapeHtml(entity.name || own.name)}</title><path d="${d}" fill="${roomTint(entity.k)}" fill-rule="evenodd"${options.walk || options.underlay ? ' fill-opacity=".3"' : ""}/>${selected || bad ? `<path d="${d}" fill="${bad ? "#c4362b" : "#e8a44e"}" fill-rule="evenodd" fill-opacity=".14" stroke="${bad ? "#c4362b" : "#d08a35"}" stroke-width=".14"/>` : ""}</g>`;
      continue;
    }
    const fill = `${ROOMS[entity.k].c}`;
    const opacity = options.walk || options.underlay ? 'fill-opacity=".3"' : "";
    const stroke = entity.wall === "open" ? 'stroke="#9aa8b4" stroke-width=".05" stroke-dasharray=".25 .2"' : `stroke="${entity.wall === "glass" ? "#6d9db3" : "#2c3945"}" stroke-width="${entity.wall === "glass" ? 0.1 : 0.16}"`;
    markup += entity.poly && entity.poly.length >= 3
      ? `<g data-id="${entity.id}"><polygon points="${entity.poly.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join(" ")}" fill="${fill}" ${opacity} ${stroke}/>`
      : `<g data-id="${entity.id}"><rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.d}" fill="${fill}" ${opacity} ${stroke}/>`;
    if (entity.wall !== "open") {
      const door = doorAt(entity);
      const leaf = entity.dw ?? 0.9;
      const half = leaf / 2;
      const swing = (entity.door === "s" || entity.door === "e" ? -1 : 1) * (entity.ds === "out" ? -1 : 1);
      const arc = options.thumbnail || entity.ds === "slide";
      if (door.tilt) markup += `<g transform="rotate(${(door.tilt * 180) / Math.PI} ${door.x} ${door.y})">`;
      markup += door.h
        ? `<path d="M${door.x - half} ${door.y}H${door.x + half}" stroke="${ROOMS[entity.k].c}" stroke-width=".2"/>${arc ? "" : `<path d="M${door.x - half} ${door.y}v${swing * leaf}A${leaf} ${leaf} 0 0 ${swing > 0 ? 0 : 1} ${door.x + half} ${door.y}" fill="none" stroke="#2c3945" stroke-width=".04"/>`}`
        : `<path d="M${door.x} ${door.y - half}V${door.y + half}" stroke="${ROOMS[entity.k].c}" stroke-width=".2"/>${arc ? "" : `<path d="M${door.x} ${door.y - half}h${swing * leaf}A${leaf} ${leaf} 0 0 ${swing > 0 ? 1 : 0} ${door.x} ${door.y + half}" fill="none" stroke="#2c3945" stroke-width=".04"/>`}`;
      if (door.tilt) markup += "</g>";
    }
    if (!options.thumbnail && options.labels !== false) {
      markup += `<text x="${box.x + 0.28}" y="${box.y + 0.58}" font-size=".44" font-weight="600" fill="#24323e">${escapeHtml(entity.name || ROOMS[entity.k].n)}<tspan dx=".2" font-weight="400" fill="#4c5a68">${options.units ? formatPlanArea(roomArea(entity), options.units) : `${round1(roomArea(entity))} m²`}</tspan></text><text x="${box.x + 0.28}" y="${box.y + 1.02}" font-size=".32" fill="#4c5a68">${options.units ? formatPlanSize(entity.w!, entity.d!, options.units) : `${entity.w.toFixed(2)} × ${entity.d.toFixed(2)} m`}</text>`;
    }
    if (selected || bad) {
      markup += entity.poly && entity.poly.length >= 3
        ? `<polygon points="${entity.poly.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join(" ")}" fill="none" stroke="${bad ? "#c4362b" : "#d08a35"}" stroke-width=".14"/>`
        : `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.d}" fill="none" stroke="${bad ? "#c4362b" : "#d08a35"}" stroke-width=".14"/>`;
    }
    // The corners of a free-form room have handles of their own on the canvas.
    if (selected && !entity.poly) markup += `<rect data-h="1" x="${box.x + box.w - 0.35}" y="${box.y + box.d - 0.35}" width=".7" height=".7" fill="#e8a44e" stroke="#101722" stroke-width=".05" style="cursor:nwse-resize"/>`;
    markup += "</g>";
  }
  if (shell) markup += coreMarkup(shell, PLAN_INK, options.thumbnail ? 0.05 : 0.025);
  if (!options.thumbnail) {
    // A bare structure stays a clean drawing. The finish appears with the interior.
    if (!shell || doc.ents.some((entity) => !isRoom(entity))) markup += onPlate(floorPattern(W, D, look));
    markup += mounted(true);
    for (const entity of doc.ents) {
      if (!isRoom(entity) && !furnitureSpec(entity).part && !furnitureSpec(entity).mount) {
        if (Number.isInteger(entity.r)) {
          const box = solidBox(entity);
          markup += `<rect x="${box.x + 0.09}" y="${box.y + 0.11}" width="${box.w}" height="${box.d}" rx="${entity.k === "plant" ? 0.3 : 0.1}" fill="#101722" opacity=".14" pointer-events="none"/>`;
        } else markup += `<polygon transform="translate(.09 .11)" points="${ringText(solidRing(entity))}" fill="#101722" opacity=".14" pointer-events="none"/>`;
      }
    }
  }
  for (const entity of doc.ents) {
    if (isRoom(entity) || furnitureSpec(entity).mount) continue;
    markup += `<g data-id="${entity.id}">`;
    if (options.thumbnail) {
      markup += `<polygon points="${ringText(footprint(entity))}" fill="${entity.k === "desk" ? OPTION_COLORS[options.option || "B"] : entity.k === "plant" ? "#7fb39b" : "#c4a47a"}" stroke="#fff" stroke-width=".12"/>`;
    } else {
      markup += `<polygon points="${ringText(footprint(entity, 0.05))}" fill="transparent"/><g transform="translate(${entity.x} ${entity.y}) rotate(${entity.r * 90})">${symbolMarkup(entity.k as keyof typeof FURNITURE, look, entity.len)}${detailMarkup(entity.k, look)}</g>`;
    }
    if (clashIds.has(entity.id) || options.selected === entity.id || options.extra === entity.id) {
      markup += `<polygon points="${ringText(footprint(entity))}" stroke-linejoin="round" fill="${clashIds.has(entity.id) ? "#c4362b" : "#e8a44e"}" fill-opacity=".18" stroke="${clashIds.has(entity.id) ? "#c4362b" : "#d08a35"}" stroke-width=".08"/>`;
    }
    markup += "</g>";
  }
  const above = options.thumbnail ? "" : mounted(false);
  markup += above;
  if (shell) {
    markup += structureMarkup(shell, PLAN_INK, options.thumbnail ? 0.09 : 0.025);
    if (options.thumbnail) return markup;
    const names = new Map([...drawn].map(([id, room]) => [room, doc.ents.find((entity) => entity.id === id)?.name || room.name]));
    const name = (room: ShellRoom) => names.get(room) ?? (room.kind === "lift" || room.kind === "shaft" || room.kind === "ramp" ? room.name : null);
    return markup + (options.labels === false ? "" : labelMarkup(shell, PLAN_INK, { key: `${shell.rooms.map(name).join("|")} ${options.units ?? ""}`, max: 0.55, min: 0.15, name, units: options.units }));
  }
  markup += `<path d="M${W / 2 - 0.9} ${D}H0V0H${W}V${D}H${W / 2 + 0.9}" fill="none" stroke="#1c2836" stroke-width="${options.thumbnail ? 0.35 : 0.26}" pointer-events="none"/>`;
  if (!options.thumbnail) {
    for (let x = 0; x < 10; x += 1) markup += `<path d="M${(W * (x + 0.2)) / 10} 0h${W * 0.06}" stroke="#bfe0ec" stroke-width=".12"/>`;
    markup += `<path d="M${W / 2 - 0.9} ${D}v-.9A.9 .9 0 0 1 ${W / 2} ${D}A.9 .9 0 0 1 ${W / 2 + 0.9} ${D - 0.9}v.9" fill="none" stroke="#1c2836" stroke-width=".05" pointer-events="none"/><text x="${W / 2}" y="${D + 0.72}" text-anchor="middle" font-size=".44" font-weight="600" fill="#354550">Entrance</text>`;
  }
  return markup;
}

export function thumbnailSvg(doc: LayoutDoc, option: OptionId, look: Look) {
  return `<svg viewBox="-.5 -.5 ${doc.W + 1} ${doc.D + 1}" aria-hidden="true">${drawPlan(doc, look, { thumbnail: true, option })}</svg>`;
}

export function libraryIcon(kind: EntityKind, look: Look) {
  if (kind in ROOMS) {
    const room = ROOMS[kind as keyof typeof ROOMS];
    return roomIcon(kind, room.c, room.wall === "open", ACCENTS[look.acc]);
  }
  const spec = FURNITURE[kind as keyof typeof FURNITURE];
  if (spec.icon) return iconMarkup(spec.icon, ACCENTS[look.acc]);
  const height = Math.max(spec.d, 0.7);
  const stroke = Math.max(spec.w * 0.45, height) / 70;
  const pad = stroke * 2;
  return `<svg viewBox="${-spec.w / 2 - pad} ${-height / 2 - pad} ${spec.w + pad * 2} ${height + pad * 2}" aria-hidden="true"><g stroke-opacity=".6">${symbolMarkup(kind as keyof typeof FURNITURE, look, undefined, undefined, stroke)}</g></svg>`;
}
