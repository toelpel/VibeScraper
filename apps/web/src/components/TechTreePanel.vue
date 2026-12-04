<script setup lang="ts">
import {
  TECH_BRANCH_META,
  TECH_NODES,
  computeTechModifiers,
  getTechNode,
  type TechBranch,
  type TechEffect,
  type TechNode,
} from "@vibescraper/shared";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useGameStore } from "../stores/game.js";
import { useUiStore } from "../stores/ui.js";

const game = useGameStore();
const ui = useUiStore();

/**
 * The tree is wider than the panel (the detail pane takes a third), so the
 * right-hand branches start off-screen. The header chips double as jump
 * links, and the scroller fades at its right edge to show there is more.
 */
const graphScroll = ref<HTMLElement | null>(null);
function scrollToBranch(branch: TechBranch) {
  const col = BRANCH_ORDER.indexOf(branch);
  if (col < 0 || !graphScroll.value) return;
  graphScroll.value.scrollTo({ left: Math.max(0, col * (COL_W + COL_GAP) - 40), behavior: "smooth" });
}

const ROOM_LABEL: Record<string, string> = {
  lobby: "Lobby", office: "Büro", condo: "Condo", hotel: "Hotel",
  restaurant: "Restaurant", shop: "Shop", housekeeping: "Housekeeping",
  security: "Security", cinema: "Kino", "party-hall": "Ballroom",
  metro: "Metro", cathedral: "Cathedral", stairs: "Treppe",
  "elevator-shaft": "Aufzug", "rooftop-garden": "Rooftop-Garten",
  coworking: "Coworking", "data-center": "Datacenter",
  "ev-charger": "EV-Charger", warehouse: "Lager", gym: "Fitness",
  cafe: "Café", library: "Bibliothek", clinic: "Klinik",
};

const BRANCH_ORDER: TechBranch[] = [
  "commerce",
  "residential",
  "hospitality",
  "tech",
  "culture",
  "operations",
  // Was missing here: the eight Untergrund nodes existed in the rules but
  // had no column, so underground rooms could never be researched.
  "underground",
];

// ─────────────── Layout constants ───────────────
const COL_W = 220;
const COL_GAP = 28;
const ROW_H = 96;
const PADDING_X = 28;
const PADDING_TOP = 76;
const NODE_W = 200;
const NODE_H = 66;

interface PositionedNode {
  node: TechNode;
  cx: number;
  cy: number;
  col: number;
  /** Vertical row index within the branch column (0-indexed). */
  row: number;
}

const positioned = computed<PositionedNode[]>(() => {
  const out: PositionedNode[] = [];
  for (let col = 0; col < BRANCH_ORDER.length; col++) {
    const branch = BRANCH_ORDER[col];
    const inBranch = TECH_NODES.filter((n) => n.branch === branch).sort(
      (a, b) => a.tier - b.tier || a.id.localeCompare(b.id),
    );
    inBranch.forEach((n, row) => {
      const cx = PADDING_X + col * (COL_W + COL_GAP) + COL_W / 2;
      const cy = PADDING_TOP + row * ROW_H + ROW_H / 2;
      out.push({ node: n, cx, cy, col, row });
    });
  }
  return out;
});

const positionsById = computed(() => {
  const m = new Map<string, PositionedNode>();
  for (const p of positioned.value) m.set(p.node.id, p);
  return m;
});

const layoutWidth = computed(
  () => PADDING_X * 2 + BRANCH_ORDER.length * COL_W + (BRANCH_ORDER.length - 1) * COL_GAP,
);
const layoutHeight = computed(() => {
  let max = 0;
  for (const p of positioned.value) if (p.cy > max) max = p.cy;
  return max + 60;
});

const colHeaders = computed(() =>
  BRANCH_ORDER.map((branch, col) => ({
    branch,
    cx: PADDING_X + col * (COL_W + COL_GAP) + COL_W / 2,
    meta: TECH_BRANCH_META[branch],
    bgX: PADDING_X + col * (COL_W + COL_GAP) - COL_GAP / 2,
    bgW: COL_W + COL_GAP,
  })),
);

// ─────────────── Reactive state ───────────────
const unlocked = computed(() => new Set(game.state.unlockedNodes ?? []));
const points = computed(() => game.state.techPoints ?? 0);

function isUnlocked(id: string): boolean { return unlocked.value.has(id); }
function isPrereqMet(node: TechNode): boolean {
  for (const p of node.prereqs) if (!isUnlocked(p)) return false;
  return true;
}
function isAvailable(node: TechNode): boolean {
  if (isUnlocked(node.id)) return false;
  if (!isPrereqMet(node)) return false;
  return points.value >= node.cost;
}

const selectedId = ref<string | null>(null);
const selectedNode = computed(() =>
  selectedId.value ? getTechNode(selectedId.value) : null,
);
const hoveredId = ref<string | null>(null);

watch(
  () => ui.showTechTree,
  (open) => {
    if (open && !selectedId.value) {
      const next = positioned.value.find((p) => !isUnlocked(p.node.id));
      selectedId.value = next?.node.id ?? positioned.value[0]?.node.id ?? null;
    }
  },
);

function pick(id: string) { selectedId.value = id; }

function research() {
  if (!selectedNode.value) return;
  game.research(selectedNode.value.id);
}

function close() { ui.closeTechTree(); }

