<script setup lang="ts">
/**
 * MobileTechSheet — touch-first redesign of the tech tree.
 *
 * Pattern (2026 mobile):
 *   • Header chip with TP available + tower-wide research progress
 *   • Horizontal branch chips (Alle | Handel | Wohnen | …) — scroll-snap
 *   • Vertical list of node cards, grouped by Tier
 *   • Tap a card → inline accordion expand with full detail + research CTA
 *   • Card state: owned (gold check), available (sparkle pulse), locked (gray)
 *
 * The desktop SVG-DAG view (`TechTreePanel.vue`) is intentionally suppressed
 * on mobile — the spatial layout doesn't survive 393 px width. Prereqs and
 * downstream nodes still appear, but as tappable chips inside the expanded
 * detail card so the player can navigate the graph linearly.
 */
import {
  TECH_BRANCH_META,
  TECH_NODES,
  computeTechModifiers,
  getTechNode,
  type TechBranch,
  type TechEffect,
  type TechNode,
} from "@vibescraper/shared";
import { computed, nextTick, ref, watch } from "vue";
import { useGameStore } from "../../stores/game.js";
import MobileSheet from "./MobileSheet.vue";

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ (e: "close"): void }>();

const game = useGameStore();

const ROOM_LABEL: Record<string, string> = {
  lobby: "Lobby", office: "Büro", condo: "Condo", hotel: "Hotel",
  restaurant: "Restaurant", shop: "Shop", housekeeping: "Housekeeping",
  security: "Security", cinema: "Kino", "party-hall": "Ballroom",
  metro: "Metro", cathedral: "Cathedral", stairs: "Treppe",
  "elevator-shaft": "Aufzug", "rooftop-garden": "Rooftop-Garten",
  coworking: "Coworking", "data-center": "Datacenter",
  "ev-charger": "EV-Charger", warehouse: "Lager", gym: "Fitness",
  cafe: "Café", library: "Bibliothek", clinic: "Klinik",
  "rooftop-bar": "Rooftop-Bar", "yoga-studio": "Yoga", "podcast-studio": "Podcast",
  "art-gallery": "Galerie",
};

const BRANCH_ORDER: TechBranch[] = [
  "commerce", "residential", "hospitality", "tech", "culture", "operations", "underground",
];

// 'all' = no branch filter — useful as a default landing state.
const activeBranch = ref<TechBranch | "all">("all");
const expandedId = ref<string | null>(null);

// When the sheet opens reset to a useful starting view: pick the first
// available (researchable now) node so the player sees their next move.
watch(
  () => props.open,
  (open) => {
    if (!open) return;
    expandedId.value = null;
    const next = TECH_NODES.find(
      (n) => !isUnlocked(n.id) && isPrereqMet(n) && points.value >= n.cost,
    );
    if (next) {
      activeBranch.value = next.branch;
      expandedId.value = next.id;
    } else {
      activeBranch.value = "all";
    }
  },
);

const unlocked = computed(() => new Set(game.state.unlockedNodes ?? []));
const points = computed(() => game.state.techPoints ?? 0);

function isUnlocked(id: string) { return unlocked.value.has(id); }
function isPrereqMet(node: TechNode) {
  for (const p of node.prereqs) if (!isUnlocked(p)) return false;
  return true;
}
function isAvailable(node: TechNode) {
  return !isUnlocked(node.id) && isPrereqMet(node) && points.value >= node.cost;
}
function nodeStateLabel(node: TechNode) {
  if (isUnlocked(node.id)) return "geforscht";
  if (!isPrereqMet(node)) return "gesperrt";
  if (points.value < node.cost) return "zu teuer";
  return "verfügbar";
}
function nodeStateClass(node: TechNode) {
  if (isUnlocked(node.id)) return "owned";
  if (!isPrereqMet(node)) return "locked";
  if (points.value < node.cost) return "expensive";
  return "available";
}

