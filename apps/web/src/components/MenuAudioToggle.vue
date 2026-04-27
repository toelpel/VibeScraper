<script setup lang="ts">
/**
 * MenuAudioToggle — compact, self-contained audio widget for the StartScreen.
 *
 * In-game, audio is controlled via the ActionRail (which opens AudioPanel).
 * The menu has no rail, so it gets this slim widget instead: mute · now-playing
 * pill · skip · jukebox-chevron, with a dropdown library underneath that mirrors
 * the in-game panel. Same audio store, same design tokens.
 */
import { computed, ref } from "vue";
import { useAudioStore } from "../stores/audio.js";

const audio = useAudioStore();

const icon = computed(() => (audio.mode === "music" ? "♬" : "🔇"));

const trackTitle = computed(() => {
  if (audio.loading) return "Lädt…";
  return audio.currentTrackTitle ?? "";
});
const showTrack = computed(
  () => audio.mode === "music" && (!!audio.currentTrackTitle || audio.loading),
);

const open = ref(false);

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
function toggleOpen() {
  audio.ensureStarted();
  open.value = !open.value;
}
</script>

<template>
  <div class="menu-audio">
    <div class="menu-audio__row">
      <button
        class="menu-audio__btn"
        :class="{ 'menu-audio__btn--off': audio.mode === 'off' }"
        :title="audio.mode === 'music' ? 'Musik aus' : 'Musik an'"
        @click="onCycle"
      >
        <span class="menu-audio__icon">{{ icon }}</span>
      </button>

      <Transition name="track-fade">
        <div v-if="showTrack" class="menu-audio__track" :title="trackTitle">
          <span
            class="menu-audio__dot"
            :class="{ 'menu-audio__dot--loading': audio.loading }"
          ></span>
          <span class="menu-audio__track-title">{{ trackTitle }}</span>
          <button
            v-if="!audio.loading"
            class="menu-audio__skip"
            title="Nächstes Stück"
            @click="onSkip"
          >»</button>
        </div>
      </Transition>

      <button
        v-if="audio.mode === 'music'"
        class="menu-audio__juke"
        :class="{ 'menu-audio__juke--open': open, 'menu-audio__juke--manual': audio.manualTrackId }"
        :title="audio.manualTrackId ? 'Jukebox (manuell)' : 'Jukebox'"
        @click="toggleOpen"
      >
        <span>♪</span>
        <svg viewBox="0 0 8 6" width="8" height="6" :class="{ 'menu-audio__chev--open': open }">
          <path d="M0 1 L4 5 L8 1" stroke="currentColor" stroke-width="1.2" fill="none" />
        </svg>
      </button>

      <input
        type="range"
        min="0"
        max="100"
        :value="Math.round(audio.volume * 100)"
        class="menu-audio__slider"
        :disabled="audio.mode === 'off'"
        title="Lautstärke"
        @input="onVolume"
      />
    </div>

    <Transition name="juke">
      <div v-if="open && audio.mode === 'music'" class="menu-audio__lib">
        <header class="menu-audio__lib-head">
          <span>Jukebox</span>
          <button
            class="menu-audio__auto"
            :class="{ 'menu-audio__auto--on': !audio.manualTrackId }"
            :title="audio.manualTrackId ? 'Wieder automatisch wählen' : 'Auswahl folgt dem Spielzustand'"
            @click="onAuto"
          >
            <span class="menu-audio__auto-dot"></span>
            <span>Auto</span>
          </button>
        </header>

        <section v-if="audio.menuTracks.length" class="menu-audio__sec">
          <h4>Hauptmenü</h4>
          <ul>
            <li
              v-for="t in audio.menuTracks"
              :key="t.id"
              class="menu-audio__item"
              :class="{
                'menu-audio__item--active': t.id === audio.currentTrackId,
                'menu-audio__item--manual': t.id === audio.manualTrackId,
              }"
              @click="onPickTrack(t.id)"
            >
              <span class="menu-audio__item-icon">{{ t.id === audio.currentTrackId ? '▶' : '·' }}</span>
              <span class="menu-audio__item-body">
                <span class="menu-audio__item-title">{{ t.title }}</span>
                <span class="menu-audio__item-mood">{{ t.mood }} · {{ t.bpm }} BPM</span>
              </span>
            </li>
          </ul>
        </section>

        <section class="menu-audio__sec">
          <h4>Im Spiel</h4>
          <ul>
            <li
              v-for="t in audio.gameTracks"
              :key="t.id"
              class="menu-audio__item"
              :class="{
                'menu-audio__item--active': t.id === audio.currentTrackId,
                'menu-audio__item--manual': t.id === audio.manualTrackId,
              }"
              @click="onPickTrack(t.id)"
            >
              <span class="menu-audio__item-icon">{{ t.id === audio.currentTrackId ? '▶' : '·' }}</span>
              <span class="menu-audio__item-body">
                <span class="menu-audio__item-title">{{ t.title }}</span>
                <span class="menu-audio__item-mood">{{ t.mood }} · {{ t.bpm }} BPM</span>
              </span>
            </li>
          </ul>
        </section>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.menu-audio {
  position: absolute;
  top: var(--edge);
  right: var(--edge);
  z-index: 6;
  font-family: var(--font-body);
}
.menu-audio__row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  background: var(--surf-1);
  border: 1px solid var(--gold-line);
  border-radius: var(--r-md);
  backdrop-filter: blur(var(--blur-soft));
  -webkit-backdrop-filter: blur(var(--blur-soft));
  box-shadow: var(--shadow-1);
}
.menu-audio__btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 28px;
  background: transparent;
  border: 1px solid var(--line-mid);
  border-radius: var(--r-sm);
  color: var(--c-text);
  cursor: pointer;
  transition: all 150ms ease;
  font-size: 14px;
}
.menu-audio__btn:hover {
  background: var(--gold-fill);
  border-color: var(--gold-line-strong);
}
.menu-audio__btn--off { opacity: 0.55; }
.menu-audio__icon { line-height: 1; }
.menu-audio__track {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px 4px 6px;
  border-radius: var(--r-pill);
  background: var(--gold-fill);
  border: 1px solid var(--gold-line);
  font-size: 10px;
  letter-spacing: 0.04em;
  color: #f5e7c4;
  max-width: 200px;
  overflow: hidden;
}
.menu-audio__dot {
  width: 6px; height: 6px; border-radius: 50%;
  background: var(--c-accent);
  box-shadow: 0 0 6px rgba(245, 196, 81, 0.7);
  flex-shrink: 0;
  animation: menu-pulse 2.4s ease-in-out infinite;
}
.menu-audio__dot--loading { animation: menu-pulse-fast 0.7s ease-in-out infinite; }
@keyframes menu-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.55; transform: scale(0.85); }
}
@keyframes menu-pulse-fast {
  0%, 100% { opacity: 0.4; transform: scale(0.7); }
  50% { opacity: 1; transform: scale(1.1); }
}
.menu-audio__track-title {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant: small-caps;
  letter-spacing: 0.08em;
}
.menu-audio__skip {
  background: transparent;
  border: none;
  color: var(--c-accent);
  font-size: 14px;
  line-height: 1;
  padding: 0 2px;
  cursor: pointer;
  opacity: 0.7;
  transition: opacity 120ms ease, transform 120ms ease;
}
.menu-audio__skip:hover { opacity: 1; transform: translateX(1px); }

