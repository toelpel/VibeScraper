<script setup lang="ts">
import {
  CHAIN_META,
  ROOM_SPECS,
  STARTER_ROOM_KINDS,
  TECH_NODES,
  computeTechModifiers,
  costMulFor,
  getRoomStats,
  isRoomUnlocked,
  synergiesForKind,
  type RoomKind,
  type SynergyChain,
  type SynergyRule,
} from "@vibescraper/shared";
import { computed, onMounted, onUnmounted, ref } from "vue";
import { isModalOpen, isTypingTarget } from "../lib/modal.js";
import { useBuildStore } from "../stores/build.js";
import { useGameStore } from "../stores/game.js";
import { useUiStore } from "../stores/ui.js";

const build = useBuildStore();
const game = useGameStore();
const ui = useUiStore();

const techMods = computed(() => computeTechModifiers(game.state.unlockedNodes ?? []));

/** Find the tech node (if any) that gates the given room — used for tooltips and locked-state hints. */
function nodeUnlockingRoom(kind: RoomKind): { id: string; title: string } | null {
  for (const node of TECH_NODES) {
    for (const eff of node.effects) {
      if (eff.kind === "unlock-room" && eff.room === kind) {
        return { id: node.id, title: node.title };
      }
    }
  }
  return null;
}

const STORAGE_KEY = "vibescraper:build-menu-collapsed";
const collapsed = ref<boolean>(false);
try {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored !== null) collapsed.value = stored === "1";
  // First load on a narrow viewport: start collapsed so the rail doesn't eat
  // half the screen. Persisted right away so the choice is remembered.
  else if (window.innerWidth < 900) {
    collapsed.value = true;
    localStorage.setItem(STORAGE_KEY, "1");
  }
} catch {
  /* storage unavailable */
}
// Mirror the collapsed state into the ui store so other right-anchored chips
// (ActionRail, dropdown panels, EventsHud, DemandHud) can offset by either
// the full panel width or the slim rail width.
ui.setBuildMenuCollapsed(collapsed.value);

function toggle() {
  collapsed.value = !collapsed.value;
  ui.setBuildMenuCollapsed(collapsed.value);
  try {
    localStorage.setItem(STORAGE_KEY, collapsed.value ? "1" : "0");
  } catch {
    /* ignore */
  }
}

function onKey(e: KeyboardEvent) {
  if (isTypingTarget(e) || isModalOpen()) return;
  if (e.key === "b" || e.key === "B") {
    toggle();
  }
}

onMounted(() => window.addEventListener("keydown", onKey));
onUnmounted(() => window.removeEventListener("keydown", onKey));

