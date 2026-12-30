import type { CadDatabase } from "./cadDatabase";
import { isClutterLayer, isWallLayer } from "./cadDraw";

/** The parts of the LibreDWG wrapper that the lean view changes. */
export type LibreDwgInstance = {
  dwg_read_data(fileContent: string | ArrayBuffer, fileType: number): number | undefined;
  convert(data: number): CadDatabase;
  dwg_free(data: number): void;
  dwg_object_to_entity(object: number): number;
  dwg_object_to_object_tio(object: number): number;
  dwg_object_get_fixedtype(object: number): number;
  dwg_object_entity_get_layer_object_ref(entity: number): LayerRef;
  dwg_resolve_handle_silent(data: number, handle: bigint): number;
  dwg_dynapi_entity_data(item: number, field: string): unknown;
};

type LayerRef = { handleref: { value: number }; absolute_ref: number };
type LayerState = { zero: boolean; frozen: boolean; off: boolean; clutter: boolean; wall: boolean };

const TEXT = new Set([1, 44]);
const INSERT = new Set([7, 8]);
/** Polylines, arcs, circles, lines, splines, and hatches. */
const DRAWN = new Set([15, 16, 17, 18, 19, 36, 77, 78]);
const ATTRIB = 2;
/** Block markers, sequence ends, and vertices never become entities of their own. */
const PARTS = new Set([4, 5, 6, 10, 11, 12, 13, 14]);

/** Attributes that say how something is plotted and nothing about where it stands. */
const UNREAD = new Set(["thickness", "extrusion", "elevation", "const_width", "start_width", "end_width", "curve_type", "width_factor", "oblique_angle", "generation", "col_spacing", "row_spacing", "pixel_size", "knot_tol", "fit_tol", "ctrl_tol", "beg_tan_vec", "end_tan_vec"]);

const NO_COLOR = { method: 0, index: 256, rgb: 0, name: "", alpha: 0, alpha_type: 0 };
const NO_REF = { handleref: { value: 0 }, absolute_ref: 0 };

/**
 * Converts a drawing without the parts that never reach a floor plan.
 *
 * LibreDWG's converter copies about thirty attributes of every entity, which takes a minute on a 100 MB drawing.
 * It reads all of them through the instance it belongs to, so it is given a view that answers "nothing here" for
 * entities on furniture, lighting, and frozen layers, and that skips plotting attributes. The rules match those in
 * `drawingFromDatabase`, so the result is the same building. Walking blocks and repairing damaged files is still
 * done by the library.
 */
export function convertLean(source: LibreDwgInstance, data: number): CadDatabase {
  const base = Object.getPrototypeOf(source) as LibreDwgInstance;
  const states = new Map<number, LayerState>();
  const skipped: number[] = [];
  let block = 0;

  // Copying a layer reference out of WebAssembly is the dearest step left, and each kept entity needs its own twice.
  let asked = 0;
  let answer: LayerRef = NO_REF;
  const layerRef = (entity: number) => {
    if (entity !== asked) [asked, answer] = [entity, source.dwg_object_entity_get_layer_object_ref(entity)];
    return answer;
  };

  const stateOf = (entity: number): LayerState => {
    const ref = layerRef(entity);
    const known = states.get(ref.handleref.value);
    if (known) return known;
    const layer = ref.absolute_ref ? source.dwg_resolve_handle_silent(data, BigInt(ref.absolute_ref)) : 0;
    const item = layer ? source.dwg_object_to_object_tio(layer) : 0;
    const name = item ? String(source.dwg_dynapi_entity_data(item, "name") ?? "") : "";
    const state: LayerState = {
      zero: !name || name === "0",
      frozen: Boolean(item && source.dwg_dynapi_entity_data(item, "frozen")),
      off: Boolean(item && source.dwg_dynapi_entity_data(item, "off")),
      clutter: isClutterLayer(name),
      wall: isWallLayer(name),
    };
    states.set(ref.handleref.value, state);
    return state;
  };

  const unseen = (object: number, entity: number) => {
    const type = source.dwg_object_get_fixedtype(object);
    if (INSERT.has(type) || PARTS.has(type)) return false;
    const layer = stateOf(entity);
    // Blocks are judged by how many walls they hold, even walls that are switched off.
    if (layer.wall) return false;
    const drawn = DRAWN.has(type);
    const hidden = !layer.zero && (layer.frozen || layer.off || (drawn && layer.clutter));
    if (!hidden && (drawn || TEXT.has(type) || type === ATTRIB)) return false;
    if (type !== ATTRIB) skipped[skipped.length - 1] += 1;
    return true;
  };

  const lean = Object.create(source) as LibreDwgInstance & Record<string, unknown>;
  lean.dwg_object_to_entity = (object) => {
    const entity = source.dwg_object_to_entity(object);
    return entity && !unseen(object, entity) ? entity : 0;
  };
  lean.dwg_dynapi_entity_data = function (this: LibreDwgInstance, item, field) {
    if (UNREAD.has(field)) return undefined;
    // The converter asks for this once as it starts on each block.
    if (field === "num_owned" && item !== block) {
      block = item;
      skipped.push(0);
    }
    return base.dwg_dynapi_entity_data.call(this, item, field);
  };
  lean.dwg_object_entity_get_layer_object_ref = layerRef;
  lean.dwg_object_entity_get_color_object = () => NO_COLOR;
  lean.dwg_object_entity_get_ownerhandle_object = () => NO_REF;
  lean.dwg_object_entity_get_xdicobjhandle_object = () => NO_REF;
  lean.dwg_object_entity_get_ltype_object_ref = () => NO_REF;
  lean.dwg_object_entity_get_ltype_flags = () => 0;
  lean.dwg_object_entity_get_ltype_scale = () => 1;
  lean.dwg_object_entity_get_line_weight = () => 0;
  lean.dwg_object_entity_get_xdata = () => [];
  lean.dwg_entity_block_header_get_preview = () => null;
  lean.dwg_bmp = () => null;

  skipped.push(0);
  const database = lean.convert(data);
  // Anything counted before the first block belongs to none.
  database.tables.BLOCK_RECORD.entries.forEach((entry, index) => {
    const count = skipped[index + 1];
    if (count) entry.skipped = count;
  });
  return database;
}