.menu-audio__juke {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: transparent;
  border: 1px solid var(--line-mid);
  border-radius: var(--r-sm);
  color: var(--c-text);
  padding: 4px 8px;
  cursor: pointer;
  transition: all 150ms ease;
  font-size: 12px;
  line-height: 1;
}
.menu-audio__juke:hover {
  background: var(--gold-fill);
  border-color: var(--gold-line-strong);
}
.menu-audio__juke--open {
  background: var(--gold-fill-strong);
  border-color: var(--gold-line-strong);
  color: var(--c-accent);
}
.menu-audio__juke--manual {
  border-color: var(--gold-line-strong);
  color: var(--c-accent);
}
.menu-audio__chev--open { transform: rotate(180deg); }

.menu-audio__slider {
  -webkit-appearance: none;
  appearance: none;
  width: 70px;
  height: 4px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.12);
  outline: none;
  cursor: pointer;
}
.menu-audio__slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 12px; height: 12px;
  background: var(--c-accent); border-radius: 50%;
  cursor: pointer;
  box-shadow: 0 0 6px rgba(245, 196, 81, 0.5);
}
.menu-audio__slider::-moz-range-thumb {
  width: 12px; height: 12px;
  background: var(--c-accent); border-radius: 50%;
  border: none; cursor: pointer;
}
.menu-audio__slider:disabled { opacity: 0.3; }

