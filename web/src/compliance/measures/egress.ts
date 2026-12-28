import { rect } from "@/studio/geometry";
import type { ComplianceRule, Highlight } from "../types";
import { PERSONS_PER_STAIR, tenantStairCount } from "../context";
import { cellAt, centre, exitCell, INF, label, metres, nearestFree, polyline, roomCell, trace, widestField, type Facts } from "../facts";
import { param, round2, type Measure } from "./types";

const exitMarks = (facts: Facts, ids?: string[]): Highlight[] =>
  facts.exits.filter((exit) => !ids || ids.includes(exit.id)).map((exit) => ({ kind: "point", x: exit.x, y: exit.y, r: 0.8 }));

const exitCount: Measure = (facts) => ({
  value: facts.exits.length,
  geometry: exitMarks(facts),
  assumed: facts.assumedExits,
});

const exitWidth: Measure = (facts, _rule, required) => {
  const narrow = facts.exits.filter((exit) => exit.width < required - 1e-6);
  return {
    value: Math.min(...facts.exits.map((exit) => exit.width)),
    geometry: exitMarks(facts, narrow.map((exit) => exit.id)),
    assumed: facts.assumedExits,
  };
};

const exitSwing: Measure = (facts) => {
  const bad = facts.exits.filter((exit) => exit.swing !== "out");
  return { value: bad.length, geometry: exitMarks(facts, bad.map((exit) => exit.id)), assumed: facts.assumedExits };
};

/** Exit width is counted in 250 mm half units. */
export function countedWidth(width: number) {
  return Math.floor(width * 4 + 1e-6) / 4;
}

const exitCapacity: Measure = (facts, rule) => {
  const level = rule.limit?.per?.factor ?? 0.0065;
  const stair = param(rule, "stairFactor", 0.01);
  const total = facts.exits.reduce((sum, exit) => sum + countedWidth(exit.width) * (exit.kind === "stair" ? level / stair : 1), 0);
  return {
    value: round2(total),
    geometry: exitMarks(facts),
    assumed: facts.assumedExits,
    message: `Sized for ${facts.occupants} occupants.`,
  };
};

export function farthestCell(facts: Facts) {
  const { grid, toExit } = facts;
  let far = -1;
  for (let c = 0; c < toExit.length; c += 1) {
    if (toExit[c] >= INF || grid.blocked[c]) continue;
    if (far < 0 || toExit[c] > toExit[far]) far = c;
  }
  return far;
}

const travelDistance: Measure = (facts, _rule, required) => {
  const far = farthestCell(facts);
  if (far < 0) return { status: "fail", message: "No exit opens onto the floor.", geometry: exitMarks(facts) };
  const { grid, toExit } = facts;
  const over = new Set<string>();
  for (let c = 0; c < toExit.length; c += 1) {
    if (grid.owner[c] >= 0 && toExit[c] < INF && metres(grid, toExit[c]) > required) over.add(facts.rooms[grid.owner[c]].id);
  }
  return {
    value: round2(metres(grid, toExit[far])),
    entityIds: [...over],
    geometry: [{ kind: "path", points: polyline(grid, trace(grid, toExit, far)) }, ...exitMarks(facts)],
    assumed: facts.assumedExits,
  };
};

/** Length of the shared route from a cell before routes to two exits separate. */
export function sharedRoute(facts: Facts, cell: number) {
  const { grid, perExit } = facts;
  const order = perExit.map((field, index) => ({ field, index })).filter(({ field }) => field[cell] < INF).sort((a, b) => a.field[cell] - b.field[cell]);
  if (!order.length) return { length: 0, path: [] as number[] };
  const first = trace(grid, order[0].field, cell);
  if (order.length === 1) return { length: metres(grid, order[0].field[cell]), path: first };
  const other = order[1].field;
  const window = Math.max(2, Math.round(1.5 / grid.g));
  let split = 0;
  for (let i = window; i < first.length; i += 1) {
    const advanced = order[0].field[first[i - window]] - order[0].field[first[i]];
    const gained = other[first[i - window]] - other[first[i]];
    if (gained < advanced * 0.5) break;
    split = i;
  }
  const length = split ? metres(grid, order[0].field[cell] - order[0].field[first[split]]) : 0;
  return { length, path: first.slice(0, split + 1) };
}

