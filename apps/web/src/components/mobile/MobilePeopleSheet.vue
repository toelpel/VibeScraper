<script setup lang="ts">
/**
 * MobilePeopleSheet — list of every person in the tower with role filters.
 * Tap a person → drill into PersonDetail (which renders as bottom sheet on
 * mobile via main.css media rules).
 */
import {
  totalEmployees,
  totalGuests,
  totalResidents,
  type Person,
} from "@vibescraper/shared";
import { computed, ref } from "vue";
import { useGameStore } from "../../stores/game.js";
import { useUiStore } from "../../stores/ui.js";
import MobileSheet from "./MobileSheet.vue";

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ (e: "close"): void }>();

const game = useGameStore();
const ui = useUiStore();
const filter = ref<"all" | "resident" | "employee" | "guest">("all");

const persons = computed<Person[]>(() => game.state.persons ?? []);
const filtered = computed(() =>
  filter.value === "all"
    ? persons.value
    : persons.value.filter((p) => p.role === filter.value),
);
const summary = computed(() => ({
  residents: totalResidents(persons.value),
  employees: totalEmployees(persons.value),
  guests: totalGuests(persons.value),
}));

function happinessColor(score: number) {
  if (score >= 70) return "var(--c-good)";
  if (score >= 50) return "var(--c-accent)";
  if (score >= 30) return "var(--c-warn)";
  return "var(--c-danger)";
}
function avatarColor(rgb: number) {
  return `#${rgb.toString(16).padStart(6, "0")}`;
}
function roleLabel(role: Person["role"]) {
  return role === "resident" ? "Bewohner" : role === "guest" ? "Gast" : "Angestellt";
}

function selectPerson(id: string) {
  ui.selectRoom(null);
  ui.selectPerson(id);
  emit("close");
}
</script>

<template>
  <MobileSheet
    :open="props.open"
    tall
    title="Menschen"
    :subtitle="`${persons.length} Menschen im Tower`"
    @close="emit('close')"
  >
    <div class="people-filter" role="tablist">
      <button :class="['people-filter__chip', { 'people-filter__chip--on': filter === 'all' }]" role="tab" @click="filter = 'all'">
        Alle
      </button>
      <button :class="['people-filter__chip', 'people-filter__chip--resident', { 'people-filter__chip--on': filter === 'resident' }]" role="tab" @click="filter = filter === 'resident' ? 'all' : 'resident'">
        🏠 {{ summary.residents }} Bewohner
      </button>
      <button :class="['people-filter__chip', 'people-filter__chip--employee', { 'people-filter__chip--on': filter === 'employee' }]" role="tab" @click="filter = filter === 'employee' ? 'all' : 'employee'">
        💼 {{ summary.employees }} Angestellt
      </button>
      <button :class="['people-filter__chip', 'people-filter__chip--guest', { 'people-filter__chip--on': filter === 'guest' }]" role="tab" @click="filter = filter === 'guest' ? 'all' : 'guest'">
        🛎 {{ summary.guests }} Gäste
      </button>
    </div>

    <ul v-if="filtered.length > 0" class="people-list">
      <li v-for="p in filtered" :key="p.id">
        <button class="people-row" @click="selectPerson(p.id)">
          <span class="people-row__avatar" :style="{ background: avatarColor(p.color) }"></span>
          <span class="people-row__main">
            <strong>{{ p.name }}</strong>
            <span class="people-row__sub">
              <span :class="`people-row__role people-row__role--${p.role}`">{{ roleLabel(p.role) }}</span>
              <span v-if="p.archetype" class="people-row__arche">{{ p.archetype }}</span>
              <span v-if="p.hasPet" class="people-row__pet">🐾</span>
            </span>
          </span>
          <span class="people-row__hap" :style="{ color: happinessColor(p.happiness ?? 50) }">{{ p.happiness ?? "—" }}</span>
        </button>
      </li>
    </ul>
    <div v-else class="people-empty">
      Noch niemand im Tower. Baue Lobbys, Condos, Hotels & Büros, damit Bewohner einziehen.
    </div>
  </MobileSheet>
</template>

<style scoped>
.people-filter {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding: 4px 0 12px;
  margin: 0 -18px;
  padding-left: 18px;
  padding-right: 18px;
}
.people-filter::-webkit-scrollbar { display: none; }
.people-filter__chip {
  flex-shrink: 0;
  padding: 7px 12px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--line-soft);
  color: var(--c-text-dim);
  font-size: 12px;
  letter-spacing: 0.04em;
}
.people-filter__chip--on {
  background: var(--gold-fill-strong);
  border-color: var(--gold-line-strong);
  color: var(--c-accent);
}

.people-list { list-style: none; margin: 0; padding: 0 0 16px; display: flex; flex-direction: column; gap: 6px; }
.people-row {
  width: 100%;
  display: grid;
  grid-template-columns: 32px 1fr auto;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--line-soft);
  border-radius: 10px;
  text-align: left;
}
.people-row:active { transform: scale(0.99); background: rgba(255, 255, 255, 0.06); }
.people-row__avatar {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.15);
}
.people-row__main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.people-row__main strong { font-size: 13px; font-weight: 600; }
.people-row__sub { display: flex; flex-wrap: wrap; gap: 6px; align-items: baseline; font-size: 10px; color: var(--c-text-dim); }
.people-row__role {
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 9px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.people-row__role--resident { background: rgba(157, 230, 168, 0.16); color: var(--c-good); }
.people-row__role--employee { background: rgba(245, 196, 81, 0.16); color: var(--c-accent); }
.people-row__role--guest { background: rgba(255, 154, 106, 0.16); color: var(--c-warn); }
.people-row__hap {
  font-family: var(--font-mono);
  font-size: 14px;
  font-weight: 600;
}
.people-empty {
  text-align: center;
  padding: 40px 16px;
  color: var(--c-text-dim);
  font-size: 13px;
  line-height: 1.5;
}
</style>
