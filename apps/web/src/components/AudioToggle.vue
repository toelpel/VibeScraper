<script setup lang="ts">
import { computed, ref } from "vue";
import { useAudioStore } from "../stores/audio.js";

const audio = useAudioStore();

const icon = computed(() => (audio.mode === "music" ? "♬" : "🔇"));
const label = computed(() => (audio.mode === "music" ? "Musik" : "Aus"));

const showTrack = computed(
  () => audio.mode === "music" && (!!audio.currentTrackTitle || audio.loading),
);

const trackTitle = computed(() => {
  if (audio.loading) return "Lädt…";
  return audio.currentTrackTitle ?? "";
});

const jukeOpen = ref(false);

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

function toggleJukebox() {
  audio.ensureStarted();
  jukeOpen.value = !jukeOpen.value;
}
</script>

<template>
  <div class="audio-toggle">
    <div class="audio-toggle__row">
      <button
        class="audio-toggle__btn"
        :class="{ 'audio-toggle__btn--off': audio.mode === 'off' }"
        :title="`Audio: ${label} (Klick wechselt Musik an/aus)`"
        @click="onCycle"
      >
        <span class="audio-toggle__icon">{{ icon }}</span>
        <span class="audio-toggle__label">{{ label }}</span>
      </button>
      <Transition name="track-fade">
        <div v-if="showTrack" class="audio-toggle__track" :title="trackTitle">
          <span class="audio-toggle__track-dot" :class="{ 'audio-toggle__track-dot--loading': audio.loading }"></span>
          <span class="audio-toggle__track-title">{{ trackTitle }}</span>
          <button
            v-if="!audio.loading"
            class="audio-toggle__skip"
            title="Nächstes Stück"
            @click="onSkip"
          >»</button>
        </div>
      </Transition>
      <button
        v-if="audio.mode === 'music'"
        class="audio-toggle__juke-btn"
        :class="{ 'audio-toggle__juke-btn--open': jukeOpen, 'audio-toggle__juke-btn--manual': audio.manualTrackId }"
        :title="audio.manualTrackId ? 'Jukebox (manuell)' : 'Jukebox'"
        @click="toggleJukebox"
      >
        <span>♪</span>
        <svg viewBox="0 0 8 6" width="8" height="6" :class="{ 'audio-toggle__juke-chev--open': jukeOpen }">
          <path d="M0 1 L4 5 L8 1" stroke="currentColor" stroke-width="1.2" fill="none" />
        </svg>
      </button>
      <input
        type="range"
        min="0"
        max="100"
        :value="Math.round(audio.volume * 100)"
        class="audio-toggle__slider"
        :disabled="audio.mode === 'off'"
        title="Lautstärke"
        @input="onVolume"
      />
    </div>

    <Transition name="juke">
      <div v-if="jukeOpen && audio.mode === 'music'" class="jukebox">
        <header class="jukebox__head">
          <span class="jukebox__head-title">Jukebox</span>
          <button
            class="jukebox__auto"
            :class="{ 'jukebox__auto--active': !audio.manualTrackId }"
            :title="audio.manualTrackId ? 'Zur automatischen Auswahl zurück' : 'Auswahl folgt dem Spielzustand'"
            @click="onAuto"
          >
            <span class="jukebox__auto-dot"></span>
            <span>Auto</span>
          </button>
        </header>

        <section v-if="audio.menuTracks.length" class="jukebox__section">
          <h4 class="jukebox__section-title">Hauptmenü</h4>
          <ul class="jukebox__list">
            <li
              v-for="t in audio.menuTracks"
              :key="t.id"
              class="jukebox__item"
              :class="{ 'jukebox__item--active': t.id === audio.currentTrackId, 'jukebox__item--manual': t.id === audio.manualTrackId }"
              @click="onPickTrack(t.id)"
            >
              <span class="jukebox__item-icon">{{ t.id === audio.currentTrackId ? '▶' : '·' }}</span>
              <span class="jukebox__item-body">
                <span class="jukebox__item-title">{{ t.title }}</span>
                <span class="jukebox__item-mood">{{ t.mood }} · {{ t.bpm }} BPM</span>
              </span>
            </li>
          </ul>
        </section>

        <section class="jukebox__section">
          <h4 class="jukebox__section-title">Im Spiel</h4>
          <ul class="jukebox__list">
            <li
              v-for="t in audio.gameTracks"
              :key="t.id"
              class="jukebox__item"
              :class="{ 'jukebox__item--active': t.id === audio.currentTrackId, 'jukebox__item--manual': t.id === audio.manualTrackId }"
              @click="onPickTrack(t.id)"
            >
              <span class="jukebox__item-icon">{{ t.id === audio.currentTrackId ? '▶' : '·' }}</span>
              <span class="jukebox__item-body">
                <span class="jukebox__item-title">{{ t.title }}</span>
                <span class="jukebox__item-mood">{{ t.mood }} · {{ t.bpm }} BPM</span>
              </span>
            </li>
          </ul>
        </section>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.audio-toggle {
  position: absolute;
  top: 16px;
  right: 16px;
  z-index: 6;
  font-family: var(--font-ui, "Inter", sans-serif);
}
.audio-toggle__row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  background: rgba(10, 14, 28, 0.78);
  border: 1px solid rgba(245, 196, 81, 0.18);
  border-radius: 12px;
  backdrop-filter: blur(8px);
}
.audio-toggle__btn {
  display: flex;
  align-items: center;
  gap: 6px;
  background: transparent;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 8px;
  color: #f5f5f0;
  padding: 5px 10px;
  cursor: pointer;
  transition: all 150ms ease;
  font-family: inherit;
}
.audio-toggle__btn:hover {
  background: rgba(245, 196, 81, 0.1);
  border-color: rgba(245, 196, 81, 0.4);
}
.audio-toggle__btn--off { opacity: 0.55; }
.audio-toggle__icon { font-size: 14px; }
.audio-toggle__label {
  font-size: 10px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.audio-toggle__track {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px 4px 6px;
  border-radius: 999px;
  background: rgba(245, 196, 81, 0.08);
  border: 1px solid rgba(245, 196, 81, 0.22);
  font-size: 10px;
  letter-spacing: 0.04em;
  color: #f5e7c4;
  max-width: 180px;
  overflow: hidden;
}
.audio-toggle__track-dot {
  width: 6px; height: 6px; border-radius: 50%;
  background: #f5c451;
  box-shadow: 0 0 6px rgba(245, 196, 81, 0.7);
  flex-shrink: 0;
  animation: pulse 2.4s ease-in-out infinite;
}
.audio-toggle__track-dot--loading { animation: pulse-fast 0.7s ease-in-out infinite; }
@keyframes pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.55; transform: scale(0.85); }
}
@keyframes pulse-fast {
  0%, 100% { opacity: 0.4; transform: scale(0.7); }
  50% { opacity: 1; transform: scale(1.1); }
}
.audio-toggle__track-title {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant: small-caps;
  letter-spacing: 0.08em;
}
.audio-toggle__skip {
  background: transparent;
  border: none;
  color: #f5c451;
  font-size: 14px;
  line-height: 1;
  padding: 0 2px;
  cursor: pointer;
  opacity: 0.7;
  transition: opacity 120ms ease, transform 120ms ease;
}
.audio-toggle__skip:hover { opacity: 1; transform: translateX(1px); }

