import { createInitialState, type GameState, type PlacedRoom } from "./game-state.js";
import { QUESTS } from "./quests.js";
import { ROOM_SPECS, type RoomKind } from "./rooms.js";
import { STARTING_TECH_POINTS } from "./tech-tree.js";
import { totalOccupancyFromState } from "./tenants.js";
import { computeVibe, VIBE_META, type Vibe } from "./vibe.js";

/**
 * Scenarios & challenges — the replay layer on top of the sandbox.
 *
 * A scenario is nothing more than (a) a set of {@link ScenarioRules} that
 * bend the sandbox (less cash, a narrow plot, banned rooms, a deadline …)
 * and (b) a list of data-only {@link ScenarioObjective}s. Both are copied
 * into the save (`state.scenario`) when the run starts, so a save is
 * self-contained: a daily challenge keeps working tomorrow, and a scenario
 * rebalanced in a later build does not move the goalposts of a run that is
 * already underway.
 *
 * Pure logic only — the web app wires placement checks, the tick hook and
 * the UI.
 */

const DAY = 24 * 60;

/** Rule modifiers a scenario applies on top of the sandbox. All optional. */
export interface ScenarioRules {
  /** Cash on day one (sandbox: $1M). */
  startingCash?: number;
  /** Tech points on day one (sandbox: {@link STARTING_TECH_POINTS}). */
  startingTechPoints?: number;
  /** Room kinds that may not be built at all. */
  bannedKinds?: RoomKind[];
  /**
   * Maximum plot width in cells. The plot is centred on the starter lobby:
   * a width of 8 allows cells -4 … 3.
   */
  maxWidth?: number;
  /** Highest floor index a room may occupy (0 = ground floor only). */
  maxFloor?: number;
  /** No building below ground. */
  noUnderground?: boolean;
  /** Multiplier on all positive room income. */
  incomeMul?: number;
  /** Multiplier on every build cost (and therefore the demolition refund). */
  costMul?: number;
  /** Deadline in sim-days after the start. Missing it loses the run. */
  timeLimitDays?: number;
}

/** Data-only win condition — evaluated by {@link objectiveProgress}. */
export type ScenarioObjective =
  | { kind: "stars"; target: number }
  | { kind: "cash"; target: number }
  | { kind: "people"; target: number }
  | { kind: "rooms"; roomKind: RoomKind; target: number }
  | { kind: "floors"; target: number }
  | { kind: "vibe"; vibe: Exclude<Vibe, "neutral"> }
  | { kind: "happiness"; target: number }
  | { kind: "wedding" };

export interface ScenarioMedals {
  /** Finish within this many sim-days for gold. */
  goldDays: number;
  /** Finish within this many sim-days for silver. Anything slower is bronze. */
  silverDays: number;
}

export type ScenarioMedal = "gold" | "silver" | "bronze";
export type ScenarioStatus = "running" | "won" | "lost";

/** The part of a scenario that is frozen into the save. */
export interface ScenarioState {
  id: string;
  title: string;
  icon: string;
  rules: ScenarioRules;
  objectives: ScenarioObjective[];
  medals: ScenarioMedals;
  /** Sim-tick the run started at. */
  startTick: number;
  status: ScenarioStatus;
  /** Sim-tick the run was decided at (won or lost). */
  endTick?: number | null;
  /** Shown in the result modal when the run is won. */
  epilogue?: string;
  /**
   * Rooms that were already standing on day one. They cost the player
   * nothing, so demolishing them refunds nothing — otherwise an inherited
   * tower could be liquidated straight into a cash objective.
   */
  seededRoomIds?: string[];
}

/** A scenario as offered in the picker. */
export interface ScenarioDef {
  id: string;
  title: string;
  icon: string;
  /** One-line hook for the card. */
  tagline: string;
  /** Narrative paragraphs for the briefing. */
  intro: string[];
  epilogue: string;
  /** 1 = leicht … 3 = schwer. */
  difficulty: 1 | 2 | 3;
  rules: ScenarioRules;
  objectives: ScenarioObjective[];
  medals: ScenarioMedals;
  /** Rooms already standing on day one (the starter lobby is implicit). */
  startingRooms?: Omit<PlacedRoom, "id">[];
  /** Tech nodes already researched on day one. */
  startingNodes?: string[];
}

// ── Catalog ─────────────────────────────────────────────────────────────

