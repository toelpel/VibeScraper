<script setup lang="ts">
import {
  CHAIN_META,
  DEMOLITION_REFUND_RATIO,
  ELEVATOR_CAB_CAPACITY,
  ROOM_ECONOMY,
  ROOM_SPECS,
  applyScenarioIncome,
  cabsForChain,
  computeRoomFill,
  occupancyRentFactor,
  canScheduleWedding,
  chainStatsForShaftCell,
  computeSynergies,
  computeTechModifiers,
  computeVibe,
  effectiveCabCapacity,
  effectiveCabSpeedMul,
  eventsAffectingRoom,
  getRoomStats,
  getSeason,
  isActive,
  isWeekend,
  maintMulFor,
  personsForRoom,
  rentMulFor,
  roomVacancy,
  seasonRentMultiplier,
  VIBE_META,
  WEDDING_DURATION_MIN,
  WEDDING_PAYOUT,
  weekdayLabel,
  weekendMultiplier,
  type RoomKind,
  type SynergyChain,
  floorLabel,
} from "@vibescraper/shared";
import { computed, ref } from "vue";
import { useBuildStore } from "../stores/build.js";
import { useGameStore } from "../stores/game.js";
import { useOccupancyStore } from "../stores/occupancy.js";
import { useUiStore } from "../stores/ui.js";

const ui = useUiStore();
const game = useGameStore();
const build = useBuildStore();
const occupancy = useOccupancyStore();
const showMath = ref(false);

const room = computed(() => {
  const id = ui.selectedRoomId;
  return id ? game.state.rooms.find((r) => r.id === id) ?? null : null;
});

const LABEL: Record<RoomKind, string> = {
  lobby: "Lobby",
  office: "Büro",
  condo: "Condo",
  hotel: "Hotel",
  restaurant: "Restaurant",
  shop: "Shop",
  housekeeping: "Housekeeping",
  security: "Security",
  cinema: "Kino",
  "party-hall": "Ballroom",
  metro: "Metro",
  cathedral: "Cathedral",
  stairs: "Treppe",
  "elevator-shaft": "Aufzug",
  "rooftop-garden": "Rooftop-Garten",
  coworking: "Coworking",
  "data-center": "Datacenter",
  "ev-charger": "EV-Charger",
  warehouse: "Lager",
  gym: "Fitness",
  cafe: "Café",
  library: "Bibliothek",
  clinic: "Klinik",
  "rooftop-bar": "Rooftop-Bar",
  "yoga-studio": "Yoga-Studio",
  "podcast-studio": "Podcast-Studio",
  "art-gallery": "Art-Galerie",
  // Untergrund
  parking: "Tiefgarage",
  storage: "Kellerlager",
  "boiler-room": "Heizungsraum",
  workshop: "Werkstatt",
  laundry: "Wäscherei",
  speakeasy: "Speakeasy",
  "wine-cellar": "Weinkeller",
};

const techMods = computed(() => computeTechModifiers(game.state.unlockedNodes ?? []));

const details = computed(() => {
  const r = room.value;
  if (!r) return null;
  const spec = ROOM_SPECS[r.kind];
  const econ = ROOM_ECONOMY[r.kind];
  const stats = getRoomStats(r.kind);
  const hour = Math.floor((game.state.tick % (24 * 60)) / 60);
  const active = isActive(r.kind, hour);
  const wkndMul = weekendMultiplier(r.kind, game.state.tick);
  const seasonMul = seasonRentMultiplier(r.kind, getSeason(game.state.tick));
  const techRentMul = rentMulFor(techMods.value, r.kind);
  const techMaintMul = maintMulFor(techMods.value, r.kind);
  const synMul = synergyMap.value.get(r.id)?.rentMul ?? 1;
  const eventInfo = eventsAffectingRoom(game.state.events ?? [], game.state.tick, r.kind);
  const eventMul = eventInfo?.combinedMul ?? 1;
  // Mirrors `computeIncomeForTick` so the displayed net matches the actual
  // bookkeeping. Events scale rent only — maintenance is fixed.
  const baseRent = econ.rent * (active ? 1 : 0.1) * wkndMul * seasonMul;
  // Occupancy: an empty condo / unstaffed workplace earns a fraction.
  const fillMul = occupancyRentFactor(computeRoomFill(game.state).get(r.id));
  const grossRent = baseRent * synMul * techRentMul * eventMul * fillMul;
  const maintenance = econ.maintenance * techMaintMul;
  // Scenario / founder income rules scale a surplus, exactly like the ledger.
  const net = applyScenarioIncome(grossRent - maintenance, game.state.scenario?.rules);
  const cap = stats.capacity;
  const weekend = isWeekend(game.state.tick);
  return {
    spec, econ, stats, active, net, cap, weekend,
    wkndMul, seasonMul, synMul, techRentMul, techMaintMul, eventMul,
    baseRent, grossRent, maintenance, eventInfo,
  };
});

