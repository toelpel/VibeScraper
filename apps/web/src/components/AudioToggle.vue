<script setup lang="ts">
/**
 * AudioPanel — dropdown content for audio controls + jukebox.
 *
 * Visibility is owned by `ui.activeTopPanel === "audio"` (toggled from
 * ActionRail). Anchored under the rail with a right-offset that clears
 * the build menu (collapsed vs. expanded). The compact ActionRail button
 * carries the live "music playing" pulse — this panel is the full
 * transport + library.
 */
import { computed } from "vue";
import { useAudioStore } from "../stores/audio.js";
import { useUiStore } from "../stores/ui.js";

const audio = useAudioStore();
const ui = useUiStore();

const rightOffset = computed(() =>
  ui.buildMenuCollapsed ? "calc(var(--rail-w-collapsed) + var(--edge))" : "calc(var(--rail-w) + var(--edge))",
);

const trackTitle = computed(() => {
  if (audio.loading) return "Lädt…";
  return audio.currentTrackTitle ?? "—";
});

function onCycle() {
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
function onPickTrack(id: string) {
  audio.playTrack(id);
}
function onAuto() {
  audio.returnToAuto();
}
</script>

<template>
  <Transition name="rail-pop">
    <div
      v-if="ui.activeTopPanel === 'audio'"
      class="audio-panel"
      :style="{ right: rightOffset }"
    >
      <header class="audio-panel__head">
        <small>Audio · Jukebox</small>
        <button class="audio-panel__close" title="Schliessen (Esc)" @click="ui.closeTopPanel()">×</button>
      </header>

      <!-- Now playing strip + transport -->
      <div class="audio-panel__transport">
        <button
          class="audio-panel__mute"
          :class="{ 'audio-panel__mute--off': audio.mode === 'off' }"
          :title="audio.mode === 'music' ? 'Stummschalten' : 'Musik einschalten'"
          @click="onCycle"
        >
          <span>{{ audio.mode === "music" ? "♬" : "🔇" }}</span>
        </button>
        <div class="audio-panel__now">
          <span class="audio-panel__now-label">Es spielt</span>
          <span class="audio-panel__now-title" :title="trackTitle">
            <span
              class="audio-panel__now-dot"
              :class="{ 'audio-panel__now-dot--loading': audio.loading }"
            ></span>
            {{ trackTitle }}
          </span>
        </div>
        <button
          class="audio-panel__skip"
          :disabled="audio.mode === 'off' || audio.loading"
          title="Nächstes Stück"
          @click="onSkip"
        >»</button>
      </div>

      <div class="audio-panel__volume">
        <span>Lautstärke</span>
        <input
          type="range"
          min="0"
          max="100"
          :value="Math.round(audio.volume * 100)"
          :disabled="audio.mode === 'off'"
          @input="onVolume"
        />
        <span class="audio-panel__volume-value">{{ Math.round(audio.volume * 100) }}</span>
      </div>

      <header class="audio-panel__sub">
        <span>Bibliothek</span>
        <button
          class="audio-panel__auto"
          :class="{ 'audio-panel__auto--on': !audio.manualTrackId }"
          :title="audio.manualTrackId ? 'Wieder automatisch wählen' : 'Auswahl folgt dem Spielzustand'"
          @click="onAuto"
        >
          <span class="audio-panel__auto-dot"></span> Auto
        </button>
      </header>

      <div class="audio-panel__lib">
        <section v-if="audio.menuTracks.length" class="audio-panel__sec">
          <h4>Hauptmenü</h4>
          <ul>
            <li
              v-for="t in audio.menuTracks"
              :key="t.id"
              class="audio-panel__item"
              :class="{
                'audio-panel__item--active': t.id === audio.currentTrackId,
                'audio-panel__item--manual': t.id === audio.manualTrackId,
              }"
              @click="onPickTrack(t.id)"
            >
              <span class="audio-panel__item-icon">{{ t.id === audio.currentTrackId ? '▶' : '·' }}</span>
              <span class="audio-panel__item-body">
                <span class="audio-panel__item-title">{{ t.title }}</span>
                <span class="audio-panel__item-mood">{{ t.mood }} · {{ t.bpm }} BPM</span>
              </span>
            </li>
          </ul>
        </section>
        <section class="audio-panel__sec">
          <h4>Im Spiel</h4>
          <ul>
            <li
              v-for="t in audio.gameTracks"
              :key="t.id"
              class="audio-panel__item"
              :class="{
                'audio-panel__item--active': t.id === audio.currentTrackId,
                'audio-panel__item--manual': t.id === audio.manualTrackId,
              }"
              @click="onPickTrack(t.id)"
            >
              <span class="audio-panel__item-icon">{{ t.id === audio.currentTrackId ? '▶' : '·' }}</span>
              <span class="audio-panel__item-body">
                <span class="audio-panel__item-title">{{ t.title }}</span>
                <span class="audio-panel__item-mood">{{ t.mood }} · {{ t.bpm }} BPM</span>
              </span>
            </li>
          </ul>
        </section>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.audio-panel {
  position: absolute;
  top: 64px;
  width: 320px;
  max-height: min(70vh, 540px);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background: var(--surf-2);
  border: 1px solid var(--gold-line);
  border-radius: var(--r-md);
  backdrop-filter: blur(var(--blur-strong));
  -webkit-backdrop-filter: blur(var(--blur-strong));
  box-shadow: var(--shadow-2);
  z-index: 6;
  font-family: var(--font-body);
  color: var(--c-text);
}
.audio-panel__head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 14px 8px;
  border-bottom: 1px solid var(--line-soft);
}
.audio-panel__head small {
  font-size: 9px;
  text-transform: uppercase;
  letter-spacing: 0.2em;
  color: var(--c-accent);
  font-weight: 600;
}
.audio-panel__close {
  background: none;
  border: none;
  color: var(--c-text-mute);
  font-size: 18px;
  line-height: 1;
  padding: 0 2px;
  cursor: pointer;
  transition: color 140ms ease;
}
.audio-panel__close:hover { color: var(--c-text); }