const DISPLAY: Record<RoomKind, { label: string; desc: string; category: string }> = {
  lobby: { label: "Lobby", desc: "Eingang, Basis des Towers", category: "Basis" },
  "elevator-shaft": { label: "Aufzug", desc: "Vertikaler Transport", category: "Transport" },
  stairs: { label: "Treppe", desc: "Günstig, langsam", category: "Transport" },
  office: { label: "Büro", desc: "Einnahme durch Miete", category: "Gewerbe" },
  condo: { label: "Condo", desc: "Wohnen auf Niveau", category: "Wohnen" },
  shop: { label: "Shop", desc: "Zieht Kundschaft", category: "Gewerbe" },
  restaurant: { label: "Restaurant", desc: "Gastronomie", category: "Gewerbe" },
  housekeeping: { label: "Housekeeping", desc: "Service", category: "Service" },
  security: { label: "Security", desc: "Sicherheit", category: "Service" },
  hotel: { label: "Hotel", desc: "Übernachtung", category: "Wohnen" },
  cinema: { label: "Kino", desc: "Entertainment, 5 Zellen × 2 Etagen", category: "Entertainment" },
  "party-hall": { label: "Ballroom", desc: "Grosse Events, 5 Zellen × 2 Etagen", category: "Entertainment" },
  metro: { label: "Metro", desc: "Station (oberirdisch), bringt Pendler", category: "Transport" },
  cathedral: { label: "Cathedral", desc: "Für den 5. Stern — und die Hochzeit", category: "Special" },
  "rooftop-garden": {
    label: "Rooftop-Garten",
    desc: "Grüne Oase, Eco-Charakter",
    category: "Amenities",
  },
  coworking: {
    label: "Coworking",
    desc: "Flexibles Arbeiten, Community",
    category: "Gewerbe",
  },
  "data-center": {
    label: "Datacenter",
    desc: "Server und Cooling",
    category: "Gewerbe",
  },
  "ev-charger": {
    label: "EV-Charger",
    desc: "Schnellladen für Autos",
    category: "Transport",
  },
  warehouse: {
    label: "Lager",
    desc: "Versorgt Shops und Gastronomie in der Nähe",
    category: "Service",
  },
  gym: {
    label: "Fitness",
    desc: "Hebt das Glück der Bewohner",
    category: "Amenities",
  },
  cafe: {
    label: "Café",
    desc: "Tagesgastro, beliebt bei Bewohnern",
    category: "Gewerbe",
  },
  library: {
    label: "Bibliothek",
    desc: "Kultur-Anker, leise, charmant",
    category: "Amenities",
  },
  clinic: {
    label: "Klinik",
    desc: "Medizinische Versorgung, Bewohner-Plus",
    category: "Service",
  },
  "rooftop-bar": {
    label: "Rooftop-Bar",
    desc: "Bar mit Aussicht — abends rappelvoll",
    category: "Entertainment",
  },
  "yoga-studio": {
    label: "Yoga-Studio",
    desc: "Sanfte Energie, ruhige Etagen",
    category: "Amenities",
  },
  "podcast-studio": {
    label: "Podcast-Studio",
    desc: "Schalldicht, Sponsor-tauglich",
    category: "Gewerbe",
  },
  "art-gallery": {
    label: "Art-Galerie",
    desc: "Vernissagen, Kuratoren, Cachet",
    category: "Amenities",
  },
  // Untergrund
  parking: { label: "Tiefgarage", desc: "Stellplätze, +Glück für Pendler", category: "Untergrund" },
  storage: { label: "Kellerlager", desc: "Versorgt Gewerbe im ganzen Tower", category: "Untergrund" },
  "boiler-room": { label: "Heizungsraum", desc: "−15 % Wartung im ganzen Tower (nur 1×)", category: "Untergrund" },
  workshop: { label: "Werkstatt", desc: "Wartet Tech-Räume", category: "Untergrund" },
  laundry: { label: "Wäscherei", desc: "Boostet Hotel & Wellness", category: "Untergrund" },
  speakeasy: { label: "Speakeasy", desc: "Geheime Bar — höchste Miete pro Zelle, nur abends", category: "Untergrund" },
  "wine-cellar": { label: "Weinkeller", desc: "Boostet Restaurants & Bars", category: "Untergrund" },
};

/**
 * Icon glyph per room kind. Emoji-first because they render instantly across
 * all platforms and need no asset pipeline. The build toolbar leans on these
 * to stay scan-friendly even with 25+ rooms.
 */
const ICON: Record<RoomKind, string> = {
  lobby: "🏛",
  office: "💼",
  condo: "🏠",
  hotel: "🏨",
  restaurant: "🍽",
  cafe: "☕",
  shop: "🛍",
  cinema: "🎬",
  "party-hall": "🎉",
  housekeeping: "🧺",
  security: "🛡",
  gym: "🏋",
  library: "📚",
  clinic: "🏥",
  "rooftop-garden": "🌿",
  coworking: "💻",
  "data-center": "🖥",
  "ev-charger": "⚡",
  warehouse: "📦",
  stairs: "🪜",
  "elevator-shaft": "🛗",
  metro: "🚇",
  cathedral: "⛪",
  "rooftop-bar": "🍸",
  "yoga-studio": "🪷",
  "podcast-studio": "🎙",
  "art-gallery": "🖼",
  // Untergrund
  parking: "🅿",
  storage: "📦",
  "boiler-room": "🔥",
  workshop: "🔧",
  laundry: "🧺",
  speakeasy: "🥃",
  "wine-cellar": "🍷",
};