.audio-toggle__juke-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: transparent;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 8px;
  color: #f5f5f0;
  padding: 4px 8px;
  cursor: pointer;
  transition: all 150ms ease;
  font-size: 12px;
  line-height: 1;
}
.audio-toggle__juke-btn:hover {
  background: rgba(245, 196, 81, 0.1);
  border-color: rgba(245, 196, 81, 0.4);
}
.audio-toggle__juke-btn--open {
  background: rgba(245, 196, 81, 0.15);
  border-color: rgba(245, 196, 81, 0.55);
  color: #f5c451;
}
.audio-toggle__juke-btn--manual {
  border-color: rgba(245, 196, 81, 0.45);
  color: #f5c451;
}
.audio-toggle__juke-chev--open { transform: rotate(180deg); }
.audio-toggle__slider {
  -webkit-appearance: none;
  appearance: none;
  width: 70px;
  height: 4px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.12);
  outline: none;
  cursor: pointer;
}
.audio-toggle__slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 12px; height: 12px;
  background: #f5c451; border-radius: 50%;
  cursor: pointer;
  box-shadow: 0 0 6px rgba(245, 196, 81, 0.5);
}
.audio-toggle__slider::-moz-range-thumb {
  width: 12px; height: 12px;
  background: #f5c451; border-radius: 50%;
  border: none; cursor: pointer;
}
.audio-toggle__slider:disabled { opacity: 0.3; }

