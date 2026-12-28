import { alloc, aisleOf, circ, clientDensityM2, densityBand, densitySqftOf, facilityNum, facilityOn, isCompact, roomWidth, STRATEGY, stratBool, stratNum, seatRange, triggered } from "@/knowledge/rules";
import { kbNums, kbStr } from "@/knowledge/runtime";
import { clamp } from "./catalog";
import type { Brief, LayoutLimits, OptionId } from "./types";

export type FloorMeasure = {
  W: number;
  D: number;
  area: number;
};

export type MeetingSpec = {
  k: "meeting" | "board";
  name: string;
  seats: number;
  min: number;
  target: number;
  max: number;
};

export type ArchitectProgram = {
  option: OptionId;
  name: "Optimized" | "Balanced" | "Premium";
  density: number;
  seats: number;
  meetings: MeetingSpec[];
  cabins: number;
  cabinTarget: number;
  focus: number;
  booths: number;
  pantryWidth: number;
  receptionWidth: number;
  loungeWidth: number;
  wc: boolean;
  store: boolean;
  it: boolean;
  training: boolean;
  aisle: number;
  benches: boolean;
};

const round2 = (value: number) => Math.round(value * 100) / 100;
const mix = (key: string) => alloc("meeting_mix", key);
const amenity = (key: string) => alloc("amenities", key);
const priv = (key: string) => alloc("private_rooms", key);

function compactFloor(floor: FloorMeasure) {
  return isCompact(floor.W, floor.D);
}

function seatsFor(brief: Brief, floor: FloorMeasure, _option: OptionId, density: number) {
  const [min, max] = seatRange();
  const capacity = Math.max(min, Math.floor(floor.area / density));
  const briefSeats = Math.max(min, Math.round(brief.ws));
  return Math.min(max, Math.max(min, Math.min(briefSeats, capacity)));
}

function meetingMix(brief: Brief, floor: FloorMeasure, option: OptionId, seats: number): MeetingSpec[] {
  const rooms: MeetingSpec[] = [];
  const meetingOn = facilityOn("meeting");
  const boardOn = facilityOn("board");
  const briefMeet = meetingOn ? Math.max(0, brief.meet) : 0;
  const key = STRATEGY[option];
  const ratio = mix(`${key}_ratio`);
  const room = roomWidth("meeting");
  const board = roomWidth("board");
  const tolerance = mix("width_tolerance");
  if (compactFloor(floor)) {
    if ((meetingOn || boardOn) && floor.W >= 10 && floor.D >= 8.6 && (briefMeet > 0 || seats >= 8)) {
      const asBoard = boardOn && option === "C" && floor.W >= 12 && floor.D >= 9.4;
      if (!asBoard && !meetingOn) return rooms;
      const target = option === "C" ? mix("medium_width") : mix("huddle_width");
      rooms.push({
        k: asBoard ? "board" : "meeting",
        name: asBoard ? "Boardroom" : "Meeting 1",
        seats: option === "A" ? 4 : 6,
        min: Math.min(target, round2(room.min - 0.2)),
        target,
        max: round2(target + 0.8),
      });
    }
    return rooms;
  }
  const maxRooms = facilityNum("meeting", "max_count");
  const cap = Math.min(maxRooms, Math.max(3, Math.round(floor.W / 8) + 2));
  const fromArea = facilityNum("meeting", "min_area");
  const fromSeats = facilityNum("meeting", "min_seats");
  const floorMin = (fromArea > 0 && floor.area >= fromArea) || (fromSeats > 0 && seats >= fromSeats) ? 1 : 0;
  const band = densityBand(brief.density || densitySqftOf("B"));
  const ratioAdj = band === "dense" ? ratio * 1.35 : band === "spacious" ? ratio * 0.8 : ratio;
  const needed = meetingOn ? Math.min(cap, Math.max(band === "dense" ? 1 : briefMeet, Math.ceil(seats / ratioAdj), floorMin, facilityNum("meeting", "min_count"))) : 0;
  const wantBoard = boardOn && (stratBool(option, "board_always") || triggered("board", seats, floor.area));
  if (wantBoard) {
    const premium = option === "C";
    const target = premium ? mix("premium_board_width") : board.target;
    rooms.push({
      k: "board",
      name: "Boardroom",
      seats: mix(premium ? "premium_board_seats" : "board_seats"),
      min: Math.min(target, premium ? round2(board.min + 0.4) : board.min),
      target,
      max: premium ? round2(target + 1.2) : (board.max ?? round2(target + 1)),
    });
  }
  if (meetingOn && option === "C" && seats >= mix("client_meeting_from")) {
    const target = round2(mix("medium_width") + 0.4);
    rooms.push({ k: "meeting", name: "Client meeting", seats: 6, min: Math.min(target, round2(room.min + 0.2)), target, max: round2(target + 0.8) });
  }
  const sequence = kbNums("allocation", "meeting_mix", key);
  let meetings = 0;
  while (rooms.length < needed && meetings < 8) {
    meetings += 1;
    const seatsN = sequence[(meetings - 1) % sequence.length];
    const large = seatsN >= 8;
    const target = large ? round2(mix("large_width") + (option === "C" ? 0.4 : 0)) : seatsN >= 6 ? mix("medium_width") : mix("huddle_width");
    const min = large ? round2(room.min + 0.6) : option === "C" ? round2(room.min + 0.2) : room.min;
    rooms.push({
      k: "meeting",
      name: seatsN <= 4 ? `Huddle ${meetings}` : `Meeting ${meetings}`,
      seats: seatsN,
      min: Math.min(min, target),
      target,
      max: large ? round2(mix("large_width") + tolerance + 0.4) : round2(target + tolerance),
    });
  }
  return rooms;
}