.audio-panel__transport {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px 8px;
}
.audio-panel__mute {
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  background: var(--gold-fill);
  border: 1px solid var(--gold-line);
  color: var(--c-accent);
  border-radius: var(--r-sm);
  cursor: pointer;
  font-size: 16px;
  transition: all 140ms ease;
}
.audio-panel__mute:hover {
  background: var(--gold-fill-strong);
  border-color: var(--gold-line-strong);
}
.audio-panel__mute--off {
  background: rgba(255, 255, 255, 0.04);
  border-color: var(--line-mid);
  color: var(--c-text-mute);
}
.audio-panel__now {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.audio-panel__now-label {
  font-size: 9px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--c-text-mute);
}
.audio-panel__now-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  letter-spacing: 0.04em;
  color: var(--c-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.audio-panel__now-dot {
  width: 6px; height: 6px; border-radius: 50%;
  background: var(--c-accent);
  box-shadow: 0 0 6px rgba(245, 196, 81, 0.7);
  flex-shrink: 0;
  animation: pulse 2.4s ease-in-out infinite;
}
.audio-panel__now-dot--loading { animation: pulse-fast 0.7s ease-in-out infinite; }
@keyframes pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.55; transform: scale(0.85); }
}
@keyframes pulse-fast {
  0%, 100% { opacity: 0.4; transform: scale(0.7); }
  50% { opacity: 1; transform: scale(1.1); }
}
.audio-panel__skip {
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  background: transparent;
  border: 1px solid var(--line-mid);
  border-radius: var(--r-sm);
  color: var(--c-accent);
  font-size: 16px;
  cursor: pointer;
  transition: all 140ms ease;
}
.audio-panel__skip:hover {
  background: var(--gold-fill);
  border-color: var(--gold-line-strong);
}
.audio-panel__skip:disabled { opacity: 0.35; cursor: not-allowed; }

