<script setup lang="ts">
import { DEMOLITION_REFUND_RATIO, STAR_GATES, STARTING_TECH_POINTS } from "@vibescraper/shared";
import { computed } from "vue";
import { useUiStore } from "../stores/ui.js";

const ui = useUiStore();

interface Step {
  title: string;
  body: string;
  /** CSS anchor — points to a HUD region. Optional. */
  anchor?: "top" | "right" | "bottom-left" | "center" | "top-right";
  cta: string;
}

const refundPct = Math.round(DEMOLITION_REFUND_RATIO * 100);
const gate2 = STAR_GATES.find((g) => g.stars === 2)!;

/**
 * Four short cards: what the game is, how to build, how to grow, where the
 * next goal is. Facts are read from the rules (refund ratio, start tech
 * points, the 2★ gate) so the card can never drift from the sim again.
 */
const STEPS: Step[] = [
  {
    title: "Willkommen im Tower",
    body:
      "Aus einer einzelnen Lobby wird ein Hochhaus voller Leben. Du baust, die Menschen ziehen ein — und sagen dir ziemlich deutlich, was ihnen fehlt.",
    anchor: "center",
    cta: "Los geht's",
  },
  {
    title: "Bauen",
    body:
      `Wähle rechts einen Raum und klicke auf eine Etage — gebaut wird auf der Strasse oder auf bestehenden Räumen. Gedrückt halten zieht eine ganze Reihe. Rechtsklick reisst ab — ${refundPct} % der Kosten kommen zurück. Ein Büro für Einnahmen, eine Condo für Bewohner: das ist der Anfang.`,
    anchor: "right",
    cta: "Verstanden",
  },
  {
    title: "Kurze Wege",
    body:
      "Wer mehrere Etagen baut, braucht Aufzüge oder Treppen. Je länger der Arbeitsweg, desto unglücklicher die Bewohner — die Pendelzeit steht oben in der Mitte.",
    anchor: "top",
    cta: "Macht Sinn",
  },
  {
    title: "Forschen und wachsen",
    body:
      `Du startest mit ${STARTING_TECH_POINTS} Tech-Punkten. Im Tech-Tree (T) schalten sie Shops und Restaurants frei — die bringen Besucher. Der zweite Stern kommt bei ${gate2.peopleMin} Menschen im Tower. Was als Nächstes fehlt, zeigen die Tipps unten rechts.`,
    anchor: "top",
    cta: "Bauen!",
  },
];

const visible = computed(() => ui.tutorialStep >= 0 && ui.tutorialStep < STEPS.length);
const step = computed<Step | null>(() => {
  if (ui.tutorialStep < 0 || ui.tutorialStep >= STEPS.length) return null;
  return STEPS[ui.tutorialStep] ?? null;
});

function next() {
  if (ui.tutorialStep >= STEPS.length - 1) ui.tutorialFinish();
  else ui.tutorialNext();
}
function skip() {
  ui.tutorialFinish();
}
</script>

