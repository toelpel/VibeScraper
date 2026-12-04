import {
  DEMOLITION_REFUND_RATIO,
  MIN_FLOOR,
  ROOM_SPECS,
  computeTechModifiers,
  costMulFor,
  excavationMultiplier,
  hasSupport,
  isLegalFloor,
  isRoomUnlocked,
  scenarioPlacementError,
  type PlacedRoom,
  type RoomKind,
} from "@vibescraper/shared";
import { defineStore } from "pinia";
import { computed, ref } from "vue";
import { useGameStore } from "./game.js";

/**
 * Tracks build-mode state: which room type is selected for placement (if any)
 * and the current hover cell. Commits placements through to the game store.
 */
export const useBuildStore = defineStore("build", () => {
  const selected = ref<RoomKind | null>(null);
  const hoverFloor = ref<number | null>(null);
  const hoverX = ref<number | null>(null);
  // When set, the player is relocating an existing room rather than building
  // a new one. We reuse the same ghost-preview / collision flow by mirroring
  // the source room's kind into `selected`, but `place()` calls `moveRoom`
  // (gratis, preserves id + tenant mappings) instead of `placeRoom` + `spend`.
  const movingId = ref<string | null>(null);

  const game = useGameStore();

  const selectedSpec = computed(() =>
    selected.value ? ROOM_SPECS[selected.value] : null,
  );

  /**
   * Effective build cost for the given kind, after tech-tree discounts and
   * — when {@link floor} is provided and below ground — the excavation
   * surcharge. The surcharge applies *after* the tech discount, so a player
   * who has researched cheaper underground building still benefits when
   * placing on -3.
   */
  function effectiveCost(kind: RoomKind, floor?: number): number {
    const mods = computeTechModifiers(game.state.unlockedNodes ?? []);
    const scenarioMul = game.state.scenario?.rules.costMul ?? 1;
    const baseCost = ROOM_SPECS[kind].cost * costMulFor(mods, kind) * scenarioMul;
    const dig = floor !== undefined ? excavationMultiplier(floor) : 1;
    return Math.round(baseCost * dig);
  }

  function select(kind: RoomKind | null) {
    // Picking any build target — or clearing it — also exits an in-progress
    // move. This means the existing Esc / cancel-button paths
    // (`select(null)`) double as "abort move".
    movingId.value = null;
    selected.value = kind;
  }

  /** Begin relocating an existing room. Lobby-0 is anchored, like demolition. */
  function startMove(roomId: string) {
    if (roomId === "lobby-0") return;
    const room = game.state.rooms.find((r) => r.id === roomId);
    if (!room) return;
    movingId.value = roomId;
    selected.value = room.kind;
  }

  function setHover(floor: number | null, x: number | null) {
    hoverFloor.value = floor;
    hoverX.value = x;
  }

  /**
   * What relocating the room being moved to `floor` costs: the extra
   * excavation if it goes deeper, nothing otherwise. Moving used to be free
   * while the demolition refund followed the *current* floor — build at
   * street level, drag to −4, demolish, and pocket the difference.
   */
  function moveCost(floor: number): number {
    const room = movingId.value ? game.state.rooms.find((r) => r.id === movingId.value) : null;
    if (!room) return 0;
    return Math.max(0, effectiveCost(room.kind, floor) - effectiveCost(room.kind, room.floor));
  }

  function canAfford(floor?: number): boolean {
    if (movingId.value) return floor === undefined || game.state.cash >= moveCost(floor);
    if (!selected.value) return false;
    return game.state.cash >= effectiveCost(selected.value, floor);
  }

  function isUnlocked(): boolean {
    // The room is already standing — its tech prereq is irrelevant for a
    // relocation (and may even have been removed from the tree since it was
    // built).
    if (movingId.value) return true;
    if (!selected.value) return false;
    if (game.state.scenario?.rules.bannedKinds?.includes(selected.value)) return false;
    return isRoomUnlocked(game.state.unlockedNodes ?? [], selected.value);
  }

  /**
   * Why the active scenario forbids the selected room at (floor, x) — a
   * banned kind, the plot width, the height cap — or null when it is fine.
   * Relocations obey the plot limits too, otherwise "move" would be a
   * loophole around them.
   */
  function scenarioError(floor: number, x: number): string | null {
    if (!selected.value) return null;
    return scenarioPlacementError(game.state.scenario?.rules, selected.value, floor, x);
  }

  /**
   * Why a click at (floor, x) would not build — short UI copy — or null
   * when it would. Mirrors the checks in `place` one by one, ordered so the
   * most fundamental reason wins ("verboten" before "zu teuer").
   */
  function placementBlocker(floor: number, x: number): string | null {
    const kind = selected.value;
    if (!kind) return null;
    const banned = scenarioError(floor, x);
    if (banned && game.state.scenario?.rules.bannedKinds?.includes(kind)) return banned;
    if (!isUnlocked()) return "Noch nicht erforscht";
    const spec = ROOM_SPECS[kind];
    if (floor < MIN_FLOOR) return "Tiefer geht es nicht";
    if (!isLegalFloor(kind, floor)) {
      return spec.requiresUnderground ? "Nur im Untergrund baubar" : "Nicht im Untergrund baubar";
    }
    if (!isLegalPlacement(floor)) return "Nur 1× pro Tower";
    if (!hasSupport(game.state.rooms, kind, floor, x, movingId.value)) {
      return floor > 0 ? "Braucht Räume darunter" : "Erst die Etage darüber ausheben";
    }
    if (banned) return banned;
    if (collides(floor, x)) return "Platz belegt";
    if (!canAfford(floor)) return "Kasse reicht nicht";
    return null;
  }

  /** Everything `place` checks, without placing — drives the ghost colour. */
  function canPlaceAt(floor: number, x: number): boolean {
    if (!selected.value) return false;
    return placementBlocker(floor, x) === null;
  }

  /**
   * Floor is legal for the currently selected room kind, including:
   *   - {@link MIN_FLOOR} … infinity range,
   *   - `requiresUnderground` (must be < 0),
   *   - `forbidsUnderground` (must be ≥ 0),
   *   - `singleton` (only one instance allowed in the tower).
   */
  function isLegalPlacement(floor: number): boolean {
    if (!selected.value) return false;
    if (floor < MIN_FLOOR) return false;
    if (!isLegalFloor(selected.value, floor)) return false;
    const spec = ROOM_SPECS[selected.value];
    if (spec.singleton && !movingId.value) {
      // Singleton check skips the source room when relocating (so moving the
      // existing boiler-room one cell to the side is allowed).
      for (const r of game.state.rooms) {
        if (r.kind === selected.value) return false;
      }
    }
    return true;
  }

  function collides(floor: number, x: number): boolean {
    if (!selectedSpec.value) return false;
    const { width, height } = selectedSpec.value;
    for (const r of game.state.rooms) {
      // Skip the source room while moving so a wide room can shift one cell
      // sideways and partially overlap its own old footprint.
      if (movingId.value && r.id === movingId.value) continue;
      const rSpec = ROOM_SPECS[r.kind];
      const overlapX = x < r.x + rSpec.width && x + width > r.x;
      const overlapY =
        floor < r.floor + rSpec.height && floor + height > r.floor;
      if (overlapX && overlapY) return true;
    }
    return false;
  }

  function place(floor: number, x: number): boolean {
    if (!selected.value || !selectedSpec.value) return false;
    if (!canAfford(floor)) return false;
    if (!isUnlocked()) return false;
    if (!isLegalPlacement(floor)) return false;
    if (!hasSupport(game.state.rooms, selected.value, floor, x, movingId.value)) return false;
    if (scenarioError(floor, x) !== null) return false;
    if (collides(floor, x)) return false;
    if (movingId.value) {
      const id = movingId.value;
      const fee = moveCost(floor);
      const ok = game.moveRoom(id, floor, x);
      if (ok && fee > 0) game.spend(fee);
      if (ok) {
        movingId.value = null;
        selected.value = null;
      }
      return ok;
    }
    game.placeRoom(selected.value, floor, x);
    game.spend(effectiveCost(selected.value, floor));
    return true;
  }

  /** Find the placed room that covers the given grid cell, if any. */
  function roomAt(floor: number, x: number): PlacedRoom | null {
    for (const r of game.state.rooms) {
      const spec = ROOM_SPECS[r.kind];
      if (x >= r.x && x < r.x + spec.width && floor >= r.floor && floor < r.floor + spec.height) {
        return r;
      }
    }
    return null;
  }

  /** Remove a room at the given cell; refund `DEMOLITION_REFUND_RATIO` of its (post-tech) cost. Protect the starter lobby. */
  function demolishAt(floor: number, x: number): boolean {
    const room = roomAt(floor, x);
    if (!room) return false;
    if (room.id === "lobby-0") return false;
    const seeded = game.state.scenario?.seededRoomIds?.includes(room.id) ?? false;
    game.removeRoom(room.id);
    // Rooms inherited at the start of a scenario cost nothing to build.
    if (seeded) return true;
    // Refund spiegelt auch die Aushubkosten — wer eine Tiefgarage auf -3 baut
    // und wieder abreisst, bekommt 75% von 1.75× zurück (nicht nur 75% Basis).
    game.credit(Math.round(effectiveCost(room.kind, room.floor) * DEMOLITION_REFUND_RATIO));
    return true;
  }

  /**
   * Drag-to-place hooks for the mobile build carousel. TowerCanvas registers
   * these on mount; MobileShell calls them while a drag is in progress.
   * Decoupled this way so the canvas-host (Vue) doesn't have to leak the
   * Pixi GameScene reference into other components.
   */
  const placeAtScreen = ref<((x: number, y: number) => boolean) | null>(null);
  const hoverAtScreen = ref<((x: number | null, y: number | null) => void) | null>(null);
  function setSceneHooks(
    place: ((x: number, y: number) => boolean) | null,
    hover: ((x: number | null, y: number | null) => void) | null,
  ) {
    placeAtScreen.value = place;
    hoverAtScreen.value = hover;
  }

  return {
    selected,
    selectedSpec,
    hoverFloor,
    hoverX,
    movingId,
    select,
    startMove,
    setHover,
    canAfford,
    isUnlocked,
    isLegalPlacement,
    scenarioError,
    placementBlocker,
    canPlaceAt,
    collides,
    place,
    demolishAt,
    roomAt,
    effectiveCost,
    moveCost,
    placeAtScreen,
    hoverAtScreen,
    setSceneHooks,
  };
});