const roomHappiness = computed(() => {
  const list = peopleHere.value;
  if (list.length === 0) return null;
  let sum = 0;
  let n = 0;
  for (const p of list) {
    if (typeof p.happiness === "number") {
      sum += p.happiness;
      n++;
    }
  }
  if (n === 0) return null;
  const mean = Math.round(sum / n);
  let color = "#9de6a8";
  let label = "begeistert";
  if (mean < 80) { color = "#bfe6a8"; label = "zufrieden"; }
  if (mean < 60) { color = "#f5c451"; label = "okay"; }
  if (mean < 40) { color = "#ff9d6a"; label = "unzufrieden"; }
  if (mean < 20) { color = "#e8615a"; label = "verärgert"; }
  return { mean, color, label };
});

const vibeShare = computed(() => {
  const r = room.value;
  if (!r) return null;
  const justThis = computeVibe([r]);
  if (justThis.vibe === "neutral") return null;
  return {
    vibe: justThis.vibe,
    label: VIBE_META[justThis.vibe].label,
    color: VIBE_META[justThis.vibe].color,
  };
});

const activeWindow = computed(() => {
  const r = room.value;
  if (!r) return "";
  const [s, e] = ROOM_ECONOMY[r.kind].activeHours;
  if (s === 0 && e === 24) return "24/7";
  if (e > 24) return `${s}–${(e - 24).toString().padStart(2, "0")}h (morgens)`;
  return `${s}–${e}h`;
});

const peopleHere = computed(() => {
  const r = room.value;
  if (!r) return [];
  return personsForRoom(game.state.persons ?? [], r.id);
});

/**
 * Live "Belegung" — count of named persons currently *inside* this room
 * cell, sourced from the Pixi person-sim runtime via the occupancy store.
 * Replaces the legacy `roomOccupancy()` diurnal-sine readout, which was
 * disconnected from the real person sim and reported "1/22" while the
 * player could see ten lunch guests in the room.
 */
const livePeople = computed(() => {
  const r = room.value;
  if (!r) return 0;
  return occupancy.populationByRoom.get(r.id) ?? 0;
});

/**
 * For elevator-shaft cells the static `ROOM_CAPACITY` (=6) is the routing
 * comfort-load, not a physical capacity — confusing as a denominator
 * because the cab actually fits up to 8 riders. Override the displayed
 * cap to the real cab limit so "X/8" reads as the player expects, and
 * relabel "Belegung" → "Im Aufzug" so the readout names what it is
 * (cab riders + waiters at this floor).
 */
const occupancyDisplay = computed(() => {
  const r = room.value;
  if (!r) return { label: "Belegung", count: 0, cap: 0 };
  const count = livePeople.value;
  if (r.kind === "elevator-shaft") {
    // Tech-aware capacity — Hochleistungsaufzug + Express-Bündel each add
    // 2 seats. Without this the modal kept reading "X/8" while the actual
    // cab boarded 12 riders, confusing the player about whether tech is
    // even doing anything.
    return {
      label: "Im Aufzug",
      count,
      cap: effectiveCabCapacity(ELEVATOR_CAB_CAPACITY, techMods.value),
    };
  }
  return { label: "Belegung", count, cap: details.value?.cap ?? 0 };
});

/**
 * For elevator-shaft cells: derive the chain stats (which contiguous
 * shaft run this cell belongs to + how many cabs it spawns under the
 * current tech). Drives the "Schacht: X Etagen · 2 Kabinen · +20%
 * Geschwindigkeit · +10% Plätze" line in the modal so the player can
 * see what their research has actually unlocked here.
 *
 * `nextCabUnlock` is the smallest `cab-extra` threshold the player has
 * researched but the chain doesn't yet meet — used for a hint line
 * "verlängere auf N Etagen für die nächste Kabine".
 */
const elevatorShaftStats = computed(() => {
  const r = room.value;
  if (!r || r.kind !== "elevator-shaft") return null;
  const stats = chainStatsForShaftCell(game.state.rooms, r.x, r.floor);
  if (!stats) return null;
  const mods = techMods.value;
  const cabs = cabsForChain(stats.chainLength, mods);
  const speedMul = effectiveCabSpeedMul(mods);
  const capacity = effectiveCabCapacity(ELEVATOR_CAB_CAPACITY, mods);
  // What's the next cab-extra threshold above this chain's length?
  const sortedExtras = [...mods.cabExtras].sort((a, b) => a - b);
  const nextThreshold = sortedExtras.find((m) => m > stats.chainLength) ?? null;
  return {
    chainLow: stats.chainLow,
    chainHigh: stats.chainHigh,
    chainLength: stats.chainLength,
    cabs,
    speedMul,
    capacity,
    capacityBonus: mods.cabCapacityBonus,
    nextThreshold,
  };
});

/**
 * Vacancy chip data for the room — null when the room is fully filled or
 * isn't a residence/workplace at all. Drives the small banner above the
 * people list ("Wohnung steht leer" / "Sucht Mitarbeiter:in").
 */