// ─────────────── Effect formatting ───────────────
function effectIcon(e: TechEffect): string {
  switch (e.kind) {
    case "unlock-room": return "🔓";
    case "rent-mul": return e.mul >= 1 ? "💰" : "💸";
    case "maint-mul": return "🔧";
    case "cost-mul": return "🏗️";
    case "happiness-bonus": return "❤️";
    case "happiness-tower": return "✨";
    case "pet-rate": return "🐾";
    case "cab-capacity-bonus": return "👥";
    case "cab-speed-mul": return "⚡";
    case "cab-extra": return "🛗";
  }
}

function effectLabel(e: TechEffect): string {
  switch (e.kind) {
    case "unlock-room":
      return `Schaltet ${ROOM_LABEL[e.room] ?? e.room} frei`;
    case "rent-mul": {
      const pct = Math.round((e.mul - 1) * 100);
      return `${pct >= 0 ? "+" : ""}${pct}% Miete · ${categoryLabel(e.category)}`;
    }
    case "maint-mul": {
      const pct = Math.round((1 - e.mul) * 100);
      return `−${pct}% Wartung · ${categoryLabel(e.category)}`;
    }
    case "cost-mul": {
      const pct = Math.round((1 - e.mul) * 100);
      return `−${pct}% Baukosten · ${categoryLabel(e.category)}`;
    }
    case "happiness-bonus":
      return `+${e.bonus} Glück · ${categoryLabel(e.category)}`;
    case "happiness-tower":
      return `+${e.bonus} Glück im ganzen Tower`;
    case "pet-rate": {
      const pct = Math.round((e.mul - 1) * 100);
      return `${pct >= 0 ? "+" : ""}${pct}% Haustier-Quote`;
    }
    case "cab-capacity-bonus":
      return `+${e.bonus} Plätze pro Aufzug-Kabine`;
    case "cab-speed-mul": {
      const pct = Math.round((e.mul - 1) * 100);
      return `${pct >= 0 ? "+" : ""}${pct}% Kabinen-Geschwindigkeit`;
    }
    case "cab-extra":
      return `+1 Kabine in Schächten ab ${e.minChainLength} Etagen`;
  }
}

function categoryLabel(c: string): string {
  switch (c) {
    case "commerce": return "Handel";
    case "residential": return "Wohnen";
    case "hospitality": return "Gastgewerbe";
    case "tech": return "Tech";
    case "culture": return "Kultur";
    case "operations": return "Betrieb";
    case "transport": return "Transport";
    case "any": return "alle Räume";
    default: return c;
  }
}

function nodeStateClass(node: TechNode): string {
  if (isUnlocked(node.id)) return "tech-node--owned";
  if (!isPrereqMet(node)) return "tech-node--locked";
  if (points.value < node.cost) return "tech-node--unaffordable";
  return "tech-node--available";
}

// ─────────────── Connectors ───────────────
interface Connector {
  d: string;
  fromOwned: boolean;
  toOwned: boolean;
  highlighted: boolean;
}

const connectors = computed<Connector[]>(() => {
  const out: Connector[] = [];
  const half = NODE_H / 2;
  const focusId = hoveredId.value ?? selectedId.value;
  // How far to swing connectors out to the side of their column so they
  // visibly route AROUND the intermediate nodes that share the column.
  // Anything ≤ NODE_W/2 + COL_GAP/2 stays inside the gutter between columns.
  const SIDE_OFFSET = NODE_W / 2 + COL_GAP / 2 - 4;
  for (const p of positioned.value) {
    for (const prereqId of p.node.prereqs) {
      const from = positionsById.value.get(prereqId);
      if (!from) continue;
      const fromX = from.cx;
      const fromY = from.cy + half;
      const toX = p.cx;
      const toY = p.cy - half;

      let d: string;
      const sameCol = from.col === p.col;
      const rowGap = p.row - from.row;
      if (sameCol && rowGap > 1) {
        // Same-column long-range edge: visually it would otherwise punch
        // straight down through every intermediate node. Route it OUT to the
        // right gutter, down, then back IN to the destination so the path
        // never overlaps any non-related node.
        // Pick the side that has more room (default right, mirror for the
        // last column so we don't run off the canvas).
        const goRight = p.col < BRANCH_ORDER.length - 1;
        const sideX = fromX + (goRight ? SIDE_OFFSET : -SIDE_OFFSET);
        const exitY = fromY + 16;
        const enterY = toY - 16;
        d = [
          `M ${fromX} ${fromY}`,
          // Out of the bottom, bend horizontally to the side
          `C ${fromX} ${exitY}, ${sideX} ${exitY}, ${sideX} ${exitY + 12}`,
          // Straight down the gutter past the intermediate nodes
          `L ${sideX} ${enterY - 12}`,
          // Back into the top of the destination
          `C ${sideX} ${enterY}, ${toX} ${enterY}, ${toX} ${toY}`,
        ].join(" ");
      } else {
        // Adjacent edge (cross-column or only 1 row apart) — keep the simple
        // S-curve that already reads cleanly.
        const midY = (fromY + toY) / 2;
        d = `M ${fromX} ${fromY} C ${fromX} ${midY}, ${toX} ${midY}, ${toX} ${toY}`;
      }
      const highlighted =
        focusId !== null && (p.node.id === focusId || prereqId === focusId);
      out.push({
        d,
        fromOwned: isUnlocked(prereqId),
        toOwned: isUnlocked(p.node.id),
        highlighted,
      });
    }
  }
  return out;
});

// ─────────────── Branch progress + tower stats ───────────────
const branchProgress = computed(() =>
  BRANCH_ORDER.map((b) => {
    const all = TECH_NODES.filter((n) => n.branch === b);
    const got = all.filter((n) => isUnlocked(n.id)).length;
    return {
      branch: b,
      meta: TECH_BRANCH_META[b],
      got,
      total: all.length,
      pct: all.length > 0 ? got / all.length : 0,
    };
  }),
);

