<script setup lang="ts">
/**
 * Erinnerungen — auto-generated and manually-shot snapshots from the run.
 * Grid of thumbnails with a lightbox; right-click on a thumb to delete.
 *
 * Open state lives on `useUiStore.showAlbum`. Lightbox state lives on
 * `usePhotoStore.lightboxId`. We render in a teleport so the modal
 * survives any parent transform / overflow rules.
 */
import { computed } from "vue";
import {
  dayIndex,
  getSeason,
  hourOfDay,
  SEASON_LABELS_DE,
  weekdayLabel,
  type MemoryEntry,
} from "@vibescraper/shared";
import { useGameStore } from "../stores/game.js";
import { usePhotoStore } from "../stores/photo.js";
import { useUiStore } from "../stores/ui.js";

const ui = useUiStore();
const photo = usePhotoStore();
const game = useGameStore();

const memories = computed<MemoryEntry[]>(() =>
  // Newest first.
  [...(game.state.memories ?? [])].reverse(),
);

const lightboxMemory = computed<MemoryEntry | null>(() => {
  if (!photo.lightboxId) return null;
  return memories.value.find((m) => m.id === photo.lightboxId) ?? null;
});

function tickLabel(tick: number): string {
  const season = getSeason(tick);
  return `Tag ${dayIndex(tick)} · ${SEASON_LABELS_DE[season]} · ${weekdayLabel(tick)} ${String(hourOfDay(tick)).padStart(2, "0")}:${String(tick % 60).padStart(2, "0")}`;
}

function onThumbContextMenu(e: MouseEvent, id: string) {
  e.preventDefault();
  if (confirm("Erinnerung löschen?")) photo.removeMemory(id);
}
</script>

<template>
  <Teleport to="body">
    <Transition name="album-fade">
      <div v-if="ui.showAlbum" class="album-scrim" @click="ui.closeAlbum()">
        <div class="album-panel" @click.stop>
          <header class="album-panel__head">
            <h2>Erinnerungen</h2>
            <span class="album-panel__count">{{ memories.length }}/24</span>
            <button class="album-panel__close" @click="ui.closeAlbum()" aria-label="Schliessen">×</button>
          </header>

          <div v-if="memories.length === 0" class="album-panel__empty">
            <p>Noch keine Erinnerungen.</p>
            <p class="hint">Drücke <kbd>K</kbd> für den Foto-Modus, oder warte auf Quest-/Stern-Momente.</p>
          </div>

          <div v-else class="album-grid">
            <button
              v-for="m in memories"
              :key="m.id"
              class="album-thumb"
              :class="{ 'album-thumb--pinned': m.pinned }"
              @click="photo.openLightbox(m.id)"
              @contextmenu="onThumbContextMenu($event, m.id)"
            >
              <img :src="m.image" :alt="m.title" loading="lazy" />
              <span class="album-thumb__pin" v-if="m.pinned" title="Angepinnt">📌</span>
              <div class="album-thumb__caption">
                <div class="album-thumb__title">{{ m.title }}</div>
                <div class="album-thumb__date">{{ tickLabel(m.tick) }}</div>
              </div>
            </button>
          </div>
        </div>
      </div>
    </Transition>

    <Transition name="album-fade">
      <div
        v-if="lightboxMemory"
        class="album-lightbox-scrim"
        @click="photo.closeLightbox()"
      >
        <div class="album-lightbox" @click.stop>
          <img :src="lightboxMemory.image" :alt="lightboxMemory.title" />
          <div class="album-lightbox__bar">
            <div>
              <div class="album-lightbox__title">{{ lightboxMemory.title }}</div>
              <div class="album-lightbox__meta">{{ tickLabel(lightboxMemory.tick) }}</div>
            </div>
            <div class="album-lightbox__actions">
              <button class="menu-btn menu-btn--ghost" @click="photo.downloadMemory(lightboxMemory.id)">
                Herunterladen
              </button>
              <button class="menu-btn menu-btn--ghost" @click="photo.removeMemory(lightboxMemory.id)">
                Löschen
              </button>
              <button class="menu-btn" @click="photo.closeLightbox()">Schliessen</button>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.album-scrim {
  position: fixed;
  inset: 0;
  background: rgba(2, 4, 12, 0.78);
  backdrop-filter: blur(6px);
  z-index: 100;
  display: grid;
  place-items: center;
  padding: 32px;
}

