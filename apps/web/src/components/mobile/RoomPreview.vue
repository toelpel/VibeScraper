<script setup lang="ts">
/**
 * RoomPreview — visual hero for the build-card carousel.
 *
 * Design (2026 mobile pattern, à la Linear / Apple Music album-art):
 *   • Radial spotlight gradient in the room's accent colour — gives each
 *     card an instantly recognizable mood
 *   • Soft window-grid pattern at the bottom hints at "tower architecture"
 *     without competing with the focal point
 *   • Big emoji centred, with a glow + drop-shadow so it pops
 *   • Small category-tier badge pill in the top-right corner — a tiny piece
 *     of designed metadata that anchors the layout
 *
 * Replaces the earlier per-room SVG dioramas, which were too detail-dense
 * to read at thumbnail size.
 */
import type { RoomKind } from "@vibescraper/shared";
import { computed } from "vue";
import { ROOM_ACCENT, ROOM_BODY, ROOM_DISPLAY, ROOM_ICON } from "../../data/room-display.js";

const props = defineProps<{ kind: RoomKind }>();

const accent = computed(() => ROOM_ACCENT[props.kind]);
const body = computed(() => ROOM_BODY[props.kind] ?? "#161a2c");
const icon = computed(() => ROOM_ICON[props.kind] ?? "🏢");
const category = computed(() => ROOM_DISPLAY[props.kind]?.category ?? "");

// 8-digit hex with alpha — used by CSS as the spotlight glow tint without
// needing browser support for `color-mix()` or `rgb(from ...)`.
const accentGlow = computed(() => `${accent.value}66`); // ~40% alpha
const accentFaint = computed(() => `${accent.value}1a`); // ~10% alpha
</script>

<template>
  <div
    class="room-preview"
    :style="{
      '--accent': accent,
      '--body': body,
      '--accent-glow': accentGlow,
      '--accent-faint': accentFaint,
    }"
    aria-hidden="true"
  >
    <!-- Soft architectural pattern: thin grid of "windows" along the bottom
         third — enough to feel like a building section, not enough to
         compete with the emoji. -->
    <div class="room-preview__grid"></div>

    <!-- Spotlight: radial glow behind the emoji in the room accent colour. -->
    <div class="room-preview__glow"></div>

    <!-- Hero emoji. -->
    <span class="room-preview__emoji">{{ icon }}</span>

    <!-- Category tag pill in the top-right corner. -->
    <span v-if="category" class="room-preview__tag">{{ category }}</span>
  </div>
</template>

<style scoped>
.room-preview {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  /* Two-stop linear gradient: dark sky at top fading to the room body
     colour at bottom. Gives every card a consistent "architectural
     section" silhouette regardless of accent. */
  background: linear-gradient(180deg, #0c1124 0%, var(--body) 100%);
}

/* Spotlight glow — tinted radial behind the emoji. The peak alpha sits
   at the emoji's centre, fading to fully transparent before the edges. */
.room-preview__glow {
  position: absolute;
  inset: 0;
  background: radial-gradient(
    circle at 50% 48%,
    var(--accent-glow) 0%,
    var(--accent-faint) 40%,
    transparent 70%
  );
  pointer-events: none;
}

/* Subtle window-grid pattern on the lower half — evokes a building facade
   without distracting from the focal emoji. Alpha kept tiny so it's a
   texture, not a feature. */
.room-preview__grid {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 50%;
  background-image:
    linear-gradient(to right, rgba(255, 255, 255, 0.05) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(255, 255, 255, 0.05) 1px, transparent 1px);
  background-size: 18px 18px;
  background-position: -1px -1px;
  mask-image: linear-gradient(180deg, transparent 0%, #000 60%, #000 100%);
  -webkit-mask-image: linear-gradient(180deg, transparent 0%, #000 60%, #000 100%);
  pointer-events: none;
}

/* Hero emoji — big, centred, glowing in the room's accent colour so it
   reads as "lit from within the building". */
.room-preview__emoji {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -54%);
  font-size: 64px;
  line-height: 1;
  filter:
    drop-shadow(0 4px 12px rgba(0, 0, 0, 0.55))
    drop-shadow(0 0 18px var(--accent-glow));
  /* Counteract the line-height compression on emoji glyphs across systems. */
  display: block;
}

/* Top-right category pill — designed-metadata anchor. */
.room-preview__tag {
  position: absolute;
  top: 8px;
  right: 8px;
  padding: 3px 8px;
  font-size: 9px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  font-family: var(--font-body);
  font-weight: 500;
  color: var(--accent);
  background: rgba(8, 10, 22, 0.62);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 999px;
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
  pointer-events: none;
}
</style>
