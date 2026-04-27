<script setup lang="ts">
import { useToastStore } from "../stores/toasts.js";

const toasts = useToastStore();
</script>

<template>
  <transition-group name="toast" tag="div" class="toasts">
    <article
      v-for="t in toasts.list"
      :key="t.id"
      :class="['toast-card', `toast-card--${t.kind}`]"
      @click="toasts.dismiss(t.id)"
    >
      <span v-if="t.icon" class="toast-card__icon">{{ t.icon }}</span>
      <div class="toast-card__body">
        <strong v-if="t.title" class="toast-card__title">{{ t.title }}</strong>
        <span class="toast-card__msg">{{ t.message }}</span>
      </div>
    </article>
  </transition-group>
</template>
