import { clone, FINISHES, FLOOR_RATES, FURNITURE, ROOMS, type FurnitureSpec, type Part } from "@/studio/catalog";
import type { FinishId, FloorId, FurnitureKind, RoomKind, WallKind } from "@/studio/types";
import { applyKnowledge, kbDefault, kbHas, kbNum, kbStr, onKnowledgeChange, type KnowledgeSnapshot } from "./runtime";

const BASE_FURNITURE = clone(FURNITURE);
const BASE_ROOMS = clone(ROOMS);

function syncCatalog() {
  for (const kind of Object.keys(BASE_FURNITURE) as FurnitureKind[]) {
    const base = BASE_FURNITURE[kind];
    const spec: FurnitureSpec = FURNITURE[kind];
    const w = kbNum("dimensions", kind, "width");
    const d = kbNum("dimensions", kind, "depth");
    const h = kbNum("dimensions", kind, "height");
    const sx = w / base.w;
    const sy = d / base.d;
    const sz = h / (kbDefault("dimensions", kind, "height") as number);
    spec.w = w;
    spec.d = d;
    if (sx === 1 && sy === 1 && sz === 1) {
      spec.solid = [...base.solid];
      spec.p = base.p.map((part) => [...part] as Part);
    } else {
      const tops = base.p.map((part) => part[4] + part[7]);
      const low = Math.min(...base.p.map((part) => part[4]));
      const anchor = base.mount === "ceiling" ? Math.max(...tops) : base.mount === "wall" ? low : 0;
      spec.solid = [base.solid[0] * sx, base.solid[1] * sy, base.solid[2] * sx, base.solid[3] * sy];
      spec.p = base.p.map((part) => {
        const next = [...part] as Part;
        next[2] *= sx;
        next[3] *= sy;
        next[4] = anchor + (next[4] - anchor) * sz;
        next[5] *= sx;
        next[6] *= sy;
        next[7] *= sz;
        return next;
      });
    }
    if (kbHas("dimensions", kind, "seats")) spec.seats = kbNum("dimensions", kind, "seats");
    if (kbHas("dimensions", kind, "meet")) spec.meet = kbNum("dimensions", kind, "meet");
    if (kbHas("dimensions", kind, "rate")) spec.rate = kbNum("dimensions", kind, "rate");
  }
  for (const kind of Object.keys(BASE_ROOMS) as RoomKind[]) {
    ROOMS[kind].w = kbNum("allocation", kind, "library_width");
    ROOMS[kind].d = kbNum("allocation", kind, "library_depth");
    ROOMS[kind].wall = kbStr<WallKind>("facilities", kind, "wall");
  }
  for (const finish of Object.keys(FINISHES) as FinishId[]) FINISHES[finish].m = kbNum("cost", "budget", finish);
  for (const floor of Object.keys(FLOOR_RATES) as FloorId[]) FLOOR_RATES[floor] = kbNum("cost", "rates", `floor_${floor}`);
}

onKnowledgeChange(syncCatalog);

export function activateKnowledge(snapshot: KnowledgeSnapshot | null | undefined) {
  applyKnowledge(snapshot ?? null);
}
