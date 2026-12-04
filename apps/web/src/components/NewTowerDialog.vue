<script setup lang="ts">
import { describeRules, FOUNDERS } from "@vibescraper/shared";
import { computed, ref } from "vue";

const emit = defineEmits<{
  close: [];
  create: [name: string, seed: number, founderId: string];
}>();

const name = ref("Neuer Tower");
const seedText = ref(String(Math.floor(Math.random() * 2 ** 31)));
const founderId = ref(FOUNDERS[0]!.id);

const founder = computed(() => FOUNDERS.find((f) => f.id === founderId.value) ?? FOUNDERS[0]!);
const chips = computed(() => describeRules(founder.value.rules));

function rollSeed() {
  seedText.value = String(Math.floor(Math.random() * 2 ** 31));
}

function submit() {
  const trimmed = name.value.trim();
  if (!trimmed) return;
  const seed = Number(seedText.value) || Date.now();
  emit("create", trimmed, seed, founderId.value);
}
</script>

<template>
  <div class="scrim" @click="emit('close')"></div>
  <div class="dialog dialog--wide" @click.stop>
    <h2>Neuer Tower</h2>
    <label>
      Name
      <input v-model="name" maxlength="60" autofocus @keyup.enter="submit" />
    </label>

    <div class="founders">
      <span class="founders__label">Wer baut?</span>
      <div class="founders__grid" role="radiogroup" aria-label="Startbedingungen">
        <button
          v-for="f in FOUNDERS"
          :key="f.id"
          role="radio"
          :aria-checked="f.id === founderId"
          :class="['founder', { 'founder--active': f.id === founderId }]"
          @click="founderId = f.id"
        >
          <span class="founder__icon">{{ f.icon }}</span>
          <span class="founder__name">{{ f.name }}</span>
        </button>
      </div>
      <p class="founders__blurb">{{ founder.blurb }}</p>
      <div class="founders__chips">
        <span v-for="c in chips" :key="c.label"><i>{{ c.icon }}</i>{{ c.label }}</span>
        <span v-if="chips.length === 0">Start $1M · 5 Tech-Punkte</span>
      </div>
    </div>

    <div class="dialog__row">
      <label>
        Seed
        <input v-model="seedText" inputmode="numeric" pattern="[0-9]*" />
      </label>
      <button class="menu-btn" @click="rollSeed" style="min-width: 80px; padding: 10px 12px;">würfeln</button>
    </div>
    <div class="dialog__actions">
      <button class="menu-btn" @click="emit('close')">abbrechen</button>
      <button class="menu-btn menu-btn__primary" @click="submit">starten</button>
    </div>
  </div>
</template>

<style scoped>
.dialog--wide { width: clamp(320px, 46vw, 560px); max-height: calc(100vh - 32px); overflow-y: auto; }
.founders { display: flex; flex-direction: column; gap: 8px; }
.founders__label {
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.12em;
  color: var(--c-text-dim);
}
.founders__grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}
.founder {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 10px;
  border-radius: var(--r-md);
  border: 1px solid var(--line-mid);
  background: rgba(255, 255, 255, 0.03);
  color: var(--c-text);
  text-align: left;
  transition: background 180ms ease, border-color 180ms ease, transform 180ms var(--ease-out-fancy);
}
.founder:hover { border-color: var(--gold-line-strong); transform: translateY(-1px); }
.founder--active {
  background: var(--gold-fill-strong);
  border-color: var(--gold-line-active);
  box-shadow: var(--gold-glow-soft);
}
.founder__icon { font-size: 20px; flex: none; }
.founder__name { font-size: 12.5px; font-weight: 600; line-height: 1.2; }
.founders__blurb { margin: 2px 0 0; font-size: 13px; line-height: 1.5; color: #d9d9d2; min-height: 2.9em; }
.founders__chips { display: flex; flex-wrap: wrap; gap: 6px; }
.founders__chips span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 9px;
  border-radius: var(--r-pill);
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid var(--line-mid);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}
.founders__chips i { font-style: normal; }
@media (max-width: 520px) {
  .founders__grid { grid-template-columns: repeat(2, 1fr); }
}
</style>
