<script setup lang="ts">
import { generateNews, type NamedTenant, type NewsItem, type Person } from "@vibescraper/shared";
import { computed, ref, watch } from "vue";
import { useGameStore } from "../stores/game.js";

const game = useGameStore();
const items = ref<NewsItem[]>([]);
const MAX = 3;
// Real-time floor between news items. Without this, fast-forward (9×) would
// emit a fresh item every ~2 seconds because the cadence is sim-minutes —
// faster than the player can read. 6 seconds of real time gives every item
// breathing room regardless of clock speed.
const MIN_REAL_MS_BETWEEN_ITEMS = 6000;
let lastEmitWall = 0;
function canEmit(): boolean {
  const now = performance.now();
  if (now - lastEmitWall < MIN_REAL_MS_BETWEEN_ITEMS) return false;
  lastEmitWall = now;
  return true;
}

// Skyline-Rivalen events (poach / disaster / milestone) deserve a ticker
// echo on top of the toast — they're city-scale flavor and we want them
// to stay readable after the toast has faded.
const seenEventIds = new Set<string>();
function severityToKind(s: string | undefined): NewsItem["kind"] {
  if (s === "negative") return "warn";
  if (s === "positive") return "good";
  return "info";
}

/**
 * Convert persisted persons into the lightweight NamedTenant shape the news
 * generator already understands. Residents and guests bound to a room give
 * us narrators; off-tower employees and homeless guests are skipped.
 */
function asNamedTenants(persons: Person[]): NamedTenant[] {
  const out: NamedTenant[] = [];
  for (const p of persons) {
    const roomId = p.homeRoomId ?? p.workRoomId;
    if (!roomId) continue;
    out.push({
      id: p.id,
      roomId,
      name: p.name,
      archetype: p.archetype,
    });
  }
  return out;
}

const tenants = computed(() => asNamedTenants(game.state.persons ?? []));

import { generatePersonStory } from "@vibescraper/shared";

watch(
  () => game.state.tick,
  (t) => {
    // Two news pulses interleaved on slow sim-cadence + a real-time floor so
    // 9× speed doesn't flood the feed faster than the player can read.
    // Room-template news every 120 sim-min, person stories every 180 sim-min.
    if (t % 120 === 0 && canEmit()) {
      const item = generateNews(game.state.rooms, t, tenants.value);
      if (item) items.value = [item, ...items.value].slice(0, MAX);
    }
    if (t > 0 && t % 180 === 0 && canEmit()) {
      const story = generatePersonStory({ state: game.state, tick: t });
      if (story) items.value = [story, ...items.value].slice(0, MAX);
    }
    // Surface rival-driven events into the ticker. Each event appears once,
    // independently of the standard cadence — the events array is the
    // source-of-truth.
    for (const e of game.state.events ?? []) {
      if (e.kind !== "rival-poach" && e.kind !== "rival-disaster" && e.kind !== "rival-milestone") continue;
      if (seenEventIds.has(e.id)) continue;
      seenEventIds.add(e.id);
      items.value = [
        {
          id: e.id,
          tick: e.startTick,
          text: `${e.icon} ${e.title} — ${e.blurb}`,
          kind: severityToKind(e.severity),
        },
        ...items.value,
      ].slice(0, MAX);
    }
  },
);
</script>

<template>
  <div v-if="items.length > 0" class="news-ticker">
    <transition-group name="news" tag="ul" class="news-ticker__list">
      <li v-for="n in items" :key="n.id" class="news-ticker__item">
        <span class="news-ticker__dot"></span>
        <span>{{ n.text }}</span>
      </li>
    </transition-group>
  </div>
</template>
