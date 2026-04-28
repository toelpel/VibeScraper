<script setup lang="ts">
import { ref } from "vue";
import { api, ApiError } from "../lib/api.js";
import { setPlayerId } from "../lib/player-id.js";

const emit = defineEmits<{
  close: [];
  recovered: [playerId: string];
}>();

const code = ref("");
const busy = ref(false);
const error = ref<string | null>(null);

async function submit() {
  const trimmed = code.value.trim();
  if (trimmed.length < 8) {
    error.value = "Bitte den vollständigen Code eingeben.";
    return;
  }
  busy.value = true;
  error.value = null;
  try {
    const res = await api.player.recover(trimmed);
    setPlayerId(res.playerId);
    emit("recovered", res.playerId);
  } catch (e) {
    if (e instanceof ApiError) {
      if (e.status === 404) error.value = "Code nicht gefunden — Tippfehler? I/O sind eigentlich 1/0.";
      else if (e.status === 400) error.value = "Ungültiges Code-Format.";
      else if (e.status === 429) error.value = "Zu viele Versuche — bitte später nochmal probieren.";
      else error.value = `Fehler ${e.status}.`;
    } else {
      error.value = e instanceof Error ? e.message : "Unbekannter Fehler.";
    }
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="scrim" @click="emit('close')"></div>
  <div class="dialog dialog--recovery" @click.stop>
    <h2>Code eingeben</h2>
    <p class="recovery__lede">
      Gib deinen Recovery-Code ein, um die Türme eines anderen Browsers oder Geräts in dieses Fenster zu übernehmen.
    </p>
    <label>
      Recovery-Code
      <input
        v-model="code"
        class="recovery__input"
        placeholder="XXXX-XXXX-XXXX-XXXX"
        autocomplete="off"
        autocorrect="off"
        autocapitalize="characters"
        spellcheck="false"
        :disabled="busy"
        autofocus
        @keyup.enter="submit"
      />
    </label>
    <p v-if="error" class="recovery__error">{{ error }}</p>
    <p class="recovery__warn">
      Achtung: Die aktuelle Browser-Identität wird dabei <strong>überschrieben</strong>. Eventuelle Türme in diesem Browser bleiben in der Datenbank, sind aber nicht mehr direkt erreichbar.
    </p>
    <div class="dialog__actions">
      <button class="menu-btn" :disabled="busy" @click="emit('close')">abbrechen</button>
      <button class="menu-btn menu-btn__primary" :disabled="busy" @click="submit">
        {{ busy ? "prüfe …" : "übernehmen" }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.dialog--recovery {
  width: clamp(380px, 44vw, 520px);
}
.recovery__lede {
  margin: 0;
  color: var(--c-text-dim);
  font-size: 13px;
  line-height: 1.5;
}
.recovery__input {
  font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  font-size: 18px;
  letter-spacing: 0.16em;
  text-align: center;
  text-transform: uppercase;
}
.recovery__warn {
  margin: 0;
  font-size: 12px;
  color: var(--c-text-dim);
  line-height: 1.5;
  border-left: 2px solid rgba(245, 196, 81, 0.4);
  padding: 6px 0 6px 12px;
}
.recovery__warn strong {
  color: var(--c-accent);
}
.recovery__error {
  margin: 0;
  font-size: 13px;
  color: #ff8a7a;
}
</style>