function passage(facts: Facts, cell: number) {
  const { grid } = facts;
  const x = cell % grid.nx;
  const y = (cell - x) / grid.nx;
  const limit = Math.ceil(3.5 / grid.g);
  const wall = (dx: number, dy: number) => {
    for (let s = 1; s <= limit; s += 1) {
      const X = x + dx * s;
      const Y = y + dy * s;
      if (X < 0 || Y < 0 || X >= grid.nx || Y >= grid.ny) return true;
      const c = Y * grid.nx + X;
      if (grid.owner[c] >= 0) return true;
    }
    return false;
  };
  return (wall(1, 0) && wall(-1, 0)) || (wall(0, 1) && wall(0, -1));
}

const deadEnd: Measure = (facts) => {
  const { grid, toExit } = facts;
  const stride = Math.max(1, Math.round(1 / grid.g));
  let worst = { length: 0, path: [] as number[] };
  for (let j = 0; j < grid.ny; j += stride) {
    for (let i = 0; i < grid.nx; i += stride) {
      const c = j * grid.nx + i;
      if (grid.blocked[c] || grid.owner[c] >= 0 || toExit[c] >= INF) continue;
      if (metres(grid, toExit[c]) <= worst.length || !passage(facts, c)) continue;
      const route = sharedRoute(facts, c);
      if (route.length > worst.length) worst = route;
    }
  }
  return {
    value: round2(worst.length),
    geometry: worst.path.length > 1 ? [{ kind: "path", points: polyline(grid, worst.path) }] : [],
    assumed: facts.assumedExits,
  };
};

const blocked: Measure = (facts) => {
  const { grid, toExit } = facts;
  const cut: string[] = [];
  const names: string[] = [];
  facts.rooms.forEach((room, index) => {
    if (room.wall === "open") return;
    const cell = roomCell(facts, index);
    if (cell < 0 || toExit[cell] >= INF) {
      cut.push(room.id);
      names.push(label(room));
    }
  });
  for (const entity of facts.doc.ents) {
    if (entity.k !== "desk" && entity.k !== "bench") continue;
    const box = rect(entity);
    const start = cellAt(grid, box.x + box.w / 2, box.y + box.d / 2);
    if (nearestFree(grid, start, 1.2, (c) => toExit[c] < INF) < 0) {
      cut.push(entity.id);
      names.push(label(entity));
    }
  }
  return {
    value: cut.length,
    entityIds: cut,
    message: cut.length ? `No clear route from ${[...new Set(names)].slice(0, 4).join(", ")}.` : undefined,
    assumed: facts.assumedExits,
  };
};

/** The widest clear route available from the exits to each destination. */
export function routeWidths(facts: Facts, required: number, targets: Array<{ id: string; x: number; y: number }>) {
  const { grid } = facts;
  const sources = facts.exits.map((exit) => exitCell(grid, exit, facts.doc));
  const field = widestField(grid, sources, Math.max(1, required));
  const reach = Math.max(1.2, required);
  return targets.map((target) => {
    const start = cellAt(grid, target.x, target.y);
    const r = Math.ceil(reach / grid.g);
    const si = start % grid.nx;
    const sj = (start - si) / grid.nx;
    let best = 0;
    let at = start;
    for (let dj = -r; dj <= r; dj += 1) {
      for (let di = -r; di <= r; di += 1) {
        const i = si + di;
        const j = sj + dj;
        if (i < 0 || j < 0 || i >= grid.nx || j >= grid.ny || di * di + dj * dj > r * r) continue;
        const c = j * grid.nx + i;
        if (field[c] > best) {
          best = field[c];
          at = c;
        }
      }
    }
    return { ...target, width: round2(best * 2), at };
  });
}

export function doorTargets(facts: Facts, offset: number) {
  return facts.doors.map((door) => ({ id: door.room.id, x: door.x + door.nx * offset, y: door.y + door.ny * offset }));
}

/** Each escape corridor carries its share of the occupants. */
export function corridorNeed(facts: Facts, rule: ComplianceRule, required: number) {
  const per = rule.limit?.per;
  if (!per) return required;
  const share = (facts.occupants / Math.max(1, facts.exits.length)) * per.factor;
  return round2(Math.max(per.min ?? 0, share));
}

