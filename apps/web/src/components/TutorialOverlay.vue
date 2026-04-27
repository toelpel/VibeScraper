<script setup lang="ts">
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

const STEPS: Step[] = [
  {
    title: "Willkommen im Tower",
    body:
      "Du bist Chefarchitekt:in eines neuen Hochhauses. Lass eine pulsierende Mini-Stadt entstehen — Mietshäuser, Büros, Restaurants, Kinos, ein Aufzug-System, das den Verkehr im Griff hat. Jede Etage zählt.",
    anchor: "center",
    cta: "Los geht's",
  },
  {
    title: "Bauen",
    body:
      "Öffne rechts das Baumenü, wähle eine Raumart und platziere sie mit Linksklick auf einer Etage. Halte Linksklick, um zu schwenken. Mit Rechtsklick reisst du Räume ab (50% Rückerstattung).",
    anchor: "right",
    cta: "Verstanden",
  },
  {
    title: "Aufzüge & Treppen",
    body:
      "Pendelzeit ist der wichtigste Glücks-Hebel. Bau Aufzugsschächte vertikal durch alle Etagen, in denen Bewohner:innen wohnen oder arbeiten. Mehrere Schächte parallel halten Wartezeiten niedrig.",
    anchor: "top",
    cta: "Macht Sinn",
  },
  {
    title: "Tag, Nacht und Wochenende",
    body:
      "Die Uhr oben zeigt Tag und Wochentag. Büros laufen werktags, Restaurants und Hotels boomen am Wochenende. Tempo wechselst du mit 1/2/3, Pause mit Leertaste, Hilfe mit ? — und die Audio-Steuerung sitzt oben rechts.",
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