const stats = computed(() => {
  const mods = computeTechModifiers(game.state.unlockedNodes ?? []);
  return {
    rooms: mods.unlockedRooms.size,
    research: (game.state.unlockedNodes ?? []).length,
    total: TECH_NODES.length,
  };
});

// ─────────────── Downstream preview ───────────────
const downstreamOf = computed(() => {
  if (!selectedNode.value) return [] as TechNode[];
  const id = selectedNode.value.id;
  return TECH_NODES.filter((n) => n.prereqs.includes(id));
});

// ─────────────── Sparkle anchors (decorative) ───────────────
const sparkleAnchors = computed(() => {
  // Pick all "available" nodes — we render a subtle sparkle near each so the
  // graph has a "what can I research right now?" pulse.
  return positioned.value.filter((p) => isAvailable(p.node));
});

// ─────────────── Keyboard ───────────────
function onKey(e: KeyboardEvent) {
  if (!ui.showTechTree) return;
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
  if (e.key === "Escape") {
    e.preventDefault();
    close();
  } else if (e.key === "Enter" && selectedNode.value && isAvailable(selectedNode.value)) {
    e.preventDefault();
    research();
  }
}
onMounted(() => window.addEventListener("keydown", onKey));
onUnmounted(() => window.removeEventListener("keydown", onKey));
</script>

