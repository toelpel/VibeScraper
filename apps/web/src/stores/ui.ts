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
  /** Star-tier facade FX: marquee, banners, vibe-specific crown. */
  facadeFx: boolean;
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
      facadeFx: parsed.facadeFx ?? true,
    };
  } catch {
    return { rivals: true, shadows: true, depth: true, rivalLabels: false, mode3d: false, mood: false, facadeFx: true };
  }
}

const TUTORIAL_KEY = "vibescraper:tutorial-done";

/**
 * Tracks ephemeral UI state that doesn't belong in the game save: which room
 * (if any) has its detail pane open, hover tooltips, temporary selections,
 * visual-option toggles, and the live rivals snapshot for HUD display.
 */
/**
 * Which dropdown panel — if any — is currently open in the top-right ActionRail.
 * At most one is open at a time so they don't overlap.
 */
export type TopPanel = "tenants" | "quests" | "audio" | "help" | null;

export const useUiStore = defineStore("ui", () => {
  const selectedRoomId = ref<string | null>(null);
  const selectedPersonId = ref<string | null>(null);
  const visualOptions = reactive<VisualOptions>(loadOptions());
  const rivals = ref<RivalTower[]>([]);
  const showRivalsPanel = ref(false);
  const showTechTree = ref(false);
  const activeTopPanel = ref<TopPanel>(null);
  const buildMenuCollapsed = ref<boolean>(false);

  // Onboarding tutorial — 0..N for active step, -1 = finished/dismissed.
  const tutorialStep = ref<number>(loadTutorialStep());

  // Endgame modal — null = not pending, number = the completedAt tick we
  // already showed the modal for. The GameScreen watches game.state.completedAt
  // and opens the modal once per save when those values diverge.
  const endgameAcknowledgedAt = ref<number | null>(null);
  const endgameVisible = ref<boolean>(false);

  function showEndgame() {
    endgameVisible.value = true;
  }
  function dismissEndgame() {
    endgameVisible.value = false;
    endgameAcknowledgedAt.value = -1;
  }
  function resetEndgameAck() {
    endgameAcknowledgedAt.value = null;
    endgameVisible.value = false;
  }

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

  function toggleTopPanel(p: Exclude<TopPanel, null>) {
    activeTopPanel.value = activeTopPanel.value === p ? null : p;
  }
  function closeTopPanel() {
    activeTopPanel.value = null;
  }
  function setBuildMenuCollapsed(c: boolean) {
    buildMenuCollapsed.value = c;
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
    activeTopPanel,
    toggleTopPanel,
    closeTopPanel,
    buildMenuCollapsed,
    setBuildMenuCollapsed,
    tutorialStep,
    tutorialNext,
    tutorialFinish,
    tutorialReset,
    endgameVisible,
    showEndgame,
    dismissEndgame,
    resetEndgameAck,
  };
});