.track-fade-enter-active, .track-fade-leave-active {
  transition: opacity 200ms ease, transform 200ms ease;
}
.track-fade-enter-from, .track-fade-leave-to {
  opacity: 0; transform: translateY(-4px);
}

.menu-audio__lib {
  margin-top: 8px;
  width: 300px;
  max-height: min(60vh, 480px);
  overflow-y: auto;
  background: var(--surf-2);
  border: 1px solid var(--gold-line);
  border-radius: var(--r-md);
  backdrop-filter: blur(var(--blur-strong));
  -webkit-backdrop-filter: blur(var(--blur-strong));
  padding: 10px 12px 12px;
  box-shadow: var(--shadow-2);
  color: var(--c-text);
}
.menu-audio__lib-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--line-soft);
  margin-bottom: 10px;
}
.menu-audio__lib-head > span:first-child {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--c-accent);
}
.menu-audio__auto {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  background: transparent;
  border: 1px solid var(--line-mid);
  border-radius: var(--r-pill);
  color: var(--c-text-mute);
  padding: 3px 9px;
  cursor: pointer;
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  transition: all 150ms ease;
  font-family: inherit;
}
.menu-audio__auto:hover {
  border-color: var(--gold-line-strong);
  color: var(--c-text);
}
.menu-audio__auto--on {
  background: var(--gold-fill);
  border-color: var(--gold-line-strong);
  color: var(--c-accent);
}
.menu-audio__auto-dot {
  width: 6px; height: 6px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.55;
}
.menu-audio__auto--on .menu-audio__auto-dot { opacity: 1; }
.menu-audio__sec { margin-bottom: 10px; }
.menu-audio__sec:last-child { margin-bottom: 0; }
.menu-audio__sec h4 {
  margin: 4px 0 6px 0;
  font-size: 9px;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--c-text-mute);
}
.menu-audio__sec ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.menu-audio__item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--r-sm);
  cursor: pointer;
  transition: background 100ms ease;
}
.menu-audio__item:hover { background: var(--gold-fill); }
.menu-audio__item--active { background: var(--gold-fill-strong); }
.menu-audio__item--active:hover { background: var(--gold-fill-strong); }
.menu-audio__item--manual.menu-audio__item--active {
  outline: 1px solid var(--gold-line-strong);
}
.menu-audio__item-icon {
  width: 14px;
  text-align: center;
  font-size: 11px;
  color: var(--c-accent);
  flex-shrink: 0;
}
.menu-audio__item--active .menu-audio__item-icon {
  text-shadow: 0 0 6px rgba(245, 196, 81, 0.7);
}
.menu-audio__item-body {
  display: flex;
  flex-direction: column;
  gap: 1px;
  flex-grow: 1;
  min-width: 0;
}
.menu-audio__item-title {
  font-size: 12px;
  letter-spacing: 0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.menu-audio__item-mood {
  font-size: 9px;
  text-transform: uppercase;
  letter-spacing: 0.1em;
  color: var(--c-text-mute);
}
.menu-audio__item--active .menu-audio__item-title { color: #f5e7c4; }

.juke-enter-active, .juke-leave-active {
  transition: opacity 180ms ease, transform 180ms ease;
}
.juke-enter-from, .juke-leave-to {
  opacity: 0; transform: translateY(-6px);
}

.menu-audio__lib::-webkit-scrollbar { width: 6px; }
.menu-audio__lib::-webkit-scrollbar-track { background: transparent; }
.menu-audio__lib::-webkit-scrollbar-thumb {
  background: rgba(245, 196, 81, 0.25);
  border-radius: 3px;
}
.menu-audio__lib::-webkit-scrollbar-thumb:hover { background: var(--gold-line-strong); }
</style>
