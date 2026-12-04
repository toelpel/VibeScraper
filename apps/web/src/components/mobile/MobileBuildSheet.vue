<script setup lang="ts">
/**
 * MobileBuildSheet — coverflow-style room picker for mobile.
 *
 * 2026 mobile pattern:
 *   • Category pills horizontally scrollable at the top
 *   • Hero coverflow carousel with snap — large center card flanked by
 *     scaled-down peeks of the neighbours, scroll-driven via JS so the
 *     transform tracks the finger's drag exactly
 *   • Each card shows a stylised SVG diorama of the room (RoomPreview),
 *     the title in the display font, the cost prominently and a status
 *     line (locked / starter / synergy hint)
 *   • Tap-to-select keeps working (closes the sheet, build chip pulses
 *     on canvas; user taps to place)
 *   • Long-press-and-drag emits a `pick-drag` event — MobileShell handles
 *     the document-level drag and routes the release into the canvas
 *     via `build.placeAtScreen`
 */
import {
  ROOM_SPECS,
  TECH_NODES,
  computeTechModifiers,
  costMulFor,
  isRoomUnlocked,
  type RoomKind,
} from "@vibescraper/shared";
import { computed, nextTick, onUnmounted, ref, useTemplateRef, watch } from "vue";
import { ROOM_DISPLAY } from "../../data/room-display.js";
import { useBuildStore } from "../../stores/build.js";
import { useGameStore } from "../../stores/game.js";
import { useUiStore } from "../../stores/ui.js";
import MobileSheet from "./MobileSheet.vue";
import RoomPreview from "./RoomPreview.vue";

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{
  (e: "close"): void;
  /**
   * Emitted when the user starts a long-press drag on a card. The host
   * (MobileShell) takes over from here: shows a ghost preview at the
   * pointer, forwards pointer events to `build.hoverAtScreen`, and on
   * release calls `build.placeAtScreen`.
   */
  (e: "pick-drag", payload: { kind: RoomKind; pointerId: number; clientX: number; clientY: number }): void;
}>();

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
      activeCategory.value = byCategory.value[0]![0];
      activeIndex.value = 0;
      // Re-snap the scroller after the sheet's slide-up animation lands.
      nextTick(() => {
        scrollToIndex(0, "auto");
      });
    }
  },
);

const visibleRooms = computed(() => {
  const cat = byCategory.value.find(([c]) => c === activeCategory.value);
  return cat ? cat[1] : [];
});

watch(activeCategory, () => {
  activeIndex.value = 0;
  nextTick(() => scrollToIndex(0, "smooth"));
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

// ─── Coverflow carousel state ───
const scrollerEl = useTemplateRef<HTMLDivElement>("scroller");
const activeIndex = ref(0);
/** Card width in px (matches CSS `--card-w`). Recomputed on resize. */
const CARD_W_BASE = 240;

function scrollToIndex(idx: number, behavior: ScrollBehavior = "smooth") {
  if (!scrollerEl.value) return;
  const card = scrollerEl.value.children[idx] as HTMLElement | undefined;
  if (!card) return;
  const offset = card.offsetLeft - (scrollerEl.value.clientWidth - card.offsetWidth) / 2;
  scrollerEl.value.scrollTo({ left: offset, behavior });
}

let scrollRaf = 0;
function onScroll() {
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0;
    if (!scrollerEl.value) return;
    const center = scrollerEl.value.scrollLeft + scrollerEl.value.clientWidth / 2;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < scrollerEl.value.children.length; i++) {
      const card = scrollerEl.value.children[i] as HTMLElement;
      const cardCenter = card.offsetLeft + card.offsetWidth / 2;
      const dist = Math.abs(cardCenter - center);
      // Coverflow scale + dim based on distance from center.
      const norm = Math.min(1, dist / CARD_W_BASE);
      const scale = 1 - norm * 0.16;
      const opacity = 1 - norm * 0.55;
      const rotateY = norm * 14 * (cardCenter < center ? 1 : -1);
      card.style.setProperty("--card-scale", String(scale));
      card.style.setProperty("--card-opacity", String(opacity));
      card.style.setProperty("--card-rotate", `${rotateY}deg`);
      if (dist < bestDist) { bestDist = dist; bestIdx = i; }
    }
    if (bestIdx !== activeIndex.value) activeIndex.value = bestIdx;
  });
}

onUnmounted(() => {
  if (scrollRaf) cancelAnimationFrame(scrollRaf);
});

// ─── Tap-to-select (existing behavior) ───
function pickAt(idx: number) {
  const room = visibleRooms.value[idx];
  if (!room) return;
  pick(room.kind);
}
function pick(kind: RoomKind) {
  if (isBanned(kind)) return;
  if (!isUnlocked(kind)) {
    emit("close");
    ui.openTechTree();
    return;
  }
  build.select(kind);
  emit("close");
}