export const SCENARIOS: readonly ScenarioDef[] = [
  {
    id: "erbschaft",
    title: "Die Erbschaft",
    icon: "📜",
    tagline: "Ein müder Altbau, eine dünne Kasse — mach was draus.",
    intro: [
      "Tante Greta ist gestorben. Sie hinterlässt dir ein Hochhaus in Randlage, drei Monate Mietrückstand und einen Brief: «Mach was draus.»",
      "Die Türen klemmen. Das Treppenhaus riecht nach Bohnerwachs. Im Lobby-Aquarium treibt ein Goldfisch an der Oberfläche. Aber die Mieter sind geblieben — das ist ein Anfang.",
    ],
    epilogue:
      "Der Goldfisch hat einen Nachfolger, die Mieter grüssen wieder im Lift. Tante Greta hätte genickt — kurz, aber deutlich.",
    difficulty: 1,
    rules: { startingCash: 300_000, timeLimitDays: 40 },
    objectives: [
      { kind: "stars", target: 2 },
      { kind: "cash", target: 500_000 },
    ],
    medals: { goldDays: 22, silverDays: 30 },
    startingRooms: [
      { kind: "office", floor: 0, x: 1 },
      { kind: "office", floor: 0, x: -2 },
      { kind: "office", floor: 0, x: -4 },
      { kind: "stairs", floor: 0, x: 3 },
      { kind: "stairs", floor: 1, x: 3 },
      { kind: "office", floor: 1, x: 1 },
      { kind: "condo", floor: 1, x: -1 },
      { kind: "condo", floor: 1, x: -3 },
      { kind: "stairs", floor: 2, x: 3 },
      { kind: "condo", floor: 2, x: 1 },
    ],
  },
  {
    id: "fussabdruck",
    title: "Der Fussabdruck",
    icon: "📏",
    tagline: "Acht Zellen Baugrund. Der einzige Weg führt nach oben.",
    intro: [
      "Das Grundstück ist ein Witz: eingeklemmt zwischen einer Bank und einem Parkhaus, kaum breiter als ein Lieferwagen lang ist.",
      "Der Makler nennt es «charaktervoll». Du nennst es eine Herausforderung. Die Stadt hat nach oben keine Einwände.",
    ],
    epilogue:
      "Von der Strasse aus sieht der Turm aus wie ein Ausrufezeichen. Die Bank nebenan hat angefragt, ob sie ein Stockwerk mieten darf.",
    difficulty: 2,
    rules: { maxWidth: 8, noUnderground: true, timeLimitDays: 45 },
    objectives: [
      { kind: "stars", target: 2 },
      { kind: "floors", target: 10 },
    ],
    medals: { goldDays: 22, silverDays: 32 },
  },
  {
    id: "wochenend-imperium",
    title: "Das Wochenend-Imperium",
    icon: "🎪",
    tagline: "Keine Büros, keine Condos — nur Vergnügen.",
    intro: [
      "Die Stadtplanung hat das Viertel zur «Freizeitzone» erklärt. Büros? Verboten. Wohnungen? Verboten. Übrig bleibt alles, was Spass macht.",
      "Unter der Woche ist es still. Aber am Samstag steht die halbe Stadt vor deiner Tür — wenn du ihr einen Grund gibst.",
    ],
    epilogue:
      "Montags ist der Turm ein Geisterhaus. Aber wer am Samstagabend die Schlange vor der Tür sieht, fragt nicht mehr nach Büros.",
    difficulty: 2,
    rules: {
      bannedKinds: ["office", "condo", "coworking"],
      startingCash: 900_000,
      startingTechPoints: 12,
      incomeMul: 1.4,
      timeLimitDays: 28,
    },
    objectives: [
      { kind: "cash", target: 2_000_000 },
      { kind: "rooms", roomKind: "restaurant", target: 3 },
    ],
    medals: { goldDays: 13, silverDays: 19 },
    startingNodes: ["com-shop", "hos-rest"],
  },
  {
    id: "tiefenrausch",
    title: "Tiefenrausch",
    icon: "⛏️",
    tagline: "Höhenbeschränkung: vier Etagen. Der Rest geht nach unten.",
    intro: [
      "Die Flugschneise des Stadtflughafens verläuft exakt über deinem Grundstück. Mehr als vier Etagen sind nicht drin.",
      "Zum Glück hat niemand etwas dagegen, wenn du gräbst. Unten ist es warm, es riecht nach Kupfer und Kohle — und die Miete zahlt sich trotzdem.",
    ],
    epilogue:
      "Oben ein bescheidener Vierstöcker, unten eine halbe Stadt. Die Piloten winken beim Anflug. Sie ahnen nichts.",
    difficulty: 2,
    rules: { maxFloor: 3, startingTechPoints: 10, timeLimitDays: 40 },
    objectives: [
      { kind: "stars", target: 2 },
      { kind: "rooms", roomKind: "parking", target: 2 },
      { kind: "cash", target: 1_200_000 },
    ],
    medals: { goldDays: 22, silverDays: 30 },
    startingNodes: ["und-foundation"],
  },
  {
    id: "gruene-wende",
    title: "Die grüne Wende",
    icon: "🌿",
    tagline: "Ein Tower, der mehr Sauerstoff macht als er verbraucht.",
    intro: [
      "Die neue Bürgermeisterin hat ein Versprechen abgegeben, und du bist der Beweis, den sie braucht: ein Hochhaus mit grünem Gewissen.",
      "Serverfarmen und Parkdecks sind gestrichen. Dafür gibt es Fördergelder — und sehr genaue Blicke.",
    ],
    epilogue:
      "Auf dem Dach summen Bienen. Die Bürgermeisterin schneidet ein Band durch und nennt den Turm «ein Statement». Recht hat sie.",
    difficulty: 2,
    rules: {
      bannedKinds: ["data-center", "parking"],
      startingCash: 1_200_000,
      startingTechPoints: 9,
      timeLimitDays: 40,
    },
    // No star goal on purpose: 2★ takes ~14 offices, and every office pushes
    // the tower toward Corporate. Here the puzzle is housing people while
    // gardens, chargers and stairwells keep Eco in front.
    objectives: [
      { kind: "vibe", vibe: "eco" },
      { kind: "people", target: 30 },
      { kind: "rooms", roomKind: "rooftop-garden", target: 3 },
    ],
    medals: { goldDays: 20, silverDays: 30 },
    startingNodes: ["cul-garden"],
  },
  {
    id: "knappe-kasse",
    title: "Knappe Kasse",
    icon: "🪙",
    tagline: "Hohe Zinsen, teurer Beton. Jeder Raum muss sich rechnen.",
    intro: [
      "Die Bank hat dein Dossier dreimal gelesen und dann gelacht. Du bekommst einen Bruchteil des üblichen Kredits — und die Baupreise sind explodiert.",
      "Wer hier drei Sterne holt, hat nichts geschenkt bekommen.",
    ],
    epilogue:
      "Die Bank schickt Blumen. Auf der Karte steht: «Wir haben immer an Sie geglaubt.» Du rahmst sie ein, als Mahnung.",
    difficulty: 3,
    rules: { startingCash: 450_000, costMul: 1.25, timeLimitDays: 75 },
    objectives: [{ kind: "stars", target: 3 }],
    medals: { goldDays: 45, silverDays: 60 },
  },
  {
    id: "boomtown",
    title: "Boomtown",
    icon: "🚀",
    tagline: "Die Stadt explodiert. Baue schneller, als sie wächst.",
    intro: [
      "Öl? Gold? Ein Tech-Konzern? Niemand weiss genau, warum plötzlich alle herziehen. Aber die Mieten haben sich über Nacht verdoppelt.",
      "Das Fenster ist kurz. Wer jetzt drei Sterne hinstellt, wird Legende — wer zögert, Fussnote.",
    ],
    epilogue:
      "Der Boom ist abgeflaut, dein Turm ist geblieben. In den Reiseführern steht er jetzt unter «Sehenswürdigkeiten».",
    difficulty: 1,
    rules: {
      startingCash: 1_500_000,
      startingTechPoints: 14,
      incomeMul: 2,
      timeLimitDays: 35,
    },
    objectives: [
      { kind: "stars", target: 3 },
      { kind: "people", target: 250 },
    ],
    medals: { goldDays: 20, silverDays: 27 },
  },
  {
    id: "kathedrale",
    title: "Die Kathedrale im Himmel",
    icon: "⛪",
    tagline: "Der lange Weg: fünf Sterne, eine Hochzeit, auf Zeit.",
    intro: [
      "Keine Tricks, keine Sonderregeln. Nur du, ein leeres Grundstück und die Frage, wie schnell ein Vertikal-Imperium wirklich entstehen kann.",
      "Die Uhr läuft bis zum ersten Ja-Wort.",
    ],
    epilogue:
      "Die Glocken hallen über die Skyline. Irgendwo da unten hat alles mit einer einzelnen Lobby angefangen.",
    difficulty: 3,
    rules: {},
    objectives: [{ kind: "stars", target: 5 }, { kind: "wedding" }],
    medals: { goldDays: 150, silverDays: 240 },
  },
];