const vacancyChip = computed(() => {
  const r = room.value;
  if (!r) return null;
  const v = roomVacancy(r, game.state);
  if (v.kind === "none") return null;
  if (v.kind === "residence") {
    if (v.cooldownTicksLeft > 0) {
      const days = Math.max(1, Math.ceil(v.cooldownTicksLeft / 1440));
      return {
        kind: "cooldown" as const,
        icon: "💤",
        title: "Wohnung steht leer",
        detail: `${days} ${days === 1 ? "Tag" : "Tage"} bis ein:e neue:r Bewohner:in einzieht`,
        ratio: `${v.current}/${v.target}`,
      };
    }
    if (v.open > 0) {
      return {
        kind: "vacant-residence" as const,
        icon: "🪑",
        title: "Freie Wohnplätze",
        detail: `${v.open} ${v.open === 1 ? "Platz wartet" : "Plätze warten"} auf Einzug`,
        ratio: `${v.current}/${v.target}`,
      };
    }
    return null;
  }
  if (v.kind === "workplace" && v.open > 0) {
    return {
      kind: "vacant-workplace" as const,
      icon: "🪧",
      title: v.current === 0 ? "Stelle frei" : "Sucht Mitarbeiter:in",
      detail: v.current === 0
        ? `${v.target} ${v.target === 1 ? "Stelle" : "Stellen"} unbesetzt`
        : `${v.open} von ${v.target} ${v.target === 1 ? "Stelle" : "Stellen"} offen`,
      ratio: `${v.current}/${v.target}`,
    };
  }
  return null;
});

const synergyMap = computed(() => computeSynergies(game.state.rooms));
const roomSynergy = computed(() => {
  const r = room.value;
  if (!r) return null;
  return synergyMap.value.get(r.id) ?? null;
});

const CHAIN_ORDER: SynergyChain[] = [
  "logistics",
  "tech",
  "hospitality",
  "entertainment",
  "transport",
  "wellness",
  "service",
  "noise",
];

const synergyByChain = computed(() => {
  const s = roomSynergy.value;
  if (!s) return [];
  const groups = new Map<SynergyChain, typeof s.sources>();
  for (const src of s.sources) {
    const arr = groups.get(src.chain) ?? [];
    arr.push(src);
    groups.set(src.chain, arr);
  }
  return CHAIN_ORDER
    .filter((c) => groups.has(c))
    .map((c) => ({
      chain: c,
      meta: CHAIN_META[c],
      items: groups.get(c)!,
    }));
});

const ROOM_LABEL_SHORT: Partial<Record<RoomKind, string>> = {
  warehouse: "Lager", shop: "Shop", restaurant: "Restaurant",
  office: "Büro", coworking: "Coworking", "data-center": "Datacenter",
  hotel: "Hotel", cinema: "Kino", "party-hall": "Ballroom",
  cafe: "Café", library: "Bibliothek", clinic: "Klinik",
  gym: "Fitness", "rooftop-garden": "Garten", cathedral: "Cathedral",
  condo: "Condo", lobby: "Lobby",
};
function shortKind(k: RoomKind): string {
  return ROOM_LABEL_SHORT[k] ?? k;
}
function jumpToSource(roomId: string) {
  ui.selectRoom(roomId);
}

function close() {
  ui.selectRoom(null);
}

function demolish() {
  const r = room.value;
  if (!r || r.id === "lobby-0") return;
  const ok = build.demolishAt(r.floor, r.x);
  if (ok) ui.selectRoom(null);
}

function move() {
  const r = room.value;
  if (!r || r.id === "lobby-0") return;
  build.startMove(r.id);
  // Close the panel so the player sees the ghost preview under their cursor.
  ui.selectRoom(null);
}

const weddingForRoom = computed(() => {
  const r = room.value;
  if (!r || r.kind !== "cathedral") return null;
  const w = game.state.wedding;
  if (!w || w.cathedralId !== r.id) return null;
  return w;
});

const weddingEligibility = computed(() => {
  if (!room.value || room.value.kind !== "cathedral") return { ok: false };
  return canScheduleWedding(game.state);
});