const branchProgress = computed(() =>
  BRANCH_ORDER.map((b) => {
    const all = TECH_NODES.filter((n) => n.branch === b);
    const got = all.filter((n) => isUnlocked(n.id)).length;
    return {
      branch: b,
      meta: TECH_BRANCH_META[b],
      got,
      total: all.length,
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

// Filter + group by tier.
const visibleNodes = computed(() => {
  const filtered =
    activeBranch.value === "all"
      ? TECH_NODES
      : TECH_NODES.filter((n) => n.branch === activeBranch.value);
  // Group by tier; within tier sort by id for stability.
  const tiers = new Map<number, TechNode[]>();
  for (const n of filtered) {
    if (!tiers.has(n.tier)) tiers.set(n.tier, []);
    tiers.get(n.tier)!.push(n);
  }
  for (const arr of tiers.values()) arr.sort((a, b) => a.id.localeCompare(b.id));
  return [...tiers.entries()].sort((a, b) => a[0] - b[0]);
});

function effectIcon(e: TechEffect) {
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
function effectLabel(e: TechEffect) {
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
      return `+${e.bonus} Glück · Tower-weit`;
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
      return `+1 Kabine ab Schacht-Höhe ${e.minChainLength}`;
  }
}
function categoryLabel(c: string) {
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

function downstreamOf(node: TechNode): TechNode[] {
  return TECH_NODES.filter((n) => n.prereqs.includes(node.id));
}

function toggleExpand(id: string) {
  expandedId.value = expandedId.value === id ? null : id;
  // Scroll the freshly-expanded card into view so the player sees the CTA.
  nextTick(() => {
    if (!expandedId.value) return;
    const el = document.querySelector<HTMLElement>(`[data-node-id="${id}"]`);
    el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
}

function jumpToNode(id: string) {
  const node = getTechNode(id);
  if (!node) return;
  activeBranch.value = node.branch;
  expandedId.value = id;
  nextTick(() => {
    const el = document.querySelector<HTMLElement>(`[data-node-id="${id}"]`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  });
}

function research(node: TechNode) {
  game.research(node.id);
  // After researching, leave the node expanded so the player sees the new
  // "geforscht" state. The watcher above won't fire (sheet still open).
}
</script>

<template>
  <MobileSheet
    :open="props.open"
    tall
    title="Forschung"
    :subtitle="`${stats.research}/${stats.total} Knoten · ${stats.rooms} Räume freigeschaltet`"
    @close="emit('close')"
  >
    <!-- Top: TP-chip + branch progress strip -->
    <div class="techm-header">
      <div :class="['techm-tp', { 'techm-tp--has': points > 0 }]">
        <span class="techm-tp__sigil">⚛</span>
        <span class="techm-tp__value">{{ points }}</span>
        <span class="techm-tp__label">TP</span>
      </div>
      <div class="techm-progress">
        <div class="techm-progress__bar">
          <span :style="{ width: `${(stats.research / stats.total) * 100}%` }"></span>
        </div>
        <small>{{ Math.round((stats.research / stats.total) * 100) }}% erforscht</small>
      </div>
    </div>

    <!-- Branch filter chips -->
    <div class="techm-branches" role="tablist">
      <button
        class="techm-branch"
        :class="{ 'techm-branch--active': activeBranch === 'all' }"
        role="tab"
        @click="activeBranch = 'all'"
      >
        <span>Alle</span>
        <small>{{ stats.research }}/{{ stats.total }}</small>
      </button>
      <button
        v-for="b in branchProgress"
        :key="b.branch"
        class="techm-branch"
        :class="{ 'techm-branch--active': activeBranch === b.branch }"
        :style="{ '--branch-color': b.meta.color }"
        role="tab"
        @click="activeBranch = b.branch"
      >
        <span class="techm-branch__dot"></span>
        <span class="techm-branch__label">{{ b.meta.label }}</span>
        <small class="techm-branch__count">{{ b.got }}/{{ b.total }}</small>
      </button>
    </div>

    <!-- Tier-grouped node list -->
    <ul class="techm-tiers">
      <li v-for="[tier, nodes] in visibleNodes" :key="tier" class="techm-tier">
        <h4 class="techm-tier__title">Tier {{ tier }}</h4>
        <ul class="techm-nodes">
          <li
            v-for="n in nodes"
            :key="n.id"
            class="techm-node"
            :class="[`techm-node--${nodeStateClass(n)}`, { 'techm-node--expanded': expandedId === n.id }]"
            :data-node-id="n.id"
            :style="{ '--branch-color': TECH_BRANCH_META[n.branch].color }"
          >
            <button class="techm-node__head" @click="toggleExpand(n.id)">
              <span class="techm-node__icon">
                <template v-if="isUnlocked(n.id)">✓</template>
                <template v-else-if="isAvailable(n)">{{ n.icon ?? "✦" }}</template>
                <template v-else-if="!isPrereqMet(n)">🔒</template>
                <template v-else>{{ n.icon ?? "·" }}</template>
              </span>
              <span class="techm-node__main">
                <strong>{{ n.title }}</strong>
                <small class="techm-node__state">{{ nodeStateLabel(n) }}</small>
              </span>
              <span class="techm-node__cost">
                <span class="techm-node__cost-sigil">⚛</span>
                <span class="techm-node__cost-value">{{ n.cost }}</span>
              </span>
            </button>

            <!-- Expanded detail -->
            <Transition name="techm-expand">
              <div v-if="expandedId === n.id" class="techm-node__body">
                <p class="techm-node__blurb">{{ n.blurb }}</p>

                <ul class="techm-effects">
                  <li v-for="(e, i) in n.effects" :key="i" class="techm-effect">
                    <span class="techm-effect__icon">{{ effectIcon(e) }}</span>
                    <span class="techm-effect__label">{{ effectLabel(e) }}</span>
                  </li>
                </ul>

                <!-- Prereqs (if locked) -->
                <div v-if="!isPrereqMet(n) && n.prereqs.length > 0" class="techm-deps">
                  <small>Vorausgesetzt</small>
                  <div class="techm-deps__chips">
                    <button
                      v-for="pid in n.prereqs"
                      :key="pid"
                      :class="['techm-dep-chip', { 'techm-dep-chip--owned': isUnlocked(pid) }]"
                      @click="jumpToNode(pid)"
                    >{{ getTechNode(pid)?.title ?? pid }}</button>
                  </div>
                </div>

                <!-- Downstream preview -->
                <div v-if="downstreamOf(n).length > 0" class="techm-deps">
                  <small>Schaltet weiter frei</small>
                  <div class="techm-deps__chips">
                    <button
                      v-for="d in downstreamOf(n)"
                      :key="d.id"
                      class="techm-dep-chip techm-dep-chip--downstream"
                      @click="jumpToNode(d.id)"
                    >{{ d.title }}</button>
                  </div>
                </div>

                <!-- Action -->
                <div class="techm-cta">
                  <template v-if="isUnlocked(n.id)">
                    <span class="techm-cta__owned">✓ bereits geforscht</span>
                  </template>
                  <template v-else-if="!isPrereqMet(n)">
                    <span class="techm-cta__locked">🔒 erst Voraussetzungen erforschen</span>
                  </template>
                  <template v-else-if="points < n.cost">
                    <span class="techm-cta__expensive">⚛ {{ n.cost - points }} TP fehlen</span>
                  </template>
                  <button v-else class="techm-cta__research" @click="research(n)">
                    <span>⚛</span> Erforschen ({{ n.cost }} TP)
                  </button>
                </div>
              </div>
            </Transition>
          </li>
        </ul>
      </li>
    </ul>
  </MobileSheet>
</template>

<style scoped>
.techm-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 4px 0 14px;
}
.techm-tp {
  display: flex;
  align-items: baseline;
  gap: 4px;
  padding: 8px 14px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--line-soft);
  border-radius: 12px;
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}
.techm-tp--has {
  background: var(--gold-fill-strong);
  border-color: var(--gold-line-strong);
  color: var(--c-accent);
  box-shadow: var(--gold-glow-soft);
  animation: tp-pulse 2.4s ease-in-out infinite;
}
@keyframes tp-pulse {
  0%, 100% { box-shadow: 0 0 14px -6px rgba(245, 196, 81, 0.35); }
  50% { box-shadow: 0 0 22px -4px rgba(245, 196, 81, 0.55); }
}
.techm-tp__sigil { font-size: 16px; line-height: 1; }
.techm-tp__value { font-size: 20px; font-weight: 600; letter-spacing: 0.02em; }
.techm-tp__label {
  font-family: var(--font-body);
  font-size: 9px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--c-text-mute);
}
.techm-progress {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.techm-progress__bar {
  height: 4px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.06);
  overflow: hidden;
}
.techm-progress__bar span {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, #9de6a8, #f5c451);
  transition: width 480ms var(--ease-out-fancy);
}
.techm-progress small {
  font-size: 10px;
  letter-spacing: 0.08em;
  color: var(--c-text-dim);
}

/* Branch chips */
.techm-branches {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding: 0 0 14px;
  margin: 0 -18px 4px;
  padding-left: 18px;
  padding-right: 18px;
  scroll-snap-type: x proximity;
}
.techm-branches::-webkit-scrollbar { display: none; }
.techm-branch {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 8px 14px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--line-soft);
  border-radius: 999px;
  color: var(--c-text-dim);
  font-size: 12px;
  letter-spacing: 0.04em;
  scroll-snap-align: start;
  --branch-color: var(--c-accent);
}
.techm-branch__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--branch-color);
  box-shadow: 0 0 8px -1px var(--branch-color);
}
.techm-branch__label { font-weight: 500; }
.techm-branch__count,
.techm-branch small {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--c-text-mute);
  letter-spacing: 0.02em;
}
.techm-branch--active {
  background: rgba(245, 196, 81, 0.12);
  border-color: var(--branch-color);
  color: var(--c-text);
}
.techm-branch--active .techm-branch small { color: var(--c-accent); }

/* Tier headers + node list */
.techm-tiers { list-style: none; margin: 0; padding: 0 0 16px; }
.techm-tier { margin-bottom: 18px; }
.techm-tier__title {
  margin: 0 0 8px;
  font-size: 9px;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: var(--c-text-mute);
  font-weight: 500;
}
.techm-nodes { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }

.techm-node {
  border: 1px solid var(--line-soft);
  background: rgba(255, 255, 255, 0.03);
  border-radius: 12px;
  overflow: hidden;
  transition: border-color 200ms ease, background 200ms ease;
  --branch-color: var(--c-accent);
}
.techm-node--available {
  border-color: var(--gold-line-strong);
  box-shadow: var(--gold-glow-soft);
}
.techm-node--owned {
  background: rgba(157, 230, 168, 0.07);
  border-color: rgba(157, 230, 168, 0.32);
}
.techm-node--locked {
  opacity: 0.62;
}
.techm-node--expanded {
  background: var(--surf-3);
  border-color: var(--branch-color);
}
.techm-node__head {
  width: 100%;
  display: grid;
  grid-template-columns: 36px 1fr auto;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  background: transparent;
  border: none;
  text-align: left;
  color: var(--c-text);
  -webkit-tap-highlight-color: transparent;
}
.techm-node--expanded .techm-node__head {
  border-bottom: 1px solid var(--line-soft);
}
.techm-node__icon {
  width: 32px;
  height: 32px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.04);
  font-size: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.5));
}
.techm-node--owned .techm-node__icon {
  background: rgba(157, 230, 168, 0.18);
  color: var(--c-good);
  font-size: 18px;
  font-weight: 700;
}
.techm-node--available .techm-node__icon {
  background: var(--gold-fill-strong);
  color: var(--c-accent);
  animation: avail-spark 2.4s ease-in-out infinite;
}
@keyframes avail-spark {
  0%, 100% { transform: scale(1); }
  50% { transform: scale(1.06); filter: drop-shadow(0 0 10px rgba(245, 196, 81, 0.55)); }
}
.techm-node--locked .techm-node__icon { color: var(--c-text-mute); }
.techm-node__main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.techm-node__main strong { font-size: 13px; letter-spacing: 0.02em; line-height: 1.2; }
.techm-node__state {
  font-size: 9px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--c-text-mute);
}
.techm-node--available .techm-node__state { color: var(--c-accent); }
.techm-node--owned .techm-node__state { color: var(--c-good); }
.techm-node__cost {
  display: flex;
  align-items: baseline;
  gap: 3px;
  font-family: var(--font-mono);
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--line-soft);
}
.techm-node__cost-sigil { font-size: 11px; opacity: 0.85; }
.techm-node__cost-value { font-size: 12px; font-weight: 600; letter-spacing: 0.02em; }
.techm-node--available .techm-node__cost {
  background: var(--gold-fill);
  border-color: var(--gold-line-strong);
  color: var(--c-accent);
}
.techm-node--owned .techm-node__cost {
  background: rgba(157, 230, 168, 0.12);
  border-color: rgba(157, 230, 168, 0.3);
  color: var(--c-good);
}