<template>
  <template v-if="ui.showTechTree">
    <div class="tech-scrim" @click="close"></div>
    <section class="tech-panel" role="dialog" aria-label="Tech-Tree" @click.stop>
      <!-- ─── Header ─── -->
      <header class="tech-panel__header">
        <div class="tech-panel__title">
          <span class="tech-panel__sigil">⚛</span>
          <div class="tech-panel__title-text">
            <h2>Tech-Tree</h2>
            <small>Forschung · Architektur · Imperium</small>
          </div>
        </div>

        <div class="tech-branches-progress">
          <div
            v-for="b in branchProgress"
            :key="b.branch"
            class="tech-branch-chip"
            role="button"
            tabindex="0"
            :style="{ '--branch-color': b.meta.color }"
            :title="`${b.meta.label}: ${b.got}/${b.total} erforscht — klicken springt zum Zweig`"
            @click="scrollToBranch(b.branch)"
            @keydown.enter.stop="scrollToBranch(b.branch)"
          >
            <span class="tech-branch-chip__dot"></span>
            <span class="tech-branch-chip__label">{{ b.meta.label }}</span>
            <span class="tech-branch-chip__count">{{ b.got }}/{{ b.total }}</span>
            <span class="tech-branch-chip__bar">
              <span :style="{ width: `${b.pct * 100}%` }"></span>
            </span>
          </div>
        </div>

        <div class="tech-panel__stats">
          <div class="tech-stat tech-stat--big">
            <small>Tech-Punkte</small>
            <strong>{{ points }}</strong>
          </div>
          <div class="tech-stat">
            <small>Erforscht</small>
            <strong>{{ stats.research }}<span class="tech-stat__total">/{{ stats.total }}</span></strong>
          </div>
        </div>

        <button class="tech-panel__close" @click="close" title="schliessen (Esc)">×</button>
      </header>

      <div class="tech-panel__body">
        <!-- ─── Tree column ─── -->
        <div class="tech-graph-wrap">
          <div ref="graphScroll" class="tech-graph-scroll">
            <svg
              :width="layoutWidth"
              :height="layoutHeight"
              class="tech-graph-svg"
              :viewBox="`0 0 ${layoutWidth} ${layoutHeight}`"
            >
              <defs>
                <linearGradient
                  v-for="h in colHeaders"
                  :id="`tech-bg-${h.branch}`"
                  :key="`grad-${h.branch}`"
                  x1="0" y1="0" x2="0" y2="1"
                >
                  <stop offset="0%" :stop-color="h.meta.color" stop-opacity="0.06" />
                  <stop offset="100%" :stop-color="h.meta.color" stop-opacity="0" />
                </linearGradient>
                <radialGradient id="tech-sparkle-glow">
                  <stop offset="0%" stop-color="#f5c451" stop-opacity="0.9" />
                  <stop offset="100%" stop-color="#f5c451" stop-opacity="0" />
                </radialGradient>
                <filter id="tech-glow" x="-50%" y="-50%" width="200%" height="200%">
                  <feGaussianBlur stdDeviation="3" result="b" />
                  <feMerge>
                    <feMergeNode in="b"/>
                    <feMergeNode in="SourceGraphic"/>
                  </feMerge>
                </filter>
              </defs>

              <!-- Per-branch column backdrops -->
              <g class="tech-bg-cols">
                <rect
                  v-for="h in colHeaders"
                  :key="`bg-${h.branch}`"
                  :x="h.bgX"
                  y="0"
                  :width="h.bgW"
                  :height="layoutHeight"
                  :fill="`url(#tech-bg-${h.branch})`"
                />
              </g>

              <!-- Column header strip — rendered as foreignObject so we can use rich HTML/CSS -->
              <foreignObject
                v-for="h in colHeaders"
                :key="`head-${h.branch}`"
                :x="h.bgX + 6"
                y="14"
                :width="h.bgW - 12"
                height="52"
              >
                <div
                  xmlns="http://www.w3.org/1999/xhtml"
                  class="tech-col-head"
                  :style="{ '--branch-color': h.meta.color }"
                  :title="h.meta.blurb"
                >
                  <span class="tech-col-head__dot"></span>
                  <span class="tech-col-head__label">{{ h.meta.label }}</span>
                </div>
              </foreignObject>

              <!-- Connectors
                   When a node is hovered we add `tech-connectors--hovering`
                   to the parent <g>; CSS then drops every non-focus line to
                   ~3% opacity so the player only sees the connections that
                   actually involve the hovered node. -->
              <g :class="['tech-connectors', { 'tech-connectors--hovering': hoveredId !== null }]">
                <path
                  v-for="(c, i) in connectors"
                  :key="i"
                  :d="c.d"
                  :class="[
                    'tech-connector',
                    c.toOwned ? 'tech-connector--owned' : '',
                    !c.toOwned && c.fromOwned ? 'tech-connector--ready' : '',
                    !c.fromOwned ? 'tech-connector--dim' : '',
                    c.highlighted ? 'tech-connector--focus' : '',
                  ]"
                />
              </g>

              <!-- Sparkle layer for available nodes -->
              <g class="tech-sparkles">
                <g
                  v-for="p in sparkleAnchors"
                  :key="`spk-${p.node.id}`"
                  :transform="`translate(${p.cx + NODE_W / 2 - 8}, ${p.cy - NODE_H / 2 + 8})`"
                  class="tech-sparkle"
                >
                  <circle r="9" fill="url(#tech-sparkle-glow)" />
                  <text class="tech-sparkle__icon" y="3" text-anchor="middle">✦</text>
                </g>
              </g>

              <!-- Nodes
                   We wrap each node in two <g>s: the OUTER one owns the
                   positional `translate(cx, cy)` (do NOT touch with CSS), the
                   INNER one is the hover/animation surface (lift, scale).
                   Mixing the two on a single <g> made nodes fly to (0,0)
                   the moment :hover replaced the SVG transform attribute. -->
              <g
                v-for="p in positioned"
                :key="p.node.id"
                :transform="`translate(${p.cx}, ${p.cy})`"
                :class="['tech-node-group', { 'tech-node-group--selected': selectedId === p.node.id }]"
                tabindex="0"
                @click="pick(p.node.id)"
                @mouseenter="hoveredId = p.node.id"
                @mouseleave="hoveredId = null"
                @keydown.enter="pick(p.node.id)"
                @keydown.space.prevent="pick(p.node.id)"
              >
               <g class="tech-node-inner">
                <rect
                  class="tech-node"
                  :class="nodeStateClass(p.node)"
                  :style="{ '--branch-color': TECH_BRANCH_META[p.node.branch].color }"
                  :x="-(NODE_W / 2)"
                  :y="-(NODE_H / 2)"
                  :width="NODE_W"
                  :height="NODE_H"
                  rx="12"
                />
                <!-- Owned check seal -->
                <g v-if="isUnlocked(p.node.id)" :transform="`translate(${NODE_W / 2 - 14}, ${-(NODE_H / 2) + 14})`">
                  <circle r="9" fill="#f5c451" />
                  <text y="3" text-anchor="middle" font-size="11" fill="#0a0e1c" font-weight="700">✓</text>
                </g>
                <!-- Icon — anchored center inside its own 32px column so emojis
                     (which are wider than the same fontSize text glyphs) never
                     bleed into the title text. -->
                <text class="tech-node__icon" :x="-(NODE_W / 2) + 22" y="6" text-anchor="middle">
                  {{ p.node.icon ?? "◆" }}
                </text>
                <!-- Title -->
                <text class="tech-node__title" :x="-(NODE_W / 2) + 46" y="-4">
                  {{ p.node.title }}
                </text>
                <!-- Tier · cost line -->
                <text class="tech-node__meta" :x="-(NODE_W / 2) + 46" y="14">
                  <tspan class="tech-node__tier">T{{ p.node.tier }}</tspan>
                  <tspan dx="6">·</tspan>
                  <tspan v-if="isUnlocked(p.node.id)" class="tech-node__check" dx="6">erforscht</tspan>
                  <tspan v-else dx="6">{{ p.node.cost }} TP</tspan>
                </text>
               </g>
              </g>
            </svg>
          </div>
        </div>

        <!-- ─── Side detail ─── -->
        <aside class="tech-detail">
          <template v-if="selectedNode">
            <div
              class="tech-detail__branch"
              :style="{ '--branch-color': TECH_BRANCH_META[selectedNode.branch].color }"
            >
              <span class="tech-detail__branch-dot"></span>
              {{ TECH_BRANCH_META[selectedNode.branch].label }}
              <span class="tech-detail__tier">· Tier {{ selectedNode.tier }}</span>
            </div>

            <div class="tech-detail__heading">
              <span class="tech-detail__icon">{{ selectedNode.icon ?? "◆" }}</span>
              <h3 class="tech-detail__title">{{ selectedNode.title }}</h3>
            </div>
            <p class="tech-detail__blurb">{{ selectedNode.blurb }}</p>

            <div class="tech-detail__section">
              <small>Effekt</small>
              <ul class="tech-detail__effects">
                <li v-for="(e, i) in selectedNode.effects" :key="i">
                  <span class="tech-detail__effect-icon">{{ effectIcon(e) }}</span>
                  <span>{{ effectLabel(e) }}</span>
                </li>
              </ul>
            </div>

            <div v-if="selectedNode.prereqs.length > 0" class="tech-detail__section">
              <small>Voraussetzungen</small>
              <ul class="tech-detail__prereqs">
                <li
                  v-for="pid in selectedNode.prereqs"
                  :key="pid"
                  :class="{ 'tech-prereq--met': isUnlocked(pid) }"
                  @click="pick(pid)"
                >
                  <span class="tech-prereq__check">{{ isUnlocked(pid) ? '✓' : '○' }}</span>
                  <span class="tech-prereq__icon">{{ getTechNode(pid)?.icon ?? '◆' }}</span>
                  <span class="tech-prereq__title">{{ getTechNode(pid)?.title ?? pid }}</span>
                </li>
              </ul>
            </div>

            <div v-if="downstreamOf.length > 0" class="tech-detail__section">
              <small>Schaltet weiter frei</small>
              <ul class="tech-detail__downstream">
                <li
                  v-for="ds in downstreamOf"
                  :key="ds.id"
                  @click="pick(ds.id)"
                >
                  <span class="tech-prereq__icon">{{ ds.icon ?? '◆' }}</span>
                  <span class="tech-prereq__title">{{ ds.title }}</span>
                  <span class="tech-detail__downstream-cost">{{ ds.cost }} TP</span>
                </li>
              </ul>
            </div>

            <div class="tech-detail__cost">
              <small>Kosten</small>
              <strong>{{ selectedNode.cost }} TP</strong>
              <span class="tech-detail__balance">
                · {{ points }} verfügbar
              </span>
            </div>

            <div class="tech-detail__cta">
              <button
                v-if="isUnlocked(selectedNode.id)"
                class="tech-btn tech-btn--owned"
                disabled
              >✓ Erforscht</button>
              <button
                v-else-if="!isPrereqMet(selectedNode)"
                class="tech-btn"
                disabled
              >Voraussetzungen fehlen</button>
              <button
                v-else-if="points < selectedNode.cost"
                class="tech-btn"
                disabled
              >Zu wenig Tech-Punkte</button>
              <button
                v-else
                class="tech-btn tech-btn--primary"
                @click="research"
              >
                <span>Erforschen</span>
                <span class="tech-btn__cost">{{ selectedNode.cost }} TP</span>
              </button>
            </div>

            <p class="tech-detail__hint">
              ⓘ Tech-Punkte verdienst du mit Zielen (1–4 TP) und Stern-Aufstiegen (4–16 TP). Dazu kommt alle zwei Tage 1 TP Forschungsbudget.
              Du kannst die Reihenfolge der Forschung jederzeit ändern, aber nicht zurücksetzen.
            </p>
          </template>
          <template v-else>
            <p class="tech-detail__empty">Wähle einen Knoten links, um Details zu sehen.</p>
          </template>
        </aside>
      </div>
    </section>
  </template>
