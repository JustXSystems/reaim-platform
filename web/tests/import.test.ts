import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { isRoom } from "../src/studio/catalog";
import { canvasFromImage, canvasFromPdf, cropCanvas, croppedCanvas } from "./canvasEnv";
import { fitReadingSize, MAX_RASTER, pdfReadingScale, RASTER_QUALITY } from "../src/studio/importPlan";
import { defaultBrief } from "../src/studio/document";
import { nameAndFurnish } from "../src/studio/furnishPlan";
import { generateOptionsFromPlan } from "../src/studio/layout";
import { applyPlanLabels, classifyLabel, parsePlanSize, readImageLabels, readImageSize, readPdfLabels, readPdfSize } from "../src/studio/planLabels";
import { readDwg } from "../src/studio/importDwg";
import { readDxf } from "../src/studio/importDxf";
import { roomsFromCad } from "../src/studio/cadRooms";
import { briefFromDrawing, generateStudioLayouts, optionSummary } from "../src/studio/viditEngine";
import { defaultLook } from "../src/knowledge/rules";
import { sheetSvg } from "../src/studio/sheet";
import { roomArea } from "../src/studio/roomShape";
import { guessCropFromCanvas, tracePlan } from "../src/studio/tracePlan";
import { readFileSync } from "node:fs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

async function cropOf(file: string) {
  const canvas = await canvasFromImage(join(root, file));
  const crop = guessCropFromCanvas(canvas);
  assert.ok(crop, `${file} produced no crop`);
  return { canvas, crop, depthRatio: crop[3] / crop[2] };
}

describe("import crop", () => {
  test("Reliance scan locks onto the floor plate instead of a caption-stretched strip", async () => {
    const { crop, depthRatio } = await cropOf("public/samples/architect/reliance-typical.png");
    const depth = 17.02 * depthRatio;
    assert.ok(crop[2] > 280, `Reliance crop width ${crop[2]} is still a partial wall group`);
    assert.ok(Math.abs(depth - 25.86) < 1.2, `Reliance depth ${depth.toFixed(2)} m`);
  });

  test("Chrysler scan keeps the whole first-floor plate", async () => {
    const { canvas, crop, depthRatio } = await cropOf("public/samples/architect/chrysler-first.png");
    assert.ok(crop[2] > canvas.width * 0.7, `Chrysler crop width ${crop[2]}`);
    assert.ok(crop[3] > canvas.height * 0.7, `Chrysler crop height ${crop[3]}`);
    const depth = 61.21 * depthRatio;
    assert.ok(Math.abs(depth - 58.04) < 4.5, `Chrysler depth ${depth.toFixed(2)} m`);
  });

  test("CAD sheets crop to the outer floor wall", async () => {
    const compact = await cropOf("public/samples/cad/cad-compact-suite.png");
    assert.ok(Math.abs(12 * compact.depthRatio - 8) < 0.2, `compact depth ${12 * compact.depthRatio}`);
    const wide = await cropOf("public/samples/cad/cad-wide-plate.png");
    assert.ok(Math.abs(32 * wide.depthRatio - 16) < 0.3, `wide depth ${32 * wide.depthRatio}`);
    const shell = await cropOf("public/samples/cad/cad-core-shell.png");
    assert.ok(Math.abs(36 * shell.depthRatio - 24) < 0.3, `core-shell depth ${36 * shell.depthRatio}`);
  });
});

describe("import raster", () => {
  test("keeps a high reading size and JPEG quality for tracing", () => {
    assert.ok(MAX_RASTER >= 3200);
    assert.ok(RASTER_QUALITY >= 0.93);
    const sheet = fitReadingSize(1600, 1100);
    assert.equal(sheet.width, 1600);
    assert.equal(sheet.height, 1100);
    const huge = fitReadingSize(5000, 4000);
    assert.equal(Math.max(huge.width, huge.height), MAX_RASTER);
  });

  test("PDF pages render up to the reading raster instead of a 1.4 scale cap", () => {
    const scale = pdfReadingScale(841.89, 595.28);
    assert.ok(scale > 3, `PDF scale ${scale}`);
    assert.ok(Math.abs(841.89 * scale - MAX_RASTER) < 1);
  });
});

async function traceSample(file: string, W: number) {
  const canvas = await canvasFromImage(join(root, file));
  const crop = guessCropFromCanvas(canvas);
  assert.ok(crop, `${file} produced no crop`);
  return tracePlan(await croppedCanvas(join(root, file), crop), W, W * (crop[3] / crop[2]));
}