// ─── Long-press drag-to-place ───
const LONG_PRESS_MS = 220;
const DRAG_CANCEL_DIST = 8;
let pressTimer: ReturnType<typeof setTimeout> | null = null;
let pressKind: RoomKind | null = null;
let pressPointerId = -1;
let pressStart = { x: 0, y: 0 };

function onCardPointerDown(ev: PointerEvent, kind: RoomKind) {
  // Only initiate drag for unlocked, affordable rooms — locked ones bounce
  // to the tech tree on tap, no point starting a drag for them.
  if (!isUnlocked(kind)) return;
  pressKind = kind;
  pressPointerId = ev.pointerId;
  pressStart = { x: ev.clientX, y: ev.clientY };
  if (pressTimer) clearTimeout(pressTimer);
  pressTimer = setTimeout(() => {
    if (pressKind === null) return;
    emit("pick-drag", {
      kind: pressKind,
      pointerId: pressPointerId,
      clientX: pressStart.x,
      clientY: pressStart.y,
    });
    pressKind = null;
    pressTimer = null;
  }, LONG_PRESS_MS);
}
function onCardPointerMove(ev: PointerEvent) {
  if (pressTimer === null || pressKind === null) return;
  const dx = ev.clientX - pressStart.x;
  const dy = ev.clientY - pressStart.y;
  if (Math.hypot(dx, dy) > DRAG_CANCEL_DIST) {
    // User is scrolling the carousel, not dragging out — abort the long-press.
    cancelPress();
  }
}
function onCardPointerUp() {
  cancelPress();
}
function cancelPress() {
  if (pressTimer) clearTimeout(pressTimer);
  pressTimer = null;
  pressKind = null;
  pressPointerId = -1;
}
</script>

<template>
  <MobileSheet
    :open="props.open"
    tall
    title="Bauen"
    subtitle="Halten und ziehen oder antippen"
    @close="emit('close')"
  >
    <!-- Category pills -->
    <div class="bp-cats" role="tablist">
      <button
        v-for="[cat] in byCategory"
        :key="cat"
        :class="['bp-cats__pill', { 'bp-cats__pill--active': activeCategory === cat }]"
        role="tab"
        :aria-selected="activeCategory === cat"
        @click="activeCategory = cat"
      >{{ cat }}</button>
    </div>

    <!-- Coverflow carousel -->
    <div
      ref="scroller"
      class="bp-scroller"
      @scroll.passive="onScroll"
    >
      <article
        v-for="(r, idx) in visibleRooms"
        :key="r.kind"
        :class="[
          'bp-card',
          {
            'bp-card--active': activeIndex === idx,
            'bp-card--locked': !isUnlocked(r.kind),
            'bp-card--poor': isUnlocked(r.kind) && !isAffordable(r.kind),
          },
        ]"
        @click="pickAt(idx)"
        @pointerdown="onCardPointerDown($event, r.kind)"
        @pointermove="onCardPointerMove($event)"
        @pointerup="onCardPointerUp"
        @pointercancel="onCardPointerUp"
      >
        <div class="bp-card__hero">
          <RoomPreview :kind="r.kind" />
          <div v-if="!isUnlocked(r.kind)" class="bp-card__lock">
            <span class="bp-card__lock-icon">🔒</span>
            <span v-if="nodeUnlockingRoom(r.kind)" class="bp-card__lock-text">
              {{ nodeUnlockingRoom(r.kind)?.title }}
            </span>
            <span v-else-if="ROOM_SPECS[r.kind].minStars > game.state.stars" class="bp-card__lock-text">
              ★{{ ROOM_SPECS[r.kind].minStars }} benötigt
            </span>
            <span v-else class="bp-card__lock-text">Gesperrt</span>
          </div>
        </div>

        <div class="bp-card__meta">
          <h3 class="bp-card__title">{{ r.label }}</h3>
          <p class="bp-card__desc">{{ r.desc }}</p>
          <div class="bp-card__foot">
            <span :class="['bp-card__cost', { 'bp-card__cost--free': effectiveCost(r.kind) === 0 }]">
              {{ effectiveCost(r.kind) === 0 ? "gratis" : fmtMoney(effectiveCost(r.kind)) }}
            </span>
            <span v-if="isUnlocked(r.kind)" class="bp-card__hint">
              <span class="bp-card__hint-dot"></span>halten zum Ziehen
            </span>
          </div>
        </div>
      </article>
    </div>

    <!-- Pagination dots -->
    <div class="bp-dots" role="tablist" aria-label="Räume in dieser Kategorie">
      <button
        v-for="(r, idx) in visibleRooms"
        :key="r.kind"
        class="bp-dot"
        :class="{ 'bp-dot--active': activeIndex === idx }"
        :aria-label="r.label"
        @click="scrollToIndex(idx)"
      ></button>
    </div>
  </MobileSheet>