const weddingCountdown = computed(() => {
  const w = weddingForRoom.value;
  if (!w) return null;
  const remaining = w.phase === "scheduled" ? w.startTick - game.state.tick : w.endTick - game.state.tick;
  const mins = Math.max(0, remaining);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}min` : `${m}min`;
});

function bookWedding() {
  game.tryScheduleWedding();
}

function callOffWedding() {
  game.cancelWedding();
}
</script>

<template>
  <aside v-if="room && details" class="room-detail" @click.stop>
    <header class="room-detail__head">
      <div>
        <div class="room-detail__kind">
          {{ LABEL[room.kind] }}
          <span v-if="room.floor < 0" class="room-detail__ug-badge" title="Untergrund-Etage">⛏ UNTERGRUND</span>
        </div>
        <div class="room-detail__addr">{{ floorLabel(room.floor) }}</div>
      </div>
      <button class="panel__close" @click="close">×</button>
    </header>

    <!-- Hero stat: the only number that matters day-to-day -->
    <section class="room-detail__hero">
      <small>Netto pro Tick</small>
      <div
        class="room-detail__hero-value"
        :class="details.net >= 0 ? 'room-detail__hero-value--good' : 'room-detail__hero-value--bad'"
      >
        {{ details.net >= 0 ? "+" : "−" }}${{ Math.abs(Math.round(details.net)) }}
      </div>
      <small class="room-detail__hero-sub">
        {{ details.active ? "läuft jetzt" : `schläft bis ${details.econ.activeHours[0]}h` }}
        <template v-if="details.weekend && details.wkndMul !== 1">
          ·
          <span :class="details.wkndMul >= 1 ? 'room-detail__weekend-good' : 'room-detail__weekend-bad'">
            Wochenende {{ details.wkndMul >= 1 ? "+" : "" }}{{ Math.round((details.wkndMul - 1) * 100) }}%
          </span>
        </template>
      </small>
    </section>

    <!-- Active world events affecting THIS room. The hero number above already
         reflects them — this list shows which event contributed how much, so
         "Viral Moment +60%" is visible alongside the multiplier in the wallet. -->
    <section v-if="details.eventInfo" class="room-detail__events">
      <div class="room-detail__events-head">
        <small>Aktive Events</small>
        <strong
          :class="details.eventInfo.combinedMul >= 1 ? 'room-detail__syn-good' : 'room-detail__syn-bad'"
        >
          {{ details.eventInfo.combinedMul >= 1 ? "+" : "" }}{{ Math.round((details.eventInfo.combinedMul - 1) * 100) }}%
        </strong>
      </div>
      <ul>
        <li
          v-for="row in details.eventInfo.rows"
          :key="row.event.id"
          class="room-detail__event-row"
          :title="row.event.blurb"
        >
          <span class="room-detail__event-icon">{{ row.event.icon }}</span>
          <span class="room-detail__event-title">{{ row.event.title }}</span>
          <span :class="row.pct >= 0 ? 'room-detail__syn-good' : 'room-detail__syn-bad'">
            {{ row.pct >= 0 ? "+" : "" }}{{ row.pct }}%
          </span>
        </li>
      </ul>
    </section>

    <!-- Mean happiness of residents/staff in this room -->
    <section v-if="roomHappiness" class="room-detail__happy" :title="`Durchschnitt aus ${peopleHere.length} Person(en)`">
      <small>Glück</small>
      <div class="room-detail__happy-row">
        <strong :style="{ color: roomHappiness.color }">{{ roomHappiness.mean }}/100</strong>
        <span :style="{ color: roomHappiness.color }">{{ roomHappiness.label }}</span>
      </div>
      <div class="room-detail__bar">
        <span :style="{ width: `${roomHappiness.mean}%`, background: roomHappiness.color }"></span>
      </div>
    </section>

    <!-- Secondary stats -->
    <section class="room-detail__stats">
      <div :title="`${occupancyDisplay.count} Person(en) gerade im Raum (Live-Sim)`">
        <small>{{ occupancyDisplay.label }}</small>
        <strong>
          {{ occupancyDisplay.count }}<span style="opacity: 0.4">/{{ occupancyDisplay.cap }}</span>
        </strong>
      </div>
      <div v-if="vibeShare">
        <small>Vibe</small>
        <strong :style="{ color: vibeShare.color }">{{ vibeShare.label }}</strong>
      </div>
      <div>
        <small>Aktiv</small>
        <strong>{{ activeWindow }}</strong>
      </div>
    </section>

    <!-- Static per-kind stats — matches the build-menu modal. Only rendered
         when at least one slot category applies (skips Aufzug/Treppe/Lobby). -->
    <section
      v-if="details.stats.residents > 0 || details.stats.employees > 0 || details.stats.visitors > 0"
      class="room-detail__capacity"
    >
      <ul>
        <li v-if="details.stats.residents > 0" title="Bewohner:innen oder Hotelgäste pro Raum">
          <span class="room-detail__capacity-icon" aria-hidden="true">🏠</span>
          <span class="room-detail__capacity-label">
            {{ details.stats.residents === 1 ? "Wohnplatz" : "Wohnplätze" }}
          </span>
          <span class="room-detail__capacity-value">{{ details.stats.residents }}</span>
        </li>
        <li v-if="details.stats.employees > 0" title="Festanstellungen pro Raum">
          <span class="room-detail__capacity-icon" aria-hidden="true">💼</span>
          <span class="room-detail__capacity-label">
            {{ details.stats.employees === 1 ? "Arbeitsplatz" : "Arbeitsplätze" }}
          </span>
          <span class="room-detail__capacity-value">{{ details.stats.employees }}</span>
        </li>
        <li v-if="details.stats.visitors > 0" title="Spitzen-Besucherzahl bei voller Auslastung">
          <span class="room-detail__capacity-icon" aria-hidden="true">👥</span>
          <span class="room-detail__capacity-label">Besucher max.</span>
          <span class="room-detail__capacity-value">{{ details.stats.visitors }}</span>
        </li>
      </ul>
    </section>

    <!-- Aufzug-Info: chain extent, cab count, tech-derived stats. Replaces
         the generic capacity block for elevator-shaft cells so the player
         can see at a glance what their tech research has unlocked here. -->
    <section v-if="elevatorShaftStats" class="room-detail__capacity">
      <ul>
        <li :title="`Schacht reicht von ${floorLabel(elevatorShaftStats.chainLow)} bis ${floorLabel(elevatorShaftStats.chainHigh)}`">
          <span class="room-detail__capacity-icon" aria-hidden="true">📏</span>
          <span class="room-detail__capacity-label">Schacht-Höhe</span>
          <span class="room-detail__capacity-value">
            {{ elevatorShaftStats.chainLength }} Etagen
          </span>
        </li>
        <li :title="`${elevatorShaftStats.cabs} Kabine(n) bedienen diesen Schacht parallel`">
          <span class="room-detail__capacity-icon" aria-hidden="true">🛗</span>
          <span class="room-detail__capacity-label">Kabinen</span>
          <span class="room-detail__capacity-value">
            {{ elevatorShaftStats.cabs }}<span v-if="elevatorShaftStats.cabs > 1" style="opacity: 0.6"> parallel</span>
          </span>
        </li>
        <li :title="`Plätze pro Kabine (Basis ${ELEVATOR_CAB_CAPACITY} + Tech-Boni)`">
          <span class="room-detail__capacity-icon" aria-hidden="true">👥</span>
          <span class="room-detail__capacity-label">Plätze / Kabine</span>
          <span class="room-detail__capacity-value">
            {{ elevatorShaftStats.capacity }}<span v-if="elevatorShaftStats.capacityBonus > 0" style="color: #9de6a8"> (+{{ elevatorShaftStats.capacityBonus }})</span>
          </span>
        </li>
        <li v-if="elevatorShaftStats.speedMul > 1" title="Tech-Geschwindigkeitsbonus auf alle Kabinen">
          <span class="room-detail__capacity-icon" aria-hidden="true">⚡</span>
          <span class="room-detail__capacity-label">Geschwindigkeit</span>
          <span class="room-detail__capacity-value" style="color: #9de6a8">
            +{{ Math.round((elevatorShaftStats.speedMul - 1) * 100) }}%
          </span>
        </li>
        <li
          v-if="elevatorShaftStats.nextThreshold"
          :title="`Verlängere den Schacht auf ${elevatorShaftStats.nextThreshold} Etagen — die nächste Tech-Stufe wartet bereits auf eine zusätzliche Kabine`"
          style="opacity: 0.75"
        >
          <span class="room-detail__capacity-icon" aria-hidden="true">⬆️</span>
          <span class="room-detail__capacity-label">Nächste Kabine ab</span>
          <span class="room-detail__capacity-value">
            {{ elevatorShaftStats.nextThreshold }} Etagen
          </span>
        </li>
      </ul>
    </section>

    <!-- Adjacency synergies — grouped by chain -->
    <section v-if="roomSynergy" class="room-detail__synergies">
      <div class="room-detail__synergies-head">
        <small>Synergien</small>
        <strong
          :class="roomSynergy.rentMul >= 1 ? 'room-detail__syn-good' : 'room-detail__syn-bad'"
        >
          {{ roomSynergy.rentMul >= 1 ? "+" : "" }}{{ Math.round((roomSynergy.rentMul - 1) * 100) }}%
        </strong>
      </div>
      <div v-for="g in synergyByChain" :key="g.chain" class="room-detail__syn-chain">
        <div class="room-detail__syn-chain-label">
          <span class="room-detail__syn-dot" :style="{ background: g.meta.color }"></span>
          {{ g.meta.label }}
        </div>
        <ul>
          <li
            v-for="(s, idx) in g.items"
            :key="idx"
            class="room-detail__syn-row"
            :title="`Springe zu ${shortKind(s.sourceKind)}`"
            @click="jumpToSource(s.sourceRoomId)"
          >
            <span :class="s.bonus >= 0 ? 'room-detail__syn-good' : 'room-detail__syn-bad'">
              {{ s.bonus >= 0 ? "+" : "" }}{{ Math.round(s.bonus * 100) }}%
            </span>
            <span class="room-detail__syn-label">{{ s.label }}</span>
            <span v-if="s.happinessBonus !== 0" class="room-detail__syn-happy" :title="`${s.happinessBonus >= 0 ? '+' : ''}${s.happinessBonus} Glück`">
              {{ s.happinessBonus >= 0 ? "♥" : "✕" }}{{ s.happinessBonus >= 0 ? "+" : "" }}{{ s.happinessBonus }}
            </span>
          </li>
        </ul>
      </div>
    </section>

    <!-- Vacancy banner — surfaces empty apartments (cooldown after move-out)
         and unstaffed workplaces, both of which cost the player rent. -->
    <section
      v-if="vacancyChip"
      class="room-detail__vacancy"
      :class="`room-detail__vacancy--${vacancyChip.kind}`"
    >
      <span class="room-detail__vacancy-icon">{{ vacancyChip.icon }}</span>
      <div class="room-detail__vacancy-body">
        <strong>{{ vacancyChip.title }}</strong>
        <small>{{ vacancyChip.detail }}</small>
      </div>
      <span class="room-detail__vacancy-ratio">{{ vacancyChip.ratio }}</span>
    </section>

    <!-- People associated with this room — clickable to open person details -->
    <section v-if="peopleHere.length > 0" class="room-detail__people">
      <small class="room-detail__people-label">
        {{ peopleHere.length }} {{ peopleHere.length === 1 ? "Person" : "Menschen" }}
      </small>
      <ul>
        <li
          v-for="p in peopleHere.slice(0, 6)"
          :key="p.id"
          class="room-detail__person"
          :title="`${p.name} öffnen`"
          @click="ui.selectPerson(p.id)"
        >
          <span
            class="room-detail__avatar"
            :style="{ background: `#${p.color.toString(16).padStart(6, '0')}` }"
          ></span>
          <span class="room-detail__person-name">{{ p.name }}</span>
          <span class="room-detail__person-arch">{{ p.archetype }}</span>
          <span v-if="p.hasPet" title="Hat ein Haustier">🐾</span>
          <span
            v-if="p.role === 'employee' && p.workRoomId === room?.id"
            class="room-detail__person-tag"
            title="Arbeitsplatz"
          >💼</span>
          <span
            v-else-if="p.homeRoomId === room?.id"
            class="room-detail__person-tag"
            title="Wohnt hier"
          >🏠</span>
        </li>
      </ul>
      <small v-if="peopleHere.length > 6" class="room-detail__people-more">
        + {{ peopleHere.length - 6 }} weitere
      </small>
    </section>

    <!-- Wedding controls — only on the cathedral. -->
    <section v-if="room.kind === 'cathedral'" class="room-detail__wedding">
      <div class="room-detail__wedding-head">
        <span class="room-detail__wedding-icon">💒</span>
        <strong>Hochzeitssaal</strong>
      </div>
      <template v-if="weddingForRoom">
        <p v-if="weddingForRoom.phase === 'scheduled'" class="room-detail__wedding-status">
          Hochzeit angesetzt — Glocken läuten in <strong>{{ weddingCountdown }}</strong>.
        </p>
        <p v-else-if="weddingForRoom.phase === 'active'" class="room-detail__wedding-status room-detail__wedding-status--active">
          Zeremonie läuft. Noch <strong>{{ weddingCountdown }}</strong>.
        </p>
        <button
          v-if="weddingForRoom.phase === 'scheduled'"
          class="room-detail__wedding-cancel"
          @click="callOffWedding"
        >Hochzeit absagen</button>
      </template>
      <template v-else>
        <p class="room-detail__wedding-status">
          Setze eine Hochzeit an — {{ Math.round(WEDDING_DURATION_MIN / 60) }}h Zeremonie,
          ${{ WEDDING_PAYOUT.toLocaleString("en-US") }} Bonus.
        </p>
        <button
          class="room-detail__wedding-book"
          :disabled="!weddingEligibility.ok"
          :title="weddingEligibility.reason ?? ''"
          @click="bookWedding"
        >
          Hochzeit ansetzen
        </button>
        <small v-if="!weddingEligibility.ok && weddingEligibility.reason" class="room-detail__wedding-reason">
          {{ weddingEligibility.reason }}
        </small>
      </template>
    </section>

    <!-- Expandable math -->
    <button class="room-detail__expand" @click="showMath = !showMath">
      {{ showMath ? "Rechnung ausblenden" : "Rechnung zeigen" }}
    </button>
    <section v-if="showMath" class="room-detail__math">
      <div><small>Miete aktiv</small> <strong>+${{ details.econ.rent }}</strong></div>
      <div v-if="!details.active">
        <small>Miete schlafend (×0.1)</small>
        <strong>+${{ Math.round(details.econ.rent * 0.1) }}</strong>
      </div>
      <div v-if="details.wkndMul !== 1">
        <small>Wochenende</small>
        <strong :class="details.wkndMul >= 1 ? 'room-detail__weekend-good' : 'room-detail__weekend-bad'">
          ×{{ details.wkndMul.toFixed(2) }}
        </strong>
      </div>
      <div v-if="details.seasonMul !== 1">
        <small>Saison</small>
        <strong :class="details.seasonMul >= 1 ? 'room-detail__weekend-good' : 'room-detail__weekend-bad'">
          ×{{ details.seasonMul.toFixed(2) }}
        </strong>
      </div>
      <div v-if="details.synMul !== 1">
        <small>Synergien</small>
        <strong :class="details.synMul >= 1 ? 'room-detail__weekend-good' : 'room-detail__weekend-bad'">
          ×{{ details.synMul.toFixed(2) }}
        </strong>
      </div>
      <div v-if="details.techRentMul !== 1">
        <small>Tech-Boni</small>
        <strong :class="details.techRentMul >= 1 ? 'room-detail__weekend-good' : 'room-detail__weekend-bad'">
          ×{{ details.techRentMul.toFixed(2) }}
        </strong>
      </div>
      <div v-if="details.eventMul !== 1">
        <small>Events</small>
        <strong :class="details.eventMul >= 1 ? 'room-detail__weekend-good' : 'room-detail__weekend-bad'">
          ×{{ details.eventMul.toFixed(2) }}
        </strong>
      </div>
      <div class="room-detail__math-divider"></div>
      <div>
        <small>Brutto-Miete</small>
        <strong>+${{ Math.round(details.grossRent) }}</strong>
      </div>
      <div>
        <small>Wartung{{ details.techMaintMul !== 1 ? ` (×${details.techMaintMul.toFixed(2)})` : "" }}</small>
        <strong>−${{ Math.round(details.maintenance) }}</strong>
      </div>
    </section>

    <footer v-if="room.id !== 'lobby-0'" class="room-detail__actions">
      <button class="room-detail__move" @click="move" title="Raum an einer neuen Stelle absetzen — kostenlos, ausser er wandert tiefer in den Untergrund (Aushub-Differenz)">
        Verschieben
      </button>
      <button class="room-detail__demolish" @click="demolish">
        Abreissen · +${{ (game.state.scenario?.seededRoomIds?.includes(room.id) ? 0 : Math.round(build.effectiveCost(room.kind, room.floor) * DEMOLITION_REFUND_RATIO)).toLocaleString("en-US") }}
      </button>
    </footer>
  </aside>
</template>

<style scoped>
.room-detail__weekend-good { color: #9de6a8; font-weight: 600; }
.room-detail__weekend-bad { color: #ff9d6a; font-weight: 600; }
.room-detail__ug-badge {
  display: inline-block;
  margin-left: 8px;
  padding: 2px 7px;
  font-size: 9px;
  letter-spacing: 0.14em;
  font-weight: 600;
  color: #f0c890;
  background: linear-gradient(135deg, rgba(160, 124, 92, 0.45), rgba(80, 56, 36, 0.32));
  border: 1px solid rgba(245, 196, 81, 0.4);
  border-radius: 4px;
  vertical-align: middle;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.4);
}
.room-detail__events {
  margin: 10px 0 4px;
  padding: 8px 10px;
  background: linear-gradient(135deg, rgba(245, 196, 81, 0.10), rgba(106, 138, 255, 0.06));
  border: 1px solid rgba(245, 196, 81, 0.28);
  border-radius: 8px;
}
.room-detail__events-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 4px;
}
.room-detail__events-head small {
  font-size: 9px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--c-text-dim, #b8b8b0);
}
.room-detail__events-head strong {
  font-size: 14px;
  font-family: var(--font-mono, "JetBrains Mono", monospace);
}
.room-detail__events ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.room-detail__event-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  padding: 2px 4px;
  border-radius: 4px;
}
.room-detail__event-icon {
  font-size: 13px;
  flex-shrink: 0;
  width: 16px;
  text-align: center;
}
.room-detail__event-title {
  flex: 1;
  color: var(--c-text, #f5f5f0);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.room-detail__math-divider {
  height: 1px;
  background: rgba(255, 255, 255, 0.08);
  margin: 4px 0;
}
.room-detail__capacity {
  margin: 10px 0 0;
  padding: 8px 10px;
  background: rgba(245, 196, 81, 0.06);
  border: 1px solid rgba(245, 196, 81, 0.18);
  border-radius: 8px;
}
.room-detail__capacity ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.room-detail__capacity li {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  line-height: 1.3;
}
.room-detail__capacity-icon {
  width: 16px;
  text-align: center;
  font-size: 13px;
  flex-shrink: 0;
}
.room-detail__capacity-label {
  flex: 1;
  color: var(--c-text-dim, #b8b8b0);
  letter-spacing: 0.02em;
}
.room-detail__capacity-value {
  font-family: var(--font-mono, "JetBrains Mono", monospace);
  font-weight: 600;
  color: #f5c451;
  min-width: 22px;
  text-align: right;
}
.room-detail__happy {
  margin: 10px 0 4px;
  padding: 8px 10px;
  background: rgba(255, 255, 255, 0.025);
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: 8px;
}
.room-detail__happy small {
  font-size: 9px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--c-text-dim, #b8b8b0);
}
.room-detail__happy-row {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin: 4px 0 6px;
}
.room-detail__happy-row strong {
  font-size: 16px;
  font-family: var(--font-mono, "JetBrains Mono", monospace);
}
.room-detail__happy-row span {
  font-size: 11px;
}
.room-detail__bar {
  height: 4px;
  background: rgba(255, 255, 255, 0.06);
  border-radius: 2px;
  overflow: hidden;
}
.room-detail__bar span {
  display: block;
  height: 100%;
  border-radius: 2px;
  transition: width 400ms cubic-bezier(0.22, 1, 0.36, 1);
}
.room-detail__vacancy {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 12px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid;
  background: rgba(255, 255, 255, 0.03);
  transition: background 200ms ease;
}
.room-detail__vacancy-icon {
  font-size: 18px;
  flex-shrink: 0;
  filter: drop-shadow(0 0 6px rgba(255, 255, 255, 0.2));
}
.room-detail__vacancy-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.room-detail__vacancy-body strong {
  font-size: 12px;
  font-weight: 600;
}
.room-detail__vacancy-body small {
  font-size: 10px;
  color: var(--c-text-dim, #b8b8b0);
}
.room-detail__vacancy-ratio {
  font-family: var(--font-mono, "JetBrains Mono", monospace);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.06);
  flex-shrink: 0;
}
.room-detail__vacancy--cooldown {
  background: rgba(106, 138, 255, 0.10);
  border-color: rgba(106, 138, 255, 0.4);
}
.room-detail__vacancy--cooldown strong { color: #a8c4ff; }
.room-detail__vacancy--vacant-residence {
  background: rgba(157, 230, 168, 0.08);
  border-color: rgba(157, 230, 168, 0.32);
}
.room-detail__vacancy--vacant-residence strong { color: #c4ecbf; }
.room-detail__vacancy--vacant-workplace {
  background: rgba(255, 174, 90, 0.10);
  border-color: rgba(255, 174, 90, 0.4);
  box-shadow: 0 0 14px -6px rgba(255, 174, 90, 0.4);
}
.room-detail__vacancy--vacant-workplace strong { color: #ffce8a; }

.room-detail__people {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}
.room-detail__people-label {
  font-size: 10px;
  letter-spacing: 0.06em;
  color: var(--c-text-dim, #888);
  text-transform: uppercase;
  display: block;
  margin-bottom: 6px;
}
.room-detail__people ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.room-detail__person {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  cursor: pointer;
  padding: 2px 4px;
  border-radius: 4px;
  transition: background 120ms ease;
}
.room-detail__person:hover {
  background: rgba(245, 196, 81, 0.1);
}
.room-detail__avatar {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  flex-shrink: 0;
  border: 1px solid rgba(255, 255, 255, 0.18);
}
.room-detail__person-name {
  font-weight: 600;
  flex-shrink: 0;
}
.room-detail__person-arch {
  flex: 1;
  font-size: 10px;
  color: var(--c-text-dim, #888);
  letter-spacing: 0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.room-detail__person-tag {
  font-size: 10px;
  opacity: 0.7;
}
.room-detail__people-more {
  display: block;
  margin-top: 6px;
  font-size: 9px;
  color: var(--c-text-dim, #888);
  font-style: italic;
}
.room-detail__synergies {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}
.room-detail__synergies-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 6px;
}
.room-detail__synergies-head small {
  font-size: 10px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--c-text-dim, #888);
}
.room-detail__synergies-head strong {
  font-size: 14px;
  font-family: var(--font-mono, "JetBrains Mono", monospace);
}
.room-detail__synergies ul {
  list-style: none;
  margin: 0;
  padding: 0 0 0 12px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.room-detail__syn-chain {
  margin-top: 6px;
}
.room-detail__syn-chain-label {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 9.5px;
  color: var(--c-text-dim, #b8b8b0);
  letter-spacing: 0.04em;
  margin-bottom: 2px;
  font-weight: 500;
}
.room-detail__syn-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}
.room-detail__syn-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 10px;
  cursor: pointer;
  padding: 2px 4px;
  border-radius: 4px;
  transition: background 120ms ease;
}
.room-detail__syn-row:hover {
  background: rgba(245, 196, 81, 0.08);
}
.room-detail__syn-good {
  color: #9de6a8;
  font-weight: 600;
  font-family: var(--font-mono, "JetBrains Mono", monospace);
  min-width: 38px;
}
.room-detail__syn-bad {
  color: #ff9d6a;
  font-weight: 600;
  font-family: var(--font-mono, "JetBrains Mono", monospace);
  min-width: 38px;
}
.room-detail__syn-label {
  flex: 1;
  color: var(--c-text, #f5f5f0);
}
.room-detail__syn-happy {
  font-size: 9px;
  color: #ff9ad6;
  font-family: var(--font-mono, "JetBrains Mono", monospace);
}

.room-detail__wedding {
  margin: 12px 0 4px;
  padding: 10px 12px;
  background: linear-gradient(135deg, rgba(245, 196, 81, 0.12), rgba(255, 154, 214, 0.08));
  border: 1px solid rgba(245, 196, 81, 0.35);
  border-radius: 10px;
}
.room-detail__wedding-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;
  color: #f5c451;
  font-size: 11px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.room-detail__wedding-icon { font-size: 14px; }
.room-detail__wedding-status {
  margin: 0 0 8px;
  font-size: 12px;
  color: var(--c-text, #f5f5f0);
  line-height: 1.4;
}
.room-detail__wedding-status--active { color: #f5c451; font-weight: 600; }
.room-detail__wedding-book {
  width: 100%;
  padding: 8px 10px;
  background: linear-gradient(135deg, #f5c451, #e08a2a);
  color: #1a0f00;
  border: none;
  border-radius: 6px;
  font-weight: 700;
  font-size: 12px;
  letter-spacing: 0.04em;
  cursor: pointer;
  transition: filter 200ms;
}
.room-detail__wedding-book:hover:not(:disabled) { filter: brightness(1.1); }
.room-detail__wedding-book:disabled {
  background: rgba(255, 255, 255, 0.08);
  color: rgba(255, 255, 255, 0.35);
  cursor: not-allowed;
}
.room-detail__wedding-cancel {
  width: 100%;
  padding: 6px 10px;
  background: transparent;
  color: #ff9d6a;
  border: 1px solid rgba(255, 157, 106, 0.35);
  border-radius: 6px;
  font-size: 11px;
  cursor: pointer;
}
.room-detail__wedding-cancel:hover { background: rgba(255, 157, 106, 0.08); }
.room-detail__wedding-reason {
  display: block;
  margin-top: 6px;
  font-size: 10px;
  color: rgba(255, 255, 255, 0.5);
}
</style>
