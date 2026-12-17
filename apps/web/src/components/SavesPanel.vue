<script setup lang="ts">
import { NEW_TOWER_START_TICK } from "@vibescraper/shared";
import { computed, onMounted } from "vue";
import { saveDb as api } from "../lib/save-db.js";
import { useSavesStore } from "../stores/saves.js";

const emit = defineEmits<{
  close: [];
  load: [id: number, name: string];
  toast: [message: string];
}>();

const saves = useSavesStore();

onMounted(() => {
  void saves.refresh();
});

const hasSaves = computed(() => saves.list.length > 0);

function formatCash(v: number) {
  return v >= 1_000_000 ? `$${(v / 1_000_000).toFixed(2)}M` : `$${v.toLocaleString("en-US")}`;
}

/**
 * Convert a raw `state.tick` (sim-minutes since the calendar epoch) into a
 * "time since the player opened this tower" display. New towers start at
 * {@link NEW_TOWER_START_TICK} (= 7 sim-days) so the calendar lands on a
 * holiday-free spring morning — but the *player's* run started at zero.
 * Pre-constant saves had tick=0 at start, so we clamp to ≥0.
 */
function formatTick(v: number) {
  const elapsed = Math.max(0, v - NEW_TOWER_START_TICK);
  const hours = Math.floor(elapsed / 60);
  const days = Math.floor(hours / 24);
  if (days > 0) return `${days}d ${hours % 24}h`;
  if (hours > 0) return `${hours}h`;
  return `${elapsed}m`;
}

function formatUpdated(iso: string) {
  const d = new Date(iso);
  const now = Date.now();
  const diff = now - d.getTime();
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return d.toLocaleDateString();
}

function starOn(n: number, starIdx: number) {
  return starIdx < n;
}


async function onDelete(id: number) {
  try {
    await saves.remove(id);
    emit("toast", "Save gelöscht");
  } catch (e) {
    emit("toast", e instanceof Error ? e.message : "Fehler beim Löschen");
  }
}

async function onExport(id: number, name: string) {
  try {
    const full = await api.getSave(id);
    const blob = new Blob([JSON.stringify(full, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${name.replace(/[^a-z0-9-_]+/gi, "_")}.vibescraper.json`;
    a.click();
    URL.revokeObjectURL(url);
    emit("toast", "Save exportiert");
  } catch (e) {
    emit("toast", e instanceof Error ? e.message : "Fehler beim Export");
  }
}
</script>

<template>
  <div class="scrim" @click="emit('close')"></div>
  <aside class="panel" @click.stop>
    <header class="panel__header">
      <h2 class="panel__title">Saved Towers</h2>
      <button class="panel__close" @click="emit('close')">schliessen</button>
    </header>

    <div v-if="saves.loading" class="saves-list__empty">laden …</div>
    <div v-else-if="saves.error" class="saves-list__empty">
      Fehler: {{ saves.error }}<br /><br />
      Der Browser erlaubt keinen lokalen Speicher (IndexedDB) — im privaten
      Modus ist er oft gesperrt.
    </div>
    <div v-else-if="!hasSaves" class="saves-list__empty">
      Noch keine Saves.<br />Starte einen neuen Tower, um hier etwas zu sehen.
    </div>
    <div v-else class="saves-list">
      <article v-for="s in saves.list" :key="s.id" :class="['save-card', { 'save-card--completed': s.completedAt != null }]">
        <div class="save-card__top">
          <span class="save-card__name">
            <span v-if="s.completedAt != null" class="save-card__crown" title="Hochzeit gefeiert — Turm vollendet">👑</span>
            {{ s.name }}
          </span>
          <span class="save-card__stars">
            <span
              v-for="n in 5"
              :key="n"
              :class="['save-card__star', starOn(s.stars, n - 1) ? 'save-card__star--on' : 'save-card__star--off']"
            >★</span>
          </span>
        </div>
        <div class="save-card__meta">
          <span><strong>{{ formatCash(s.cash) }}</strong></span>
          <span>Tick <strong>{{ formatTick(s.tick) }}</strong></span>
          <span>{{ formatUpdated(s.updatedAt) }}</span>
        </div>
        <div class="save-card__actions">
          <button @click="emit('load', s.id, s.name)">fortsetzen</button>
          <button @click="onExport(s.id, s.name)">export</button>
          <button class="danger" @click="onDelete(s.id)">löschen</button>
        </div>
      </article>
    </div>

    <footer class="panel__footer">
      <button class="panel__close" @click="emit('close')">zurück</button>
    </footer>
  </aside>
</template>