</template>

<style scoped>
/* ─── Scrim + Panel shell ─── */
.tech-scrim {
  position: fixed;
  inset: 0;
  background: rgba(4, 6, 14, 0.82);
  backdrop-filter: blur(6px);
  z-index: 60;
  animation: tech-fade-in 220ms cubic-bezier(0.22, 1, 0.36, 1);
}
.tech-panel {
  position: fixed;
  inset: 3vh 3vw;
  z-index: 61;
  background:
    radial-gradient(1400px 700px at 18% -12%, rgba(245, 196, 81, 0.10), transparent 60%),
    radial-gradient(1100px 600px at 95% 110%, rgba(124, 216, 232, 0.06), transparent 60%),
    radial-gradient(700px 400px at 50% 50%, rgba(157, 230, 168, 0.025), transparent 80%),
    rgba(10, 14, 28, 0.98);
  border: 1px solid rgba(245, 196, 81, 0.28);
  border-radius: 20px;
  box-shadow:
    0 30px 80px -20px rgba(0, 0, 0, 0.7),
    inset 0 1px 0 rgba(255, 255, 255, 0.05),
    0 0 64px -32px rgba(245, 196, 81, 0.4);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  color: #f5f5f0;
  animation: tech-pop-in 320ms cubic-bezier(0.22, 1, 0.36, 1);
}
@keyframes tech-fade-in { from { opacity: 0 } to { opacity: 1 } }
@keyframes tech-pop-in {
  from { opacity: 0; transform: translateY(10px) scale(0.985); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

/* ─── Header ─── */
.tech-panel__header {
  position: relative;
  display: grid;
  grid-template-columns: auto 1fr auto auto;
  align-items: center;
  gap: 26px;
  padding: 16px 22px 14px;
  border-bottom: 1px solid rgba(245, 196, 81, 0.12);
  background: linear-gradient(180deg, rgba(245, 196, 81, 0.03), transparent);
}
.tech-panel__header::after {
  content: "";
  position: absolute;
  left: 16px;
  right: 16px;
  bottom: -1px;
  height: 2px;
  background: linear-gradient(
    90deg,
    transparent 0%,
    rgba(245, 196, 81, 0.4) 50%,
    transparent 100%
  );
}
.tech-panel__title { display: flex; align-items: center; gap: 14px; }
.tech-panel__sigil {
  font-size: 26px;
  color: #f5c451;
  filter: drop-shadow(0 0 10px rgba(245, 196, 81, 0.55));
  animation: tech-sigil-spin 12s linear infinite;
}
@keyframes tech-sigil-spin { to { transform: rotate(360deg); } }
.tech-panel__title-text h2 {
  margin: 0;
  font-size: 22px;
  letter-spacing: 0.06em;
  font-weight: 600;
  color: #f5c451;
  text-shadow: 0 0 18px rgba(245, 196, 81, 0.35);
}
.tech-panel__title-text small {
  display: block;
  margin-top: 2px;
  font-size: 10px;
  letter-spacing: 0.32em;
  text-transform: uppercase;
  color: rgba(245, 245, 240, 0.45);
}

/* Branch progress chips */
.tech-branches-progress {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  justify-content: center;
}
.tech-branch-chip { cursor: pointer; transition: border-color 160ms ease, transform 160ms ease; }
.tech-branch-chip:hover { border-color: var(--branch-color); transform: translateY(-1px); }
.tech-graph-scroll {
  mask-image: linear-gradient(to right, #000 calc(100% - 48px), transparent);
}
.tech-branch-chip {
  display: grid;
  grid-template-columns: 8px auto auto;
  grid-template-rows: auto auto;
  column-gap: 7px;
  align-items: center;
  padding: 4px 10px 5px;
  background: rgba(20, 26, 44, 0.7);
  border: 1px solid color-mix(in oklab, var(--branch-color) 30%, transparent);
  border-radius: 10px;
  font-size: 10.5px;
  letter-spacing: 0.04em;
  min-width: 110px;
}
.tech-branch-chip__dot {
  grid-row: 1 / span 2;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--branch-color);
  box-shadow: 0 0 8px var(--branch-color);
}
.tech-branch-chip__label {
  grid-row: 1;
  text-transform: uppercase;
  font-weight: 500;
  color: rgba(245, 245, 240, 0.78);
  letter-spacing: 0.12em;
  font-size: 9.5px;
}
.tech-branch-chip__count {
  grid-row: 1;
  font-family: var(--font-mono, "JetBrains Mono", monospace);
  font-size: 10px;
  color: var(--branch-color);
  font-weight: 600;
  margin-left: 6px;
}
.tech-branch-chip__bar {
  grid-row: 2;
  grid-column: 2 / span 2;
  display: block;
  width: 100%;
  height: 3px;
  background: rgba(255, 255, 255, 0.06);
  border-radius: 2px;
  overflow: hidden;
}
.tech-branch-chip__bar > span {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, var(--branch-color) 0%, color-mix(in oklab, var(--branch-color) 55%, white) 100%);
  box-shadow: 0 0 6px var(--branch-color);
  transition: width 360ms cubic-bezier(0.22, 1, 0.36, 1);
}

/* Stats */
.tech-panel__stats {
  display: flex;
  gap: 22px;
  align-items: stretch;
}
.tech-stat {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  font-family: var(--font-mono, "JetBrains Mono", monospace);
}
.tech-stat--big strong {
  font-size: 22px;
  text-shadow: 0 0 18px rgba(245, 196, 81, 0.5);
}
.tech-stat small {
  font-size: 9.5px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: rgba(245, 245, 240, 0.5);
}
.tech-stat strong {
  font-size: 18px;
  font-weight: 600;
  color: #f5c451;
}
.tech-stat__total {
  font-size: 11px;
  color: rgba(245, 245, 240, 0.4);
}

.tech-panel__close {
  background: none;
  color: rgba(245, 245, 240, 0.65);
  border: 1px solid rgba(245, 196, 81, 0.18);
  width: 36px;
  height: 36px;
  border-radius: 10px;
  font-size: 22px;
  line-height: 1;
  cursor: pointer;
  transition: all 180ms ease;
}
.tech-panel__close:hover {
  border-color: rgba(245, 196, 81, 0.55);
  color: #f5c451;
  transform: rotate(90deg);
}

/* ─── Body grid ─── */
.tech-panel__body {
  flex: 1;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 380px;
  overflow: hidden;
}

/* ─── Graph ─── */
.tech-graph-wrap {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-right: 1px solid rgba(245, 196, 81, 0.12);
  position: relative;
}
.tech-graph-wrap::before {
  /* subtle starfield/grid texture */
  content: "";
  position: absolute;
  inset: 0;
  background-image:
    radial-gradient(rgba(245, 196, 81, 0.05) 1px, transparent 1px);
  background-size: 36px 36px;
  background-position: -3px -3px;
  pointer-events: none;
  opacity: 0.55;
}
/* Right-edge fade telegraphs that the graph scrolls horizontally. */
.tech-graph-wrap::after {
  content: "";
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 64px;
  background: linear-gradient(90deg, transparent 0%, rgba(10, 14, 28, 0.85) 100%);
  pointer-events: none;
  z-index: 2;
}
.tech-graph-scroll {
  overflow: auto;
  padding: 12px 0 32px;
  flex: 1;
  position: relative;
  scrollbar-width: thin;
  scrollbar-color: rgba(245, 196, 81, 0.3) transparent;
}
.tech-graph-scroll::-webkit-scrollbar { width: 8px; height: 8px; }
.tech-graph-scroll::-webkit-scrollbar-thumb {
  background: rgba(245, 196, 81, 0.25);
  border-radius: 4px;
}
.tech-graph-scroll::-webkit-scrollbar-thumb:hover { background: rgba(245, 196, 81, 0.5); }
.tech-graph-svg {
  display: block;
  margin: 0 auto;
  user-select: none;
}

/* SVG-rendered column headers via foreignObject */
.tech-col-head {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6px 10px;
  background: linear-gradient(180deg, color-mix(in oklab, var(--branch-color) 18%, rgba(20, 26, 44, 0.85)) 0%, rgba(20, 26, 44, 0.7) 100%);
  border: 1px solid color-mix(in oklab, var(--branch-color) 35%, transparent);
  border-radius: 10px;
  font-size: 11px;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: rgba(245, 245, 240, 0.95);
  font-weight: 600;
  height: 30px;
  box-sizing: border-box;
}
.tech-col-head__dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--branch-color);
  box-shadow: 0 0 12px var(--branch-color), 0 0 4px var(--branch-color);
}