describe("open floor conversion", () => {
  test("core-and-shell plates keep the open floor as a room", async () => {
    const traced = await traceSample("public/samples/cad/cad-core-shell.png", 36);
    const rooms = traced.entities.filter(isRoom);
    assert.ok(rooms.length >= 1, "core-and-shell produced no rooms");
    const open = rooms.reduce((best, room) => (room.w * room.d > best.w * best.d ? room : best));
    assert.ok(open.w * open.d > 36 * 24 * 0.7, `open floor area ${open.w * open.d}`);
  });

  test("compact suites still keep the smaller enclosed rooms", async () => {
    const traced = await traceSample("public/samples/cad/cad-compact-suite.png", 12);
    assert.ok(traced.rooms >= 5, `compact suite rooms ${traced.rooms}`);
  });
});

describe("irregular plates", () => {
  test("L-wing conversion keeps the drawn rooms inside the L", async () => {
    const traced = await traceSample("public/samples/cad/cad-l-wing.png", 30);
    const rooms = traced.entities.filter(isRoom);
    assert.ok(rooms.length >= 5, `L-wing rooms ${rooms.length}`);
    assert.equal(
      rooms.some((room) => room.x > 24 && room.y > 16 && room.w > 8 && room.d > 8),
      false,
      "empty southeast of the L became a room",
    );
    assert.ok(rooms.some((room) => room.w * room.d > 40), "L-wing open floor missing");
  });

  test("square plates keep meeting, board, core, and open floor", async () => {
    const traced = await traceSample("public/samples/cad/cad-square-plate.png", 22);
    assert.ok(traced.rooms >= 4, `square plate rooms ${traced.rooms}`);
  });
});

async function tracePdf(file: string, W: number) {
  const canvas = await canvasFromPdf(join(root, file));
  const crop = guessCropFromCanvas(canvas);
  assert.ok(crop, `${file} produced no crop`);
  const depth = W * (crop[3] / crop[2]);
  return { depth, traced: tracePlan(cropCanvas(canvas, crop), W, depth), crop };
}

describe("CAD PDF sheets", () => {
  test("tower PDF crops to the square floor and keeps the offices", async () => {
    const { depth, traced } = await tracePdf("public/samples/pdf/cad-tower-typical.pdf", 18);
    assert.ok(Math.abs(depth - 18) < 0.4, `tower depth ${depth}`);
    assert.ok(traced.rooms >= 5, `tower rooms ${traced.rooms}`);
  });

  test("dual-core PDF keeps the open floors instead of sliver rooms", async () => {
    const { depth, traced } = await tracePdf("public/samples/pdf/cad-dual-core.pdf", 42);
    const rooms = traced.entities.filter(isRoom);
    assert.ok(Math.abs(depth - 18) < 0.5, `dual-core depth ${depth}`);
    assert.ok(rooms.length >= 2, `dual-core rooms ${rooms.length}`);
    assert.equal(rooms.every((room) => room.w >= 8), true, `dual-core still has sliver rooms ${rooms.map((room) => room.w).join(",")}`);
  });

  test("clinic PDF keeps the drawn rooms as separate spaces", async () => {
    const { traced } = await tracePdf("public/samples/pdf/cad-clinic-floor.pdf", 24);
    assert.ok(traced.rooms >= 7, `clinic rooms ${traced.rooms}`);
  });
});

describe("historic scans", () => {
  test("Chrysler scan becomes shops, lobby, and service rooms instead of wall fragments", async () => {
    const canvas = await canvasFromImage(join(root, "public/samples/architect/chrysler-first.png"));
    const crop = guessCropFromCanvas(canvas);
    assert.ok(crop, "Chrysler produced no crop");
    const traced = tracePlan(cropCanvas(canvas, crop), 61.21, 61.21 * (crop[3] / crop[2]));
    const rooms = traced.entities.filter(isRoom);
    const walls = traced.entities.filter((entity) => entity.k === "psolid" || entity.k === "pglass");
    assert.ok(rooms.length >= 5, `Chrysler rooms ${rooms.length}`);
    assert.ok(rooms.filter((room) => Math.min(room.w, room.d) >= 6 && room.w * room.d > 80).length >= 3, `Chrysler shops ${rooms.map((room) => `${room.w}x${room.d}`).join(", ")}`);
    assert.ok(rooms.some((room) => room.w > 40 && room.d > 18), "Chrysler north shop missing");
    assert.ok(rooms.some((room) => room.w > 30 && room.d >= 3.5 && room.d <= 8), "Chrysler concourse missing");
    assert.ok(walls.length < 90, `Chrysler walls ${walls.length} are still fragments`);
  });

  test("Reliance scan keeps a readable set of offices", async () => {
    const traced = await traceSample("public/samples/architect/reliance-typical.png", 17.02);
    assert.ok(traced.rooms >= 8, `Reliance rooms ${traced.rooms}`);
    assert.ok(traced.walls < 90, `Reliance walls ${traced.walls}`);
  });
});

