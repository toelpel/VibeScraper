import type { RivalTower } from "@vibescraper/shared";
import { defineStore } from "pinia";
import { reactive, ref } from "vue";

export interface VisualOptions {
  rivals: boolean;
  shadows: boolean;
  depth: boolean;
  rivalLabels: boolean;
  /** Tint each room by mean inhabitant happiness (red < 40, gold 40-69, green ≥ 70). */
  mood: boolean;
  /** Star-tier facade FX: marquee, banners, vibe-specific crown. */
  facadeFx: boolean;
  /**
   * Reserved: drehbarer 3D-Modus (lazy-loaded Three.js). Currently a stub —
   * the 3D scene file was retired in Phase 3, but the toggle stays so saved
   * preferences keep round-tripping cleanly.
   */
  mode3d: boolean;
  /**
   * When true (default), the room renderer auto-switches to a flat
   * category-bar LOD when the camera zooms below 0.6×. Hides the
   * MiniStackMap (which would be redundant at that zoom) and skips
   * person-dot rendering.
   */
  densityMode: boolean;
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
      densityMode: parsed.densityMode ?? true,
    };
  } catch {
    return {
      rivals: true,
      shadows: true,
      depth: true,
      rivalLabels: false,
      mode3d: false,
      mood: false,
      facadeFx: true,
      densityMode: true,
    };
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

/**
 * Mobile bottom-nav tabs. Only one is open at a time. `null` means no sheet
 * is showing — the canvas is fully visible. Desktop never reads this.
 */
export type MobileTab = "build" | "people" | "quests" | "tech" | "more" | null;

export interface CameraView {
  /** Lowest visible floor (inclusive, fractional). */
  minFloor: number;
  /** Highest visible floor (inclusive, fractional). */
  maxFloor: number;
}

export const useUiStore = defineStore("ui", () => {
  const selectedRoomId = ref<string | null>(null);
  const selectedPersonId = ref<string | null>(null);
  const visualOptions = reactive<VisualOptions>(loadOptions());
  const rivals = ref<RivalTower[]>([]);
  const showRivalsPanel = ref(false);
  const showTechTree = ref(false);
  const activeTopPanel = ref<TopPanel>(null);
  const buildMenuCollapsed = ref<boolean>(false);
  /** Active mobile bottom-sheet, or null when only the canvas is visible. */
  const mobileTab = ref<MobileTab>(null);
  function setMobileTab(t: MobileTab) {
    // Tapping the same tab again closes it (Linear/Apple-Maps pattern).
    mobileTab.value = mobileTab.value === t ? null : t;
  }
  function closeMobileTab() {
    mobileTab.value = null;
  }
  // Live camera viewport in floor coordinates — updated by game-scene each
  // frame so the MiniStackMap can render a viewport indicator without polling
  // the Pixi canvas.
  const cameraView = ref<CameraView>({ minFloor: 0, maxFloor: 20 });
  // Whether the Pixi scene is currently rendering in stack-density LOD mode.
  // Updated from `game-scene.ts` whenever the zoom crosses the threshold.
  // Used by the MiniStackMap to auto-hide while density-mode is active.
  const densityActive = ref<boolean>(false);
  function setDensityActive(active: boolean) {
    densityActive.value = active;
  }
  // Increment-on-write ticket: TowerCanvas watches `floorFocusTicket` and
  // pans to `requestedFloor` when it changes. Using a ticket (not just the
  // floor number) lets the user click the same floor twice to recenter.
  const requestedFloor = ref<number>(0);
  const floorFocusTicket = ref<number>(0);

  // Onboarding tutorial — 0..N for active step, -1 = finished/dismissed.
  const tutorialStep = ref<number>(loadTutorialStep());

  // Photo Mode — fades out HUD, shows polaroid frame, K to toggle.
  const photoModeActive = ref<boolean>(false);
  // Album panel ("Erinnerungen") visibility — independent of photo mode.
  const showAlbum = ref<boolean>(false);
  // Metropolis-View — temporary panorama camera mode triggered by Shift+M
  // inside the Pixi scene. The scene is the source-of-truth (it owns the
  // camera state); the HUD just mirrors the flag so chrome can dim itself.
  const metropolisView = ref<boolean>(false);
  function setMetropolisView(active: boolean) {
    metropolisView.value = active;
  }

  function togglePhotoMode() {
    photoModeActive.value = !photoModeActive.value;
  }
  function exitPhotoMode() {
    photoModeActive.value = false;
  }
  function toggleAlbum() {
    showAlbum.value = !showAlbum.value;
  }
  function closeAlbum() {
    showAlbum.value = false;
  }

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

  function setCameraView(view: CameraView) {
    // Cheap shallow-replace; equality check avoids spurious watchers when the
    // camera is idle.
    if (
      cameraView.value.minFloor === view.minFloor &&
      cameraView.value.maxFloor === view.maxFloor
    ) return;
    cameraView.value = view;
  }

  function requestFloorFocus(floor: number) {
    requestedFloor.value = floor;
    floorFocusTicket.value++;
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
    cameraView,
    setCameraView,
    densityActive,
    setDensityActive,
    requestedFloor,
    floorFocusTicket,
    requestFloorFocus,
    photoModeActive,
    togglePhotoMode,
    exitPhotoMode,
    showAlbum,
    toggleAlbum,
    closeAlbum,
    metropolisView,
    setMetropolisView,
    mobileTab,
    setMobileTab,
    closeMobileTab,
  };
});
