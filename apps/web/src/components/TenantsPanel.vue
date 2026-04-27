<script setup lang="ts">
import { ROOM_SPECS, totalEmployees, totalGuests, totalResidents, type Person } from "@vibescraper/shared";
import { computed, ref } from "vue";
import { useGameStore } from "../stores/game.js";
import { useUiStore } from "../stores/ui.js";

const game = useGameStore();
const ui = useUiStore();
const open = ref(false);
const filter = ref<"all" | "resident" | "employee" | "guest">("all");

const persons = computed<Person[]>(() => game.state.persons ?? []);
const filteredPersons = computed(() =>
  filter.value === "all"
    ? persons.value
    : persons.value.filter((p) => p.role === filter.value),
);
const count = computed(() => persons.value.length);
const summary = computed(() => ({
  residents: totalResidents(persons.value),
  employees: totalEmployees(persons.value),
  guests: totalGuests(persons.value),
}));

function locate(roomId: string | null) {
  if (!roomId) return null;
  const room = game.state.rooms.find((r) => r.id === roomId);
  if (!room) return null;
  const spec = ROOM_SPECS[room.kind];
  return { floor: room.floor, x: room.x, kind: room.kind, width: spec.width };
}

function selectPerson(personId: string) {
  ui.selectRoom(null);
  ui.selectPerson(personId);
}

function roleLabel(role: Person["role"]): string {
  return role === "resident" ? "Bewohner" : role === "guest" ? "Gast" : "Angestellt";
}
function roleBadgeClass(role: Person["role"]): string {
  return `tenants-panel__badge tenants-panel__badge--${role}`;
}
function happinessColor(score: number): string {
  if (score >= 70) return "#9de6a8";
  if (score >= 50) return "#f5c451";
  if (score >= 30) return "#ff9d6a";
  return "#e8615a";
}
</script>

<template>
  <div class="tenants-panel">
    <button class="tenants-panel__toggle" @click="open = !open">
      <span class="tenants-panel__icon">⚹</span>
      <span>Menschen</span>
      <span class="tenants-panel__count">{{ count }}</span>
    </button>
    <div v-if="open" class="tenants-panel__dropdown">
      <header>
        <small>Tower-Bevölkerung</small>
        <button class="panel__close" @click="open = false">×</button>
      </header>
      <div class="tenants-panel__summary">
        <span class="tenants-panel__chip tenants-panel__chip--resident" @click="filter = 'resident'">
          🏠 {{ summary.residents }} Bewohner
        </span>
        <span class="tenants-panel__chip tenants-panel__chip--employee" @click="filter = 'employee'">
          💼 {{ summary.employees }} Angestellt
        </span>
        <span class="tenants-panel__chip tenants-panel__chip--guest" @click="filter = 'guest'">
          🛎 {{ summary.guests }} Gäste
        </span>
        <span v-if="filter !== 'all'" class="tenants-panel__chip tenants-panel__clear" @click="filter = 'all'">
          ✕ alle
        </span>
      </div>
      <ul v-if="filteredPersons.length > 0">
        <li
          v-for="p in filteredPersons.slice(0, 50)"
          :key="p.id"
          class="tenants-panel__row"
          @click="selectPerson(p.id)"
        >
          <div class="tenants-panel__avatar" :style="{ background: `#${p.color.toString(16).padStart(6, '0')}` }"></div>
          <div class="tenants-panel__name">
            <strong>{{ p.name }}</strong>
            <span class="tenants-panel__arch">{{ p.archetype }}</span>
          </div>
          <span
            v-if="p.happiness !== undefined"
            class="tenants-panel__happy"
            :title="`Zufriedenheit ${p.happiness}/100`"
          >
            <span
              class="tenants-panel__happy-bar"
              :style="{ width: `${p.happiness}%`, background: happinessColor(p.happiness) }"
            ></span>
          </span>
          <span :class="roleBadgeClass(p.role)" :title="roleLabel(p.role)">{{ roleLabel(p.role).slice(0, 1) }}</span>
          <span v-if="locate(p.homeRoomId)" class="tenants-panel__floor" :title="`Wohnt: Etage ${locate(p.homeRoomId)?.floor}`">
            🏠{{ locate(p.homeRoomId)?.floor }}
          </span>
          <span v-if="locate(p.workRoomId)" class="tenants-panel__floor" :title="`Arbeitet: Etage ${locate(p.workRoomId)?.floor}`">
            💼{{ locate(p.workRoomId)?.floor }}
          </span>
        </li>
      </ul>
      <div v-else class="tenants-panel__empty">
        Noch niemand eingezogen.<br />Baue Condos, Hotels oder Büros.
      </div>
    </div>
  </div>
</template>

<style scoped>
.tenants-panel__summary {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px 0 12px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  margin-bottom: 8px;
}
.tenants-panel__chip {
  font-size: 10px;
  padding: 4px 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.06);
  cursor: pointer;
  letter-spacing: 0.04em;
  transition: background 150ms ease;
}
.tenants-panel__chip:hover {
  background: rgba(245, 196, 81, 0.18);
}
.tenants-panel__chip--resident { color: #ffd79a; }
.tenants-panel__chip--employee { color: #cfe4ff; }
.tenants-panel__chip--guest { color: #c4a8ff; }
.tenants-panel__clear { color: var(--c-text-dim, #888); background: transparent; }

.tenants-panel__row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
  cursor: pointer;
  border-radius: 6px;
  transition: background 150ms ease;
}
.tenants-panel__row:hover {
  background: rgba(245, 196, 81, 0.06);
}
.tenants-panel__avatar {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.18);
  flex-shrink: 0;
  box-shadow: 0 0 6px rgba(0, 0, 0, 0.3);
}
.tenants-panel__name {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.tenants-panel__name strong {
  font-size: 12px;
  font-weight: 600;
}
.tenants-panel__arch {
  font-size: 10px;
  color: var(--c-text-dim, #888);
  letter-spacing: 0.02em;
}
.tenants-panel__badge {
  font-size: 9px;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 4px;
  letter-spacing: 0.1em;
}
.tenants-panel__badge--resident { background: rgba(255, 215, 154, 0.22); color: #ffd79a; }
.tenants-panel__badge--employee { background: rgba(207, 228, 255, 0.22); color: #cfe4ff; }
.tenants-panel__badge--guest { background: rgba(196, 168, 255, 0.22); color: #c4a8ff; }
.tenants-panel__floor {
  font-size: 9px;
  color: var(--c-text-dim, #888);
  font-family: var(--font-mono, "JetBrains Mono", monospace);
}
.tenants-panel__happy {
  width: 32px;
  height: 4px;
  background: rgba(255, 255, 255, 0.06);
  border-radius: 2px;
  overflow: hidden;
  flex-shrink: 0;
}
.tenants-panel__happy-bar {
  display: block;
  height: 100%;
  border-radius: 2px;
}
</style>