const SHORT: Record<RoomKind, string> = {
  lobby: "Lobby",
  office: "Büro",
  condo: "Condo",
  hotel: "Hotel",
  restaurant: "Restaurant",
  shop: "Shop",
  housekeeping: "Reinigung",
  security: "Security",
  cinema: "Kino",
  "party-hall": "Ballroom",
  metro: "Metro",
  cathedral: "Cathedral",
  stairs: "Treppe",
  "elevator-shaft": "Aufzug",
  "rooftop-garden": "Garten",
  coworking: "Coworking",
  "data-center": "Server",
  "ev-charger": "E-Lader",
  warehouse: "Lager",
  gym: "Fitness",
  cafe: "Café",
  library: "Bibliothek",
  clinic: "Klinik",
  "rooftop-bar": "Rooftop-Bar",
  "yoga-studio": "Yoga",
  "podcast-studio": "Podcast",
  "art-gallery": "Galerie",
  // Untergrund
  parking: "Tiefgarage",
  storage: "Kellerlager",
  "boiler-room": "Heizung",
  workshop: "Werkstatt",
  laundry: "Wäscherei",
  speakeasy: "Speakeasy",
  "wine-cellar": "Weinkeller",
};

const byCategory = computed(() => {
  const groups = new Map<string, Array<{ kind: RoomKind; label: string; desc: string }>>();
  for (const kindStr of Object.keys(ROOM_SPECS)) {
    const kind = kindStr as RoomKind;
    const d = DISPLAY[kind];
    if (!d) continue;
    if (!groups.has(d.category)) groups.set(d.category, []);
    groups.get(d.category)!.push({ kind, label: d.label, desc: d.desc });
  }
  return [...groups.entries()];
});

function effectiveCost(kind: RoomKind): number {
  const scenarioMul = game.state.scenario?.rules.costMul ?? 1;
  return Math.round(ROOM_SPECS[kind].cost * costMulFor(techMods.value, kind) * scenarioMul);
}
function isBanned(kind: RoomKind) {
  return game.state.scenario?.rules.bannedKinds?.includes(kind) ?? false;
}
function isAffordable(kind: RoomKind) {
  return game.state.cash >= effectiveCost(kind);
}
function isUnlocked(kind: RoomKind) {
  if (isBanned(kind)) return false;
  return isRoomUnlocked(game.state.unlockedNodes ?? [], kind);
}
function isStarter(kind: RoomKind) {
  return STARTER_ROOM_KINDS.has(kind);
}
function fmt(v: number) {
  if (v >= 10_000_000) return `$${(v / 1_000_000).toFixed(0)}M`;
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1_000) return `$${Math.round(v / 1_000)}k`;
  return `$${v}`;
}
function pick(kind: RoomKind) {
  // Banned by the scenario — no tech node fixes that, so don't bounce the
  // player into the tech tree.
  if (isBanned(kind)) return;
  if (!isUnlocked(kind)) {
    // Locked? Send the player to the tech tree so they can do something about it.
    ui.openTechTree();
    return;
  }
  build.select(build.selected === kind ? null : kind);
}
function cancel() {
  build.select(null);
}

/**
 * Native browser tooltip on each tile. We keep it short — the rich syn-tip
 * carries the full info — but it must clearly state how to unlock locked
 * rooms (which tech node) and the star tier when applicable.
 */
function tileTitle(kind: RoomKind, label: string): string {
  const spec = ROOM_SPECS[kind];
  const cost = fmt(effectiveCost(kind));
  // Untergrund-Hinweis: zusätzliche Info im Tooltip, dass Aushubkosten je
  // Etage (+25% pro Tiefe) fällig werden.
  const ugTag =
    (spec.requiresUnderground ? "\n⛏ Nur im Untergrund baubar (+25 % Aushubkosten je Etage)" : "") +
    (spec.singleton ? "\n☝ Nur 1× pro Tower" : "");
  if (isBanned(kind)) return `🚫 ${label} · in diesem Szenario verboten`;
  if (!isUnlocked(kind)) {
    const tech = nodeUnlockingRoom(kind);
    if (tech) return `🔒 ${label} · gesperrt\nFreischalten via Tech-Tree → ${tech.title}\n(Klick öffnet den Tech-Tree)${ugTag}`;
    if (spec.minStars > game.state.stars) {
      return `🔒 ${label} · gesperrt\nBenötigt ${spec.minStars}★ (du hast ${game.state.stars}★)${ugTag}`;
    }
    return `🔒 ${label} · gesperrt${ugTag}`;
  }
  if (!isAffordable(kind)) return `${label} · ${cost}\n💰 Kasse zu niedrig (du hast $${game.state.cash.toLocaleString("en-US")})${ugTag}`;
  return `${label} · ${cost}${ugTag}`;
}