describe("title block size", () => {
  test("parses printed WIDTH and DEPTH from a title block", () => {
    assert.deepEqual(parsePlanSize("WIDTH 12.00 m DEPTH 8.00 m"), { width: 12, depth: 8 });
    for (const name of ["ViDiT", "Vidiit", "VlDlT", "ReAIM"]) assert.equal(classifyLabel(name), null);
    for (const name of ["ViDiT", "ReAIM"]) assert.deepEqual(parsePlanSize(`${name} CAD sample · wide · 42.00 × 18.00 m`), { width: 42, depth: 18 });
    assert.equal(parsePlanSize("WIDTH 1200 m DEPTH 800 m").width, 12);
  });

  test("dual-core PDF prefills the printed 42 m width", async () => {
    const bytes = readFileSync(join(root, "public/samples/pdf/cad-dual-core.pdf"));
    const size = await readPdfSize(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), 1);
    assert.equal(size.width, 42);
    assert.equal(size.depth, 18);
  });

  test("compact CAD image prefills the printed 12 m width", async () => {
    assert.equal(typeof document, "object");
    const canvas = await canvasFromImage(join(root, "public/samples/cad/cad-compact-suite.png"));
    const scaled = document.createElement("canvas");
    scaled.width = canvas.width * 2;
    scaled.height = canvas.height * 2;
    const context = scaled.getContext("2d")!;
    context.imageSmoothingEnabled = true;
    context.drawImage(canvas, 0, 0, scaled.width, scaled.height);
    const size = await readImageSize(scaled);
    assert.equal(typeof document, "object");
    assert.equal(size.width, 12);
    assert.equal(size.depth, 8);
  });

  test("DXF metre units still report the compact suite width", () => {
    const drawing = readDxf(readFileSync(join(root, "public/samples/dxf/dxf-compact-suite.dxf"), "utf8"));
    assert.ok(Math.abs(drawing.widthMetres - 12) < 0.2, `DXF width ${drawing.widthMetres}`);
    assert.ok(drawing.labels.some((label) => label.text === "RECEPTION"));
  });

  test("DXF fixture blocks and text are read as labels", () => {
    const line = ["0", "LINE", "8", "WALL", "10", "0", "20", "0", "11", "20", "21", "10"];
    const insert = (x: number) => ["0", "INSERT", "2", "EWC_PLAN", "10", String(x), "20", "5"];
    const dxf = ["0", "SECTION", "2", "BLOCKS", "0", "BLOCK", "2", "EWC_PLAN", "10", "0", "20", "0", "0", "CIRCLE", "10", "0", "20", "0", "40", "0.3", "0", "ENDBLK", "0", "ENDSEC",
      "0", "SECTION", "2", "ENTITIES", ...line, ...insert(4), ...insert(6), "0", "TEXT", "10", "8", "20", "5", "40", "0.3", "1", "2 WB", "0", "ENDSEC", "0", "EOF"].join("\n");
    assert.deepEqual(readDxf(dxf).labels.map((label) => label.text).sort(), ["2 WB", "EWC", "EWC"]);
  });

  test("DWG compact suite still reports the compact suite width", async () => {
    const bytes = readFileSync(join(root, "public/samples/dwg/dwg-compact-suite.dwg"));
    const drawing = await readDwg(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    assert.ok(Math.abs(drawing.widthMetres - 12) < 0.3, `DWG width ${drawing.widthMetres}`);
    assert.ok(drawing.labels.some((label) => /RECEPTION/i.test(label.text)));
    assert.ok(drawing.cad?.paths.length, "compact DWG kept no CAD vectors");
    const traced = roomsFromCad(drawing.cad!, drawing.cad!.W, drawing.cad!.D);
    assert.ok(traced.rooms >= 5, `compact DWG vector rooms ${traced.rooms}`);
    const planDoc = {
      W: traced.shell?.W || drawing.cad!.W,
      D: traced.shell?.D || drawing.cad!.D,
      ents: traced.entities,
      fin: "signature" as const,
      notes: ["Converted from dwg-compact-suite.dwg"],
      ...(traced.shell ? { shell: traced.shell } : {}),
    };
    const brief = briefFromDrawing(planDoc.W, planDoc.D, 100, planDoc.shell);
    const look = defaultLook();
    const planned = generateStudioLayouts(brief, { look, rates: {} }, 0, planDoc, null);
    const summary = optionSummary(planned.B, look, {}, brief.budget);
    assert.ok(planned.A.ents.length > 0 && planned.B.ents.length > 0 && planned.C.ents.length > 0);
    assert.ok(summary.rooms >= 5, `planned rooms ${summary.rooms}`);
    assert.equal(typeof summary.intelligence.zoning.score, "number");
    assert.equal(typeof summary.review.score, "number");
    assert.match(sheetSvg(planned.B, look, { proj: "Compact", by: "Test" }, "B"), /<svg/);
  });

  test("partition layers keep the whole labelled floor instead of one room cluster", () => {
    const dxf = [
      "0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", "4", "0", "ENDSEC",
      "0", "SECTION", "2", "ENTITIES",
      "0", "LINE", "8", "N-WALL-150", "10", "100000", "20", "20000", "11", "155000", "21", "20000",
      "0", "LINE", "8", "N-WALL-150", "10", "155000", "20", "20000", "11", "155000", "21", "56000",
      "0", "LINE", "8", "N-WALL-150", "10", "155000", "20", "56000", "11", "100000", "21", "56000",
      "0", "LINE", "8", "N-WALL-150", "10", "100000", "20", "56000", "11", "100000", "21", "20000",
      "0", "LINE", "8", "N-PRTN-GYP", "10", "100000", "20", "38000", "11", "155000", "21", "38000",
      "0", "LINE", "8", "N-PRTN-GYP", "10", "128000", "20", "20000", "11", "128000", "21", "56000",
      "0", "LINE", "8", "N-PRTN-GYP", "10", "300000", "20", "-40000", "11", "318000", "21", "-40000",
      "0", "TEXT", "8", "N-TEXT-ROOM", "10", "108000", "20", "28000", "40", "800", "1", "GENTS TOILET",
      "0", "TEXT", "8", "N-TEXT-ROOM", "10", "140000", "20", "42000", "40", "800", "1", "CAFETERIA",
      "0", "TEXT", "8", "N-TEXT-ROOM", "10", "148000", "20", "24000", "40", "800", "1", "TRAINING ROOM",
      "0", "ENDSEC", "0", "EOF",
    ].join("\n");
    const drawing = readDxf(dxf);
    assert.ok(Math.abs(drawing.widthMetres - 55) < 2, `partition floor width ${drawing.widthMetres}`);
    assert.ok(drawing.labels.some((label) => /TOILET/i.test(label.text)));
    assert.ok(drawing.labels.some((label) => /CAFETERIA/i.test(label.text)));
    assert.ok(drawing.labels.some((label) => /TRAINING/i.test(label.text)));
  });

  test("compact DXF rooms come from CAD wall loops instead of raster boxes", () => {
    const drawing = readDxf(readFileSync(join(root, "public/samples/dxf/dxf-compact-suite.dxf"), "utf8"));
    assert.ok(drawing.cad, "compact DXF kept no CAD vectors");
    const traced = roomsFromCad(drawing.cad, drawing.cad.W, drawing.cad.D);
    const rooms = traced.entities.filter(isRoom);
    const names = rooms.map((room) => room.name || "");
    assert.ok(rooms.length >= 6, `vector rooms ${rooms.length}: ${names.join(", ")}`);
    for (const name of ["Reception", "Meeting", "Cabin 1", "Open Desks", "Cabin 2", "WC"]) {
      assert.equal(names.includes(name), true, `compact DXF missing ${name}: ${names.join(", ")}`);
    }
    const reception = rooms.find((room) => room.name === "Reception");
    assert.ok(reception?.poly && reception.poly.length >= 4, "Reception has no CAD polygon");
    assert.ok(Math.abs(roomArea(reception!) - 13.44) < 1.2, `Reception area ${roomArea(reception!)}`);
    assert.ok(rooms.every((room) => room.poly && room.poly.length >= 4), "a compact room lost its CAD outline");
  });

  test("rotated CAD walls stay on the drawn outline", () => {
    const drawing = readDxf(
      [
        "0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", "6", "0", "ENDSEC",
        "0", "SECTION", "2", "ENTITIES",
        "0", "LWPOLYLINE", "8", "WALL", "90", "4", "70", "1",
        "10", "2", "20", "1",
        "10", "10", "20", "3",
        "10", "8", "20", "9",
        "10", "0", "20", "7",
        "0", "TEXT", "8", "TEXT", "10", "4.5", "20", "4.8", "40", "0.3", "1", "CAFETERIA",
        "0", "ENDSEC", "0", "EOF",
      ].join("\n"),
    );
    const traced = roomsFromCad(drawing.cad!, drawing.cad!.W, drawing.cad!.D);
    const room = traced.entities.find(isRoom);
    assert.ok(room?.poly && room.poly.length >= 4, "rotated cafeteria has no polygon");
    assert.ok(roomArea(room!) > 30, `rotated cafeteria area ${roomArea(room!)}`);
    const boxArea = (room!.w || 0) * (room!.d || 0);
    assert.ok(roomArea(room!) < boxArea * 0.92, `rotated room still filled its bounding box ${roomArea(room!)} vs ${boxArea}`);
  });

  test("CAD room names drop leftover MTEXT codes", () => {
    const dxf = [
      "0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", "4", "0", "ENDSEC",
      "0", "SECTION", "2", "ENTITIES",
      "0", "LINE", "8", "WALL", "10", "0", "20", "0", "11", "12000", "21", "0",
      "0", "LINE", "8", "WALL", "10", "12000", "20", "0", "11", "12000", "21", "8000",
      "0", "LINE", "8", "WALL", "10", "12000", "20", "8000", "11", "0", "21", "8000",
      "0", "LINE", "8", "WALL", "10", "0", "20", "8000", "11", "0", "21", "0",
      "0", "MTEXT", "8", "TEXT", "10", "4000", "20", "4000", "40", "400", "1", "\\pi61.59621;RECEPTION",
      "0", "ENDSEC", "0", "EOF",
    ].join("\n");
    assert.ok(readDxf(dxf).labels.some((label) => label.text === "RECEPTION"));
  });

  test("coordinated CAD sheets keep the floor plate instead of stray xref extents", () => {
    const dxf = [
      "0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", "4", "0", "ENDSEC",
      "0", "SECTION", "2", "ENTITIES",
      "0", "LINE", "8", "A-WALL", "10", "100000", "20", "20000", "11", "188000", "21", "20000",
      "0", "LINE", "8", "A-WALL", "10", "188000", "20", "20000", "11", "188000", "21", "76000",
      "0", "LINE", "8", "A-WALL", "10", "188000", "20", "76000", "11", "100000", "21", "76000",
      "0", "LINE", "8", "A-WALL", "10", "100000", "20", "76000", "11", "100000", "21", "20000",
      "0", "LINE", "8", "A-WALL", "10", "100000", "20", "20000", "11", "188000", "21", "20000",
      "0", "LINE", "8", "A-WALL", "10", "188000", "20", "20000", "11", "188000", "21", "76000",
      "0", "LINE", "8", "A-WALL", "10", "188000", "20", "76000", "11", "100000", "21", "76000",
      "0", "LINE", "8", "A-WALL", "10", "100000", "20", "76000", "11", "100000", "21", "20000",
      "0", "LINE", "8", "EXISTING LIGHTING", "10", "-9000000", "20", "0", "11", "9000000", "21", "0",
      "0", "TEXT", "8", "ROOM DIM", "10", "140000", "20", "40000", "40", "800", "1", "RECEPTION",
      "0", "ENDSEC", "0", "EOF",
    ].join("\n");
    const drawing = readDxf(dxf);
    assert.ok(Math.abs(drawing.widthMetres - 88) < 1.5, `coordinated width ${drawing.widthMetres}`);
    assert.ok(drawing.labels.some((label) => label.text === "RECEPTION"));
  });

  test("coordinated CAD sheets ignore distant wall details beside the labelled floor", () => {
    const dxf = [
      "0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", "4", "0", "ENDSEC",
      "0", "SECTION", "2", "ENTITIES",
      "0", "LINE", "8", "A-WALL", "10", "100000", "20", "20000", "11", "188000", "21", "20000",
      "0", "LINE", "8", "A-WALL", "10", "188000", "20", "20000", "11", "188000", "21", "76000",
      "0", "LINE", "8", "A-WALL", "10", "188000", "20", "76000", "11", "100000", "21", "76000",
      "0", "LINE", "8", "A-WALL", "10", "100000", "20", "76000", "11", "100000", "21", "20000",
      "0", "LINE", "8", "A-WALL", "10", "100000", "20", "20000", "11", "140000", "21", "20000",
      "0", "LINE", "8", "A-WALL", "10", "140000", "20", "48000", "11", "160000", "21", "48000",
      "0", "LINE", "8", "A-WALL", "10", "20000", "20", "-80000", "11", "40000", "21", "-80000",
      "0", "LINE", "8", "A-WALL", "10", "40000", "20", "-80000", "11", "40000", "21", "-60000",
      "0", "LINE", "8", "A-WALL", "10", "40000", "20", "-60000", "11", "20000", "21", "-60000",
      "0", "LINE", "8", "A-WALL", "10", "20000", "20", "-60000", "11", "20000", "21", "-80000",
      "0", "TEXT", "8", "ROOM DIM", "10", "140000", "20", "40000", "40", "800", "1", "RECEPTION",
      "0", "TEXT", "8", "ROOM DIM", "10", "150000", "20", "52000", "40", "800", "1", "CABIN 1",
      "0", "TEXT", "8", "ROOM DIM", "10", "120000", "20", "50000", "40", "800", "1", "GENTS TOILET",
      "0", "ENDSEC", "0", "EOF",
    ].join("\n");
    const drawing = readDxf(dxf);
    assert.ok(Math.abs(drawing.widthMetres - 88) < 2, `labelled floor width ${drawing.widthMetres}`);
  });
});

