import type { Brief, OptionId } from "./types";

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

function densityFor(option: OptionId) {
  if (option === "A") return 9;
  if (option === "C") return 18;
  return 13;
}

function compactFloor(floor: FloorMeasure) {
  return Math.min(floor.W, floor.D) < 11.5 || floor.area < 160;
}

function seatsFor(brief: Brief, floor: FloorMeasure, option: OptionId, density: number) {
  const capacity = Math.max(4, Math.floor(floor.area / density));
  const briefSeats = Math.max(4, Math.round(brief.ws));
  if (compactFloor(floor)) {
    if (option === "A") return Math.min(300, capacity);
    if (option === "C") return Math.min(300, Math.max(4, Math.min(briefSeats, Math.round(capacity * 0.82), capacity)));
    return Math.min(300, Math.max(4, Math.min(Math.max(briefSeats, Math.round(capacity * 0.72)), capacity)));
  }
  return Math.min(300, Math.max(4, capacity));
}

function meetingMix(brief: Brief, floor: FloorMeasure, option: OptionId, seats: number): MeetingSpec[] {
  const rooms: MeetingSpec[] = [];
  const briefMeet = Math.max(0, brief.meet);
  const ratio = option === "A" ? 18 : option === "C" ? 12 : 15;
  if (compactFloor(floor)) {
    if (floor.W >= 10 && floor.D >= 8.6 && (briefMeet > 0 || seats >= 8)) {
      rooms.push({
        k: option === "C" && floor.W >= 12 && floor.D >= 9.4 ? "board" : "meeting",
        name: option === "C" && floor.W >= 12 && floor.D >= 9.4 ? "Boardroom" : "Meeting 1",
        seats: option === "A" ? 4 : 6,
        min: 3.4,
        target: option === "C" ? 4.8 : 4.2,
        max: option === "C" ? 5.6 : 5,
      });
    }
    return rooms;
  }
  const cap = Math.min(7, Math.max(3, Math.round(floor.W / 8) + 2));
  const needed = Math.min(cap, Math.max(briefMeet, Math.ceil(seats / ratio), floor.area >= 180 ? 1 : 0));
  const wantBoard = option === "C" || seats >= 36 || floor.area >= 420;
  if (wantBoard && floor.area >= 160) {
    rooms.push({
      k: "board",
      name: "Boardroom",
      seats: option === "C" ? 12 : 10,
      min: option === "C" ? 5.4 : 5,
      target: option === "C" ? 7.2 : 6.4,
      max: option === "C" ? 8.4 : 7.4,
    });
  }
  if (option === "C" && seats >= 20) {
    rooms.push({ k: "meeting", name: "Client meeting", seats: 6, min: 3.8, target: 5.2, max: 6 });
  }
  const mix = option === "A" ? [4, 6, 4, 8, 4, 6] : option === "C" ? [8, 6, 8, 4, 6, 8] : [8, 4, 6, 8, 6, 4];
  let meetings = 0;
  while (rooms.length < needed && meetings < 8) {
    meetings += 1;
    const seatsN = mix[(meetings - 1) % mix.length];
    rooms.push({
      k: "meeting",
      name: seatsN <= 4 ? `Huddle ${meetings}` : `Meeting ${meetings}`,
      seats: seatsN,
      min: seatsN >= 8 ? 4.2 : option === "C" ? 3.8 : 3.6,
      target: seatsN >= 8 ? (option === "C" ? 5.8 : 5.4) : seatsN >= 6 ? 4.8 : 4.2,
      max: seatsN >= 8 ? 6.4 : seatsN >= 6 ? 5.4 : 4.8,
    });
  }
  return rooms;
}

