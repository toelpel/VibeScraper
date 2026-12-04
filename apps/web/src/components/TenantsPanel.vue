<script setup lang="ts">
/**
 * TenantsPanel — dropdown content showing residents/employees/guests.
 *
 * Visibility is owned by `ui.activeTopPanel === "tenants"` (toggled from
 * ActionRail). The dropdown anchors itself top-right under the rail with a
 * dynamic offset that clears the build menu (collapsed vs. expanded).
 */
import { floorLabel, floorShort, ROOM_SPECS, totalEmployees, totalGuests, totalResidents, wishLabel, type Person } from "@vibescraper/shared";
import { computed, ref } from "vue";
import { useGameStore } from "../stores/game.js";
import { useUiStore } from "../stores/ui.js";

const game = useGameStore();
const ui = useUiStore();
const filter = ref<"all" | "resident" | "employee" | "guest">("all");

const persons = computed<Person[]>(() => game.state.persons ?? []);
const filteredPersons = computed(() =>
  filter.value === "all"
    ? persons.value
    : persons.value.filter((p) => p.role === filter.value),
);
const summary = computed(() => ({
  residents: totalResidents(persons.value),
  employees: totalEmployees(persons.value),
  guests: totalGuests(persons.value),
}));

const rightOffset = computed(() =>
  ui.buildMenuCollapsed ? "calc(var(--rail-w-collapsed) + var(--edge))" : "calc(var(--rail-w) + var(--edge))",
);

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
  if (score >= 70) return "var(--c-good)";
  if (score >= 50) return "var(--c-accent)";
  if (score >= 30) return "var(--c-warn)";
  return "var(--c-danger)";
}
</script>

<template>
  <Transition name="rail-pop">
    <div
      v-if="ui.activeTopPanel === 'tenants'"
      class="tenants-panel"
      :style="{ right: rightOffset }"
    >
      <header class="tenants-panel__head">
        <small>Tower-Bevölkerung</small>
        <button class="tenants-panel__close" title="Schliessen (Esc)" @click="ui.closeTopPanel()">×</button>
      </header>

      <div class="tenants-panel__summary">
        <button
          class="tenants-panel__chip tenants-panel__chip--resident"
          :class="{ 'tenants-panel__chip--on': filter === 'resident' }"
          @click="filter = filter === 'resident' ? 'all' : 'resident'"
        >🏠 {{ summary.residents }} <span>Bewohner</span></button>
        <button
          class="tenants-panel__chip tenants-panel__chip--employee"
          :class="{ 'tenants-panel__chip--on': filter === 'employee' }"
          @click="filter = filter === 'employee' ? 'all' : 'employee'"
        >💼 {{ summary.employees }} <span>Angestellt</span></button>
        <button
          class="tenants-panel__chip tenants-panel__chip--guest"
          :class="{ 'tenants-panel__chip--on': filter === 'guest' }"
          @click="filter = filter === 'guest' ? 'all' : 'guest'"
        >🛎 {{ summary.guests }} <span>Gäste</span></button>
      </div>

      <ul v-if="filteredPersons.length > 0" class="tenants-panel__list">
        <li
          v-for="p in filteredPersons.slice(0, 60)"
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
            :title="`Glück ${p.happiness}/100`"
          >
            <span
              class="tenants-panel__happy-bar"
              :style="{ width: `${p.happiness}%`, background: happinessColor(p.happiness) }"
            ></span>
          </span>
          <span :class="roleBadgeClass(p.role)" :title="roleLabel(p.role)">{{ roleLabel(p.role).slice(0, 1) }}</span>
          <span
            v-if="p.wish && p.wish.satisfiedTick === null"
            class="tenants-panel__wish tenants-panel__wish--pending"
            :title="`Wünscht sich ${wishLabel(p.wish)}`"
          >💭</span>
          <span
            v-else-if="p.wish && p.wish.satisfiedTick !== null"
            class="tenants-panel__wish tenants-panel__wish--granted"
            :title="`Wunsch erfüllt: ${wishLabel(p.wish)}`"
          >✨</span>
          <span v-if="locate(p.homeRoomId)" class="tenants-panel__floor" :title="`Wohnt: ${floorLabel(locate(p.homeRoomId)!.floor)}`">
            🏠{{ floorShort(locate(p.homeRoomId)!.floor) }}
          </span>
          <span v-if="locate(p.workRoomId)" class="tenants-panel__floor" :title="`Arbeitet: ${floorLabel(locate(p.workRoomId)!.floor)}`">
            💼{{ floorShort(locate(p.workRoomId)!.floor) }}
          </span>
        </li>
      </ul>
      <div v-else class="tenants-panel__empty">
        Noch niemand eingezogen.<br />Baue Condos, Hotels oder Büros.
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.tenants-panel {
  position: absolute;
  top: 64px;
  width: 300px;
  max-height: min(60vh, 460px);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background: var(--surf-2);
  border: 1px solid var(--gold-line);
  border-radius: var(--r-md);
  backdrop-filter: blur(var(--blur-strong));
  -webkit-backdrop-filter: blur(var(--blur-strong));
  box-shadow: var(--shadow-2);
  z-index: 6;
  font-variant-numeric: tabular-nums;
}
.tenants-panel__head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 14px 8px;
  border-bottom: 1px solid var(--line-soft);
}
.tenants-panel__head small {
  font-size: 9px;
  text-transform: uppercase;
  letter-spacing: 0.2em;
  color: var(--c-accent);
  font-weight: 600;
}
.tenants-panel__close {
  background: none;
  border: none;
  color: var(--c-text-mute);
  font-size: 18px;
  line-height: 1;
  padding: 0 2px;
  cursor: pointer;
  transition: color 140ms ease;
}
.tenants-panel__close:hover { color: var(--c-text); }

