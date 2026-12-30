import { clamp, FURNITURE, isRoom, onFloor, ROOMS } from "@/studio/catalog";
import { overlapDepth, shellBlock } from "@/studio/collide";
import { footprint, rect } from "@/studio/geometry";
import { roomArea as areaOf, roomContainsPoint } from "@/studio/roomShape";
import { floorArea } from "@/studio/shell";
import type { Entity, FurnitureKind, LayoutDoc, Rect } from "@/studio/types";
import { adjacencyRules, alloc, clearanceOf, facilityZone, frontRing, frontZone } from "./rules";
import { kbEntries, kbNum, kbStr } from "./runtime";

export type ZoneShare = { key: string; name: string; color: string; share: number; target: number; depth: number | null; targetDepth: number };

export type IntelligenceReport = {
  adjacency: { score: number; met: number; total: number; issues: string[] };
  zoning: { score: number; zones: ZoneShare[]; issues: string[] };
  clearance: { score: number; met: number; total: number; issues: Array<{ id: string; text: string }> };
  circulation: { share: number; target: number };
  facilities: { issues: string[] };
};

const LEVEL: Record<string, number> = { low: 0, medium: 1, high: 2 };

const ZONE_NAMES: Record<string, string> = {
  arrival: "Arrival",
  social: "Social",
  collaboration: "Collaboration",
  work: "Work",
  quiet: "Quiet",
  service: "Service",
};

function gapBetween(a: Rect, b: Rect) {
  const dx = Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w));
  const dy = Math.max(0, a.y - (b.y + b.d), b.y - (a.y + a.d));
  return Math.hypot(dx, dy);
}

function label(kind: string) {
  return kind === "workstation" ? "Workstations" : (ROOMS[kind as keyof typeof ROOMS]?.n ?? kind);
}

function zoneOf(entity: Entity) {
  if (entity.k === "desk" || entity.k === "bench") return facilityZone("workstation");
  if (entity.k === "other" && entity.name?.startsWith("Store")) return facilityZone("storeroom");
  return facilityZone(entity.k);
}