/* Connectors */
.tech-connector {
  fill: none;
  stroke: rgba(245, 196, 81, 0.16);
  stroke-width: 1.6;
  opacity: 1;
  transition: stroke 220ms ease, stroke-width 220ms ease, opacity 220ms ease;
}
.tech-connector--owned {
  stroke: rgba(245, 196, 81, 0.85);
  stroke-width: 2.4;
  filter: drop-shadow(0 0 4px rgba(245, 196, 81, 0.5));
}
.tech-connector--ready {
  stroke: rgba(245, 196, 81, 0.55);
  stroke-dasharray: 5 5;
  animation: tech-dash 1.4s linear infinite;
}
.tech-connector--dim { stroke: rgba(255, 255, 255, 0.06); }
.tech-connector--focus {
  stroke: #ffd97a !important;
  stroke-width: 3.4 !important;
  opacity: 1 !important;
  filter: drop-shadow(0 0 8px rgba(245, 196, 81, 0.85));
  animation: tech-focus-pulse 1.6s ease-in-out infinite;
}
@keyframes tech-dash { to { stroke-dashoffset: -20; } }
@keyframes tech-focus-pulse {
  0%, 100% { filter: drop-shadow(0 0 6px rgba(245, 196, 81, 0.6)); }
  50%      { filter: drop-shadow(0 0 12px rgba(245, 196, 81, 0.95)); }
}