export function getScenario(id: string): ScenarioDef | undefined {
  return SCENARIOS.find((s) => s.id === id);
}

// ── Founders (sandbox start conditions) ─────────────────────────────────

/**
 * A founder is a sandbox tower with a permanent trade-off and no goals —
 * stored as a scenario with an empty objective list, so every rule hook
 * (costs, income, plot) works without a second code path. Each one gives
 * something and takes something: there is no strictly best pick.
 */
export interface FounderDef {
  id: string;
  name: string;
  icon: string;
  blurb: string;
  rules: ScenarioRules;
}

export const FOUNDERS: readonly FounderDef[] = [
  {
    id: "klassisch",
    name: "Klassisch",
    icon: "🏛️",
    blurb: "Die Sandbox, wie sie gedacht ist. Keine Sonderregeln.",
    rules: {},
  },
  {
    id: "erbin",
    name: "Die Erbin",
    icon: "💎",
    blurb: "Volle Kasse zum Start — aber altes Geld arbeitet träge.",
    rules: { startingCash: 1_600_000, incomeMul: 0.9 },
  },
  {
    id: "tueftler",
    name: "Der Tüftler",
    icon: "🔬",
    blurb: "Ein Labor im Keller, wenig auf dem Konto. Forschung zuerst.",
    rules: { startingCash: 750_000, startingTechPoints: 13 },
  },
  {
    id: "bauloewin",
    name: "Die Baulöwin",
    icon: "🏗️",
    blurb: "Kennt jeden Polier der Stadt: billiger bauen, knapper vermieten.",
    rules: { costMul: 0.85, incomeMul: 0.92 },
  },
  {
    id: "minimalist",
    name: "Der Minimalist",
    icon: "📐",
    blurb: "Schmales Grundstück in Bestlage. Wenig Platz, starke Mieten.",
    rules: { maxWidth: 12, incomeMul: 1.2 },
  },
  {
    id: "eisern",
    name: "Eiserner Wille",
    icon: "🔥",
    blurb: "Halbe Kasse, teurer Beton. Für alle, denen es zu leicht war.",
    rules: { startingCash: 500_000, costMul: 1.15 },
  },
];