.audio-panel__volume {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 4px 14px 12px;
  font-size: 9px;
  text-transform: uppercase;
  letter-spacing: 0.18em;
  color: var(--c-text-mute);
}
.audio-panel__volume input {
  flex: 1;
  -webkit-appearance: none;
  appearance: none;
  height: 4px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.12);
  outline: none;
  cursor: pointer;
}
.audio-panel__volume input::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 14px; height: 14px;
  background: var(--c-accent); border-radius: 50%;
  cursor: pointer;
  box-shadow: 0 0 6px rgba(245, 196, 81, 0.5);
}
.audio-panel__volume input::-moz-range-thumb {
  width: 14px; height: 14px;
  background: var(--c-accent); border-radius: 50%;
  border: none; cursor: pointer;
}
.audio-panel__volume input:disabled { opacity: 0.3; }
.audio-panel__volume-value {
  font-family: var(--font-mono);
  color: var(--c-text);
  min-width: 22px;
  text-align: right;
  font-size: 11px;
  letter-spacing: 0;
}

.audio-panel__sub {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 14px 6px;
  border-top: 1px solid var(--line-soft);
}
.audio-panel__sub span {
  font-size: 9px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--c-text-mute);
  font-weight: 600;
}
.audio-panel__auto {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  background: transparent;
  border: 1px solid var(--line-mid);
  border-radius: var(--r-pill);
  color: var(--c-text-mute);
  padding: 3px 9px;
  cursor: pointer;
  font-size: 9px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  transition: all 150ms ease;
  font-family: inherit;
}
.audio-panel__auto:hover {
  border-color: var(--gold-line-strong);
  color: var(--c-text);
}
.audio-panel__auto--on {
  background: var(--gold-fill);
  border-color: var(--gold-line-strong);
  color: var(--c-accent);
}
.audio-panel__auto-dot {
  width: 6px; height: 6px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.55;
}
.audio-panel__auto--on .audio-panel__auto-dot { opacity: 1; }

.audio-panel__lib {
  flex: 1;
  overflow-y: auto;
  padding: 4px 8px 12px;
}
.audio-panel__sec { margin-bottom: 8px; }
.audio-panel__sec:last-child { margin-bottom: 0; }
.audio-panel__sec h4 {
  margin: 6px 6px 4px;
  font-size: 9px;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--c-text-mute);
}
.audio-panel__sec ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.audio-panel__item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--r-sm);
  cursor: pointer;
  transition: background 100ms ease;
}
.audio-panel__item:hover { background: rgba(245, 196, 81, 0.07); }
.audio-panel__item--active {
  background: var(--gold-fill);
}
.audio-panel__item--manual.audio-panel__item--active {
  outline: 1px solid var(--gold-line-strong);
}
.audio-panel__item-icon {
  width: 14px;
  text-align: center;
  font-size: 11px;
  color: var(--c-accent);
  flex-shrink: 0;
}
.audio-panel__item--active .audio-panel__item-icon {
  text-shadow: 0 0 6px rgba(245, 196, 81, 0.7);
}
.audio-panel__item-body {
  display: flex;
  flex-direction: column;
  gap: 1px;
  flex-grow: 1;
  min-width: 0;
}
.audio-panel__item-title {
  font-size: 12px;
  letter-spacing: 0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.audio-panel__item-mood {
  font-size: 9px;
  text-transform: uppercase;
  letter-spacing: 0.1em;
  color: var(--c-text-mute);
}
.audio-panel__item--active .audio-panel__item-title { color: #f5e7c4; }

.audio-panel__lib::-webkit-scrollbar { width: 6px; }
.audio-panel__lib::-webkit-scrollbar-track { background: transparent; }
.audio-panel__lib::-webkit-scrollbar-thumb {
  background: rgba(245, 196, 81, 0.25);
  border-radius: 3px;
}
.audio-panel__lib::-webkit-scrollbar-thumb:hover { background: var(--gold-line-strong); }

.rail-pop-enter-active, .rail-pop-leave-active {
  transition: opacity 200ms var(--ease-out-fancy), transform 220ms var(--ease-out-fancy);
}
.rail-pop-enter-from, .rail-pop-leave-to {
  opacity: 0;
  transform: translateY(-6px) scale(0.99);
}
</style>