export function architectProgram(brief: Brief, floor: FloorMeasure, option: OptionId): ArchitectProgram {
  const density = densityFor(option);
  const seats = seatsFor(brief, floor, option, density);
  const name = option === "A" ? "Optimized" : option === "C" ? "Premium" : "Balanced";
  const cabins = compactFloor(floor)
    ? option === "A" || floor.W < 10.2 || floor.D < 9
      ? 0
      : Math.min(1, brief.cab)
    : option === "A"
      ? Math.max(0, Math.min(brief.cab, floor.area < 280 ? Math.max(0, brief.cab - 1) : brief.cab))
      : option === "C"
        ? Math.min(8, Math.max(brief.cab, seats >= 40 ? brief.cab + 1 : brief.cab))
        : brief.cab;
  const focus = compactFloor(floor)
    ? option === "C" && floor.W >= 12 && floor.D >= 9.2
      ? 1
      : 0
    : option === "A"
      ? seats >= 18 && floor.area >= 160
        ? 1
        : 0
      : option === "C"
        ? Math.min(6, Math.max(2, Math.ceil(seats / 10)))
        : Math.min(4, Math.max(floor.area >= 180 ? 1 : 0, Math.ceil(seats / 16)));
  return {
    option,
    name,
    density,
    seats,
    meetings: meetingMix(brief, floor, option, seats),
    cabins,
    cabinTarget: option === "A" ? 3.2 : option === "C" ? 4.4 : 3.8,
    focus,
    booths: option === "C" ? Math.min(6, brief.booth + 1) : option === "A" ? Math.max(0, brief.booth - 1) : brief.booth,
    pantryWidth: round2(Math.min(option === "C" ? 9.2 : 8.2, Math.max(3.4, 3.2 + seats * (option === "C" ? 0.08 : 0.06)))),
    receptionWidth: round2(Math.min(option === "C" ? 11 : 9.4, Math.max(option === "C" ? 6.2 : 4.4, floor.W * (option === "C" ? 0.34 : 0.26)))),
    loungeWidth: round2(Math.min(option === "C" ? 11 : 9, Math.max(option === "A" ? 3.4 : 4, floor.W * (option === "C" ? 0.32 : option === "A" ? 0.18 : 0.24)))),
    wc: !compactFloor(floor) && (seats >= 10 || floor.area >= 160),
    store: !compactFloor(floor) && (seats >= 16 || floor.area >= 220),
    it: !compactFloor(floor) && (seats >= 28 || floor.area >= 400),
    training: !compactFloor(floor) && ((option !== "A" && floor.area >= 720) || (option === "C" && floor.area >= 560)),
    aisle: option === "A" ? 1.2 : option === "C" ? 1.7 : 1.45,
    benches: option === "A" && floor.area >= 140,
  };
}

export function conceptNotes(brief: Brief, floor: FloorMeasure, option: OptionId) {
  const program = architectProgram(brief, floor, option);
  const size = `${floor.W.toFixed(2).replace(/\.00$/, "")} × ${floor.D.toFixed(2).replace(/\.00$/, "")} m`;
  const intent =
    option === "A"
      ? "Optimized keeps density high with bench neighbourhoods, compact arrival, and fewer enclosed cabins."
      : option === "C"
        ? "Premium lowers density for a hospitality arrival, larger lounge, boardroom, and wider aisles."
        : "Balanced follows the brief with assigned desks, mixed meetings, and focus rooms beside the work floor.";
  return [
    `${program.name} concept for a ${size} floor.`,
    intent,
    `Program: ${program.seats} seats at ${program.density} m² per person, ${program.meetings.length} meeting rooms, ${program.cabins} cabins, ${program.focus} focus rooms.`,
    compactFloor(floor)
      ? "Zoning: compact arrival at the entry, open collaboration in the remaining plate, and enclosed rooms only where the depth can hold them."
      : "Zoning: reception and visitor meetings at arrival, pantry and lounge as the social hub, open work in the middle, quiet rooms deeper in the floor.",
    `Circulation: a ${Math.max(program.aisle, floor.W >= 14 ? 1.5 : program.aisle).toFixed(1)} m primary aisle runs from reception into the team neighbourhoods.`,
  ];
}