/** Day-one save for a sandbox tower under the given founder. */
export function createFounderState(founder: FounderDef, seed: number = Date.now()): GameState {
  const state = createInitialState(seed);
  // See createScenarioState: nothing is grandfathered on a fresh tower.
  state.seenQuests = QUESTS.map((q) => q.id);
  // "Klassisch" stays a plain sandbox save — no scenario object at all.
  if (Object.keys(founder.rules).length === 0) return state;
  if (founder.rules.startingCash !== undefined) state.cash = founder.rules.startingCash;
  if (founder.rules.startingTechPoints !== undefined) state.techPoints = founder.rules.startingTechPoints;
  state.scenario = {
    id: `founder-${founder.id}`,
    title: founder.name,
    icon: founder.icon,
    rules: { ...founder.rules },
    objectives: [],
    // Unused without objectives, but the shape stays uniform.
    medals: { goldDays: 0, silverDays: 0 },
    startTick: state.tick,
    status: "running",
    endTick: null,
  };
  return state;
}

// ── Generated challenges (daily + random) ───────────────────────────────

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Twist {
  name: string;
  /** Rules the twist contributes. */
  rules: ScenarioRules;
  /** Extra sim-days it adds to the deadline — harder twists buy more time. */
  extraDays: number;
  /** Twists sharing a group never combine (they would stack the same lever). */
  group: string;
}

