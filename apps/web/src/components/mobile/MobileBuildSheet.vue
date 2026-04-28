<script setup lang="ts">
/**
 * MobileBuildSheet — full-bleed mobile builder.
 *
 * Categories surface as horizontal pills at the top; the active category's
 * rooms render below as a 2-column grid of large tiles. Tapping a room
 * selects it and dismisses the sheet so the player can immediately tap
 * the tower to place. While a room is selected a small "Bauen abbrechen"
 * chip floats above the bottom-nav (handled by MobileShell).
 */
import {
  ROOM_SPECS,
  TECH_NODES,
  computeTechModifiers,
  costMulFor,
  isRoomUnlocked,
  type RoomKind,
} from "@vibescraper/shared";
import { computed, ref, watch } from "vue";
import { ROOM_DISPLAY, ROOM_ICON } from "../../data/room-display.js";
import { useBuildStore } from "../../stores/build.js";
import { useGameStore } from "../../stores/game.js";
import { useUiStore } from "../../stores/ui.js";
import MobileSheet from "./MobileSheet.vue";

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ (e: "close"): void }>();

const build = useBuildStore();
const game = useGameStore();
const ui = useUiStore();

const techMods = computed(() => computeTechModifiers(game.state.unlockedNodes ?? []));

const byCategory = computed(() => {
  const groups = new Map<string, Array<{ kind: RoomKind; label: string; desc: string }>>();
  for (const kindStr of Object.keys(ROOM_SPECS)) {
    const kind = kindStr as RoomKind;
    const d = ROOM_DISPLAY[kind];
    if (!d) continue;
    if (!groups.has(d.category)) groups.set(d.category, []);
    groups.get(d.category)!.push({ kind, label: d.label, desc: d.desc });
  }
  return [...groups.entries()];
});

const activeCategory = ref<string>("Basis");
watch(
  () => props.open,
  (open) => {
    if (open && byCategory.value.length > 0) {
      // Reset to the first category every time the sheet opens — players
      // expect to start fresh, not pick up where the previous session left.
      activeCategory.value = byCategory.value[0]![0];
    }
  },
);

function effectiveCost(kind: RoomKind): number {
  return Math.round(ROOM_SPECS[kind].cost * costMulFor(techMods.value, kind));
}
function isAffordable(kind: RoomKind) {
  return game.state.cash >= effectiveCost(kind);
}
function isUnlocked(kind: RoomKind) {
  return isRoomUnlocked(game.state.unlockedNodes ?? [], kind);
}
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

function fmtMoney(v: number) {
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1)}M`;
  if (v >= 1_000) return `$${Math.round(v / 1_000)}k`;
  return `$${v}`;
}

function pick(kind: RoomKind) {
  if (!isUnlocked(kind)) {
    // Locked — bounce to the tech tree.
    emit("close");
    ui.openTechTree();
    return;
  }
  build.select(kind);
  emit("close");
}

const visibleRooms = computed(() => {
  const cat = byCategory.value.find(([c]) => c === activeCategory.value);
  return cat ? cat[1] : [];
});
</script>

<template>
  <MobileSheet :open="props.open" tall title="Bauen" subtitle="Wähle einen Raumtyp und tippe dann die Etage." @close="emit('close')">
    <!-- Category pills -->
    <div class="build-cats" role="tablist">
      <button
        v-for="[cat] in byCategory"
        :key="cat"
        :class="['build-cats__pill', { 'build-cats__pill--active': activeCategory === cat }]"
        role="tab"
        :aria-selected="activeCategory === cat"
        @click="activeCategory = cat"
      >{{ cat }}</button>
    </div>

    <!-- Tile grid -->
    <ul class="build-grid">
      <li
        v-for="r in visibleRooms"
        :key="r.kind"
        class="build-card"
        :class="{
          'build-card--active': build.selected === r.kind,
          'build-card--locked': !isUnlocked(r.kind),
          'build-card--poor': isUnlocked(r.kind) && !isAffordable(r.kind),
        }"
      >
        <button class="build-card__btn" @click="pick(r.kind)">
          <span class="build-card__icon">{{ ROOM_ICON[r.kind] }}</span>
          <span class="build-card__main">
            <span class="build-card__label">{{ r.label }}</span>
            <span class="build-card__desc">{{ r.desc }}</span>
          </span>
          <span class="build-card__price">
            <template v-if="!isUnlocked(r.kind)">
              <span class="build-card__lock">🔒</span>
              <span class="build-card__lock-tip" v-if="nodeUnlockingRoom(r.kind)">{{ nodeUnlockingRoom(r.kind)?.title }}</span>
              <span class="build-card__lock-tip" v-else-if="ROOM_SPECS[r.kind].minStars > game.state.stars">★{{ ROOM_SPECS[r.kind].minStars }}</span>
            </template>
            <template v-else>
              <strong>{{ fmtMoney(effectiveCost(r.kind)) }}</strong>
            </template>
          </span>
        </button>
      </li>
    </ul>
  </MobileSheet>
</template>

<style scoped>
.build-cats {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding: 4px 0 12px;
  margin: 0 -18px;
  padding-left: 18px;
  padding-right: 18px;
  scroll-snap-type: x proximity;
  -webkit-overflow-scrolling: touch;
}
.build-cats::-webkit-scrollbar { display: none; }
.build-cats__pill {
  flex-shrink: 0;
  padding: 8px 14px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--line-soft);
  color: var(--c-text-dim);
  font-size: 12px;
  letter-spacing: 0.06em;
  scroll-snap-align: start;
  transition: all 160ms ease;
}
.build-cats__pill--active {
  background: var(--gold-fill-strong);
  border-color: var(--gold-line-strong);
  color: var(--c-accent);
}

.build-grid {
  list-style: none;
  margin: 0;
  padding: 0 0 16px;
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
}
.build-card {
  list-style: none;
}
.build-card__btn {
  width: 100%;
  display: grid;
  grid-template-columns: 36px 1fr auto;
  align-items: center;
  gap: 10px;
  padding: 12px 12px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--line-soft);
  border-radius: 12px;
  text-align: left;
  color: var(--c-text);
  transition: all 160ms var(--ease-out-fancy);
  -webkit-tap-highlight-color: transparent;
}
.build-card__btn:active { transform: scale(0.98); }
.build-card--active .build-card__btn {
  background: var(--gold-fill-strong);
  border-color: var(--c-accent);
  box-shadow: var(--gold-glow-soft);
}
.build-card--locked .build-card__btn {
  opacity: 0.55;
  filter: grayscale(0.4);
}
.build-card__icon {
  font-size: 22px;
  line-height: 1;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.5));
  text-align: center;
}
.build-card__main {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.build-card__label {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.build-card__desc {
  font-size: 10px;
  color: var(--c-text-dim);
  line-height: 1.25;
  margin-top: 1px;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.build-card__price {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  font-family: var(--font-mono);
  font-size: 11px;
}
.build-card__price strong {
  color: var(--c-accent);
  font-size: 12px;
  letter-spacing: 0.02em;
}
.build-card--poor .build-card__price strong {
  color: var(--c-danger);
}
.build-card__lock { font-size: 14px; opacity: 0.7; }
.build-card__lock-tip {
  font-family: var(--font-body);
  font-size: 9px;
  color: var(--c-text-dim);
  letter-spacing: 0.04em;
  text-transform: uppercase;
  text-align: right;
}
</style>