.album-panel {
  width: min(960px, 96vw);
  max-height: 88vh;
  background: var(--surf-3);
  border: 1px solid var(--gold-line-strong);
  border-radius: var(--r-lg);
  box-shadow: var(--shadow-3);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.album-panel__head {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 18px 22px;
  border-bottom: 1px solid var(--gold-line);
}
.album-panel__head h2 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 22px;
  letter-spacing: 0.1em;
  color: var(--c-accent);
}
.album-panel__count {
  font-size: 12px;
  color: var(--c-text-dim);
  font-variant-numeric: tabular-nums;
}
.album-panel__close {
  margin-left: auto;
  font-size: 28px;
  line-height: 1;
  color: var(--c-text-dim);
  padding: 4px 12px;
  border-radius: var(--r-sm);
}
.album-panel__close:hover { background: var(--gold-fill); color: var(--c-accent); }

.album-panel__empty {
  padding: 64px 22px;
  text-align: center;
  color: var(--c-text-dim);
}
.album-panel__empty .hint {
  font-size: 12px;
  margin-top: 8px;
}
.album-panel__empty kbd {
  background: var(--surf-2);
  padding: 2px 6px;
  border-radius: 4px;
  border: 1px solid var(--gold-line);
  color: var(--c-accent);
  font-family: var(--font-mono);
  font-size: 11px;
}

.album-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 14px;
  padding: 18px;
  overflow-y: auto;
}

.album-thumb {
  position: relative;
  background: var(--surf-2);
  border: 1px solid var(--line-mid);
  border-radius: var(--r-md);
  padding: 0;
  overflow: hidden;
  cursor: pointer;
  transition: transform 220ms var(--ease-out-fancy), border-color 220ms;
  display: flex;
  flex-direction: column;
}
.album-thumb:hover {
  transform: translateY(-2px);
  border-color: var(--gold-line-strong);
  box-shadow: var(--shadow-2);
}
.album-thumb--pinned { border-color: var(--gold-line-strong); }
.album-thumb img {
  width: 100%;
  aspect-ratio: 16 / 9;
  object-fit: cover;
  display: block;
}
.album-thumb__pin {
  position: absolute;
  top: 8px;
  right: 8px;
  font-size: 14px;
  background: var(--surf-3);
  border-radius: var(--r-pill);
  padding: 2px 6px;
  border: 1px solid var(--gold-line-strong);
}
.album-thumb__caption {
  padding: 10px 12px;
  text-align: left;
}
.album-thumb__title {
  font-size: 13px;
  font-weight: 600;
  color: var(--c-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.album-thumb__date {
  font-size: 10px;
  color: var(--c-text-dim);
  letter-spacing: 0.04em;
  margin-top: 2px;
  font-variant-numeric: tabular-nums;
}

.album-lightbox-scrim {
  position: fixed;
  inset: 0;
  background: rgba(2, 4, 12, 0.92);
  backdrop-filter: blur(10px);
  z-index: 110;
  display: grid;
  place-items: center;
  padding: 32px;
}
.album-lightbox {
  background: var(--surf-3);
  border: 1px solid var(--gold-line-strong);
  border-radius: var(--r-lg);
  overflow: hidden;
  max-width: 92vw;
  max-height: 88vh;
  box-shadow: var(--shadow-3);
  display: flex;
  flex-direction: column;
}
.album-lightbox img {
  max-width: 92vw;
  max-height: 70vh;
  display: block;
}
.album-lightbox__bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 14px 20px;
  gap: 16px;
  border-top: 1px solid var(--gold-line);
}
.album-lightbox__title {
  font-weight: 600;
  font-size: 15px;
}
.album-lightbox__meta {
  font-size: 11px;
  color: var(--c-text-dim);
  margin-top: 2px;
}
.album-lightbox__actions {
  display: flex;
  gap: 8px;
}

.album-fade-enter-active,
.album-fade-leave-active {
  transition: opacity 240ms var(--ease-out-fancy);
}
.album-fade-enter-from,
.album-fade-leave-to {
  opacity: 0;
}
</style>