const TWISTS: readonly Twist[] = [
  { name: "Schmales Grundstück", rules: { maxWidth: 10 }, extraDays: 4, group: "plot" },
  { name: "Handtuch-Parzelle", rules: { maxWidth: 8 }, extraDays: 7, group: "plot" },
  { name: "Flugschneise", rules: { maxFloor: 5 }, extraDays: 4, group: "height" },
  { name: "Fels im Boden", rules: { noUnderground: true }, extraDays: 0, group: "ground" },
  { name: "Dünne Kasse", rules: { startingCash: 600_000 }, extraDays: 6, group: "cash" },
  { name: "Erbtante", rules: { startingCash: 1_600_000 }, extraDays: -4, group: "cash" },
  { name: "Inflation", rules: { costMul: 1.2, incomeMul: 1.2 }, extraDays: 2, group: "econ" },
  { name: "Goldgräberstimmung", rules: { incomeMul: 1.5 }, extraDays: -5, group: "econ" },
  { name: "Flaute", rules: { incomeMul: 0.85, costMul: 0.85 }, extraDays: 3, group: "econ" },
  { name: "Nur Treppen", rules: { bannedKinds: ["elevator-shaft"] }, extraDays: 3, group: "ban" },
  { name: "Diät-Verordnung", rules: { bannedKinds: ["restaurant", "cafe"] }, extraDays: 1, group: "ban" },
  { name: "Forschungsstipendium", rules: { startingTechPoints: 14 }, extraDays: -2, group: "tech" },
];

const CHALLENGE_NOUNS = ["Turm", "Block", "Wagnis", "Projekt", "Hochhaus", "Experiment"];
const CHALLENGE_ICONS = ["🎲", "🧩", "🏗️", "🌆", "🧭", "⚡"];

/**
 * Deterministically build a challenge from a seed: two compatible twists
 * plus a star goal and one side objective. Same seed → same challenge, on
 * every machine — that is what makes the daily comparable between players.
 */
export function generateChallenge(seed: number, id = `challenge-${seed >>> 0}`): ScenarioDef {
  const rand = mulberry32(seed ^ 0x5ca1ab1e);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(rand() * items.length)]!;

  const first = pick(TWISTS);
  const second = pick(TWISTS.filter((t) => t.group !== first.group));
  const rules: ScenarioRules = { ...first.rules, ...second.rules };

  const sides: ScenarioObjective[] = [
    // Relative to the starting balance — an absolute target below it would
    // be met on day one.
    { kind: "cash", target: (rules.startingCash ?? 1_000_000) + 300_000 + Math.floor(rand() * 5) * 100_000 },
    { kind: "rooms", roomKind: "condo", target: 6 + Math.floor(rand() * 3) },
    { kind: "rooms", roomKind: "office", target: 8 + Math.floor(rand() * 3) },
    { kind: "people", target: 80 + Math.floor(rand() * 4) * 10 },
    { kind: "vibe", vibe: "corporate" },
  ];
  // A height cap and a "reach floor N" goal would contradict each other.
  if (rules.maxFloor === undefined) {
    sides.push({ kind: "floors", target: 6 + Math.floor(rand() * 4) });
  }
  const side = pick(sides);

  const days = Math.max(16, 26 + first.extraDays + second.extraDays);
  rules.timeLimitDays = days;

  return {
    id,
    title: `${first.name} · ${pick(CHALLENGE_NOUNS)}`,
    icon: pick(CHALLENGE_ICONS),
    tagline: `${first.name} + ${second.name}`,
    intro: [
      `Heute auf dem Reissbrett: «${first.name}» trifft «${second.name}».`,
      `Du hast ${days} Tage. Die Regeln sind für alle gleich — der Rest ist Handschrift.`,
    ],
    epilogue: "Geschafft. Morgen wartet ein neues Grundstück.",
    difficulty: 2,
    rules,
    objectives: [{ kind: "stars", target: 2 }, side],
    medals: {
      goldDays: Math.round(days * 0.55),
      silverDays: Math.round(days * 0.78),
    },
  };
}

/** `YYYY-MM-DD` for the given date in local time — the daily's identity. */
export function dailyKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** The daily challenge for a `YYYY-MM-DD` key. Everyone gets the same one. */
export function dailyChallenge(key: string = dailyKey()): ScenarioDef {
  const seed = Number(key.replaceAll("-", "")) || 1;
  const def = generateChallenge(seed, `daily-${key}`);
  return { ...def, title: `Tages-Challenge · ${def.title}`, icon: "📅" };
}

/** Seed every player starts the daily with, so events line up too. */
export function dailySeed(key: string = dailyKey()): number {
  return Number(key.replaceAll("-", "")) || 1;
}

