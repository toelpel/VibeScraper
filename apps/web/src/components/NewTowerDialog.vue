<script setup lang="ts">
import { ref } from "vue";

const emit = defineEmits<{
  close: [];
  create: [name: string, seed: number];
}>();

const name = ref("Neuer Tower");
const seedText = ref(String(Math.floor(Math.random() * 2 ** 31)));

function rollSeed() {
  seedText.value = String(Math.floor(Math.random() * 2 ** 31));
}

function submit() {
  const trimmed = name.value.trim();
  if (!trimmed) return;
  const seed = Number(seedText.value) || Date.now();
  emit("create", trimmed, seed);
}
</script>

<template>
  <div class="scrim" @click="emit('close')"></div>
  <div class="dialog" @click.stop>
    <h2>Neuer Tower</h2>
    <label>
      Name
      <input v-model="name" maxlength="60" autofocus @keyup.enter="submit" />
    </label>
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