// ─────────────────── Synergy preview ───────────────────
// Non-zero count badge per build-item, plus a hover tooltip with full info.

function synergyCount(kind: RoomKind): number {
  const s = synergiesForKind(kind);
  return s.receives.length + s.grants.length;
}

const hoveredKind = ref<RoomKind | null>(null);
const tooltipY = ref<number>(0);
const TOOLTIP_HEIGHT = 380; // approx max; clamp positions to viewport

function onItemEnter(kind: RoomKind, ev: Event) {
  hoveredKind.value = kind;
  const target = ev.currentTarget as HTMLElement | null;
  if (!target) return;
  const rect = target.getBoundingClientRect();
  const desired = rect.top;
  // Clamp so tooltip stays inside viewport
  const max = Math.max(8, window.innerHeight - TOOLTIP_HEIGHT - 16);
  tooltipY.value = Math.max(8, Math.min(desired, max));
}
function onItemLeave() {
  hoveredKind.value = null;
}

interface ChainGroup {
  chain: SynergyChain;
  meta: { label: string; color: string; blurb: string };
  items: Array<{
    pct: number;
    happy: number;
    label: string;
    other: string;
    tip: string;
  }>;
}

function groupByChain(rules: SynergyRule[], dir: "receives" | "grants"): ChainGroup[] {
  const map = new Map<SynergyChain, SynergyRule[]>();
  for (const r of rules) {
    const arr = map.get(r.chain) ?? [];
    arr.push(r);
    map.set(r.chain, arr);
  }
  const result: ChainGroup[] = [];
  for (const [chain, list] of map.entries()) {
    result.push({
      chain,
      meta: CHAIN_META[chain],
      items: list.map((r) => ({
        pct: Math.round((r.rentMul - 1) * 100),
        happy: r.happinessBonus ?? 0,
        label: r.label,
        other: dir === "receives" ? SHORT[r.source] : SHORT[r.beneficiary],
        tip: r.tip,
      })),
    });
  }
  // Stable order: positive chains first, noise last.
  const order: SynergyChain[] = [
    "logistics",
    "tech",
    "hospitality",
    "entertainment",
    "transport",
    "wellness",
    "service",
    "noise",
  ];
  result.sort((a, b) => order.indexOf(a.chain) - order.indexOf(b.chain));
  return result;
}

interface StatRow {
  icon: string;
  label: string;
  value: number;
  hint: string;
}

/**
 * Build the stat-rows shown in the build-menu modal. Every row is static per
 * room kind — what you see here is exactly what the sim will spawn (no more
 * "this Büro has 3 employees, that one has 4"). Suppressed when the value is
 * 0 so a Lobby doesn't show "0 Mitarbeiter:innen".
 */
function statsForKind(k: RoomKind): StatRow[] {
  const s = getRoomStats(k);
  const rows: StatRow[] = [];
  if (s.residents > 0) {
    rows.push({
      icon: "🏠",
      label: s.residents === 1 ? "Wohnplatz" : "Wohnplätze",
      value: s.residents,
      hint: "Bewohner:innen oder Hotelgäste pro Raum",
    });
  }
  if (s.employees > 0) {
    rows.push({
      icon: "💼",
      label: s.employees === 1 ? "Arbeitsplatz" : "Arbeitsplätze",
      value: s.employees,
      hint: "Festanstellungen pro Raum",
    });
  }
  if (s.visitors > 0) {
    rows.push({
      icon: "👥",
      label: "Besucher max.",
      value: s.visitors,
      hint: "Spitzen-Besucherzahl bei voller Auslastung",
    });
  }
  if (s.residents === 0 && s.employees === 0 && s.visitors === 0 && s.capacity > 0) {
    // Transit / utility kinds (Aufzug, Treppe, Lobby, EV-Charger, Lager) —
    // show the raw capacity so the player knows roughly how many people fit.
    rows.push({
      icon: "👥",
      label: "Fassungsvermögen",
      value: s.capacity,
      hint: "Personen, die gleichzeitig im Raum sein können",
    });
  }
  return rows;
}