/**
 * Find the definition behind a scenario id as stored in a save — a catalog
 * scenario, a daily (`daily-YYYY-MM-DD`) or a generated challenge
 * (`challenge-<seed>`). Used to restart a run from inside the game.
 */
export function resolveScenarioDef(id: string): ScenarioDef | undefined {
  const daily = /^daily-(\d{4}-\d{2}-\d{2})$/.exec(id);
  if (daily) return dailyChallenge(daily[1]);
  const generated = /^challenge-(\d+)$/.exec(id);
  if (generated) return generateChallenge(Number(generated[1]));
  return getScenario(id);
}

// ── Starting a run ──────────────────────────────────────────────────────

/** Build the day-one save for a scenario. */
export function createScenarioState(def: ScenarioDef, seed: number = Date.now()): GameState {
  const state = createInitialState(seed);
  const rules = def.rules;
  if (rules.startingCash !== undefined) state.cash = rules.startingCash;
  state.techPoints = rules.startingTechPoints ?? STARTING_TECH_POINTS;
  state.unlockedNodes = [...(def.startingNodes ?? [])];
  let n = 1;
  const seededRoomIds: string[] = [];
  for (const r of def.startingRooms ?? []) {
    const id = `${r.kind}-${n++}`;
    seededRoomIds.push(id);
    state.rooms.push({ id, kind: r.kind, floor: r.floor, x: r.x });
  }
  // A tower built from scratch has "seen" the whole quest catalog, so every
  // quest pays out when first met. An inherited tower keeps the list empty:
  // quests its starting rooms already satisfy are grandfathered without a
  // reward (you did not build that office).
  if (seededRoomIds.length === 0) state.seenQuests = QUESTS.map((q) => q.id);
  state.scenario = {
    id: def.id,
    title: def.title,
    icon: def.icon,
    rules: { ...rules },
    objectives: def.objectives.map((o) => ({ ...o })),
    medals: { ...def.medals },
    startTick: state.tick,
    status: "running",
    endTick: null,
    epilogue: def.epilogue,
    ...(seededRoomIds.length > 0 ? { seededRoomIds } : {}),
  };
  return state;
}

// ── Rules enforcement ───────────────────────────────────────────────────

/** Inclusive-exclusive cell range `[min, max)` a width-limited plot allows. */
export function plotBounds(maxWidth: number): { min: number; max: number } {
  const min = -Math.floor(maxWidth / 2);
  return { min, max: min + maxWidth };
}

/**
 * Why the scenario forbids placing `kind` at (floor, x) — or null when it is
 * fine. The message is short German UI copy, ready for a tooltip.
 */
export function scenarioPlacementError(
  rules: ScenarioRules | undefined,
  kind: RoomKind,
  floor: number,
  x: number,
): string | null {
  if (!rules) return null;
  if (rules.bannedKinds?.includes(kind)) return "In diesem Szenario verboten";
  const spec = ROOM_SPECS[kind];
  if (rules.noUnderground && floor < 0) return "Kein Untergrund in diesem Szenario";
  if (rules.maxFloor !== undefined && floor + spec.height - 1 > rules.maxFloor) {
    return `Höhenlimit: Etage ${rules.maxFloor + 1}`;
  }
  if (rules.maxWidth !== undefined) {
    const { min, max } = plotBounds(rules.maxWidth);
    if (x < min || x + spec.width > max) return `Grundstück nur ${rules.maxWidth} Zellen breit`;
  }
  return null;
}

/**
 * Apply a scenario's income multiplier to a net per-minute income. Only a
 * surplus is scaled — a boom should not also double the maintenance bill of
 * a tower that is running at a loss.
 */
export function applyScenarioIncome(net: number, rules: ScenarioRules | undefined): number {
  const mul = rules?.incomeMul ?? 1;
  return net > 0 ? net * mul : net;
}

/** Is the kind banned outright (for greying it out in the build menu)? */
export function isKindBanned(rules: ScenarioRules | undefined, kind: RoomKind): boolean {
  return rules?.bannedKinds?.includes(kind) ?? false;
}