/* Expanded body */
.techm-node__body { padding: 12px 14px 14px; }
.techm-node__blurb {
  margin: 0 0 12px;
  font-size: 12px;
  line-height: 1.45;
  color: var(--c-text-dim);
}
.techm-effects {
  list-style: none;
  margin: 0 0 14px;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.techm-effect {
  display: flex;
  gap: 10px;
  align-items: center;
  padding: 7px 10px;
  background: rgba(255, 255, 255, 0.04);
  border-radius: 8px;
  font-size: 12px;
}
.techm-effect__icon { font-size: 14px; line-height: 1; }
.techm-effect__label { color: var(--c-text); letter-spacing: 0.02em; }

.techm-deps {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 12px;
}
.techm-deps small {
  font-size: 9px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--c-text-mute);
}
.techm-deps__chips { display: flex; flex-wrap: wrap; gap: 6px; }
.techm-dep-chip {
  padding: 5px 10px;
  border-radius: 999px;
  font-size: 11px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid var(--line-soft);
  color: var(--c-text-dim);
  letter-spacing: 0.02em;
}
.techm-dep-chip--owned {
  background: rgba(157, 230, 168, 0.14);
  border-color: rgba(157, 230, 168, 0.32);
  color: var(--c-good);
}
.techm-dep-chip--downstream {
  border-style: dashed;
}