export function evaluateLayout(doc: LayoutDoc): IntelligenceReport {
  const rooms = doc.ents.filter(isRoom);
  const seats = doc.ents.filter((e) => e.k === "desk" || e.k === "bench");
  const boxes = new Map<string, Rect[]>();
  for (const room of rooms) boxes.set(room.k, [...(boxes.get(room.k) ?? []), rect(room)]);
  if (seats.length) boxes.set("workstation", seats.map(rect));

  // Adjacency
  let weightSum = 0;
  let earned = 0;
  let met = 0;
  let total = 0;
  const adjIssues: string[] = [];
  for (const rule of adjacencyRules()) {
    if (!rule.affinity) continue;
    const a = boxes.get(rule.from);
    const b = boxes.get(rule.to);
    if (!a || !b || (rule.from === rule.to && a.length < 2)) continue;
    let nearest = Infinity;
    for (let i = 0; i < a.length; i += 1) {
      for (let j = rule.from === rule.to ? i + 1 : 0; j < b.length; j += 1) nearest = Math.min(nearest, gapBetween(a[i], b[j]));
    }
    const weight = Math.abs(rule.affinity);
    const fit =
      rule.affinity > 0
        ? clamp(1 - Math.max(0, nearest - rule.distance) / rule.distance, 0, 1)
        : clamp(nearest / rule.distance, 0, 1);
    weightSum += weight;
    earned += weight * fit;
    total += 1;
    if (fit >= 0.999) met += 1;
    else if (rule.affinity > 0) adjIssues.push(`${label(rule.from)} is ${nearest.toFixed(1)} m from ${label(rule.to)}; aim for ${rule.distance} m or less.`);
    else adjIssues.push(`${label(rule.from)} is only ${nearest.toFixed(1)} m from ${label(rule.to)}; keep ${rule.distance} m apart.`);
  }

  // Zoning
  const area = floorArea(doc);
  const zoneKeys = kbEntries("zoning").filter((key) => key !== "bands");
  const used = new Map<string, { area: number; depth: number }>();
  let roomArea = 0;
  for (const room of rooms) {
    const key = zoneOf(room);
    const a = areaOf(room);
    roomArea += a;
    const slot = used.get(key) ?? { area: 0, depth: 0 };
    slot.area += a;
    slot.depth += (1 - room.y / doc.D) * a;
    used.set(key, slot);
  }
  const openSeats = seats.filter((s) => !rooms.some((r) => (r.poly ? roomContainsPoint(r, s.x, s.y) : gapBetween(rect(s), rect(r)) === 0)));
  const seatArea = openSeats.reduce((sum, s) => {
    const box = rect(s);
    return sum + box.w * box.d;
  }, 0);
  const workKey = facilityZone("workstation");
  const open = Math.max(0, area - roomArea);
  const circulationTarget = alloc("density", "circulation_share");
  const workArea = open;
  const work = used.get(workKey) ?? { area: 0, depth: 0 };
  const seatDepth = openSeats.length ? openSeats.reduce((sum, s) => sum + (1 - s.y / doc.D), 0) / openSeats.length : 0.5;
  work.area += workArea;
  work.depth += seatDepth * workArea;
  used.set(workKey, work);

  const zoneIssues: string[] = [];
  let zoneFit = 0;
  let zoneCount = 0;
  const zones = zoneKeys.map((key) => {
    const slot = used.get(key);
    const target = kbNum("zoning", key, "share");
    const targetDepth = kbNum("zoning", key, "depth");
    const share = slot ? slot.area / area : 0;
    const depth = slot && slot.area ? slot.depth / slot.area : null;
    if (depth != null) {
      const miss = Math.abs(depth - targetDepth);
      zoneFit += clamp(1 - Math.max(0, miss - 0.15) / 0.5, 0, 1);
      zoneCount += 1;
      if (miss > 0.3) zoneIssues.push(`${ZONE_NAMES[key] ?? key} zone sits ${depth < targetDepth ? "closer to the entry" : "deeper in the floor"} than planned.`);
    }
    return { key, name: ZONE_NAMES[key] ?? key, color: kbStr("zoning", key, "color"), share, target, depth, targetDepth };
  });

  // Clearance: check the user side of each item.
  const items = doc.ents.filter(onFloor);
  const itemBoxes = items.map((e) => ({ e, box: rect(e) }));
  const roomBoxes = rooms.filter((r) => r.wall !== "open").map((r) => ({ r, box: rect(r) }));
  let cMet = 0;
  let cTotal = 0;
  const cIssues: Array<{ id: string; text: string }> = [];
  for (const { e, box } of itemBoxes) {
    const kind = e.k as FurnitureKind;
    const spec = FURNITURE[kind];
    if (spec.part || kind === "plant") continue;
    const front = clearanceOf(kind).front;
    if (front <= 0.1) continue;
    cTotal += 1;
    if (doc.shell || !Number.isInteger(e.r)) {
      // Drawn buildings and turned items are checked against true outlines.
      const strip = frontRing(e, front - 0.05);
      const other = itemBoxes.find((o) => o.e.id !== e.id && o.e.k !== "plant" && !paired(kind, o.e.k) && overlapDepth(strip, footprint(o.e)) > 0.05);
      const wall = doc.shell && shellBlock(doc.shell, strip, ["door"]);
      if (wall || other) cIssues.push({ id: e.id, text: `${spec.n} needs ${front} m in front; ${wall ? "a wall" : FURNITURE[other!.e.k as FurnitureKind].n.toLowerCase()} is in the way.` });
      else cMet += 1;
      continue;
    }
    const probe = frontZone(box, kind, e.r, front);
    const host = roomBoxes.find(({ box: rb }) => e.x > rb.x && e.x < rb.x + rb.w && e.y > rb.y && e.y < rb.y + rb.d);
    const bounds = host ? host.box : { x: 0, y: 0, w: doc.W, d: doc.D };
    const outside = probe.x < bounds.x - 0.1 || probe.y < bounds.y - 0.1 || probe.x + probe.w > bounds.x + bounds.w + 0.1 || probe.y + probe.d > bounds.y + bounds.d + 0.1;
    const blocker = outside
      ? "a wall"
      : (() => {
          const other = itemBoxes.find((o) => o.e.id !== e.id && o.e.k !== "plant" && !paired(kind, o.e.k) && overlaps(probe, o.box));
          if (other) return FURNITURE[other.e.k as FurnitureKind].n.toLowerCase();
          const wall = roomBoxes.find(({ r, box: rb }) => r.id !== host?.r.id && overlaps(probe, rb));
          return wall ? (wall.r.name ?? "a room") : null;
        })();
    if (blocker) cIssues.push({ id: e.id, text: `${spec.n} needs ${front} m in front; ${blocker} is in the way.` });
    else cMet += 1;
  }

  // Facilities
  const facilityIssues = new Set<string>();
  for (const room of rooms) {
    if (room.k === "other") continue;
    const name = label(room.k);
    const occupants = kbNum("facilities", room.k, "occupants");
    const perPerson = alloc(room.k, "area_per_person");
    const needed = occupants * perPerson;
    if (needed > 0 && areaOf(room) < needed * 0.75) facilityIssues.add(`${room.name ?? name} is ${areaOf(room).toFixed(1)} m²; ${occupants} occupants need about ${needed.toFixed(0)} m².`);
    if (kbStr("facilities", room.k, "acoustic") === "high" && room.wall === "open") facilityIssues.add(`${name} needs high acoustic separation but is open.`);
    const zone = facilityZone(room.k);
    if (LEVEL[kbStr("facilities", room.k, "privacy")] - LEVEL[kbStr("zoning", zone, "privacy")] >= 2) facilityIssues.add(`${name} needs more privacy than the ${ZONE_NAMES[zone] ?? zone} zone offers.`);
    if (LEVEL[kbStr("facilities", room.k, "daylight")] - LEVEL[kbStr("zoning", zone, "daylight")] >= 2) facilityIssues.add(`${name} needs more daylight than the ${ZONE_NAMES[zone] ?? zone} zone offers.`);
  }
  for (let i = 0; i < rooms.length; i += 1) {
    for (let j = i + 1; j < rooms.length; j += 1) {
      const a = zoneOf(rooms[i]);
      const b = zoneOf(rooms[j]);
      if (a === b || gapBetween(rect(rooms[i]), rect(rooms[j])) > 0.05) continue;
      const na = LEVEL[kbStr("zoning", a, "noise")];
      const nb = LEVEL[kbStr("zoning", b, "noise")];
      if (Math.abs(na - nb) >= 2) {
        const [loud, calm] = na > nb ? [a, b] : [b, a];
        zoneIssues.push(`${ZONE_NAMES[loud] ?? loud} zone noise borders the ${ZONE_NAMES[calm] ?? calm} zone.`);
      }
    }
  }
  const workShare = (used.get(workKey)?.area ?? 0) / area;
  const workTarget = alloc("density", "open_work_share");
  if (workShare < workTarget * 0.8) facilityIssues.add(`Open work takes ${Math.round(workShare * 100)}% of the floor; the target is ${Math.round(workTarget * 100)}%.`);
  const freeShare = Math.max(0, open - seatArea) / area;
  if (freeShare < circulationTarget * 0.6) facilityIssues.add(`Only ${Math.round(freeShare * 100)}% of the floor is free for movement; the target is ${Math.round(circulationTarget * 100)}%.`);

  return {
    facilities: { issues: [...facilityIssues] },
    adjacency: { score: weightSum ? earned / weightSum : 1, met, total, issues: adjIssues },
    zoning: { score: zoneCount ? zoneFit / zoneCount : 1, zones, issues: [...new Set(zoneIssues)] },
    clearance: { score: cTotal ? cMet / cTotal : 1, met: cMet, total: cTotal, issues: cIssues },
    circulation: { share: Math.max(0, open - seatArea) / area, target: circulationTarget },
  };
}

function overlaps(a: Rect, b: Rect) {
  return a.x < b.x + b.w - 0.05 && b.x < a.x + a.w - 0.05 && a.y < b.y + b.d - 0.05 && b.y < a.y + a.d - 0.05;
}

const LOUNGE = new Set<string>(["sofa", "arm", "coffee", "sofa2", "sofal", "benchseat", "pouf", "sidetable", "roundcoffee"]);
const VIEWED = new Set<string>(["display", "wboard"]);
const TABLES = new Set<string>(["meet8", "meet4", "huddle", "high", "exec", "desk"]);
export function paired(a: string, b: string) {
  return (LOUNGE.has(a) && LOUNGE.has(b)) || (VIEWED.has(a) && TABLES.has(b)) || (VIEWED.has(b) && TABLES.has(a));
}