/** Short chips describing the active rules, for cards and the in-game HUD. */
export function describeRules(rules: ScenarioRules): { icon: string; label: string }[] {
  const out: { icon: string; label: string }[] = [];
  const money = (n: number) => (n >= 1_000_000 ? `$${n / 1_000_000}M` : `$${Math.round(n / 1000)}k`);
  if (rules.startingCash !== undefined) out.push({ icon: "💰", label: `Start ${money(rules.startingCash)}` });
  if (rules.maxWidth !== undefined) out.push({ icon: "↔", label: `${rules.maxWidth} Zellen breit` });
  if (rules.maxFloor !== undefined) out.push({ icon: "↕", label: `max. ${rules.maxFloor + 1} Etagen` });
  if (rules.noUnderground) out.push({ icon: "🪨", label: "kein Untergrund" });
  if (rules.incomeMul !== undefined && rules.incomeMul !== 1) {
    out.push({ icon: "📈", label: `Einnahmen ×${rules.incomeMul}` });
  }
  if (rules.costMul !== undefined && rules.costMul !== 1) {
    out.push({ icon: "🧱", label: `Baukosten ×${rules.costMul}` });
  }
  if (rules.startingTechPoints !== undefined) {
    out.push({ icon: "⚛", label: `${rules.startingTechPoints} Tech-Punkte` });
  }
  if (rules.bannedKinds?.length) {
    out.push({ icon: "🚫", label: `verboten: ${rules.bannedKinds.map(kindLabel).join(", ")}` });
  }
  if (rules.timeLimitDays !== undefined) out.push({ icon: "⏳", label: `${rules.timeLimitDays} Tage` });
  return out;
}

const KIND_LABELS: Partial<Record<RoomKind, string>> = {
  office: "Büro",
  condo: "Condo",
  coworking: "Coworking",
  restaurant: "Restaurant",
  cafe: "Café",
  "elevator-shaft": "Aufzug",
  "data-center": "Datacenter",
  parking: "Tiefgarage",
  "rooftop-garden": "Rooftop-Garten",
  shop: "Shop",
  hotel: "Hotel",
};

function kindLabel(kind: RoomKind): string {
  return KIND_LABELS[kind] ?? kind;
}

// ── Objectives ──────────────────────────────────────────────────────────

export interface ObjectiveProgress {
  label: string;
  /** Formatted `current / target` readout. */
  readout: string;
  /** 0..1 for the progress bar. */
  ratio: number;
  done: boolean;
}

function meanResidentHappiness(state: GameState): number {
  let sum = 0;
  let n = 0;
  for (const p of state.persons ?? []) {
    if (p.role !== "resident" || p.happiness === undefined) continue;
    sum += p.happiness;
    n++;
  }
  return n === 0 ? 0 : Math.round(sum / n);
}

function topFloor(rooms: readonly PlacedRoom[]): number {
  let top = 0;
  for (const r of rooms) {
    const t = r.floor + ROOM_SPECS[r.kind].height - 1;
    if (t > top) top = t;
  }
  return top;
}

const fmtCash = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

export function objectiveProgress(obj: ScenarioObjective, state: GameState): ObjectiveProgress {
  const numeric = (
    label: string,
    current: number,
    target: number,
    fmt: (n: number) => string = String,
  ): ObjectiveProgress => ({
    label,
    readout: `${fmt(current)} / ${fmt(target)}`,
    ratio: Math.max(0, Math.min(1, target === 0 ? 1 : current / target)),
    done: current >= target,
  });
  switch (obj.kind) {
    case "stars":
      return numeric(`${obj.target} Sterne erreichen`, state.stars, obj.target, (n) => `${n}★`);
    case "cash":
      return numeric(`${fmtCash(obj.target)} in der Kasse`, Math.max(0, state.cash), obj.target, fmtCash);
    case "people":
      return numeric(
        `${obj.target} Menschen im Tower`,
        totalOccupancyFromState(state).people,
        obj.target,
      );
    case "rooms": {
      const count = state.rooms.filter((r) => r.kind === obj.roomKind).length;
      return numeric(`${obj.target}× ${kindLabel(obj.roomKind)} bauen`, count, obj.target);
    }
    case "floors":
      // Floor index 0 is "Etage 1" everywhere in the UI.
      return numeric(`Etage ${obj.target} erreichen`, topFloor(state.rooms) + 1, obj.target);
    case "happiness":
      return numeric(`Ø Zufriedenheit ${obj.target}`, meanResidentHappiness(state), obj.target);
    case "vibe": {
      const reading = computeVibe(state.rooms);
      const done = reading.vibe === obj.vibe;
      const total = Object.values(reading.scores).reduce((a, b) => a + b, 0);
      const top = Math.max(...Object.values(reading.scores));
      return {
        label: `Charakter: ${VIBE_META[obj.vibe].label}`,
        readout: VIBE_META[reading.vibe].label,
        ratio: done ? 1 : top === 0 || total === 0 ? 0 : Math.min(0.95, reading.scores[obj.vibe] / top),
        done,
      };
    }
    case "wedding": {
      const done = (state.completedAt ?? null) !== null;
      return { label: "Eine Hochzeit feiern", readout: done ? "gefeiert" : "offen", ratio: done ? 1 : 0, done };
    }
  }
}