/* When any node is hovered, drop every non-focused connector to a whisper
   so the highlighted in/out connections clearly belong to the hovered node.
   Without this, the network of dim default lines competes with the focus
   stroke and the player can't tell which lines actually relate to the
   hovered node. */
.tech-connectors--hovering .tech-connector:not(.tech-connector--focus) {
  opacity: 0.08;
}

/* Sparkles */
.tech-sparkle { animation: tech-spk 2.4s ease-in-out infinite; }
.tech-sparkle__icon {
  fill: #f5c451;
  font-size: 11px;
  pointer-events: none;
  text-shadow: 0 0 6px rgba(245, 196, 81, 0.8);
}
@keyframes tech-spk {
  0%, 100% { opacity: 0.45; transform-origin: center; }
  50% { opacity: 1; }
}

/* Nodes
   The OUTER .tech-node-group is positioned via the SVG `transform`
   attribute (translate cx/cy). We must NEVER apply CSS transforms to it,
   or the CSS rule replaces the SVG attribute and the node jumps to (0,0).
   All hover/scale animation lives on .tech-node-inner instead. */
.tech-node-group {
  cursor: pointer;
}
.tech-node-group:focus { outline: none; }
.tech-node-inner {
  transform-box: fill-box;
  transform-origin: center;
  transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1),
              filter 200ms ease;
}
.tech-node-group:hover .tech-node-inner { transform: scale(1.04); }
.tech-node-group:hover .tech-node { filter: brightness(1.18); }
.tech-node-group--selected .tech-node {
  stroke: #f5c451 !important;
  stroke-width: 2.2;
  filter: drop-shadow(0 0 12px rgba(245, 196, 81, 0.7));
}

.tech-node {
  fill: rgba(18, 24, 42, 0.95);
  stroke: var(--branch-color);
  stroke-opacity: 0.5;
  stroke-width: 1.6;
  transition: filter 200ms ease, stroke-opacity 200ms ease;
}
.tech-node--locked {
  fill: rgba(15, 18, 30, 0.9);
  stroke-opacity: 0.18;
}
.tech-node--unaffordable {
  stroke-opacity: 0.4;
  fill: rgba(20, 26, 44, 0.9);
}
.tech-node--available {
  stroke-opacity: 1;
  fill: rgba(28, 38, 64, 0.95);
  filter: drop-shadow(0 0 8px var(--branch-color));
  animation: tech-pulse 2.6s ease-in-out infinite;
}
.tech-node--owned {
  fill: linear-gradient(180deg, rgba(40, 56, 92, 1) 0%, rgba(28, 38, 64, 1) 100%);
  /* SVG fill doesn't accept gradient string — fall back to solid + ::before is not available;
     keep solid fill, decorate via stroke + glow */
  fill: rgba(38, 52, 84, 0.96);
  stroke: #f5c451;
  stroke-opacity: 0.95;
  filter: drop-shadow(0 0 6px rgba(245, 196, 81, 0.45));
}
@keyframes tech-pulse {
  0%, 100% { filter: drop-shadow(0 0 4px var(--branch-color)); }
  50% { filter: drop-shadow(0 0 14px var(--branch-color)); }
}

