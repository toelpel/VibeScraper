<script setup lang="ts">
/**
 * MobileMoreSheet — catch-all for the secondary HUD that doesn't fit in the
 * bottom-tabs.
 *
 * Sections (in priority order):
 *   1. Pulse        — vital signs (Menschen / Charakter / Pendelzeit)
 *   2. Audio        — mute, jukebox skip, volume slider, current track
 *   3. Sicht        — visual-option switches (depth / shadows / mood / etc.)
 *   4. Schnellzugriff — Album, Foto-Modus, Rivalen, Tutorial, Hilfe
 */
import {
  computeCommute,
  computeVibe,
  formatCommute,
  gradeLabel,
  totalOccupancyFromState,
  VIBE_META,
} from "@vibescraper/shared";
import { computed } from "vue";
import { useAudioStore } from "../../stores/audio.js";
import { useGameStore } from "../../stores/game.js";
import { useOccupancyStore } from "../../stores/occupancy.js";
import { useUiStore } from "../../stores/ui.js";
import MobileSheet from "./MobileSheet.vue";

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ (e: "close"): void }>();

const game = useGameStore();
const ui = useUiStore();
const audio = useAudioStore();
const occupancyStore = useOccupancyStore();

// Live tower headcount from the person-sim (matches what's on screen)
// against the static-capacity sum from `totalOccupancyFromState`.
const occ = computed(() => {
  const base = totalOccupancyFromState(game.state);
  const people = occupancyStore.towerHeadcount;
  const ratio = base.capacity === 0 ? 0 : people / base.capacity;
  return { people, capacity: base.capacity, ratio };
});
const commute = computed(() => computeCommute(game.state.rooms, game.state.persons));
const vibeReading = computed(() => computeVibe(game.state.rooms));
const vibeMeta = computed(() => VIBE_META[vibeReading.value.vibe]);

interface VOToggle {
  key: "depth" | "shadows" | "mood" | "facadeFx" | "densityMode" | "rivals" | "rivalLabels";
  label: string;
  hint: string;
}
const visualToggles: VOToggle[] = [
  { key: "depth", label: "Tiefe", hint: "Iso-Tiefe + Innenraum-Details" },
  { key: "shadows", label: "Schatten", hint: "Schatten je Sonnenstand" },
  { key: "facadeFx", label: "Fassade", hint: "Banner & Vibe-Krone je Stern-Tier" },
  { key: "mood", label: "Stimmungs-Karte", hint: "Färbt Räume nach dem Glück der Bewohner" },
  { key: "densityMode", label: "Dichte-LOD", hint: "Beim Auszoomen Räume als Kategorie-Bars" },
  { key: "rivals", label: "Rivalen", hint: "Nachbartürme im Hintergrund" },
  { key: "rivalLabels", label: "Rivalen-Namen", hint: "Namensschilder über Rivalen" },
];

const trackTitle = computed(() => {
  if (audio.loading) return "Lädt…";
  return audio.currentTrackTitle ?? "—";
});

function onMute() {
  audio.ensureStarted();
  audio.toggleMute();
}
function onSkip() {
  audio.ensureStarted();
  audio.skipTrack();
}
function onVolume(e: Event) {
  audio.ensureStarted();
  const t = e.target as HTMLInputElement;
  audio.setVolume(Number(t.value) / 100);
}

function openAlbum() {
  emit("close");
  if (!ui.showAlbum) ui.toggleAlbum();
}
function openRivals() {
  emit("close");
  if (!ui.showRivalsPanel) ui.toggleRivalsPanel();
}
function startPhotoMode() {
  emit("close");
  if (!ui.photoModeActive) ui.togglePhotoMode();
}
function replayTutorial() {
  emit("close");
  ui.tutorialReset();
}
</script>