/* CTA */
.techm-cta {
  margin-top: 4px;
}
.techm-cta__research {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 14px;
  background: linear-gradient(180deg, rgba(245, 196, 81, 0.32), rgba(245, 196, 81, 0.12));
  border: 1px solid var(--c-accent);
  border-radius: 12px;
  color: var(--c-accent);
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  font-family: var(--font-display);
  box-shadow: var(--gold-glow-strong);
}
.techm-cta__research:active {
  transform: scale(0.99);
}
.techm-cta__research span { font-family: var(--font-body); font-size: 16px; }
.techm-cta__owned,
.techm-cta__locked,
.techm-cta__expensive {
  display: block;
  text-align: center;
  padding: 12px;
  border-radius: 12px;
  font-size: 12px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  background: rgba(255, 255, 255, 0.03);
  border: 1px dashed var(--line-soft);
  color: var(--c-text-dim);
}
.techm-cta__owned { color: var(--c-good); border-color: rgba(157, 230, 168, 0.3); background: rgba(157, 230, 168, 0.08); }
.techm-cta__expensive { color: var(--c-warn); }

/* Expand transition */
.techm-expand-enter-active,
.techm-expand-leave-active {
  transition: max-height 280ms var(--ease-out-fancy), opacity 220ms ease;
  overflow: hidden;
  max-height: 1200px;
}
.techm-expand-enter-from,
.techm-expand-leave-to {
  max-height: 0;
  opacity: 0;
}
</style>