.tech-node__icon {
  font-size: 19px;
  fill: #f5f5f0;
  pointer-events: none;
}
.tech-node__title {
  fill: #f5f5f0;
  font-size: 12.5px;
  font-weight: 600;
  pointer-events: none;
  letter-spacing: 0.01em;
}
.tech-node--locked + text,
.tech-node--locked ~ text { fill: rgba(245, 245, 240, 0.45); }
.tech-node__meta {
  font-size: 10.5px;
  font-family: var(--font-mono, "JetBrains Mono", monospace);
  fill: rgba(245, 245, 240, 0.55);
  pointer-events: none;
}
.tech-node__tier { fill: var(--branch-color); }
.tech-node__check { fill: #9de6a8; }

/* ─── Detail panel ─── */
.tech-detail {
  padding: 20px 22px 24px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  overflow-y: auto;
  background: linear-gradient(180deg, rgba(20, 26, 44, 0.0), rgba(20, 26, 44, 0.4) 100%);
  scrollbar-width: thin;
  scrollbar-color: rgba(245, 196, 81, 0.3) transparent;
}
.tech-detail::-webkit-scrollbar { width: 8px; }
.tech-detail::-webkit-scrollbar-thumb {
  background: rgba(245, 196, 81, 0.2);
  border-radius: 4px;
}
.tech-detail__empty {
  font-size: 12px;
  color: rgba(245, 245, 240, 0.5);
  font-style: italic;
}
.tech-detail__branch {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 10px;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: rgba(245, 245, 240, 0.62);
  padding: 4px 10px;
  background: color-mix(in oklab, var(--branch-color) 8%, rgba(20, 26, 44, 0.4));
  border: 1px solid color-mix(in oklab, var(--branch-color) 35%, transparent);
  border-radius: 8px;
  align-self: flex-start;
}
.tech-detail__branch-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--branch-color);
  box-shadow: 0 0 10px var(--branch-color);
}
.tech-detail__tier { color: rgba(245, 245, 240, 0.42); margin-left: 4px; }
.tech-detail__heading {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 4px;
}
.tech-detail__icon {
  font-size: 32px;
  filter: drop-shadow(0 0 10px rgba(245, 196, 81, 0.4));
}
.tech-detail__title {
  margin: 0;
  font-size: 22px;
  letter-spacing: 0.01em;
  color: #f5c451;
  font-weight: 600;
  line-height: 1.2;
}
.tech-detail__blurb {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: rgba(245, 245, 240, 0.82);
}
.tech-detail__section {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 0;
  border-top: 1px solid rgba(255, 255, 255, 0.05);
}
.tech-detail__section small {
  font-size: 9.5px;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: rgba(245, 245, 240, 0.45);
}
.tech-detail__effects { list-style: none; margin: 0; padding: 0; }
.tech-detail__effects li {
  font-size: 12.5px;
  line-height: 1.5;
  color: #f5f5f0;
  padding: 5px 0;
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.tech-detail__effect-icon {
  font-size: 14px;
  filter: drop-shadow(0 0 4px rgba(245, 196, 81, 0.5));
}
.tech-detail__prereqs,
.tech-detail__downstream {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.tech-detail__prereqs li,
.tech-detail__downstream li {
  font-size: 12px;
  color: rgba(245, 245, 240, 0.7);
  padding: 5px 8px;
  border-radius: 6px;
  cursor: pointer;
  display: flex;
  gap: 8px;
  align-items: center;
  transition: background 150ms ease;
}
.tech-detail__prereqs li:hover,
.tech-detail__downstream li:hover {
  background: rgba(245, 196, 81, 0.07);
  color: #f5c451;
}
.tech-prereq--met { color: #9de6a8; }
.tech-prereq__check {
  font-family: var(--font-mono, "JetBrains Mono", monospace);
  width: 14px;
  text-align: center;
}
.tech-prereq__icon { font-size: 14px; }
.tech-prereq__title { flex: 1; }
.tech-detail__downstream-cost {
  font-family: var(--font-mono, "JetBrains Mono", monospace);
  font-size: 10.5px;
  color: rgba(245, 196, 81, 0.85);
}

.tech-detail__cost {
  margin-top: auto;
  padding: 12px 14px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  display: flex;
  align-items: baseline;
  gap: 10px;
  background: rgba(245, 196, 81, 0.04);
  border-radius: 8px;
}
.tech-detail__cost small {
  font-size: 9.5px;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: rgba(245, 245, 240, 0.5);
}
.tech-detail__cost strong {
  font-size: 18px;
  font-family: var(--font-mono, "JetBrains Mono", monospace);
  color: #f5c451;
  text-shadow: 0 0 14px rgba(245, 196, 81, 0.3);
}
.tech-detail__balance {
  font-size: 11px;
  color: rgba(245, 245, 240, 0.55);
  font-family: var(--font-mono, "JetBrains Mono", monospace);
}

.tech-detail__cta { display: flex; }
.tech-btn {
  flex: 1;
  padding: 13px 16px;
  background: rgba(20, 26, 44, 0.7);
  color: rgba(245, 245, 240, 0.65);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 10px;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.05em;
  cursor: pointer;
  transition: all 200ms cubic-bezier(0.22, 1, 0.36, 1);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
}
.tech-btn:disabled { cursor: not-allowed; opacity: 0.55; }
.tech-btn__cost {
  font-family: var(--font-mono, "JetBrains Mono", monospace);
  font-size: 11.5px;
  padding: 2px 8px;
  background: rgba(0, 0, 0, 0.18);
  border-radius: 6px;
}
.tech-btn--primary {
  background: linear-gradient(180deg, #f5c451 0%, #d49a2c 100%);
  color: #0a0e1c;
  border-color: rgba(245, 196, 81, 0.6);
  box-shadow:
    0 6px 18px -8px rgba(245, 196, 81, 0.7),
    0 0 24px -8px rgba(245, 196, 81, 0.5);
  text-transform: uppercase;
  letter-spacing: 0.14em;
}
.tech-btn--primary:hover:not(:disabled) {
  filter: brightness(1.1);
  transform: translateY(-1px);
  box-shadow: 0 10px 24px -8px rgba(245, 196, 81, 0.9);
}
.tech-btn--owned {
  background: rgba(45, 64, 50, 0.9);
  color: #9de6a8;
  border-color: rgba(157, 230, 168, 0.4);
}
.tech-detail__hint {
  margin: 0;
  font-size: 10.5px;
  color: rgba(245, 245, 240, 0.42);
  line-height: 1.6;
  font-style: italic;
}
</style>