export function architectProgram(brief: Brief, floor: FloorMeasure, option: OptionId, limits?: LayoutLimits): ArchitectProgram {
  const program = plannedProgram(brief, floor, option);
  return limits ? withLimits(program, limits) : program;
}

/** Raises the planned program to the stricter of its own values and the given limits. */
function withLimits(program: ArchitectProgram, limits: LayoutLimits): ArchitectProgram {
  const room = (value: number) => Math.max(value, limits.roomMin);
  return {
    ...program,
    meetings: program.meetings.map((meeting) => ({ ...meeting, min: room(meeting.min), target: room(meeting.target), max: room(meeting.max) })),
    cabinTarget: room(program.cabinTarget),
    pantryWidth: Math.max(room(program.pantryWidth), limits.pantryWidth),
    wc: limits.toiletArea > 0 || program.wc,
    aisle: Math.max(program.aisle, limits.aisle),
  };
}

function plannedProgram(brief: Brief, floor: FloorMeasure, option: OptionId): ArchitectProgram {
  const density = clientDensityM2(brief.density || densitySqftOf(option), option);
  const seats = seatsFor(brief, floor, option, density);
  const band = densityBand(brief.density || densitySqftOf("B"));
  const name = option === "A" ? "Optimized" : option === "C" ? "Premium" : "Balanced";
  const compact = compactFloor(floor);
  const key = STRATEGY[option];
  const premium = option === "C";
  const cabinMax = Math.min(8, facilityNum("cabin", "max_count"));
  const briefCab = facilityOn("cabin") ? brief.cab : 0;
  const cabins = !facilityOn("cabin")
    ? 0
    : compact
      ? option === "A" || floor.W < 10.2 || floor.D < 9
        ? 0
        : Math.min(1, briefCab)
      : Math.min(
          cabinMax,
          option === "A"
            ? Math.max(0, Math.min(briefCab, floor.area < priv("cabin_optimized_cut_below") ? Math.max(0, briefCab - 1) : briefCab))
            : premium
              ? Math.max(briefCab, seats >= priv("cabin_premium_extra_from") ? briefCab + 1 : briefCab)
              : briefCab,
        );
  const focusPer = facilityNum("focus", "seats_per_unit") || 16;
  const plannedFocus = !facilityOn("focus")
    ? 0
    : compact
      ? premium && floor.W >= 12 && floor.D >= 9.2
        ? 1
        : 0
      : option === "A"
        ? seats >= priv("focus_optimized_from")
          ? 1
          : 0
        : premium
          ? Math.min(priv("focus_premium_max"), Math.max(2, Math.ceil(seats / priv("focus_premium_ratio"))))
          : Math.min(
              facilityNum("focus", "max_count"),
              Math.max(triggered("focus", seats, floor.area) ? Math.max(1, facilityNum("focus", "min_count")) : 0, Math.ceil(seats / focusPer)),
            );
  const focus = compact
    ? plannedFocus
    : band === "dense"
      ? Math.min(plannedFocus, option === "C" ? 1 : 0)
      : band === "spacious"
        ? Math.min(facilityNum("focus", "max_count"), plannedFocus + 1)
        : plannedFocus;
  const boothMax = facilityNum("booth", "max_count");
  const loungeMin = option === "A" ? roomWidth("lounge").min : round2(roomWidth("lounge").min + 0.6);
  const training = !compact && facilityOn("training") && stratBool(option, "training") && (triggered("training", seats, floor.area) || (premium && floor.area >= priv("training_premium_from")));
  return {
    option,
    name,
    density,
    seats,
    meetings: meetingMix(brief, floor, option, seats),
    cabins,
    cabinTarget: Math.max(roomWidth("cabin").min, priv(`cabin_${key}`)),
    focus,
    booths: facilityOn("booth") ? clamp(brief.booth + stratNum(option, "booth_delta"), 0, boothMax) : 0,
    pantryWidth: round2(
      Math.min(
        amenity(premium ? "pantry_premium_max" : "pantry_max"),
        Math.max(round2(amenity("pantry_base") + 0.2), amenity("pantry_base") + seats * amenity(premium ? "pantry_premium_per_seat" : "pantry_per_seat")),
      ),
    ),
    receptionWidth: round2(
      Math.min(
        amenity(premium ? "reception_premium_max" : "reception_max"),
        Math.max(amenity(premium ? "reception_premium_min" : "reception_min"), floor.W * amenity(premium ? "reception_premium_share" : "reception_share")),
      ),
    ),
    loungeWidth: round2(Math.min(amenity(premium ? "lounge_premium_max" : "lounge_max"), Math.max(loungeMin, floor.W * amenity(`lounge_${key}_share`) * (band === "dense" ? 0.82 : band === "spacious" ? 1.18 : 1)))),
    wc: !compact && triggered("wc", seats, floor.area),
    store: !compact && triggered("storeroom", seats, floor.area),
    it: !compact && triggered("it", seats, floor.area),
    training,
    aisle: Math.max(1.2, aisleOf(option)),
    benches: (stratBool(option, "benches") || band === "dense") && (band === "dense" || floor.area >= stratNum(option, "benches_from")),
  };
}

export function conceptNotes(brief: Brief, floor: FloorMeasure, option: OptionId, limits?: LayoutLimits) {
  const program = architectProgram(brief, floor, option, limits);
  const size = `${floor.W.toFixed(2).replace(/\.00$/, "")} × ${floor.D.toFixed(2).replace(/\.00$/, "")} m`;
  const intent = kbStr("design_map", STRATEGY[option], "intent");
  return [
    `${program.name} concept for a ${size} floor.`,
    intent,
    `Program: ${program.seats} seats at ${program.density} m² per person (${Math.round(program.density * 10.76391041671)} sq ft), ${program.meetings.length} meeting rooms, ${program.cabins} cabins, ${program.focus} focus rooms.`,
    compactFloor(floor)
      ? "Zoning: compact arrival at the entry, open collaboration in the remaining plate, and enclosed rooms only where the depth can hold them."
      : "Zoning: reception and visitor meetings at arrival, pantry and lounge as the social hub, open work in the middle, quiet rooms deeper in the floor.",
    `Circulation: a ${Math.max(1.5, program.aisle, floor.W >= circ("primary_from_width") ? circ("primary_aisle") : program.aisle).toFixed(1)} m primary aisle runs from reception into the team neighbourhoods.`,
  ];
}