const tooltipInfo = computed(() => {
  const k = hoveredKind.value;
  if (!k) return null;
  const display = DISPLAY[k];
  const spec = ROOM_SPECS[k];
  const syn = synergiesForKind(k);
  const eff = effectiveCost(k);
  const techLock = !isStarter(k) && !isUnlocked(k) ? nodeUnlockingRoom(k) : null;
  return {
    kind: k,
    label: display.label,
    desc: display.desc,
    cost: spec.cost,
    effectiveCost: eff,
    discounted: eff < spec.cost,
    width: spec.width,
    height: spec.height,
    minStars: spec.minStars,
    unlocked: isUnlocked(k),
    techLock,
    stats: statsForKind(k),
    receives: groupByChain(syn.receives, "receives"),
    grants: groupByChain(syn.grants, "grants"),
    hasAny: syn.receives.length + syn.grants.length > 0,
  };
});

</script>

<template>
  <button
    v-if="collapsed"
    class="build-menu__rail"
    title="Bau-Menü öffnen (B)"
    @click="toggle"
  >
    <span class="build-menu__rail-icon">▤</span>
    <span class="build-menu__rail-label">BAU</span>
  </button>
  <aside v-else class="build-menu">
    <header class="build-menu__header">
      <span class="build-menu__title">BAU</span>
      <div class="build-menu__header-actions">
        <button v-if="build.selected" class="build-menu__cancel" @click="cancel">abbrechen</button>
        <button class="build-menu__collapse" title="Einklappen (B)" @click="toggle">›</button>
      </div>
    </header>
    <div class="build-menu__scroll">
      <section v-for="[cat, rooms] in byCategory" :key="cat" class="build-menu__group">
        <h4 class="build-menu__category">{{ cat }}</h4>
        <div class="build-menu__grid">
          <button
            v-for="room in rooms"
            :key="room.kind"
            :class="[
              'build-tile',
              { 'build-tile--active': build.selected === room.kind },
              { 'build-tile--locked': !isUnlocked(room.kind) },
              { 'build-tile--poor': isUnlocked(room.kind) && !isAffordable(room.kind) },
            ]"
            :aria-label="`${room.label} — ${fmt(effectiveCost(room.kind))}`"
            :title="tileTitle(room.kind, room.label)"
            @click="pick(room.kind)"
            @mouseenter="onItemEnter(room.kind, $event)"
            @mouseleave="onItemLeave"
            @focus="onItemEnter(room.kind, $event)"
            @blur="onItemLeave"
          >
            <span class="build-tile__icon" aria-hidden="true">{{ ICON[room.kind] }}</span>
            <span class="build-tile__name">{{ SHORT[room.kind] }}</span>
            <span
              v-if="!isUnlocked(room.kind)"
              class="build-tile__cost build-tile__cost--locked"
            >{{ isBanned(room.kind) ? "verboten" : "🔒 Tech" }}</span>
            <span
              v-else
              class="build-tile__cost"
              :class="{ 'build-tile__cost--discounted': effectiveCost(room.kind) < ROOM_SPECS[room.kind].cost }"
            >{{ fmt(effectiveCost(room.kind)) }}</span>
            <span
              v-if="synergyCount(room.kind) > 0"
              class="build-tile__syn-badge"
              :title="`${synergyCount(room.kind)} Synergien`"
            >⚡</span>
          </button>
        </div>
      </section>
    </div>

    <!-- Synergy tooltip — teleported to body so it isn't trapped in the
         build-menu's stacking/containing-block (backdrop-filter creates one,
         and bottom-right-stack would otherwise paint over it). -->
    <Teleport to="body">
    <aside
      v-if="tooltipInfo"
      class="syn-tip"
      :style="{ top: tooltipY + 'px' }"
      role="tooltip"
    >
      <header class="syn-tip__head">
        <div class="syn-tip__title-row">
          <span class="syn-tip__title">{{ tooltipInfo.label }}</span>
          <span v-if="!tooltipInfo.unlocked" class="syn-tip__lock-badge">🔒 GESPERRT</span>
        </div>
        <div class="syn-tip__meta">
          <span>{{ tooltipInfo.width }}×{{ tooltipInfo.height }}</span>
          <span>·</span>
          <span class="syn-tip__cost">
            <s v-if="tooltipInfo.discounted" class="syn-tip__cost-strike">${{ tooltipInfo.cost.toLocaleString("en-US") }}</s>
            <span :class="{ 'syn-tip__cost--good': tooltipInfo.discounted }">${{ tooltipInfo.effectiveCost.toLocaleString("en-US") }}</span>
          </span>
        </div>
        <div class="syn-tip__desc">{{ tooltipInfo.desc }}</div>

        <!-- Static stats — Wohnplätze / Arbeitsplätze / Besucher per room kind.
             Same numbers the sim uses, so the player can plan up front. -->
        <ul v-if="tooltipInfo.stats.length > 0" class="syn-tip__stats">
          <li
            v-for="row in tooltipInfo.stats"
            :key="row.label"
            class="syn-tip__stats-row"
            :title="row.hint"
          >
            <span class="syn-tip__stats-icon" aria-hidden="true">{{ row.icon }}</span>
            <span class="syn-tip__stats-label">{{ row.label }}</span>
            <span class="syn-tip__stats-value">{{ row.value }}</span>
          </li>
        </ul>

        <!-- Unlock requirement banner (locked rooms only) — explicit + actionable -->
        <div v-if="!tooltipInfo.unlocked" class="syn-tip__unlock">
          <template v-if="tooltipInfo.techLock">
            <div class="syn-tip__unlock-row">
              <span class="syn-tip__unlock-icon">⚛</span>
              <div class="syn-tip__unlock-text">
                <small>Freischalten</small>
                <strong>{{ tooltipInfo.techLock.title }}</strong>
              </div>
            </div>
            <div class="syn-tip__unlock-hint">Klick öffnet den Tech-Tree</div>
          </template>
          <template v-else-if="tooltipInfo.minStars > 1">
            <div class="syn-tip__unlock-row">
              <span class="syn-tip__unlock-icon">★</span>
              <div class="syn-tip__unlock-text">
                <small>Erfordert</small>
                <strong>★{{ tooltipInfo.minStars }} Tower-Rang</strong>
              </div>
            </div>
          </template>
        </div>
      </header>

      <div v-if="!tooltipInfo.hasAny" class="syn-tip__empty">
        Keine Synergien.
      </div>

      <section v-if="tooltipInfo.receives.length > 0" class="syn-tip__section">
        <div class="syn-tip__section-head">
          <span class="syn-tip__arrow">←</span>
          <span>bekommt</span>
        </div>
        <div
          v-for="g in tooltipInfo.receives"
          :key="'r-' + g.chain"
          class="syn-tip__chain"
        >
          <div class="syn-tip__chain-label">
            <span class="syn-tip__dot" :style="{ background: g.meta.color }"></span>
            {{ g.meta.label }}
          </div>
          <ul>
            <li v-for="(it, i) in g.items" :key="i" :title="it.tip">
              <span :class="['syn-tip__pct', it.pct >= 0 ? 'syn-tip__pct--good' : 'syn-tip__pct--bad']">
                {{ it.pct >= 0 ? "+" : "" }}{{ it.pct }}%
              </span>
              <span v-if="it.happy !== 0" :class="['syn-tip__happy', it.happy >= 0 ? 'syn-tip__pct--good' : 'syn-tip__pct--bad']">
                ♥{{ it.happy >= 0 ? "+" : "" }}{{ it.happy }}
              </span>
              <span class="syn-tip__from">von {{ it.other }}</span>
            </li>
          </ul>
        </div>
      </section>

      <section v-if="tooltipInfo.grants.length > 0" class="syn-tip__section">
        <div class="syn-tip__section-head">
          <span class="syn-tip__arrow">→</span>
          <span>verstärkt</span>
        </div>
        <div
          v-for="g in tooltipInfo.grants"
          :key="'g-' + g.chain"
          class="syn-tip__chain"
        >
          <div class="syn-tip__chain-label">
            <span class="syn-tip__dot" :style="{ background: g.meta.color }"></span>
            {{ g.meta.label }}
          </div>
          <ul>
            <li v-for="(it, i) in g.items" :key="i" :title="it.tip">
              <span :class="['syn-tip__pct', it.pct >= 0 ? 'syn-tip__pct--good' : 'syn-tip__pct--bad']">
                {{ it.pct >= 0 ? "+" : "" }}{{ it.pct }}%
              </span>
              <span v-if="it.happy !== 0" :class="['syn-tip__happy', it.happy >= 0 ? 'syn-tip__pct--good' : 'syn-tip__pct--bad']">
                ♥{{ it.happy >= 0 ? "+" : "" }}{{ it.happy }}
              </span>
              <span class="syn-tip__from">{{ it.other }}</span>
            </li>
          </ul>
        </div>
      </section>
    </aside>
    </Teleport>
  </aside>
