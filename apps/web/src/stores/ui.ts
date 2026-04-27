import type { RivalTower } from "@vibescraper/shared";
import { defineStore } from "pinia";
import { reactive, ref } from "vue";

export interface VisualOptions {
  rivals: boolean;
  shadows: boolean;
  depth: boolean;
  rivalLabels: boolean;
  /** Render the tower in the experimental 3D mode (Three.js) instead of 2D Pixi. */
  mode3d: boolean;
  /** Tint each room by mean inhabitant happiness (red < 40, gold 40-69, green ≥ 70). */
  mood: boolean;
}

const STORAGE_KEY = "vibescraper:visual-options";

function loadOptions(): VisualOptions {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) throw new Error("none");
    const parsed = JSON.parse(raw) as Partial<VisualOptions>;
    return {
      rivals: parsed.rivals ?? true,
      shadows: parsed.shadows ?? true,
      depth: parsed.depth ?? true,
      rivalLabels: parsed.rivalLabels ?? false,
      mode3d: parsed.mode3d ?? false,
      mood: parsed.mood ?? false,
    };
  } catch {
    return { rivals: true, shadows: true, depth: true, rivalLabels: false, mode3d: false, mood: false };
  }
}

const TUTORIAL_KEY = "vibescraper:tutorial-done";

/**
 * Tracks ephemeral UI state that doesn't belong in the game save: which room
 * (if any) has its detail pane open, hover tooltips, temporary selections,
 * visual-option toggles, and the live rivals snapshot for HUD display.
 */
export const useUiStore = defineStore("ui", () => {
  const selectedRoomId = ref<string | null>(null);
  const selectedPersonId = ref<string | null>(null);
  const visualOptions = reactive<VisualOptions>(loadOptions());
  const rivals = ref<RivalTower[]>([]);
  const showRivalsPanel = ref(false);
  const showTechTree = ref(false);

  // Onboarding tutorial — 0..N for active step, -1 = finished/dismissed.
  const tutorialStep = ref<number>(loadTutorialStep());

  function loadTutorialStep(): number {
    try {
      return localStorage.getItem(TUTORIAL_KEY) === "1" ? -1 : 0;
    } catch {
      return 0;
    }
  }

  function selectRoom(id: string | null) {
    selectedRoomId.value = id;
  }

  function selectPerson(id: string | null) {
    selectedPersonId.value = id;
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(visualOptions));
    } catch {
      /* storage unavailable — ignore */
    }
  }

  function toggleVisualOption(key: keyof VisualOptions) {
    visualOptions[key] = !visualOptions[key];
    persist();
  }

  function setRivals(next: RivalTower[]) {
    rivals.value = next;
  }

  function toggleRivalsPanel() {
    showRivalsPanel.value = !showRivalsPanel.value;
  }

  function openTechTree() {
    showTechTree.value = true;
  }
  function closeTechTree() {
    showTechTree.value = false;
  }
  function toggleTechTree() {
    showTechTree.value = !showTechTree.value;
  }

  function tutorialNext() {
    tutorialStep.value = tutorialStep.value + 1;
  }

  function tutorialFinish() {
    tutorialStep.value = -1;
    try { localStorage.setItem(TUTORIAL_KEY, "1"); } catch { /* ignore */ }
  }

  function tutorialReset() {
    tutorialStep.value = 0;
    try { localStorage.removeItem(TUTORIAL_KEY); } catch { /* ignore */ }
  }

  return {
    selectedRoomId,
    selectRoom,
    selectedPersonId,
    selectPerson,
    visualOptions,
    toggleVisualOption,
    rivals,
    setRivals,
    showRivalsPanel,
    toggleRivalsPanel,
    showTechTree,
    openTechTree,
    closeTechTree,
    toggleTechTree,
    tutorialStep,
    tutorialNext,
    tutorialFinish,
    tutorialReset,
  };
});