<template>
  <div v-if="visible && step" class="tutorial-overlay" :class="`tutorial-overlay--${step.anchor ?? 'center'}`">
    <div class="tutorial-card">
      <div class="tutorial-card__step">
        Schritt {{ ui.tutorialStep + 1 }} / {{ STEPS.length }}
      </div>
      <h2 class="tutorial-card__title">{{ step.title }}</h2>
      <p class="tutorial-card__body">{{ step.body }}</p>
      <div class="tutorial-card__actions">
        <button class="tutorial-card__skip" @click="skip">Tutorial überspringen</button>
        <button class="tutorial-card__next" @click="next">{{ step.cta }} →</button>
      </div>
      <div class="tutorial-card__progress">
        <span
          v-for="(_, i) in STEPS"
          :key="i"
          :class="['tutorial-card__dot', i === ui.tutorialStep ? 'tutorial-card__dot--active' : '', i < ui.tutorialStep ? 'tutorial-card__dot--done' : '']"
        ></span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tutorial-overlay {
  position: fixed;
  inset: 0;
  z-index: 50;
  pointer-events: none;
  display: flex;
  background: radial-gradient(circle at 50% 50%, rgba(0, 0, 0, 0.0) 0%, rgba(0, 0, 0, 0.55) 70%);
  animation: tutorial-fade 320ms cubic-bezier(0.22, 1, 0.36, 1);
}
@keyframes tutorial-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}
.tutorial-overlay--center {
  align-items: center;
  justify-content: center;
}
.tutorial-overlay--right {
  align-items: center;
  justify-content: flex-end;
  padding-right: 280px;
}
.tutorial-overlay--top {
  align-items: flex-start;
  justify-content: center;
  padding-top: 130px;
}
.tutorial-overlay--top-right {
  align-items: flex-start;
  justify-content: flex-end;
  padding: 90px 60px 0 0;
}
.tutorial-overlay--bottom-left {
  align-items: flex-end;
  justify-content: flex-start;
  padding: 0 0 110px 32px;
}
.tutorial-card {
  pointer-events: auto;
  width: 380px;
  padding: 22px 24px 18px;
  background: linear-gradient(180deg, rgba(15, 22, 42, 0.96), rgba(10, 14, 28, 0.96));
  border: 1px solid rgba(245, 196, 81, 0.3);
  border-radius: 16px;
  backdrop-filter: blur(12px);
  box-shadow: 0 24px 60px -10px rgba(0, 0, 0, 0.7), 0 0 40px -8px rgba(245, 196, 81, 0.12);
  font-family: var(--font-ui, "Inter", sans-serif);
  color: #f5f5f0;
  animation: tutorial-pop 380ms cubic-bezier(0.22, 1, 0.36, 1);
}
@keyframes tutorial-pop {
  from { opacity: 0; transform: translateY(12px) scale(0.97); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
.tutorial-card__step {
  font-size: 9px;
  letter-spacing: 0.18em;
  color: #f5c451;
  text-transform: uppercase;
  margin-bottom: 6px;
  font-weight: 600;
}
.tutorial-card__title {
  font-size: 18px;
  margin: 0 0 8px;
  font-weight: 600;
  letter-spacing: 0.01em;
  background: linear-gradient(180deg, #ffe9b6 0%, #f5c451 80%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.tutorial-card__body {
  font-size: 12px;
  line-height: 1.55;
  color: rgba(245, 245, 240, 0.85);
  margin: 0 0 16px;
}
.tutorial-card__actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}
.tutorial-card__skip {
  background: transparent;
  border: none;
  color: rgba(245, 245, 240, 0.45);
  font-size: 11px;
  cursor: pointer;
  padding: 6px 4px;
  font-family: inherit;
  text-decoration: underline dotted;
  text-underline-offset: 3px;
}
.tutorial-card__skip:hover {
  color: rgba(245, 245, 240, 0.8);
}
.tutorial-card__next {
  background: linear-gradient(180deg, #f5c451 0%, #d09c2a 100%);
  color: #1a140a;
  border: none;
  padding: 9px 18px;
  border-radius: 9px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  cursor: pointer;
  font-family: inherit;
  box-shadow: 0 4px 14px -4px rgba(245, 196, 81, 0.6);
  transition: transform 100ms ease, box-shadow 150ms ease;
}
.tutorial-card__next:hover {
  transform: translateY(-1px);
  box-shadow: 0 6px 20px -4px rgba(245, 196, 81, 0.8);
}
.tutorial-card__next:active {
  transform: translateY(0);
}
.tutorial-card__progress {
  display: flex;
  gap: 6px;
  justify-content: center;
}
.tutorial-card__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.18);
  transition: background 200ms ease;
}
.tutorial-card__dot--active {
  background: #f5c451;
  box-shadow: 0 0 8px rgba(245, 196, 81, 0.6);
}
.tutorial-card__dot--done {
  background: rgba(245, 196, 81, 0.45);
}
</style>