/** Sim-days since the run began (fractional). */
export function scenarioDaysElapsed(scenario: ScenarioState, tick: number): number {
  const end = scenario.status === "running" ? tick : (scenario.endTick ?? tick);
  return Math.max(0, (end - scenario.startTick) / DAY);
}

/** Sim-days until the deadline, or null when the scenario has none. */
export function scenarioDaysLeft(scenario: ScenarioState, tick: number): number | null {
  if (scenario.rules.timeLimitDays === undefined) return null;
  return scenario.rules.timeLimitDays - scenarioDaysElapsed(scenario, tick);
}

/**
 * Decide a running scenario. Returns the status it should now have — the
 * caller persists it (and `endTick`). A decided run never changes again.
 * A win on the very tick the deadline expires still counts.
 */
export function evaluateScenario(state: GameState): ScenarioStatus | null {
  const sc = state.scenario;
  if (!sc) return null;
  if (sc.status !== "running") return sc.status;
  // A founder tower has rules but no goals — it is never "won".
  if (sc.objectives.length === 0) return "running";
  if (sc.objectives.every((o) => objectiveProgress(o, state).done)) return "won";
  const left = scenarioDaysLeft(sc, state.tick);
  if (left !== null && left <= 0) return "lost";
  return "running";
}

/** Medal for a finished run — null while running or when lost. */
export function scenarioMedal(scenario: ScenarioState): ScenarioMedal | null {
  if (scenario.status !== "won") return null;
  const days = scenarioDaysElapsed(scenario, scenario.endTick ?? scenario.startTick);
  if (days <= scenario.medals.goldDays) return "gold";
  if (days <= scenario.medals.silverDays) return "silver";
  return "bronze";
}

export const MEDAL_META: Record<ScenarioMedal, { label: string; icon: string; rank: number }> = {
  gold: { label: "Gold", icon: "🥇", rank: 3 },
  silver: { label: "Silber", icon: "🥈", rank: 2 },
  bronze: { label: "Bronze", icon: "🥉", rank: 1 },
};

// ── Tower score ─────────────────────────────────────────────────────────

export interface TowerScore {
  total: number;
  parts: { label: string; points: number }[];
  /** Letter grade S / A / B / C / D derived from the total. */
  grade: "S" | "A" | "B" | "C" | "D";
}

/**
 * One comparable number for any tower, in any mode. Rewards breadth (stars,
 * people, quests, research) over hoarding — cash is log-ish capped so a
 * late-game bank balance cannot drown out everything else.
 */
export function computeTowerScore(state: GameState): TowerScore {
  const people = totalOccupancyFromState(state).people;
  const happiness = meanResidentHappiness(state);
  const kinds = new Set(state.rooms.map((r) => r.kind)).size;
  const parts = [
    { label: "Sterne", points: state.stars * 1000 },
    { label: "Menschen", points: Math.min(4000, people * 4) },
    { label: "Zufriedenheit", points: happiness * 15 },
    { label: "Vielfalt", points: kinds * 60 },
    { label: "Quests", points: (state.completedQuests?.length ?? 0) * 80 },
    { label: "Forschung", points: (state.unlockedNodes?.length ?? 0) * 50 },
    { label: "Kasse", points: Math.min(1500, Math.floor(Math.sqrt(Math.max(0, state.cash)) / 2)) },
    { label: "Hochzeit", points: (state.completedAt ?? null) !== null ? 2000 : 0 },
  ];
  const total = parts.reduce((sum, p) => sum + p.points, 0);
  const grade = total >= 14_000 ? "S" : total >= 10_000 ? "A" : total >= 6_500 ? "B" : total >= 3_500 ? "C" : "D";
  return { total, parts, grade };
}
