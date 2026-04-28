<script setup lang="ts">
import { ref } from "vue";

const props = defineProps<{
  /** The plain recovery code, freshly issued. Server-side it's already hashed and unrecoverable. */
  code: string;
}>();

const emit = defineEmits<{ close: [] }>();

const copied = ref(false);
const downloaded = ref(false);

async function copy() {
  try {
    await navigator.clipboard.writeText(props.code);
    copied.value = true;
    setTimeout(() => (copied.value = false), 1800);
  } catch {
    // Some browsers refuse clipboard write outside of a direct user gesture
    // chain — `select all` is a fine fallback that the player can Ctrl+C.
    const el = document.querySelector<HTMLInputElement>("#recovery-code-readout");
    el?.select();
  }
}

function download() {
  const body =
    `VibeScraper · Recovery-Code\n` +
    `==============================\n\n` +
    `${props.code}\n\n` +
    `Bewahre diesen Code an einem sicheren Ort auf (Passwort-Manager,\n` +
    `Notiz-App, Foto). Er ist die einzige Möglichkeit, deine Türme\n` +
    `wiederherzustellen, falls du den Browser-Speicher verlierst, in einem\n` +
    `anderen Browser weiterspielen willst, oder das Gerät wechselst.\n\n` +
    `Eingabe später unter: Startbildschirm → Code eingeben.\n`;
  const blob = new Blob([body], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "vibescraper-recovery-code.txt";
  a.click();
  URL.revokeObjectURL(url);
  downloaded.value = true;
}
</script>

<template>
  <div class="scrim" @click="emit('close')"></div>
  <div class="dialog dialog--recovery" @click.stop>
    <h2>Recovery-Code</h2>
    <p class="recovery__lede">
      Bewahre diesen Code auf. Mit ihm holst du deine Türme zurück, wenn du den Browser-Speicher verlierst oder das Gerät wechselst.
    </p>
    <input
      id="recovery-code-readout"
      class="recovery__code"
      :value="code"
      readonly
      spellcheck="false"
      @focus="(e) => (e.target as HTMLInputElement).select()"
    />
    <div class="recovery__actions">
      <button class="menu-btn" @click="copy">{{ copied ? "kopiert ✓" : "kopieren" }}</button>
      <button class="menu-btn" @click="download">{{ downloaded ? "heruntergeladen ✓" : ".txt herunterladen" }}</button>
    </div>
    <p class="recovery__warn">
      Wir zeigen ihn dir <strong>nur dieses eine Mal</strong> — er ist auf dem Server nur als Hash gespeichert und kann nicht erneut angezeigt werden.
    </p>
    <div class="dialog__actions">
      <button class="menu-btn menu-btn__primary" @click="emit('close')">verstanden</button>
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
.recovery__code {
  font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  font-size: 22px;
  letter-spacing: 0.18em;
  text-align: center;
  padding: 16px 12px;
  background: rgba(245, 196, 81, 0.06);
  border: 1px solid rgba(245, 196, 81, 0.45);
  border-radius: 10px;
  color: var(--c-accent);
}
.recovery__actions {
  display: flex;
  gap: 10px;
}
.recovery__actions .menu-btn {
  flex: 1;
  min-width: 0;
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
</style>
