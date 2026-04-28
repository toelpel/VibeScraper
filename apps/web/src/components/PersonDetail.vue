<script setup lang="ts">
import {
  computeHappinessReport,
  ROOM_SPECS,
  type HappinessFactor,
  type Person,
  type RoomKind,
} from "@vibescraper/shared";
import { computed } from "vue";
import { useGameStore } from "../stores/game.js";
import { useUiStore } from "../stores/ui.js";

const game = useGameStore();
const ui = useUiStore();

const person = computed<Person | null>(() => {
  const id = ui.selectedPersonId;
  if (!id) return null;
  return (game.state.persons ?? []).find((p) => p.id === id) ?? null;
});

const homeRoom = computed(() => {
  const p = person.value;
  if (!p?.homeRoomId) return null;
  return game.state.rooms.find((r) => r.id === p.homeRoomId) ?? null;
});

const workRoom = computed(() => {
  const p = person.value;
  if (!p?.workRoomId) return null;
  return game.state.rooms.find((r) => r.id === p.workRoomId) ?? null;
});

const buddy = computed<Person | null>(() => {
  const p = person.value;
  if (!p?.bestFriendId) return null;
  return (game.state.persons ?? []).find((o) => o.id === p.bestFriendId) ?? null;
});

const ROOM_LABEL: Record<RoomKind, string> = {
  lobby: "Lobby", office: "Büro", condo: "Condo", hotel: "Hotel",
  restaurant: "Restaurant", shop: "Shop", housekeeping: "Housekeeping",
  security: "Security", cinema: "Kino", "party-hall": "Ballroom",
  metro: "Metro", cathedral: "Cathedral", stairs: "Treppe",
  "elevator-shaft": "Aufzug", "rooftop-garden": "Rooftop-Garten",
  coworking: "Coworking", "data-center": "Datacenter",
  "ev-charger": "EV-Charger", warehouse: "Lager", gym: "Fitness",
  cafe: "Café", library: "Bibliothek", clinic: "Klinik",
  "rooftop-bar": "Rooftop-Bar", "yoga-studio": "Yoga-Studio",
  "podcast-studio": "Podcast-Studio", "art-gallery": "Art-Galerie",
};

const happinessLabel = computed(() => {
  const h = person.value?.happiness;
  if (h === undefined) return null;
  if (h >= 80) return { label: "begeistert", color: "#9de6a8" };
  if (h >= 60) return { label: "zufrieden", color: "#bfe6a8" };
  if (h >= 40) return { label: "okay", color: "#f5c451" };
  if (h >= 20) return { label: "unzufrieden", color: "#ff9d6a" };
  return { label: "verärgert", color: "#e8615a" };
});

const FACTOR_ICON: Record<HappinessFactor["kind"], string> = {
  base: "·",
  commute: "🚆",
  amenity: "🛍",
  vibe: "✨",
  crowding: "🧍",
  pet: "🐾",
  friend: "🤝",
  tech: "🔬",
};

const happinessReport = computed(() => {
  const p = person.value;
  if (!p) return null;
  return computeHappinessReport(p, game.state);
});

function deltaClass(delta: number): string {
  if (delta > 0) return "person-detail__factor--pos";
  if (delta < 0) return "person-detail__factor--neg";
  return "person-detail__factor--zero";
}

function formatDelta(delta: number): string {
  if (delta === 0) return "±0";
  return delta > 0 ? `+${delta}` : `${delta}`;
}

const roleLabel = computed(() => {
  const role = person.value?.role;
  return role === "resident" ? "Bewohner:in" : role === "guest" ? "Hotelgast" : "Angestellt";
});

const lifeLabel = computed(() => {
  const stage = person.value?.lifeStage;
  return stage === "young" ? "jung" : stage === "senior" ? "Senior:in" : "Erwachsen";
});

const arrivedDays = computed(() => {
  const p = person.value;
  if (!p) return 0;
  return Math.max(0, Math.floor((game.state.tick - p.arrivedTick) / 1440));
});

const leavesIn = computed(() => {
  const p = person.value;
  if (!p?.leavesTick) return null;
  const ticksLeft = p.leavesTick - game.state.tick;
  if (ticksLeft <= 0) return "checkt heute aus";
  const days = Math.ceil(ticksLeft / 1440);
  return `${days} Tag${days === 1 ? "" : "e"} verbleiben`;
});

function close() {
  ui.selectPerson(null);
}

function jumpToHome() {
  if (homeRoom.value) {
    ui.selectRoom(homeRoom.value.id);
    ui.selectPerson(null);
  }
}

function jumpToWork() {
  if (workRoom.value) {
    ui.selectRoom(workRoom.value.id);
    ui.selectPerson(null);
  }
}

function jumpToBuddy() {
  if (buddy.value) {
    ui.selectPerson(buddy.value.id);
  }
}

function homeKindLabel(): string {
  return homeRoom.value ? ROOM_LABEL[homeRoom.value.kind] : "—";
}
function workKindLabel(): string {
  return workRoom.value ? ROOM_LABEL[workRoom.value.kind] : "—";
}
</script>

