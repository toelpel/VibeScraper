import {
  applyScenarioIncome,
  canScheduleWedding,
  computeEventModifiers,
  computeIncomeForTick,
  computeRoomFill,
  computeSynergies,
  computeTechModifiers,
  createInitialState,
  evaluateProgression,
  evaluateScenario,
  eventRollCadence,
  findHostCathedral,
  getTechNode,
  isEventActive,
  isQuestComplete,
  maxConcurrentEvents,
  maybeTriggerEvent,
  maybeTriggerRivalEvent,
  QUESTS,
  questTechReward,
  researchNode,
  scenarioMedal,
  MEDAL_META,
  scheduleWedding as buildWeddingState,
  spawnWeddingGuests,
  starTechReward,
  syncPersons,
  WEDDING_GUEST_COUNT,
  WEDDING_PAYOUT,
  WEDDING_REPEAT_PAYOUT,
  wishLabel,
  type GameState,
  type RoomKind,
  type TowerStars,
} from "@vibescraper/shared";
import { defineStore } from "pinia";
import { reactive } from "vue";
import { useAudioStore } from "./audio.js";
import { useEffectsStore } from "./effects.js";
import { useToastStore } from "./toasts.js";

/** One tech point per this many sim-minutes (two sim-days). */
const TECH_TRICKLE_TICKS = 2 * 24 * 60;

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
    state.wedding = next.wedding ?? null;
    state.completedAt = next.completedAt ?? null;
    // `seenQuests` is normally backfilled by the v5→v6 migration, but defend
    // against a partially-shaped object in memory (e.g. loaded from a sub-
    // system that bypasses save-io). Without this, the next evaluateQuests
    // would treat every quest as "new" and silently mark already-completed
    // ones — harmless, but also prevents legitimate payouts on first eval.
    state.seenQuests = next.seenQuests ?? [];
    // Object.assign would keep the previous tower's scenario if the incoming
    // save simply has no such key — a sandbox save must never inherit rules.
    state.scenario = next.scenario ?? null;
    state.vacatedRoomCooldowns = next.vacatedRoomCooldowns ?? {};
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
      const base = applyScenarioIncome(
        computeIncomeForTick(state.rooms, state.tick, synergies, techMods, eventMods, computeRoomFill(state)),
        state.scenario?.rules,
      );
      state.cash += Math.round(base * 10);
    }
    // Progression check every 30 sim-minutes.
    if (state.tick % 30 === 0) {
      const result = evaluateProgression(state.stars, state.rooms, state.tick, state.persons);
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
        const fx = useEffectsStore();
        fx.celebrate();
        // Background-city fireworks. Duration scales with tier so reaching
        // 5★ is a longer, fuller show than a 1→2 bump.
        const showDuration = 5500 + state.stars * 1500;   // 7s @ 2★ … 13s @ 5★
        fx.celebrateBig(showDuration);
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
      let activeCount = state.events.length;
      const toasts = useToastStore();
      const pushEvent = (fresh: import("@vibescraper/shared").WorldEvent) => {
        state.events = [...(state.events ?? []), fresh];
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
          5500,
        );
        activeCount += 1;
      };
      if (activeCount < maxConcurrentEvents()) {
        const fresh = maybeTriggerEvent(state.tick, state.rooms, state.stars, activeCount, state.seed);
        if (fresh) pushEvent(fresh);
      }
      // Rival-driven events share the same cadence + budget but live on a
      // separate roll so they don't crowd out weather/heat/blackouts. We
      // still respect the concurrent cap.
      if (activeCount < maxConcurrentEvents()) {
        const rivalFresh = maybeTriggerRivalEvent(
          state.tick,
          state.seed,
          state.stars,
          state.persons ?? [],
          activeCount,
        );
        if (rivalFresh) pushEvent(rivalFresh);
      }
    }

    // Person sim — sync once an hour. Spawns new residents/employees for
    // newly-built rooms, retires people whose room was demolished, and emits
    // move-in/check-in events to the toast feed.
    if (state.tick % 60 === 0) {
      runPersonSync(true);
    }

    // Research budget: one tech point every two sim-days. Quests and stars
    // are a finite supply (135 TP against a 450 TP tree), so without a
    // trickle a player who researched "the wrong" branches could be locked
    // out of the Cathedral for good.
    if (state.tick % TECH_TRICKLE_TICKS === 0) {
      state.techPoints = (state.techPoints ?? 0) + 1;
    }

    // Wedding lifecycle — scheduled → active → completed → null.
    advanceWedding();

    // Scenario verdict — cheap, but objectives only move on the slower
    // cadences above, so every 10 sim-minutes is plenty.
    if (state.scenario && state.tick % 10 === 0) checkScenario();
  }

  /**
   * Decide a running scenario: all objectives met → won, deadline passed →
   * lost. The verdict is written into the save once and never revisited;
   * GameScreen watches `scenario.status` to open the result modal.
   */
  function checkScenario() {
    const sc = state.scenario;
    if (!sc || sc.status !== "running") return;
    const verdict = evaluateScenario(state);
    if (verdict !== "won" && verdict !== "lost") return;
    sc.status = verdict;
    sc.endTick = state.tick;
    const toasts = useToastStore();
    if (verdict === "won") {
      const medal = scenarioMedal(sc);
      toasts.push(
        {
          kind: "celebrate",
          title: `${sc.title} — geschafft!`,
          message: medal ? `${MEDAL_META[medal].label}-Medaille` : "Alle Ziele erreicht.",
          icon: medal ? MEDAL_META[medal].icon : "🏆",
        },
        7000,
      );
      const fx = useEffectsStore();
      fx.celebrate();
      fx.celebrateBig(9000);
    } else {
      toasts.push(
        { kind: "warn", title: "Zeit abgelaufen", message: `${sc.title} ist gescheitert.`, icon: "⏳" },
        7000,
      );
    }
  }

  /**
   * Drive the wedding state machine. Called every tick (cheap when no
   * wedding is active). Three transitions:
   *  - scheduled → active: spawn guests, lock the score to "cathedral-glow",
   *    show the bells toast.
   *  - active → completed: pay the bonus, trigger the celebration burst,
   *    stamp `completedAt` (first time only), restore adaptive audio.
   *  - completed → null: clean slate so a follow-up wedding can be booked.
   *  The cathedral may be demolished mid-ceremony — we abort cleanly.
   */
  function advanceWedding() {
    const w = state.wedding;
    if (!w) return;

    const tick = state.tick;
    const cathedralStillThere = state.rooms.some((r) => r.id === w.cathedralId);
    if (!cathedralStillThere) {
      // Cathedral was demolished mid-vow — release guests immediately and
      // tear the wedding state down. No payout, no win.
      state.persons = (state.persons ?? []).filter((p) => !w.guestPersonIds.includes(p.id));
      state.wedding = null;
      useToastStore().push(
        { kind: "warn", title: "Hochzeit abgesagt", message: "Die Cathedral wurde abgerissen.", icon: "💔" },
        4500,
      );
      return;
    }

    if (w.phase === "scheduled" && tick >= w.startTick) {
      const seed = (state.seed ^ w.startTick ^ 0x4ed1f00d) >>> 0;
      const guests = spawnWeddingGuests({
        existing: state.persons ?? [],
        cathedralId: w.cathedralId,
        count: WEDDING_GUEST_COUNT,
        seed,
        startTick: tick,
        leavesTick: w.endTick + 30, // give them 30 sim-min to wander out after vows
      });
      state.persons = [...(state.persons ?? []), ...guests];
      w.guestPersonIds = guests.map((g) => g.id);
      w.phase = "active";

      // Score: lock the Cathedral-Glow track so the ceremony gets a clear sonic
      // identity. We restore adaptive selection when the wedding completes.
      try {
        useAudioStore().playTrack("cathedral-glow");
      } catch {
        /* audio may not be started yet — no-op */
      }

      useToastStore().push(
        {
          kind: "celebrate",
          title: "Die Glocken läuten",
          message: `${guests[0]?.name ?? "Das Brautpaar"} schreitet zum Altar.`,
          icon: "💍",
        },
        6000,
      );
      useEffectsStore().celebrate();
    } else if (w.phase === "active" && tick >= w.endTick) {
      // Vows said. Pay out, fire the celebration, and — if this is the
      // player's first wedding — flip the win-stamp.
      const isFirstWin = (state.completedAt ?? null) === null;
      const payout = isFirstWin ? WEDDING_PAYOUT : WEDDING_REPEAT_PAYOUT;
      state.cash += payout;
      if (isFirstWin) {
        state.completedAt = tick;
      }
      const fx = useEffectsStore();
      fx.celebrate();
      // Wedding gets the longest, most lavish show. First-time win is even bigger.
      fx.celebrateBig(isFirstWin ? 14_000 : 10_000);
      useToastStore().push(
        {
          kind: "celebrate",
          title: isFirstWin ? "Der Turm ist vollendet" : "Eine weitere Hochzeit",
          message: isFirstWin
            ? `Konfetti regnet. +$${payout.toLocaleString("en-US")}.`
            : `Die Stadt feiert wieder. +$${payout.toLocaleString("en-US")}.`,
          icon: "🎉",
        },
        7000,
      );
      try {
        useAudioStore().returnToAuto();
      } catch {
        /* noop */
      }
      w.phase = "completed";
      // Re-run the quest check so "host-wedding" credits immediately.
      evaluateQuests();
    } else if (w.phase === "completed") {
      // Guests' leavesTick handles their cleanup via syncPersons; the slot
      // stays in `completed` for one tick so listeners (modal trigger) can
      // observe the state, then we clear it on the next tick.
      state.wedding = null;
    }
  }

  function tryScheduleWedding(): { ok: boolean; reason?: string } {
    const check = canScheduleWedding(state);
    if (!check.ok) return check;
    const w = buildWeddingState(state, state.tick);
    if (!w) return { ok: false, reason: "Keine Cathedral gefunden" };
    state.wedding = w;
    const cathedral = findHostCathedral(state.rooms);
    useToastStore().push(
      {
        kind: "info",
        title: "Hochzeit angesetzt",
        message: cathedral
          ? `Die Cathedral auf Etage ${cathedral.floor + 1} öffnet ihre Tore in 90 min.`
          : "Die Cathedral öffnet ihre Tore in 90 min.",
        icon: "💒",
      },
      5500,
    );
    return { ok: true };
  }

  function cancelWedding() {
    const w = state.wedding;
    if (!w || w.phase !== "scheduled") return;
    state.wedding = null;
    useToastStore().push(
      { kind: "info", title: "Hochzeit abgesagt", message: "Die Glocken bleiben stumm.", icon: "💔" },
      4000,
    );
  }

  /**
   * @param rollMoveOuts only the hourly sync rolls the move-out dice; the
   *   syncs triggered by building, demolishing or loading must not, or
   *   every click would be an extra chance to lose an unhappy tenant.
   */
  function runPersonSync(rollMoveOuts = false) {
    const result = syncPersons(state, state.tick, { rollMoveOuts });
    state.persons = result.persons;
    if (result.events.length === 0) return;
    const toasts = useToastStore();
    // Only surface the player-meaningful events as corner toasts: a real
    // resident moving in (rare, tied to a freshly-built condo) and a wish
    // being granted (rare payoff). Hotel check-ins / check-outs / move-outs
    // are flavor that already lives in the news ticker — toasting them
    // floods the corner stack.
    let pushed = 0;
    for (const e of result.events) {
      if (pushed >= 2) break;
      if (e.kind === "wishGranted" && e.person.wish) {
        toasts.push(
          {
            kind: "celebrate",
            title: e.person.name,
            message: `Wunsch erfüllt — ${wishLabel(e.person.wish)}!`,
            icon: "💭",
          },
          5000,
        );
        pushed++;
        continue;
      }
      if (e.kind === "moveIn") {
        toasts.push(
          {
            kind: "celebrate",
            title: e.person.name,
            message: `${e.person.archetype} ist eingezogen`,
            icon: "🏠",
          },
          4000,
        );
        pushed++;
      }
    }
  }

  function placeRoom(kind: RoomKind, floor: number, x: number) {
    state.rooms.push({ id: `${kind}-${nextRoomId++}`, kind, floor, x });
    evaluateQuests();
    runPersonSync();
    checkScenario();
  }

  function removeRoom(id: string) {
    const idx = state.rooms.findIndex((r) => r.id === id);
    if (idx >= 0) state.rooms.splice(idx, 1);
    evaluateQuests();
    runPersonSync();
  }

  /**
   * Relocate an existing room to a new (floor, x). Mutates the placed-room
   * record in place — same id, same kind — so person `homeRoomId` /
   * `workRoomId` references stay valid and no move-out / fire / vacancy
   * events are accidentally triggered. The build store performs the
   * collision check before calling this.
   */
  function moveRoom(id: string, floor: number, x: number): boolean {
    const room = state.rooms.find((r) => r.id === id);
    if (!room) return false;
    room.floor = floor;
    room.x = x;
    evaluateQuests();
    runPersonSync();
    return true;
  }

  function evaluateQuests() {
    state.completedQuests = state.completedQuests ?? [];
    state.seenQuests = state.seenQuests ?? [];
    const seen = new Set(state.seenQuests);
    const completed = new Set(state.completedQuests);
    for (const q of QUESTS) {
      // Phase 1: silently grandfather quests that are NEW to this player's
      // save AND already satisfied. This stops a catalog expansion from
      // retroactively flooding cash + TP for conditions the player passed
      // long ago. We mark them seen + completed (so the panel shows them
      // under "Erledigt") but skip the payout and toast.
      if (!seen.has(q.id)) {
        seen.add(q.id);
        state.seenQuests.push(q.id);
        if (state.stars >= q.minStars && isQuestComplete(q, state)) {
          if (!completed.has(q.id)) {
            completed.add(q.id);
            state.completedQuests.push(q.id);
          }
        }
        continue;
      }
      // Phase 2: normal completion path — pay out only the first time the
      // condition flips true after the player has already seen the quest.
      if (completed.has(q.id)) continue;
      if (state.stars < q.minStars) continue;
      if (isQuestComplete(q, state)) {
        completed.add(q.id);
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

  /**
   * One-shot star reward — only fires the first time we hit each tier.
   * Iterates from 2 up to the current tier so a multi-tier jump (e.g. 1→3
   * in a single progression check) still pays out every skipped tier.
   */
  function awardStarTechPoints(stars: number) {
    state.starTechRewardsClaimed = state.starTechRewardsClaimed ?? [1];
    let totalTp = 0;
    const claimedTiers: number[] = [];
    for (let tier = 2; tier <= stars; tier++) {
      if (state.starTechRewardsClaimed.includes(tier)) continue;
      const tp = starTechReward(tier);
      if (tp > 0) {
        totalTp += tp;
        claimedTiers.push(tier);
      }
      state.starTechRewardsClaimed.push(tier);
    }
    if (totalTp > 0) {
      state.techPoints = (state.techPoints ?? 0) + totalTp;
      const tierLabel = claimedTiers.length === 1
        ? `${claimedTiers[0]}★ erreicht`
        : `${claimedTiers.join("★, ")}★ erreicht`;
      useToastStore().push(
        {
          kind: "celebrate",
          title: `+${totalTp} Tech-Punkte`,
          message: `${tierLabel} — Forschungspunkte gutgeschrieben.`,
          icon: "⚛",
        },
        4500,
      );
    }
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
    // Research quests ("Erste Forschung") should pay the moment they are
    // met, not up to 20 sim-minutes later.
    evaluateQuests();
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
    moveRoom,
    spend,
    credit,
    research,
    tryScheduleWedding,
    cancelWedding,
  };
});