.track-fade-enter-active, .track-fade-leave-active {
  transition: opacity 200ms ease, transform 200ms ease;
}
.track-fade-enter-from, .track-fade-leave-to {
  opacity: 0; transform: translateY(-4px);
}

/* ---- Jukebox ---- */
.jukebox {
  margin-top: 8px;
  width: 280px;
  max-height: 60vh;
  overflow-y: auto;
  background: rgba(10, 14, 28, 0.92);
  border: 1px solid rgba(245, 196, 81, 0.22);
  border-radius: 12px;
  backdrop-filter: blur(10px);
  padding: 10px 12px 12px;
  box-shadow: 0 12px 32px -8px rgba(0, 0, 0, 0.6);
  color: #f5f5f0;
}
.jukebox__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 8px;
  border-bottom: 1px solid rgba(245, 196, 81, 0.12);
  margin-bottom: 10px;
}
.jukebox__head-title {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: #f5c451;
}
.jukebox__auto {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  background: transparent;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 999px;
  color: rgba(245, 245, 240, 0.7);
  padding: 3px 9px;
  cursor: pointer;
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  transition: all 150ms ease;
  font-family: inherit;
}
.jukebox__auto:hover {
  border-color: rgba(245, 196, 81, 0.4);
  color: #f5e7c4;
}
.jukebox__auto--active {
  background: rgba(245, 196, 81, 0.12);
  border-color: rgba(245, 196, 81, 0.55);
  color: #f5c451;
}
.jukebox__auto-dot {
  width: 6px; height: 6px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.55;
}
.jukebox__auto--active .jukebox__auto-dot { opacity: 1; }
.jukebox__section { margin-bottom: 10px; }
.jukebox__section:last-child { margin-bottom: 0; }
.jukebox__section-title {
  margin: 4px 0 6px 0;
  font-size: 9px;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: rgba(245, 245, 240, 0.45);
}
.jukebox__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.jukebox__item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 6px;
  cursor: pointer;
  transition: background 100ms ease;
}
.jukebox__item:hover {
  background: rgba(245, 196, 81, 0.08);
}
.jukebox__item--active {
  background: rgba(245, 196, 81, 0.14);
}
.jukebox__item--active:hover {
  background: rgba(245, 196, 81, 0.18);
}
.jukebox__item--manual.jukebox__item--active {
  outline: 1px solid rgba(245, 196, 81, 0.4);
}
.jukebox__item-icon {
  width: 14px;
  text-align: center;
  font-size: 11px;
  color: #f5c451;
  flex-shrink: 0;
}
.jukebox__item--active .jukebox__item-icon {
  text-shadow: 0 0 6px rgba(245, 196, 81, 0.7);
}
.jukebox__item-body {
  display: flex;
  flex-direction: column;
  gap: 1px;
  flex-grow: 1;
  min-width: 0;
}
.jukebox__item-title {
  font-size: 12px;
  letter-spacing: 0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.jukebox__item-mood {
  font-size: 9px;
  text-transform: uppercase;
  letter-spacing: 0.1em;
  color: rgba(245, 245, 240, 0.45);
}
.jukebox__item--active .jukebox__item-title { color: #f5e7c4; }

.juke-enter-active, .juke-leave-active {
  transition: opacity 180ms ease, transform 180ms ease;
}
.juke-enter-from, .juke-leave-to {
  opacity: 0; transform: translateY(-6px);
}

/* Custom scrollbar for jukebox */
.jukebox::-webkit-scrollbar { width: 6px; }
.jukebox::-webkit-scrollbar-track { background: transparent; }
.jukebox::-webkit-scrollbar-thumb {
  background: rgba(245, 196, 81, 0.25);
  border-radius: 3px;
}
.jukebox::-webkit-scrollbar-thumb:hover { background: rgba(245, 196, 81, 0.4); }
</style>