<template>
  <aside v-if="person" class="person-detail" @click.stop>
    <header class="person-detail__head">
      <div
        class="person-detail__avatar"
        :style="{ background: `#${person.color.toString(16).padStart(6, '0')}` }"
      >
        {{ person.name.slice(0, 1) }}
      </div>
      <div>
        <div class="person-detail__name">
          {{ person.name }}
          <span v-if="person.hasPet" title="Haustier" class="person-detail__pet">🐾</span>
        </div>
        <div class="person-detail__arch">{{ person.archetype }}</div>
        <div class="person-detail__sub">
          {{ roleLabel }} · {{ lifeLabel }}
        </div>
      </div>
      <button class="panel__close" @click="close">×</button>
    </header>

    <section v-if="happinessLabel" class="person-detail__happy">
      <small>Zufriedenheit</small>
      <div class="person-detail__happy-row">
        <strong :style="{ color: happinessLabel.color }">{{ person.happiness }}/100</strong>
        <span :style="{ color: happinessLabel.color }">{{ happinessLabel.label }}</span>
      </div>
      <div class="person-detail__bar">
        <span :style="{ width: `${person.happiness}%`, background: happinessLabel.color }"></span>
      </div>
      <div v-if="happinessReport" class="person-detail__factors">
        <div
          v-for="(f, i) in happinessReport.factors"
          :key="i"
          class="person-detail__factor"
          :class="deltaClass(f.delta)"
        >
          <span class="person-detail__factor-icon">{{ FACTOR_ICON[f.kind] }}</span>
          <div class="person-detail__factor-body">
            <div class="person-detail__factor-label">{{ f.label }}</div>
            <div v-if="f.detail" class="person-detail__factor-detail">{{ f.detail }}</div>
          </div>
          <span class="person-detail__factor-delta">{{ formatDelta(f.delta) }}</span>
        </div>
      </div>
    </section>

    <section class="person-detail__rooms">
      <button
        class="person-detail__roomcard"
        :disabled="!homeRoom"
        @click="jumpToHome"
        :title="homeRoom ? 'Wohnung anzeigen' : 'Lebt außerhalb des Towers'"
      >
        <small>🏠 Zuhause</small>
        <strong>{{ homeKindLabel() }}</strong>
        <span v-if="homeRoom">Etage {{ homeRoom.floor }}</span>
      </button>
      <button
        class="person-detail__roomcard"
        :disabled="!workRoom"
        @click="jumpToWork"
        :title="workRoom ? 'Arbeitsplatz anzeigen' : 'Arbeitslos / nicht beschäftigt'"
      >
        <small>💼 Arbeit</small>
        <strong>{{ workKindLabel() }}</strong>
        <span v-if="workRoom">Etage {{ workRoom.floor }}</span>
      </button>
    </section>

    <section v-if="buddy" class="person-detail__buddy" @click="jumpToBuddy">
      <small>Beste:r Freund:in</small>
      <div class="person-detail__buddy-row">
        <span
          class="person-detail__avatar person-detail__avatar--small"
          :style="{ background: `#${buddy.color.toString(16).padStart(6, '0')}` }"
        ></span>
        <strong>{{ buddy.name }}</strong>
        <em>{{ buddy.archetype }}</em>
      </div>
    </section>

    <section class="person-detail__meta">
      <div>
        <small>Im Tower seit</small>
        <strong>{{ arrivedDays }} {{ arrivedDays === 1 ? "Tag" : "Tagen" }}</strong>
      </div>
      <div v-if="leavesIn">
        <small>Aufenthalt</small>
        <strong>{{ leavesIn }}</strong>
      </div>
    </section>
  </aside>
</template>

