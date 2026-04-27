<script setup lang="ts">
import { computed } from "vue";
import { useAudioStore } from "../stores/audio.js";

const audio = useAudioStore();

const icon = computed(() => {
  if (audio.mode === "music") return "♬";
  if (audio.mode === "ambient") return "🌆";
  return "🔇";
});

const label = computed(() => {
  if (audio.mode === "music") return "Musik";
  if (audio.mode === "ambient") return "Ambiente";
  return "Aus";
});

const showTrack = computed(
  () => audio.mode === "music" && !!audio.currentTrackTitle,
);

function onCycle() {
  // First click = user gesture → bootstrap WebAudio.
  audio.ensureStarted();
  audio.cycleMode();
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
</script>

<template>
  <div class="audio-toggle">
    <button
      class="audio-toggle__btn"
      :class="{ 'audio-toggle__btn--off': audio.mode === 'off' }"
      :title="`Audio: ${label} (Klick wechselt: Musik → Ambiente → Aus)`"
      @click="onCycle"
    >
      <span class="audio-toggle__icon">{{ icon }}</span>
      <span class="audio-toggle__label">{{ label }}</span>
    </button>
    <Transition name="track-fade">
      <div v-if="showTrack" class="audio-toggle__track" :title="audio.currentTrackTitle ?? ''">
        <span class="audio-toggle__track-dot"></span>
        <span class="audio-toggle__track-title">{{ audio.currentTrackTitle }}</span>
        <button
          class="audio-toggle__skip"
          title="Nächstes Stück"
          @click="onSkip"
        >»</button>
      </div>
    </Transition>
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
</template>

<style scoped>
.audio-toggle {
  position: absolute;
  top: 16px;
  right: 16px;
  z-index: 6;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  background: rgba(10, 14, 28, 0.78);
  border: 1px solid rgba(245, 196, 81, 0.18);
  border-radius: 12px;
  backdrop-filter: blur(8px);
  font-family: var(--font-ui, "Inter", sans-serif);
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
.audio-toggle__btn--off {
  opacity: 0.55;
}
.audio-toggle__icon {
  font-size: 14px;
}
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
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #f5c451;
  box-shadow: 0 0 6px rgba(245, 196, 81, 0.7);
  flex-shrink: 0;
  animation: pulse 2.4s ease-in-out infinite;
}
@keyframes pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.55; transform: scale(0.85); }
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
.audio-toggle__skip:hover {
  opacity: 1;
  transform: translateX(1px);
}
.audio-toggle__slider {
  -webkit-appearance: none;
  appearance: none;
  width: 80px;
  height: 4px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.12);
  outline: none;
  cursor: pointer;
}
.audio-toggle__slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 12px;
  height: 12px;
  background: #f5c451;
  border-radius: 50%;
  cursor: pointer;
  box-shadow: 0 0 6px rgba(245, 196, 81, 0.5);
}
.audio-toggle__slider::-moz-range-thumb {
  width: 12px;
  height: 12px;
  background: #f5c451;
  border-radius: 50%;
  border: none;
  cursor: pointer;
}
.audio-toggle__slider:disabled {
  opacity: 0.3;
}

.track-fade-enter-active,
.track-fade-leave-active {
  transition: opacity 200ms ease, transform 200ms ease;
}
.track-fade-enter-from,
.track-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>