<template>
  <MobileSheet :open="props.open" tall title="Mehr" subtitle="Audio, Sicht & schnelle Tools" @close="emit('close')">
    <!-- Vital signs -->
    <section class="more-sec">
      <h3 class="more-sec__title">Pulse</h3>
      <div class="more-pulse">
        <div class="more-pulse__cell">
          <small>Menschen</small>
          <strong>{{ occ.people }}<span>/</span>{{ occ.capacity }}</strong>
          <div class="more-pulse__bar">
            <span :style="{ width: `${Math.min(100, occ.ratio * 100)}%` }"></span>
          </div>
        </div>
        <div class="more-pulse__cell">
          <small>Charakter</small>
          <strong :style="{ color: vibeMeta.color }">{{ vibeMeta.label }}</strong>
          <div class="more-pulse__bar">
            <span class="more-pulse__bar--vibe" :style="{ background: vibeMeta.color, width: `${Math.round(vibeReading.confidence * 100)}%` }"></span>
          </div>
        </div>
        <div class="more-pulse__cell">
          <small>Pendelzeit</small>
          <strong v-if="commute.sampleSize > 0">{{ formatCommute(commute.averageMinutes) }} <span class="more-pulse__grade">· {{ gradeLabel(commute.grade) }}</span></strong>
          <strong v-else>—</strong>
          <div class="more-pulse__bar">
            <span v-if="commute.sampleSize > 0" :style="{ width: `${Math.min(100, (1 - Math.min(commute.averageMinutes / 60, 1)) * 100)}%` }"></span>
          </div>
        </div>
      </div>
    </section>

    <!-- Audio -->
    <section class="more-sec">
      <h3 class="more-sec__title">Audio</h3>
      <div class="more-audio">
        <button class="more-audio__mute" :class="{ 'more-audio__mute--off': audio.mode === 'off' }" @click="onMute">
          <span>{{ audio.mode === "music" ? "♬" : "🔇" }}</span>
        </button>
        <div class="more-audio__now">
          <small>Es spielt</small>
          <span :title="trackTitle">{{ trackTitle }}</span>
        </div>
        <button class="more-audio__skip" :disabled="audio.mode !== 'music'" @click="onSkip">⏭</button>
      </div>
      <input
        type="range"
        min="0"
        max="100"
        :value="Math.round(audio.volume * 100)"
        class="more-audio__vol"
        aria-label="Lautstärke"
        @input="onVolume"
      />
    </section>

    <!-- Visual switches -->
    <section class="more-sec">
      <h3 class="more-sec__title">Sicht</h3>
      <ul class="more-vis">
        <li v-for="t in visualToggles" :key="t.key">
          <button
            class="more-vis__row"
            :class="{ 'more-vis__row--on': ui.visualOptions[t.key] }"
            :title="t.hint"
            @click="ui.toggleVisualOption(t.key)"
          >
            <span class="more-vis__label">
              <strong>{{ t.label }}</strong>
              <small>{{ t.hint }}</small>
            </span>
            <span class="more-vis__toggle" :class="{ 'more-vis__toggle--on': ui.visualOptions[t.key] }">
              <span></span>
            </span>
          </button>
        </li>
      </ul>
    </section>

    <!-- Quick actions -->
    <section class="more-sec">
      <h3 class="more-sec__title">Schnellzugriff</h3>
      <div class="more-actions">
        <button class="more-action" @click="openAlbum">
          <span class="more-action__icon">◰</span>
          <span class="more-action__text">
            <strong>Album</strong>
            <small>Erinnerungen aus deinem Tower</small>
          </span>
        </button>
        <button class="more-action" @click="startPhotoMode">
          <span class="more-action__icon">📷</span>
          <span class="more-action__text">
            <strong>Foto-Modus</strong>
            <small>HUD ausblenden, Cinema-Frame</small>
          </span>
        </button>
        <button class="more-action" @click="openRivals">
          <span class="more-action__icon">🏙</span>
          <span class="more-action__text">
            <strong>Rivalen</strong>
            <small>Skyline-Konkurrenz</small>
          </span>
        </button>
        <button class="more-action" @click="replayTutorial">
          <span class="more-action__icon">↺</span>
          <span class="more-action__text">
            <strong>Tutorial</strong>
            <small>Onboarding neu starten</small>
          </span>
        </button>
      </div>
    </section>
  </MobileSheet>
</template>

<style scoped>
.more-sec { margin-bottom: 22px; }
.more-sec__title {
  margin: 0 0 10px;
  font-size: 10px;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: var(--c-text-mute);
  font-weight: 500;
}

/* Pulse strip — three responsive cells. */
.more-pulse {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}
.more-pulse__cell {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--line-soft);
  border-radius: 10px;
}
.more-pulse__cell small {
  font-size: 9px;
  letter-spacing: 0.15em;
  text-transform: uppercase;
  color: var(--c-text-mute);
}
.more-pulse__cell strong {
  font-family: var(--font-mono);
  font-size: 14px;
  letter-spacing: 0.02em;
  font-weight: 600;
}
.more-pulse__cell strong span {
  opacity: 0.4;
  margin: 0 2px;
}
.more-pulse__grade {
  font-family: var(--font-body);
  font-size: 10px;
  letter-spacing: 0.04em;
  opacity: 0.85;
  font-weight: 400;
}
.more-pulse__bar {
  height: 3px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.06);
  overflow: hidden;
}
.more-pulse__bar span {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, var(--c-good), var(--c-accent));
}

/* Audio row */
.more-audio {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--line-soft);
  border-radius: 10px;
}
.more-audio__mute,
.more-audio__skip {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--line-soft);
  color: var(--c-accent);
  font-size: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.more-audio__mute--off { color: var(--c-text-dim); }
.more-audio__skip:disabled { opacity: 0.4; }
.more-audio__now {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.more-audio__now small {
  font-size: 9px;
  letter-spacing: 0.15em;
  text-transform: uppercase;
  color: var(--c-text-mute);
}
.more-audio__now span {
  font-size: 13px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.more-audio__vol {
  width: 100%;
  margin-top: 8px;
  accent-color: var(--c-accent);
}

/* Visual switches list */
.more-vis {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.more-vis__row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 12px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--line-soft);
  border-radius: 10px;
  text-align: left;
  color: var(--c-text);
}
.more-vis__label { flex: 1; display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.more-vis__label strong { font-size: 13px; letter-spacing: 0.02em; }
.more-vis__label small { font-size: 10px; color: var(--c-text-dim); line-height: 1.3; }
.more-vis__toggle {
  flex-shrink: 0;
  width: 40px;
  height: 22px;
  border-radius: 22px;
  background: rgba(255, 255, 255, 0.08);
  position: relative;
  transition: background 220ms ease;
}
.more-vis__toggle span {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #f5f5f0;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
  transition: transform 220ms var(--ease-out-fancy);
}
.more-vis__toggle--on { background: var(--c-accent); }
.more-vis__toggle--on span { transform: translateX(18px); }
.more-vis__row--on { border-color: var(--gold-line-strong); background: var(--gold-fill); }

/* Quick-action grid */
.more-actions {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
}
.more-action {
  display: grid;
  grid-template-columns: 32px 1fr;
  align-items: center;
  gap: 10px;
  padding: 12px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--line-soft);
  border-radius: 10px;
  text-align: left;
  color: var(--c-text);
}
.more-action__icon { font-size: 22px; line-height: 1; text-align: center; }
.more-action__text { display: flex; flex-direction: column; min-width: 0; }
.more-action__text strong { font-size: 12px; letter-spacing: 0.04em; }
.more-action__text small { font-size: 10px; color: var(--c-text-dim); line-height: 1.25; margin-top: 1px; }
</style>
