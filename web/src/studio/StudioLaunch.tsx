"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  PROFILE_ROLES,
  SPACE_TYPES,
  capacityOf,
  clampLaunch,
  floorFromLaunch,
  readProfile,
  spaceById,
  writeLaunch,
  writeProfile,
  setPendingStudioFile,
  type StudioLaunch,
  type StudioProfile,
} from "./studioOnboard";
import { SQFT_PER_M2 } from "./catalog";
import "./studioOnboard.css";

const MARK = (
  <svg viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="8" fill="#e8a44e" />
    <path d="M8 24V8h16v16h-6M8 17h7M18 8v5" fill="none" stroke="#101722" strokeWidth="2.4" strokeLinecap="square" />
  </svg>
);

const EMPTY_PROFILE: StudioProfile = { name: "", company: "", email: "", mobile: "", role: "" };

function readTheme(): "dark" | "light" {
  if (typeof window === "undefined") return "dark";
  const saved = window.localStorage.getItem("reaim-theme");
  return saved === "light" || saved === "dark" ? saved : "dark";
}

export function StudioOnboard({
  onOpenStudio,
  onOpenFile,
}: {
  onOpenStudio: () => void;
  onOpenFile: (file: File) => void;
}) {
  const [theme, setTheme] = useState<"dark" | "light">(readTheme);
  const [step, setStep] = useState<"profile" | "requirements">("profile");
  const [splash, setSplash] = useState(true);
  const [profile, setProfile] = useState<StudioProfile>(() => readProfile() ?? EMPTY_PROFILE);
  const [space, setSpace] = useState("office");
  const [units, setUnits] = useState<"ft" | "m">("ft");
  const [area, setArea] = useState(14000);
  const [density, setDensity] = useState(100);
  const [seats, setSeats] = useState(130);
  const [length, setLength] = useState("");
  const [width, setWidth] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const openRef = useRef<HTMLInputElement>(null);
  const spec = spaceById(space);
  const areaSqft = units === "m" ? area * SQFT_PER_M2 : area;
  const densitySqft = units === "m" ? density * SQFT_PER_M2 : density;
  const holds = capacityOf(areaSqft, densitySqft);
  const overCap = seats > holds && holds > 0;
  const launch = useMemo<StudioLaunch>(
    () =>
      clampLaunch({
        name: spec.project,
        by: profile.name,
        areaSqft,
        seats,
        density: Math.round(densitySqft),
        space,
        lengthFt: length ? Number(length) * (units === "m" ? 3.28084 : 1) : undefined,
        widthFt: width ? Number(width) * (units === "m" ? 3.28084 : 1) : undefined,
      }),
    [areaSqft, densitySqft, length, profile.name, seats, space, spec.project, units, width],
  );
  const floor = floorFromLaunch(launch);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => setSplash(false), reduce ? 700 : 1800);
    return () => window.clearTimeout(timer);
  }, []);

  const pickSpace = (id: string) => {
    const next = spaceById(id);
    setSpace(id);
    const nextArea = units === "m" ? next.def[0] / SQFT_PER_M2 : next.def[0];
    const nextDens = units === "m" ? next.def[1] / SQFT_PER_M2 : next.def[1];
    setArea(Number(nextArea.toFixed(units === "m" ? 1 : 0)));
    setDensity(Number(nextDens.toFixed(units === "m" ? 1 : 0)));
    setSeats(next.def[2]);
  };

  const create = () => {
    writeProfile(profile);
    writeLaunch(launch);
    setPendingStudioFile(file);
    onOpenStudio();
  };

  return (
    <div className="vidit-flow" data-theme={theme}>
      {splash ? (
        <div className="vidit-splash" role="dialog" aria-label="ViDiT Layout Studio" onClick={() => setSplash(false)}>
          {MARK}
          <strong>ViDiT</strong>
          <em>Layout Studio</em>
        </div>
      ) : null}
      <header className="vidit-top">
        <div className="vidit-brand">
          {MARK}
          <div>
            ViDiT
            <span>Layout Studio</span>
          </div>
        </div>
        <div className="vidit-steps">
          <span className={step === "profile" ? "on" : ""}>Profile</span>
          <i />
          <span className={step === "requirements" ? "on" : ""}>Requirements</span>
          <i />
          <span>Studio</span>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              const next = theme === "dark" ? "light" : "dark";
              setTheme(next);
              window.localStorage.setItem("reaim-theme", next);
            }}
          >
            {theme === "dark" ? "Light" : "Dark"}
          </button>
          {step !== "profile" ? (
            <div className="vidit-user">
              <button type="button" className="vidit-avatar" aria-label="Your profile" onClick={() => setUserOpen((open) => !open)}>
                {(profile.name || "V").slice(0, 1).toUpperCase()}
              </button>
              {userOpen ? (
                <div className="vidit-user-card">
                  <div className="vidit-who">
                    <i>{(profile.name || "V").slice(0, 1).toUpperCase()}</i>
                    <span>
                      <b>{profile.name || "No profile yet"}</b>
                      {profile.role}
                    </span>
                  </div>
                  <button type="button" className="ghost" onClick={() => { setStep("profile"); setUserOpen(false); }}>
                    Edit profile
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </header>

      {step === "profile" ? (
        <section className="vidit-screen vidit-profile">
          <div className="vidit-split">
            <div className="vidit-intro">
              <h1>
                Transform
                <br />
                your space.
              </h1>
              <p>
                <b>ViDiT Layout Studio</b> plans offices, co-working spaces, training centres, restaurants, clinics and stores. Enter your area and capacity to get three furnished layouts, drawn to scale.
              </p>
              <div className="vidit-about">
                <div
                  className="vidit-visual"
                  aria-hidden="true"
                  onPointerMove={(event) => {
                    const box = event.currentTarget.getBoundingClientRect();
                    event.currentTarget.style.setProperty("--cut", `${Math.max(0, Math.min(100, ((event.clientX - box.left) / box.width) * 100))}%`);
                  }}
                  onPointerLeave={(event) => event.currentTarget.style.setProperty("--cut", "50%")}
                >
                  <div className="flat" />
                  <div className="solid" />
                </div>
                <ul>
                  <li>
                    <i style={{ background: "#84b9a6" }}>A</i>
                    <b>Efficient</b>
                  </li>
                  <li>
                    <i style={{ background: "#e8a44e" }}>B</i>
                    <b>Balanced</b>
                  </li>
                  <li>
                    <i style={{ background: "#83b3d4" }}>C</i>
                    <b>Premium</b>
                  </li>
                </ul>
              </div>
              <p className="muted" style={{ marginTop: 24 }}>
                View each one as a blueprint, 2D plan or 3D model. Export to PDF, PNG or CAD.
              </p>
            </div>
            <form
              className="vidit-card"
              onSubmit={(event) => {
                event.preventDefault();
                writeProfile(profile);
                setStep("requirements");
              }}
            >
              <h2>Get started</h2>
              <p>Tell us a little about yourself.</p>
              <label className="vidit-field">
                Name
                <input required autoComplete="name" placeholder="Full name" value={profile.name} onChange={(event) => setProfile({ ...profile, name: event.target.value })} />
              </label>
              <label className="vidit-field">
                Company name
                <input required autoComplete="organization" placeholder="Company name" value={profile.company} onChange={(event) => setProfile({ ...profile, company: event.target.value })} />
              </label>
              <label className="vidit-field">
                Email ID
                <input required type="email" autoComplete="email" placeholder="you@company.com" value={profile.email} onChange={(event) => setProfile({ ...profile, email: event.target.value })} />
              </label>
              <label className="vidit-field">
                Mobile number
                <input required type="tel" autoComplete="tel" placeholder="Mobile number" value={profile.mobile} onChange={(event) => setProfile({ ...profile, mobile: event.target.value })} />
              </label>
              <label className="vidit-field">
                I am a
                <select required value={profile.role} onChange={(event) => setProfile({ ...profile, role: event.target.value })}>
                  <option value="">Select your role</option>
                  {PROFILE_ROLES.map((role) => (
                    <option key={role}>{role}</option>
                  ))}
                </select>
              </label>
              <button className="primary vidit-wide">Continue</button>
              <div className="vidit-resume">
                {readProfile() ? (
                  <button type="button" className="link" onClick={onOpenStudio}>
                    Continue last studio
                  </button>
                ) : null}
                <button type="button" className="link" onClick={() => openRef.current?.click()}>
                  Open a saved project
                </button>
              </div>
              <small>Your details stay in this browser.</small>
            </form>
          </div>
        </section>
      ) : (
        <section className="vidit-screen vidit-req">
          <div className="vidit-plan-head">
            <h2>
              Plan your space
              <i className="vidit-dim" aria-hidden="true" />
            </h2>
            <p>Pick a space type, enter three numbers, and watch the floor plan draw itself. You can change everything later in the studio.</p>
          </div>
          <div className="vidit-types" role="radiogroup" aria-label="Space type">
            {SPACE_TYPES.map((item) => (
              <button key={item.id} type="button" role="radio" aria-checked={space === item.id} onClick={() => pickSpace(item.id)}>
                {item.name}
              </button>
            ))}
          </div>
          <div className="vidit-reqbox">
            <form
              className="vidit-card"
              onSubmit={(event) => {
                event.preventDefault();
                create();
              }}
            >
              <label className="vidit-num">
                <svg viewBox="0 0 24 24">
                  <path d="M4 9V4h5M20 15v5h-5M4 4l6 6M20 20l-6-6" />
                </svg>
                <span>
                  <b>Carpet area</b>
                  Usable floor inside the walls
                </span>
                <input type="number" min={units === "m" ? 10 : 100} step="any" required value={area} onChange={(event) => setArea(Number(event.target.value))} />
              </label>
              <div className="vidit-units" role="group" aria-label="Area unit" style={{ margin: "8px 0 4px 54px" }}>
                <button
                  type="button"
                  aria-pressed={units === "ft"}
                  onClick={() => {
                    if (units === "ft") return;
                    setArea(Number((area * SQFT_PER_M2).toFixed(0)));
                    setDensity(Number((density * SQFT_PER_M2).toFixed(0)));
                    if (length) setLength(String(Number((Number(length) * 3.28084).toFixed(1))));
                    if (width) setWidth(String(Number((Number(width) * 3.28084).toFixed(1))));
                    setUnits("ft");
                  }}
                >
                  sq ft
                </button>
                <button
                  type="button"
                  aria-pressed={units === "m"}
                  onClick={() => {
                    if (units === "m") return;
                    setArea(Number((area / SQFT_PER_M2).toFixed(1)));
                    setDensity(Number((density / SQFT_PER_M2).toFixed(1)));
                    if (length) setLength(String(Number((Number(length) / 3.28084).toFixed(1))));
                    if (width) setWidth(String(Number((Number(width) / 3.28084).toFixed(1))));
                    setUnits("m");
                  }}
                >
                  sq m
                </button>
              </div>
              <div className="vidit-num two">
                <svg viewBox="0 0 24 24">
                  <path d="M3 8h18v8H3zM7 8v3M11 8v4M15 8v3M19 8v4" />
                </svg>
                <span>
                  <b>
                    Length × width <small>(Optional)</small>
                  </b>
                  Fills in the carpet area for you
                </span>
                <span className="vidit-lw">
                  <input type="number" min={1} step="any" aria-label="Length" value={length} onChange={(event) => {
                    const next = event.target.value;
                    setLength(next);
                    if (next && width) setArea(Number(((Number(next) * Number(width)) / (units === "m" ? 1 : 1)).toFixed(1)));
                  }} />
                  <i>×</i>
                  <input type="number" min={1} step="any" aria-label="Width" value={width} onChange={(event) => {
                    const next = event.target.value;
                    setWidth(next);
                    if (length && next) setArea(Number((Number(length) * Number(next)).toFixed(1)));
                  }} />
                </span>
              </div>
              <label className="vidit-num">
                <svg viewBox="0 0 24 24">
                  <circle cx="12" cy="8" r="3.2" />
                  <path d="M5.5 20c.6-4 3-6 6.5-6s5.9 2 6.5 6" />
                </svg>
                <span>
                  <b>Density</b>
                  {spec.dens}
                </span>
                <input type="number" min={1} step="any" required value={density} onChange={(event) => setDensity(Number(event.target.value))} />
              </label>
              <label className="vidit-num">
                <svg viewBox="0 0 24 24">
                  <path d="M3 10h18M5 10v9M19 10v9M8 10V5h8v5" />
                </svg>
                <span>
                  <b>{spec.field}</b>
                  {spec.help}
                </span>
                <input type="number" min={4} max={800} step={1} required value={seats} onChange={(event) => setSeats(Number(event.target.value))} />
              </label>
              <div
                className={`vidit-upload${over ? " over" : ""}`}
                onDragOver={(event) => {
                  event.preventDefault();
                  setOver(true);
                }}
                onDragLeave={() => setOver(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setOver(false);
                  const next = event.dataTransfer.files[0];
                  if (next) setFile(next);
                }}
              >
                <div style={{ flex: 1 }}>
                  <b>{file ? file.name : "Upload drawings / plans"}</b>
                  <p>Optional. PDF, image, DWG or DXF. The existing studio engine reads the file after you create layouts.</p>
                </div>
                {file ? (
                  <button type="button" className="ghost" onClick={() => setFile(null)}>
                    Remove
                  </button>
                ) : null}
                <button type="button" onClick={() => fileRef.current?.click()}>
                  Browse files
                </button>
                <input ref={fileRef} type="file" hidden accept=".dwg,.pdf,.dxf,.svg,.png,.jpg,.jpeg,.webp" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
              </div>
              <div className="vidit-actions">
                <button type="button" className="ghost" onClick={() => setStep("profile")}>
                  Back
                </button>
                <button className="primary">Create Layouts</button>
              </div>
            </form>
            <aside className={`vidit-live${overCap ? " over" : ""}`}>
              <div className="vidit-live-head">
                <b>Your floor</b>
                <span>
                  {floor.width.toFixed(1)} × {floor.depth.toFixed(1)} m
                </span>
              </div>
              <svg viewBox={`0 0 ${floor.width} ${floor.depth}`} aria-hidden="true">
                <rect x="0.2" y="0.2" width={floor.width - 0.4} height={floor.depth - 0.4} fill="#1f4363" stroke="#e9f4fc" strokeWidth="0.25" />
              </svg>
              <div className="vidit-meter" aria-hidden="true">
                <i style={{ width: `${Math.min(100, holds ? (seats / holds) * 100 : 0)}%` }} />
              </div>
              <div className="vidit-meter-key">
                <span>
                  {seats} {spec.unit} requested
                </span>
                <span>Holds {holds}</span>
              </div>
              <p>
                {overCap
                  ? `${seats - holds} more than this density allows. The studio engine will still plan from your brief and report what fits.`
                  : holds === seats
                    ? "Everything fits, with no room to grow."
                    : `Everything fits, with room for ${Math.max(0, holds - seats)} more.`}
              </p>
            </aside>
          </div>
        </section>
      )}
      <input
        ref={openRef}
        type="file"
        hidden
        accept=".json,application/json"
        onChange={(event) => {
          const next = event.target.files?.[0];
          event.target.value = "";
          if (next) onOpenFile(next);
        }}
      />
    </div>
  );
}