describe("drawing labels", () => {
  test("classifies printed room names from CAD and architect sheets", () => {
    assert.equal(classifyLabel("RECEPTION")?.kind, "reception");
    assert.equal(classifyLabel("CABIN 1")?.name, "Cabin 1");
    assert.equal(classifyLabel("WC")?.kind, "wc");
    assert.equal(classifyLabel("STAIR")?.name, "Stair");
    assert.equal(classifyLabel("OPEN DESKS")?.wall, "open");
    assert.equal(classifyLabel("CABIN 2 =")?.name, "Cabin 2");
    assert.equal(classifyLabel("WIDTH"), null);
    assert.equal(classifyLabel("SLAB LVL."), null);
    assert.equal(classifyLabel("300 MM HIGH PARAPET"), null);
    assert.equal(classifyLabel("3 W LED FOCUS LIGHT"), null);
    assert.equal(classifyLabel("LAB")?.kind, "storeroom");
    assert.equal(classifyLabel("MALE CHANGE ROOM")?.wall, "solid");
    assert.equal(classifyLabel("WELLNESS FEMALE")?.name, "Wellness Female");
    assert.equal(classifyLabel("BMS ROOM")?.wall, "solid");
  });

  test("clinic PDF text includes the drawn room labels", async () => {
    const bytes = readFileSync(join(root, "public/samples/pdf/cad-clinic-floor.pdf"));
    const labels = await readPdfLabels(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), 1, 3200, 2199);
    const text = labels.map((label) => label.text.toUpperCase()).join(" ");
    for (const name of ["WAITING", "CONSULT", "TREATMENT", "LAB", "STAFF", "STORE", "CORE"]) {
      assert.equal(text.includes(name), true, `clinic PDF missing ${name}`);
    }
  });

  test("places drawing labels onto the rooms that contain them", () => {
    const entities = applyPlanLabels(
      [
        { id: "R1", k: "other", x: 2, y: 2, r: 0, w: 3, d: 3, door: "s", wall: "solid", name: "Room 1" },
        { id: "R2", k: "other", x: 6, y: 2, r: 0, w: 3, d: 3, door: "s", wall: "solid", name: "Room 2" },
      ],
      [
        { text: "RECEPTION", x: 20, y: 20 },
        { text: "MEETING", x: 60, y: 20 },
      ],
      { src: "", name: "plan", o: "B", W: 10, D: 8, x: 0, y: 0, w: 10, h: 8, op: 0.3 },
      100,
      80,
    );
    assert.equal(entities[0].name, "Reception");
    assert.equal(entities[1].name, "Meeting");
  });

  test("compact and wide CAD images keep the printed room names", async () => {
    const compact = await namedFromImage("public/samples/cad/cad-compact-suite.png", 12);
    for (const name of ["Reception", "Meeting", "Cabin 1", "Open Desks", "Cabin 2", "WC"]) {
      assert.equal(compact.includes(name), true, `compact missing ${name}: ${compact.join(", ")}`);
    }
    const wide = await namedFromImage("public/samples/cad/cad-wide-plate.png", 32);
    for (const name of ["Meeting", "Board", "Core", "Open Floor"]) {
      assert.equal(wide.includes(name), true, `wide missing ${name}: ${wide.join(", ")}`);
    }
  });

  test("brief naming keeps rooms already named from the drawing", () => {
    const furnished = nameAndFurnish(
      [
        { id: "R1", k: "reception", x: 3, y: 6, r: 0, w: 4, d: 3, door: "s", wall: "open", name: "Reception" },
        { id: "R2", k: "meeting", x: 8, y: 6, r: 0, w: 4, d: 3.2, door: "s", wall: "glass", name: "Meeting" },
        { id: "R3", k: "other", x: 6, y: 2.4, r: 0, w: 8, d: 3.6, door: "s", wall: "open", name: "Open Desks" },
      ],
      12,
      8,
      { ...defaultBrief(), W: 12, D: 8, meet: 3, cab: 2 },
    );
    const names = furnished.entities.filter(isRoom).map((room) => room.name);
    assert.equal(names.includes("Reception"), true);
    assert.equal(names.includes("Meeting"), true);
    assert.equal(names.includes("Open Desks"), true);
  });

  test("Generate keeps drawing names and still names leftover Room numbers", async () => {
    const canvas = await canvasFromImage(join(root, "public/samples/cad/cad-compact-suite.png"));
    const crop = guessCropFromCanvas(canvas);
    assert.ok(crop, "compact suite produced no crop");
    const depth = 12 * (crop[3] / crop[2]);
    const traced = tracePlan(cropCanvas(canvas, crop), 12, depth);
    const labels = await readImageLabels(join(root, "public/samples/cad/cad-compact-suite.png"));
    const scale = 12 / Math.max(crop[2], 1);
    applyPlanLabels(
      traced.entities,
      labels,
      { src: "", name: "compact", o: "B", W: 12, D: depth, x: -crop[0] * scale, y: -crop[1] * scale, w: canvas.width * scale, h: canvas.height * scale, op: 0.3 },
      canvas.width,
      canvas.height,
    );
    const leftover = traced.entities.find(isRoom);
    assert.ok(leftover);
    leftover.name = "Room 9";
    leftover.k = "other";
    const options = generateOptionsFromPlan({ ...defaultBrief(), W: 12, D: depth }, { W: 12, D: depth, ents: traced.entities, fin: "signature", notes: ["Converted from compact."] }, 1);
    for (const option of ["A", "B", "C"] as const) {
      const names = options[option].ents.filter(isRoom).map((room) => room.name || "");
      for (const name of ["Meeting", "Cabin 1", "Open Desks", "Cabin 2", "WC"]) {
        assert.equal(names.includes(name), true, `${option} lost ${name}: ${names.join(", ")}`);
      }
      assert.equal(names.includes("Room 9"), false, `${option} left Room 9 unnamed`);
    }
  });
});

async function namedFromImage(file: string, W: number) {
  const canvas = await canvasFromImage(join(root, file));
  const crop = guessCropFromCanvas(canvas);
  assert.ok(crop, `${file} produced no crop`);
  const depth = W * (crop[3] / crop[2]);
  const traced = tracePlan(cropCanvas(canvas, crop), W, depth);
  const labels = await readImageLabels(join(root, file));
  const scale = W / Math.max(crop[2], 1);
  applyPlanLabels(
    traced.entities,
    labels,
    { src: "", name: file, o: "B", W, D: depth, x: -crop[0] * scale, y: -crop[1] * scale, w: canvas.width * scale, h: canvas.height * scale, op: 0.3 },
    canvas.width,
    canvas.height,
  );
  return traced.entities.filter(isRoom).map((room) => room.name || "");
}