.tenants-panel__summary {
  display: flex;
  gap: 4px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--line-soft);
}
.tenants-panel__chip {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 6px 4px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid transparent;
  border-radius: var(--r-sm);
  font-family: var(--font-body);
  font-size: 13px;
  color: var(--c-text);
  cursor: pointer;
  transition: background 150ms ease, border-color 150ms ease, transform 140ms var(--ease-out-fancy);
  font-variant-numeric: tabular-nums;
}
.tenants-panel__chip span {
  font-size: 9px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--c-text-mute);
}
.tenants-panel__chip:hover {
  background: rgba(245, 196, 81, 0.07);
  border-color: var(--gold-line);
}
.tenants-panel__chip--on {
  background: var(--gold-fill);
  border-color: var(--gold-line-strong);
}
.tenants-panel__chip--on span { color: var(--c-accent); }

.tenants-panel__list {
  list-style: none;
  margin: 0;
  padding: 6px 8px 10px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.tenants-panel__row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 8px;
  border-radius: var(--r-sm);
  cursor: pointer;
  transition: background 140ms ease;
}
.tenants-panel__row:hover { background: rgba(245, 196, 81, 0.07); }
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
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tenants-panel__arch {
  font-size: 10px;
  color: var(--c-text-mute);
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
  color: var(--c-text-mute);
  font-family: var(--font-mono);
}
.tenants-panel__wish {
  font-size: 11px;
  line-height: 1;
  filter: drop-shadow(0 0 4px rgba(196, 168, 232, 0.6));
}
.tenants-panel__wish--granted {
  filter: drop-shadow(0 0 5px rgba(245, 196, 81, 0.7));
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
  transition: width 360ms var(--ease-out-fancy);
}
.tenants-panel__empty {
  text-align: center;
  padding: 28px 12px;
  color: var(--c-text-mute);
  font-size: 12px;
  line-height: 1.55;
}

.rail-pop-enter-active, .rail-pop-leave-active {
  transition: opacity 200ms var(--ease-out-fancy), transform 220ms var(--ease-out-fancy);
}
.rail-pop-enter-from, .rail-pop-leave-to {
  opacity: 0;
  transform: translateY(-6px) scale(0.99);
}
</style>