<style scoped>
.person-detail {
  position: absolute;
  left: 16px;
  top: 100px;
  width: 280px;
  padding: 14px 16px;
  background: rgba(10, 14, 28, 0.92);
  border: 1px solid rgba(245, 196, 81, 0.22);
  border-radius: 14px;
  backdrop-filter: blur(10px);
  z-index: 7;
  pointer-events: auto;
  font-family: var(--font-ui, "Inter", sans-serif);
  color: #f5f5f0;
  box-shadow: 0 16px 36px -12px rgba(0, 0, 0, 0.6);
  animation: panel-in 220ms cubic-bezier(0.22, 1, 0.36, 1);
}
@keyframes panel-in {
  from { opacity: 0; transform: translateX(-8px); }
  to { opacity: 1; transform: translateX(0); }
}
.person-detail__head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  margin-bottom: 14px;
}
.person-detail__avatar {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 16px;
  color: rgba(0, 0, 0, 0.55);
  border: 2px solid rgba(255, 255, 255, 0.18);
  flex-shrink: 0;
  box-shadow: 0 0 12px rgba(0, 0, 0, 0.35);
}
.person-detail__avatar--small {
  width: 18px;
  height: 18px;
  font-size: 9px;
  border-width: 1px;
}
.person-detail__name {
  font-size: 14px;
  font-weight: 700;
  display: flex;
  align-items: center;
  gap: 6px;
}
.person-detail__pet {
  font-size: 12px;
}
.person-detail__arch {
  font-size: 11px;
  color: var(--c-text-dim, #b8b8b0);
  margin-top: 2px;
}
.person-detail__sub {
  font-size: 9px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--c-text-dim, #b8b8b0);
  opacity: 0.7;
  margin-top: 4px;
}
.panel__close {
  background: none;
  border: none;
  color: var(--c-text-dim, #b8b8b0);
  font-size: 18px;
  cursor: pointer;
  padding: 0 4px;
  line-height: 1;
  margin-left: auto;
}
.panel__close:hover {
  color: #f5c451;
}
.person-detail__happy {
  margin-bottom: 14px;
}
.person-detail__happy small {
  font-size: 9px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--c-text-dim, #b8b8b0);
}
.person-detail__happy-row {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-top: 4px;
  margin-bottom: 6px;
}
.person-detail__happy-row strong {
  font-size: 18px;
  font-family: var(--font-mono, "JetBrains Mono", monospace);
}
.person-detail__happy-row span {
  font-size: 11px;
  letter-spacing: 0.04em;
}
.person-detail__bar {
  height: 5px;
  background: rgba(255, 255, 255, 0.06);
  border-radius: 3px;
  overflow: hidden;
}
.person-detail__bar span {
  display: block;
  height: 100%;
  border-radius: 3px;
  transition: width 400ms cubic-bezier(0.22, 1, 0.36, 1);
}
.person-detail__factors {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px;
  background: rgba(255, 255, 255, 0.025);
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: 8px;
}
.person-detail__factor {
  display: grid;
  grid-template-columns: 18px 1fr auto;
  align-items: center;
  gap: 8px;
  padding: 4px 6px;
  border-radius: 5px;
  transition: background 120ms ease;
}
.person-detail__factor:hover {
  background: rgba(255, 255, 255, 0.04);
}
.person-detail__factor-icon {
  font-size: 12px;
  text-align: center;
  opacity: 0.8;
}
.person-detail__factor-body {
  min-width: 0;
}
.person-detail__factor-label {
  font-size: 11px;
  font-weight: 500;
  color: #f5f5f0;
}
.person-detail__factor-detail {
  font-size: 9px;
  color: var(--c-text-dim, #b8b8b0);
  margin-top: 1px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.person-detail__factor-delta {
  font-family: var(--font-mono, "JetBrains Mono", monospace);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  min-width: 32px;
  text-align: right;
}
.person-detail__factor--pos .person-detail__factor-delta { color: #9de6a8; }
.person-detail__factor--neg .person-detail__factor-delta { color: #ff9d6a; }
.person-detail__factor--zero .person-detail__factor-delta { color: #777; }
.person-detail__factor--pos .person-detail__factor-icon { filter: drop-shadow(0 0 4px rgba(157, 230, 168, 0.45)); }
.person-detail__factor--neg .person-detail__factor-icon { filter: drop-shadow(0 0 4px rgba(255, 157, 106, 0.4)); }
.person-detail__rooms {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-bottom: 12px;
}
.person-detail__roomcard {
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 8px;
  padding: 8px 10px;
  text-align: left;
  cursor: pointer;
  transition: all 150ms ease;
  display: flex;
  flex-direction: column;
  gap: 2px;
  color: #f5f5f0;
}
.person-detail__roomcard:not(:disabled):hover {
  background: rgba(245, 196, 81, 0.08);
  border-color: rgba(245, 196, 81, 0.35);
}
.person-detail__roomcard:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.person-detail__roomcard small {
  font-size: 9px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--c-text-dim, #b8b8b0);
}
.person-detail__roomcard strong {
  font-size: 12px;
  font-weight: 600;
}
.person-detail__roomcard span {
  font-size: 10px;
  color: var(--c-text-dim, #b8b8b0);
  font-family: var(--font-mono, "JetBrains Mono", monospace);
}
.person-detail__buddy {
  padding: 8px 10px;
  background: rgba(245, 196, 81, 0.06);
  border: 1px solid rgba(245, 196, 81, 0.2);
  border-radius: 8px;
  cursor: pointer;
  margin-bottom: 12px;
  transition: background 150ms ease;
}
.person-detail__buddy:hover {
  background: rgba(245, 196, 81, 0.12);
}
.person-detail__buddy small {
  font-size: 9px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--c-text-dim, #b8b8b0);
  display: block;
  margin-bottom: 4px;
}
.person-detail__buddy-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.person-detail__buddy-row strong {
  font-size: 12px;
  font-weight: 600;
}
.person-detail__buddy-row em {
  font-size: 10px;
  color: var(--c-text-dim, #b8b8b0);
  font-style: normal;
}
.person-detail__meta {
  display: flex;
  gap: 16px;
  font-size: 10px;
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}
.person-detail__meta div {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.person-detail__meta small {
  font-size: 9px;
  letter-spacing: 0.04em;
  color: var(--c-text-dim, #b8b8b0);
}
.person-detail__meta strong {
  font-size: 11px;
  font-family: var(--font-mono, "JetBrains Mono", monospace);
}
</style>