</template>

<style scoped>
.bp-cats {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding: 4px 0 14px;
  margin: 0 -18px 0;
  padding-left: 18px;
  padding-right: 18px;
  scroll-snap-type: x proximity;
}
.bp-cats::-webkit-scrollbar { display: none; }
.bp-cats__pill {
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
  -webkit-tap-highlight-color: transparent;
}
.bp-cats__pill--active {
  background: var(--gold-fill-strong);
  border-color: var(--gold-line-strong);
  color: var(--c-accent);
}

/* Carousel scroller: horizontal, snap-to-card, hides scrollbar. The cards
   themselves are scaled+rotated by JS based on distance from center. */
.bp-scroller {
  --card-w: 240px;
  --card-h: 340px;
  display: flex;
  gap: 14px;
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  scroll-padding-inline: calc((100% - var(--card-w)) / 2);
  padding: 12px calc((100% - var(--card-w)) / 2) 18px;
  margin: 0 -18px;
  -webkit-overflow-scrolling: touch;
  perspective: 900px;
}
.bp-scroller::-webkit-scrollbar { display: none; }

.bp-card {
  --card-scale: 1;
  --card-opacity: 1;
  --card-rotate: 0deg;
  flex: 0 0 var(--card-w);
  width: var(--card-w);
  height: var(--card-h);
  scroll-snap-align: center;
  border-radius: 18px;
  background: linear-gradient(180deg, rgba(20, 24, 44, 0.95), rgba(8, 10, 22, 0.98));
  border: 1px solid var(--line-soft);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transform: scale(var(--card-scale)) rotateY(var(--card-rotate));
  opacity: var(--card-opacity);
  transition: transform 90ms linear, opacity 90ms linear, border-color 220ms ease, box-shadow 220ms ease;
  transform-origin: center center;
  -webkit-tap-highlight-color: transparent;
  cursor: pointer;
  user-select: none;
  touch-action: pan-x; /* let the carousel scroll, hijack vertical for drag-to-place */
}
.bp-card--active {
  border-color: var(--gold-line-strong);
  box-shadow: var(--gold-glow-strong), 0 16px 32px -12px rgba(0, 0, 0, 0.5);
}
.bp-card--locked { filter: grayscale(0.55) brightness(0.85); }
.bp-card--locked .bp-card__hero { opacity: 0.6; }
.bp-card--poor .bp-card__cost { color: var(--c-danger); }

.bp-card__hero {
  position: relative;
  height: 60%;
  background: #0c1124;
  border-bottom: 1px solid var(--line-soft);
}
.bp-card__lock {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  background: rgba(8, 10, 22, 0.62);
  backdrop-filter: blur(2px);
}
.bp-card__lock-icon { font-size: 24px; filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.6)); }
.bp-card__lock-text {
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 9px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  background: rgba(245, 196, 81, 0.18);
  color: var(--c-accent);
  border: 1px solid var(--gold-line-strong);
}

.bp-card__meta {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 14px 16px 14px;
  gap: 8px;
}
.bp-card__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: 18px;
  letter-spacing: 0.06em;
  color: var(--c-accent);
  line-height: 1.05;
}
.bp-card__desc {
  margin: 0;
  font-size: 11.5px;
  color: var(--c-text-dim);
  line-height: 1.35;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.bp-card__foot {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.bp-card__cost {
  font-family: var(--font-mono);
  font-size: 16px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--c-text);
}
.bp-card__cost--free { color: var(--c-good); }
.bp-card__hint {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 9px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--c-text-mute);
  opacity: 0;
  transition: opacity 220ms ease;
}
.bp-card--active .bp-card__hint { opacity: 0.85; }
.bp-card__hint-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--c-accent);
  animation: hint-pulse 1.6s ease-in-out infinite;
}
@keyframes hint-pulse {
  0%, 100% { transform: scale(1); opacity: 0.6; }
  50% { transform: scale(1.4); opacity: 1; }
}

/* Pagination dots */
.bp-dots {
  display: flex;
  justify-content: center;
  gap: 6px;
  padding: 4px 0 12px;
  flex-wrap: wrap;
}
.bp-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.18);
  border: none;
  padding: 0;
  transition: all 200ms ease;
  -webkit-tap-highlight-color: transparent;
}
.bp-dot--active {
  background: var(--c-accent);
  width: 18px;
  border-radius: 999px;
  box-shadow: var(--gold-glow-soft);
}
</style>
