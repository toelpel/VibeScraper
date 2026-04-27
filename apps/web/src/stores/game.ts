import {
  computeEventModifiers,
  computeIncomeForTick,
  computeSynergies,
  computeTechModifiers,
  createInitialState,
  evaluateProgression,
  eventRollCadence,
  getTechNode,
  isEventActive,
  isQuestComplete,
  maxConcurrentEvents,
  maybeTriggerEvent,
  QUESTS,
  questTechReward,
  researchNode,
  starTechReward,
  syncPersons,
  type GameState,
  type RoomKind,
  type TowerStars,
} from "@vibescraper/shared";
import { defineStore } from "pinia";
import { reactive } from "vue";
import { useEffectsStore } from "./effects.js";
import { useToastStore } from "./toasts.js";

export const useGameStore = defineStore("game", () => {
  const state = reactive<GameState>(createInitialState());
  let nextRoomId = 1;

  function loadState(next: GameState) {
    Object.assign(state, next);
    state.rooms = [...next.rooms];
    // Seed the id counter past the highest existing numeric suffix.
    nextRoomId = 1;
    for (const r of state.rooms) {
      const m = /-(\d+)$/.exec(r.id);
      if (m) {
        const n = Number(m[1]);
        if (!Number.isNaN(n) && n >= nextRoomId) nextRoomId = n + 1;
      }
    }
    // Ensure persons is always a reactive array (older saves may have
    // omitted it). After load, immediately reconcile so existing condos
    // and workplaces get repopulated without waiting for a tick.
    state.persons = next.persons ?? [];
    // Tech-tree fields are optional on older saves; the migration backfills
    // them, but we still defend against a partially-shaped object in memory.
    state.techPoints = next.techPoints ?? 0;
    state.unlockedNodes = next.unlockedNodes ?? [];
    state.starTechRewardsClaimed = next.starTechRewardsClaimed ?? [1];
    runPersonSync();
  }

  function tick() {
    state.tick += 1;
    // Apply economy every 10 sim-minutes (cash counter ticks visibly instead
    // of jittering every minute). `computeIncomeForTick` returns the rate per
    // SIM-MINUTE — we accumulated 10 of them since the last application, so
    // multiply by 10 to make the HUD's "$X/min" display honest.
    if (state.tick % 10 === 0) {
      const synergies = computeSynergies(state.rooms);
      const techMods = computeTechModifiers(state.unlockedNodes ?? []);
      const eventMods = computeEventModifiers(state.events ?? [], state.tick);
      const base = computeIncomeForTick(state.rooms, state.tick, synergies, techMods, eventMods);
      state.cash += Math.round(base * 10);
    }
    // Progression check every 30 sim-minutes.
    if (state.tick % 30 === 0) {
      const result = evaluateProgression(state.stars, state.rooms, state.tick);
      if (result.newUpgrade) {
        state.stars = result.stars as TowerStars;
        const toasts = useToastStore();
        toasts.push(
          {
            kind: "celebrate",
            title: result.newUpgrade.label,
            message: result.newUpgrade.blurb,
            icon: "★",
          },
          6000,
        );
        useEffectsStore().celebrate();
        awardStarTechPoints(state.stars);
      }
    }
    // Quest check every 20 sim-minutes for conditions that evolve continuously
    // (cash, commute). Structural changes (place/remove) trigger it immediately.
    if (state.tick % 20 === 0) evaluateQuests();

    // World events roll on the shared cadence. Prune expired ones first so
    // the active count is honest, then refuse the roll if we're already at
    // the concurrent-event cap (events are flavor — not a constant siege).
    if (state.tick % eventRollCadence() === 0 && state.tick > 0) {
      state.events = (state.events ?? []).filter((e) => isEventActive(e, state.tick));
      const activeCount = state.events.length;
      if (activeCount < maxConcurrentEvents()) {
        const fresh = maybeTriggerEvent(state.tick, state.rooms, state.stars, activeCount);
        if (fresh) {
          state.events = [...state.events, fresh];
          const toasts = useToastStore();
          const toastKind =
            fresh.severity === "positive"
              ? "celebrate"
              : fresh.severity === "negative"
                ? "warn"
                : "info";
          toasts.push(
            {
              kind: toastKind,
              title: fresh.title,
              message: fresh.blurb,
              icon: fresh.icon,
            },
            5000,
          );
        }
      }
    }

    // Person sim — sync once an hour. Spawns new residents/employees for
    // newly-built rooms, retires people whose room was demolished, and emits
    // move-in/check-in events to the toast feed.
    if (state.tick % 60 === 0) {
      runPersonSync();
    }
  }

  function runPersonSync() {
    const result = syncPersons(state, state.tick);
    state.persons = result.persons;
    if (result.events.length > 0) {
      const toasts = useToastStore();
      // Cap to ~3 toast events per sync to avoid flooding the feed when many
      // rooms appear at once.
      for (const e of result.events.slice(0, 3)) {
        const verb =
          e.kind === "moveIn"
            ? "ist eingezogen"
            : e.kind === "checkIn"
              ? `hat eingecheckt (${e.person.archetype})`
              : e.kind === "checkOut"
                ? "hat ausgecheckt"
                : "ist ausgezogen";
        toasts.push(
          {
            kind: e.kind === "moveIn" || e.kind === "checkIn" ? "celebrate" : "info",
            title: e.person.name,
            message: `${e.person.archetype} — ${verb}`,
            icon: e.kind === "moveIn" || e.kind === "checkIn" ? "🏠" : "👋",
          },
          4000,
        );
      }
    }
  }

  function placeRoom(kind: RoomKind, floor: number, x: number) {
    state.rooms.push({ id: `${kind}-${nextRoomId++}`, kind, floor, x });
    evaluateQuests();
    runPersonSync();
  }

  function removeRoom(id: string) {
    const idx = state.rooms.findIndex((r) => r.id === id);
    if (idx >= 0) state.rooms.splice(idx, 1);
    evaluateQuests();
    runPersonSync();
  }

  function evaluateQuests() {
    state.completedQuests = state.completedQuests ?? [];
    for (const q of QUESTS) {
      if (state.completedQuests.includes(q.id)) continue;
      if (state.stars < q.minStars) continue;
      if (isQuestComplete(q, state)) {
        state.completedQuests.push(q.id);
        state.cash += q.reward;
        const tp = questTechReward(q.reward);
        state.techPoints = (state.techPoints ?? 0) + tp;
        const toasts = useToastStore();
        toasts.push(
          {
            kind: "celebrate",
            title: q.title,
            message: `${q.blurb} — +$${q.reward.toLocaleString("en-US")} · +${tp} Tech-Punkte`,
            icon: "✓",
          },
          5500,
        );
        useEffectsStore().celebrate();
      }
    }
  }

  /** One-shot star reward — only fires the first time we hit each tier. */
  function awardStarTechPoints(stars: number) {
    state.starTechRewardsClaimed = state.starTechRewardsClaimed ?? [1];
    if (state.starTechRewardsClaimed.includes(stars)) return;
    const tp = starTechReward(stars);
    if (tp > 0) {
      state.techPoints = (state.techPoints ?? 0) + tp;
      useToastStore().push(
        {
          kind: "celebrate",
          title: `+${tp} Tech-Punkte`,
          message: `${stars}★ erreicht — Forschungspunkte gutgeschrieben.`,
          icon: "⚛",
        },
        4500,
      );
    }
    state.starTechRewardsClaimed.push(stars);
  }

  /**
   * Try to research the given tech-tree node. Returns true on success. The
   * shared `researchNode` helper handles all validation; we just persist the
   * result and surface a celebration toast.
   */
  function research(nodeId: string): boolean {
    const result = researchNode(
      nodeId,
      state.unlockedNodes ?? [],
      state.techPoints ?? 0,
    );
    if (!result.ok) return false;
    state.unlockedNodes = result.newUnlocked!;
    state.techPoints = result.newPoints!;
    const node = getTechNode(nodeId);
    if (node) {
      useToastStore().push(
        {
          kind: "celebrate",
          title: `Erforscht: ${node.title}`,
          message: node.blurb,
          icon: "⚛",
        },
        5500,
      );
      useEffectsStore().celebrate();
    }
    return true;
  }

  function spend(amount: number) {
    state.cash -= amount;
  }

  function credit(amount: number) {
    state.cash += amount;
  }

  return {
    state,
    loadState,
    tick,
    placeRoom,
    removeRoom,
    spend,
    credit,
    research,
  };
});
