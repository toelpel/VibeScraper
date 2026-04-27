<script setup lang="ts">
import GameScreen from "./screens/GameScreen.vue";
import StartScreen from "./screens/StartScreen.vue";
import { useSessionStore } from "./stores/session.js";

const session = useSessionStore();
</script>

<template>
  <StartScreen v-if="session.screen === 'start'" />
  <GameScreen v-else />
</template>