</template>

<style scoped>
/* Fade the last row so a cut-off tile reads as "scroll for more". */
.build-menu__scroll {
  mask-image: linear-gradient(to bottom, #000 calc(100% - 28px), transparent);
  padding-bottom: 20px;
}

.build-menu__header-actions {
  display: flex;
  gap: 6px;
  align-items: center;
}
.build-menu__collapse {
  background: rgba(245, 196, 81, 0.04);
  border: 1px solid rgba(245, 196, 81, 0.2);
  color: var(--c-text-dim, #b8b8b0);
  width: 24px;
  height: 24px;
  border-radius: 7px;
  font-size: 14px;
  cursor: pointer;
  line-height: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.build-menu__collapse:hover {
  color: #f5c451;
  border-color: rgba(245, 196, 81, 0.55);
  background: rgba(245, 196, 81, 0.12);
  box-shadow: 0 0 12px -4px rgba(245, 196, 81, 0.5);
}
.build-menu__rail {
  position: absolute;
  right: 16px;
  top: 16px;
  bottom: 16px;
  width: 38px;
  background:
    linear-gradient(180deg, rgba(245, 196, 81, 0.06) 0%, rgba(245, 196, 81, 0) 60px),
    rgba(10, 14, 28, 0.78);
  border: 1px solid rgba(245, 196, 81, 0.2);
  border-radius: 14px;
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  cursor: pointer;
  z-index: 5;
  color: var(--c-text-dim, #b8b8b0);
  box-shadow: 0 12px 28px -14px rgba(0, 0, 0, 0.5);
  transition: all 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.build-menu__rail:hover {
  border-color: rgba(245, 196, 81, 0.55);
  color: #f5c451;
  box-shadow: 0 0 16px -4px rgba(245, 196, 81, 0.4), 0 12px 28px -14px rgba(0, 0, 0, 0.5);
}
.build-menu__rail-icon {
  font-size: 18px;
}
.build-menu__rail-label {
  font-size: 10px;
  letter-spacing: 0.3em;
  writing-mode: vertical-rl;
  text-orientation: mixed;
  font-family: var(--font-ui, "Inter", sans-serif);
  font-weight: 600;
}

/* Synergy tooltip */
.syn-tip {
  position: fixed;
  right: 256px; /* build menu width 224 + 16 right + 16 gap */
  width: 280px;
  max-height: calc(100vh - 32px);
  overflow-y: auto;
  padding: 12px 14px 14px;
  background: rgba(10, 14, 28, 0.92);
  border: 1px solid rgba(245, 196, 81, 0.28);
  border-radius: 12px;
  backdrop-filter: blur(10px);
  box-shadow: 0 12px 32px -12px rgba(0, 0, 0, 0.6);
  z-index: 30;
  pointer-events: none;
  font-size: 11px;
  color: var(--c-text, #f5f5f0);
  animation: syn-tip-in 140ms cubic-bezier(0.22, 1, 0.36, 1);
}
@keyframes syn-tip-in {
  from {
    opacity: 0;
    transform: translateX(6px);
  }
  to {
    opacity: 1;
    transform: translateX(0);
  }
}
.syn-tip__head {
  margin-bottom: 10px;
  padding-bottom: 8px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}
.syn-tip__title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.syn-tip__title {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: #f5c451;
}
.syn-tip__lock-badge {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.16em;
  color: #ffb38a;
  background: rgba(255, 138, 88, 0.16);
  border: 1px solid rgba(255, 138, 88, 0.45);
  padding: 2px 6px;
  border-radius: var(--r-pill);
  white-space: nowrap;
}
.syn-tip__meta {
  margin-top: 2px;
  display: flex;
  gap: 6px;
  align-items: center;
  font-size: 10px;
  color: var(--c-text-dim, #888);
  font-family: var(--font-mono, "JetBrains Mono", monospace);
}
.syn-tip__cost {
  color: var(--c-text, #f5f5f0);
}
.syn-tip__desc {
  margin-top: 6px;
  font-size: 11px;
  color: var(--c-text-dim, #b8b8b0);
  line-height: 1.4;
}

/* Static-stats list — Wohnplätze / Arbeitsplätze / Besucher per kind */
.syn-tip__stats {
  margin-top: 9px;
  padding: 7px 9px;
  list-style: none;
  background: rgba(245, 196, 81, 0.06);
  border: 1px solid rgba(245, 196, 81, 0.18);
  border-radius: var(--r-sm, 6px);
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.syn-tip__stats-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  line-height: 1.3;
  color: var(--c-text, #f5f5f0);
}
.syn-tip__stats-icon {
  width: 16px;
  text-align: center;
  font-size: 13px;
  flex-shrink: 0;
}
.syn-tip__stats-label {
  flex: 1;
  color: var(--c-text-dim, #b8b8b0);
  letter-spacing: 0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.syn-tip__stats-value {
  font-family: var(--font-mono, "JetBrains Mono", monospace);
  font-weight: 600;
  color: #f5c451;
  min-width: 22px;
  text-align: right;
}

/* Unlock callout — replaces the old inline lock pill with a proper banner */
.syn-tip__unlock {
  margin-top: 9px;
  padding: 8px 10px;
  background: linear-gradient(180deg, rgba(255, 138, 88, 0.12), rgba(255, 138, 88, 0.04));
  border: 1px solid rgba(255, 138, 88, 0.32);
  border-radius: var(--r-sm);
}
.syn-tip__unlock-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.syn-tip__unlock-icon {
  font-size: 18px;
  color: #ffb38a;
  filter: drop-shadow(0 0 6px rgba(255, 138, 88, 0.6));
  flex-shrink: 0;
  width: 22px;
  text-align: center;
}
.syn-tip__unlock-text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.syn-tip__unlock-text small {
  font-size: 8.5px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: rgba(255, 245, 235, 0.55);
  font-family: var(--font-body);
}
.syn-tip__unlock-text strong {
  font-size: 12px;
  font-weight: 600;
  color: #ffe1cf;
  letter-spacing: 0.02em;
}
.syn-tip__unlock-hint {
  margin-top: 5px;
  padding-top: 6px;
  border-top: 1px dashed rgba(255, 138, 88, 0.22);
  font-size: 10px;
  color: rgba(255, 245, 235, 0.55);
  font-style: italic;
  letter-spacing: 0.04em;
}
.syn-tip__empty {
  font-size: 10px;
  color: var(--c-text-dim, #888);
  font-style: italic;
}
.syn-tip__section {
  margin-top: 10px;
}
.syn-tip__section-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 9px;
  text-transform: uppercase;
  letter-spacing: 0.16em;
  color: var(--c-text-dim, #888);
  margin-bottom: 6px;
}
.syn-tip__arrow {
  color: #f5c451;
  font-size: 12px;
  letter-spacing: 0;
}
.syn-tip__chain {
  margin-bottom: 6px;
}
.syn-tip__chain-label {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 10px;
  color: var(--c-text-dim, #b8b8b0);
  margin-bottom: 2px;
  font-weight: 500;
  letter-spacing: 0.04em;
}
.syn-tip__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}
.syn-tip__chain ul {
  list-style: none;
  margin: 0;
  padding: 0 0 0 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.syn-tip__chain li {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 10.5px;
  line-height: 1.35;
}
.syn-tip__pct {
  font-family: var(--font-mono, "JetBrains Mono", monospace);
  font-weight: 600;
  min-width: 36px;
}
.syn-tip__pct--good {
  color: #9de6a8;
}
.syn-tip__pct--bad {
  color: #ff9d6a;
}
.syn-tip__happy {
  font-family: var(--font-mono, "JetBrains Mono", monospace);
  font-size: 9.5px;
  letter-spacing: 0.02em;
}
.syn-tip__from {
  flex: 1;
  color: var(--c-text-dim, #b8b8b0);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
