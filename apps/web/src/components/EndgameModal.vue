<script setup lang="ts">
import { computeTowerScore, summarizeTower } from "@vibescraper/shared";
import { computed } from "vue";
import { useGameStore } from "../stores/game.js";
import { useUiStore } from "../stores/ui.js";

/**
 * The win-condition modal — shown the first time the player completes a
 * wedding (i.e. when state.completedAt flips from null to a tick value AND
 * the player hasn't dismissed the modal yet).
 *
 * It's intentionally celebratory: a stat sheet plus a "weiterbauen" CTA.
 * No "spiel beenden" — VibeScraper is a sandbox at heart, the wedding just
 * gives the run a peak. The dismissal is persisted on the `useUiStore` so
 * reloading the save doesn't re-open the modal.
 */
const game = useGameStore();
const ui = useUiStore();

const stats = computed(() => summarizeTower(game.state));
const score = computed(() => computeTowerScore(game.state));

function dismiss() {
  ui.dismissEndgame();
}
</script>

<template>
  <div class="endgame__overlay" @click.self="dismiss">
    <div class="endgame__card">
      <header class="endgame__head">
        <div class="endgame__crest">⛪</div>
        <h1 class="endgame__title">Der Turm ist vollendet</h1>
        <p class="endgame__sub">Die Glocken hallen über die Skyline. Die Stadt feiert deinen Bau.</p>
      </header>

      <section class="endgame__stats">
        <div class="endgame__stat">
          <small>Alter</small>
          <strong>{{ stats.ageDays }} Tage</strong>
        </div>
        <div class="endgame__stat">
          <small>Räume</small>
          <strong>{{ stats.roomCount }}</strong>
        </div>
        <div class="endgame__stat">
          <small>Höchste Etage</small>
          <strong>{{ stats.topFloor + 1 }}</strong>
        </div>
        <div class="endgame__stat">
          <small>Bewohner & Gäste</small>
          <strong>{{ stats.personCount }}</strong>
        </div>
        <div class="endgame__stat">
          <small>Kasse</small>
          <strong>${{ stats.cash.toLocaleString("en-US") }}</strong>
        </div>
        <div class="endgame__stat">
          <small>Sterne</small>
          <strong>{{ "★".repeat(stats.stars) }}</strong>
        </div>
        <div class="endgame__stat">
          <small>Ziele</small>
          <strong>{{ stats.questsCompleted }}</strong>
        </div>
        <div class="endgame__stat">
          <small>Tech-Knoten</small>
          <strong>{{ stats.techNodesUnlocked }}</strong>
        </div>
      </section>

      <section class="endgame__score">
        <div class="endgame__grade">{{ score.grade }}</div>
        <div class="endgame__score-main">
          <small>Tower-Score</small>
          <strong>{{ score.total.toLocaleString("en-US") }}</strong>
          <div class="endgame__parts">
            <span v-for="p in score.parts.filter((x) => x.points > 0)" :key="p.label">
              {{ p.label }} <b>{{ p.points.toLocaleString("en-US") }}</b>
            </span>
          </div>
        </div>
      </section>

      <footer class="endgame__foot">
        <button class="endgame__cta" @click="dismiss">Weiterbauen</button>
        <small class="endgame__sub-foot">Dein Save trägt nun die Krone — sichtbar im Saves-Panel.</small>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.endgame__score {
  display: flex;
  align-items: center;
  gap: 18px;
  margin: 4px 0 18px;
  padding: 14px 16px;
  border-radius: 14px;
  border: 1px solid rgba(245, 196, 81, 0.35);
  background: linear-gradient(180deg, rgba(245, 196, 81, 0.1), rgba(245, 196, 81, 0.02));
  text-align: left;
}
.endgame__grade {
  flex: none;
  width: 64px;
  height: 64px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  border: 2px solid var(--c-accent);
  font-family: var(--font-display);
  font-size: 34px;
  color: var(--c-accent);
  box-shadow: var(--gold-glow-strong);
}
.endgame__score-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.endgame__score-main small {
  font-size: 10px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--c-text-dim);
}
.endgame__score-main strong { font-size: 26px; font-variant-numeric: tabular-nums; }
.endgame__parts { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 11px; color: var(--c-text-dim); }
.endgame__parts b { color: var(--c-text); font-weight: 600; font-variant-numeric: tabular-nums; }

.endgame__overlay {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: radial-gradient(circle at 50% 40%, rgba(245, 196, 81, 0.18), rgba(8, 12, 24, 0.85) 70%);
  backdrop-filter: blur(6px);
  z-index: 1000;
  animation: endgame-fade-in 600ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
@keyframes endgame-fade-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
.endgame__card {
  max-width: 540px;
  width: calc(100% - 48px);
  padding: 32px 36px 28px;
  background: rgba(10, 14, 28, 0.92);
  border: 1px solid rgba(245, 196, 81, 0.4);
  border-radius: 14px;
  box-shadow:
    0 30px 80px rgba(0, 0, 0, 0.6),
    0 0 60px rgba(245, 196, 81, 0.15) inset;
  animation: endgame-rise 700ms cubic-bezier(0.22, 1, 0.36, 1) 100ms both;
}
@keyframes endgame-rise {
  from { transform: translateY(20px); opacity: 0; }
  to { transform: translateY(0); opacity: 1; }
}
.endgame__head {
  text-align: center;
  margin-bottom: 24px;
}
.endgame__crest {
  font-size: 64px;
  filter: drop-shadow(0 4px 16px rgba(245, 196, 81, 0.5));
  margin-bottom: 6px;
}
.endgame__title {
  margin: 0 0 8px;
  font-size: 26px;
  letter-spacing: 0.04em;
  background: linear-gradient(135deg, #fff0d4, #f5c451);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.endgame__sub {
  margin: 0;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.65);
  line-height: 1.5;
}
.endgame__stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
  margin-bottom: 24px;
}
.endgame__stat {
  padding: 10px 8px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: 8px;
  text-align: center;
}
.endgame__stat small {
  display: block;
  font-size: 9px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: rgba(255, 255, 255, 0.5);
  margin-bottom: 2px;
}
.endgame__stat strong {
  font-size: 14px;
  color: #f5c451;
  font-family: var(--font-mono, "JetBrains Mono", monospace);
}
.endgame__foot {
  text-align: center;
}
.endgame__cta {
  width: 100%;
  padding: 12px 16px;
  background: linear-gradient(135deg, #f5c451, #e08a2a);
  color: #1a0f00;
  border: none;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  cursor: pointer;
  transition: filter 200ms;
}
.endgame__cta:hover { filter: brightness(1.1); }
.endgame__sub-foot {
  display: block;
  margin-top: 10px;
  font-size: 10px;
  color: rgba(255, 255, 255, 0.4);
}

@media (max-width: 540px) {
  .endgame__stats { grid-template-columns: repeat(2, 1fr); }
  .endgame__title { font-size: 22px; }
}
</style>