const corridorWidth: Measure = (facts, rule, limit) => {
  const required = corridorNeed(facts, rule, limit);
  return { ...corridorRoutes(facts, required), required };
};

function corridorRoutes(facts: Facts, required: number) {
  const targets = doorTargets(facts, required / 2);
  if (facts.exits.length > 1) {
    const { grid } = facts;
    const [first, ...rest] = facts.exits;
    const field = widestField(grid, [exitCell(grid, first, facts.doc)], Math.max(1, required));
    let link = 0;
    for (const exit of rest) {
      const c = exitCell(grid, exit, facts.doc);
      if (c < 0) continue;
      const [x, y] = centre(grid, c);
      const r = Math.ceil(Math.max(1.2, required) / grid.g);
      const s = cellAt(grid, x, y);
      const si = s % grid.nx;
      const sj = (s - si) / grid.nx;
      let best = 0;
      for (let dj = -r; dj <= r; dj += 1) {
        for (let di = -r; di <= r; di += 1) {
          const i = si + di;
          const j = sj + dj;
          if (i < 0 || j < 0 || i >= grid.nx || j >= grid.ny) continue;
          best = Math.max(best, field[j * grid.nx + i]);
        }
      }
      link = Math.max(link, best * 2);
    }
    const routes = routeWidths(facts, required, targets);
    return summarise(facts, [{ id: "", x: first.x, y: first.y, width: round2(link), at: -1 }, ...routes], required);
  }
  const routes = routeWidths(facts, required, targets.length ? targets : [{ id: "", x: facts.doc.W / 2, y: facts.doc.D / 2 }]);
  return summarise(facts, routes, required);
};

function summarise(facts: Facts, routes: Array<{ id: string; x: number; y: number; width: number; at: number }>, required: number) {
  const tolerance = facts.grid.g;
  const narrow = routes.filter((route) => route.width < required - tolerance);
  const worst = routes.reduce((low, route) => (route.width < low.width ? route : low), routes[0]);
  const value = narrow.length ? worst.width : Math.max(worst.width, required);
  return {
    value: round2(value),
    entityIds: narrow.map((route) => route.id).filter(Boolean),
    geometry: narrow.map((route): Highlight => ({ kind: "point", x: route.x, y: route.y, r: required / 2 })),
    message: narrow.length ? `${narrow.length} escape ${narrow.length === 1 ? "route is" : "routes are"} narrower than required.` : undefined,
    assumed: facts.assumedExits,
  };
}

const stairCapacity: Measure = (facts, rule) => {
  const per = param(rule, "perStair", PERSONS_PER_STAIR);
  const stairs = tenantStairCount(facts.context, facts.doc);
  const occupants = Math.max(facts.occupants, facts.context.headcount ?? 0);
  if (stairs === undefined) {
    return {
      status: "needs_input",
      missingInputs: ["staircases"],
      message: "Enter the tenant staircase count, or mark the stair cores and stair exits on this floor.",
    };
  }
  const required = stairs * per;
  const needed = Math.max(stairs, Math.ceil(occupants / per - 1e-9));
  const fail = occupants > required;
  return {
    value: occupants,
    required,
    status: fail ? "fail" : "pass",
    message: fail
      ? `${occupants} people exceed ${stairs} tenant ${stairs === 1 ? "staircase" : "staircases"} at ${per} persons each. Reduce the headcount to ${required}, or provide ${needed} staircases.`
      : `${stairs} tenant ${stairs === 1 ? "staircase serves" : "staircases serve"} ${occupants} people at ${per} persons each.`,
  };
};

export const egressMeasures: Record<string, Measure> = {
  "egress.exitCount": exitCount,
  "egress.exitWidth": exitWidth,
  "egress.exitSwing": exitSwing,
  "egress.exitCapacity": exitCapacity,
  "egress.travelDistance": travelDistance,
  "egress.deadEnd": deadEnd,
  "egress.blocked": blocked,
  "egress.corridorWidth": corridorWidth,
  "egress.stairCapacity": stairCapacity,
};
