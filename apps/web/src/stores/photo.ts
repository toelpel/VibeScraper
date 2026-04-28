import {
  computeVibe,
  dayIndex,
  getSeason,
  hourOfDay,
  pushMemory,
  SEASON_LABELS_DE,
  weekdayLabel,
  type GameState,
  type MemoryEntry,
} from "@vibescraper/shared";
import { defineStore } from "pinia";
import { ref } from "vue";
import {
  downloadDataUrl,
  downscaleDataUrl,
  formatStampDate,
  stampFrame,
  type StampInfo,
} from "../lib/capture.js";
import { useGameStore } from "./game.js";
import { useSessionStore } from "./session.js";
import { useToastStore } from "./toasts.js";

/**
 * Photo-mode store.
 *
 * `TowerCanvas` registers its `captureFrame()` function via `setCapture`
 * after the scene mounts; everything else (Photo-Mode shutter, auto-memory
 * triggers, album rendering) goes through this store. Keeping the bridge
 * here means components don't need to reach into the Pixi scene directly.
 */
const VIBE_LABELS_DE: Record<string, string> = {
  neutral: "Neutral",
  corporate: "Corporate",
  luxe: "Luxe",
  bohemian: "Bohemian",
  gritty: "Gritty",
  eco: "Eco",
};

let memoryIdSeq = 1;

export const usePhotoStore = defineStore("photo", () => {
  const captureFn = ref<null | (() => Promise<string>)>(null);
  /** True while the capture pipeline is running — debounces double-shutters. */
  const capturing = ref<boolean>(false);
  /** Lightbox-open memory id, or null. */
  const lightboxId = ref<string | null>(null);

  function setCapture(fn: (() => Promise<string>) | null) {
    captureFn.value = fn;
  }

  function buildStampInfo(state: GameState): StampInfo {
    const session = useSessionStore();
    const tower = session.activeSaveName ?? "Unbenannter Turm";
    const t = state.tick;
    const season = getSeason(t);
    const dateLine = formatStampDate(
      dayIndex(t),
      SEASON_LABELS_DE[season],
      weekdayLabel(t),
      hourOfDay(t),
      t % 60,
    );
    const vibe = computeVibe(state.rooms).vibe;
    return {
      towerName: tower,
      dateLine,
      vibeLabel: VIBE_LABELS_DE[vibe] ?? vibe,
      stars: state.stars,
    };
  }

  /** Manual shutter — exports a stamped PNG to disk + adds to album. */
  async function shutter(opts: { title?: string; download?: boolean } = {}) {
    if (!captureFn.value || capturing.value) return;
    capturing.value = true;
    try {
      const game = useGameStore();
      const raw = await captureFn.value();
      const info = buildStampInfo(game.state);
      const stamped = await stampFrame(raw, info);
      const thumb = await downscaleDataUrl(stamped, {
        maxWidth: 480,
        format: "jpeg",
        quality: 0.78,
      });
      addMemoryRaw(game.state, {
        title: opts.title ?? info.towerName,
        blurb: info.dateLine,
        image: thumb,
      });
      if (opts.download !== false) {
        const fname = `Vibescraper_${info.towerName.replace(/[^a-z0-9]+/gi, "-") || "tower"}_T${dayIndex(game.state.tick)}.png`;
        downloadDataUrl(stamped, fname);
        useToastStore().push(
          { kind: "info", title: "Foto exportiert", message: fname, icon: "📸" },
          3500,
        );
      }
    } catch (err) {
      console.warn("photo shutter failed", err);
    } finally {
      capturing.value = false;
    }
  }

  /**
   * Auto-memory hook — call this from a game-event handler (quest complete,
   * star up, cathedral wedding). Returns the added entry's id (or null).
   * Does NOT trigger a download.
   */
  async function autoMemory(opts: {
    title: string;
    blurb?: string;
    pinned?: boolean;
  }): Promise<string | null> {
    if (!captureFn.value || capturing.value) return null;
    capturing.value = true;
    try {
      const game = useGameStore();
      const raw = await captureFn.value();
      const thumb = await downscaleDataUrl(raw, {
        maxWidth: 480,
        format: "jpeg",
        quality: 0.78,
      });
      return addMemoryRaw(game.state, {
        title: opts.title,
        ...(opts.blurb !== undefined ? { blurb: opts.blurb } : {}),
        image: thumb,
        ...(opts.pinned ? { pinned: true } : {}),
      });
    } catch (err) {
      console.warn("auto-memory failed", err);
      return null;
    } finally {
      capturing.value = false;
    }
  }

  function addMemoryRaw(
    state: GameState,
    seed: Omit<MemoryEntry, "id" | "tick">,
  ): string {
    const entry: MemoryEntry = {
      ...seed,
      id: `mem-${state.tick}-${memoryIdSeq++}`,
      tick: state.tick,
    };
    state.memories = pushMemory(state.memories, entry);
    return entry.id;
  }

  function removeMemory(id: string) {
    const game = useGameStore();
    game.state.memories = (game.state.memories ?? []).filter((m) => m.id !== id);
    if (lightboxId.value === id) lightboxId.value = null;
  }

  function openLightbox(id: string) {
    lightboxId.value = id;
  }
  function closeLightbox() {
    lightboxId.value = null;
  }

  /** Re-stamp + download an existing memory at full resolution (no re-capture). */
  async function downloadMemory(id: string) {
    const game = useGameStore();
    const mem = (game.state.memories ?? []).find((m) => m.id === id);
    if (!mem) return;
    const session = useSessionStore();
    const tower = session.activeSaveName ?? "Tower";
    const fname = `Vibescraper_${tower.replace(/[^a-z0-9]+/gi, "-")}_${mem.id}.png`;
    downloadDataUrl(mem.image, fname);
  }

  return {
    captureFn,
    setCapture,
    capturing,
    lightboxId,
    shutter,
    autoMemory,
    removeMemory,
    openLightbox,
    closeLightbox,
    downloadMemory,
  };
});
