<script setup lang="ts">
import { onMounted, onUnmounted, useTemplateRef } from "vue";
import { createStartScreenScene, type StartScreenScene } from "../pixi/start-screen-scene.js";

const hostRef = useTemplateRef<HTMLDivElement>("host");
let scene: StartScreenScene | null = null;

onMounted(async () => {
  if (!hostRef.value) return;
  scene = await createStartScreenScene({ host: hostRef.value });
});

onUnmounted(() => {
  scene?.destroy();
  scene = null;
});
</script>

<template>
  <div ref="host" class="start__bg"></div>
</template>
