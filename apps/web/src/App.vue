<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref } from "vue";
import GameScreen from "./screens/GameScreen.vue";
import StartScreen from "./screens/StartScreen.vue";
import { useSessionStore } from "./stores/session.js";

const session = useSessionStore();

// Dev-only `#showroom` route — opens the asset showroom outside of the
// normal start/game flow. Tracked reactively so navigating to/from it
// without a full reload works. The async-component import is gated on
// DEV so production bundles don't pull in the Pixi showroom subtree.
const ShowroomScreen = import.meta.env.DEV
  ? defineAsyncComponent(() => import("./screens/ShowroomScreen.vue"))
  : null;

const hash = ref<string>(typeof window !== "undefined" ? window.location.hash : "");
function onHash() {
  hash.value = window.location.hash;
}
onMounted(() => window.addEventListener("hashchange", onHash));
onUnmounted(() => window.removeEventListener("hashchange", onHash));

const showroomActive = computed(
  () => import.meta.env.DEV && hash.value === "#showroom" && ShowroomScreen !== null,
);
</script>

<template>
  <component :is="ShowroomScreen" v-if="showroomActive && ShowroomScreen" />
  <StartScreen v-else-if="session.screen === 'start'" />
  <GameScreen v-else />
</template>
