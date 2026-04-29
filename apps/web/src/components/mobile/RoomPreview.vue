<script setup lang="ts">
/**
 * RoomPreview — small stylised SVG diorama per room kind.
 *
 * Each preview has the same skeleton (sky strip + body + floor) and a
 * 3-7-element bespoke motif that telegraphs the room's character at
 * thumbnail size: bookshelves for the library, reception desk for the
 * lobby, server racks for the data-center, etc. The colour palette is
 * shared with the actual Pixi renderer (see `ROOM_ACCENT` / `ROOM_BODY`)
 * so a card on the build carousel reads as "the same thing" as the room
 * the player is about to place.
 */
import type { RoomKind } from "@vibescraper/shared";
import { computed } from "vue";
import { ROOM_ACCENT, ROOM_BODY } from "../../data/room-display.js";

const props = defineProps<{ kind: RoomKind }>();

const accent = computed(() => ROOM_ACCENT[props.kind]);
const body = computed(() => ROOM_BODY[props.kind] ?? "#161a2c");
</script>

<template>
  <svg
    class="room-preview"
    viewBox="0 0 200 130"
    preserveAspectRatio="xMidYMid slice"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <defs>
      <linearGradient :id="`sky-${props.kind}`" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#0c1124" />
        <stop offset="1" stop-color="#1d2240" />
      </linearGradient>
      <linearGradient :id="`floor-${props.kind}`" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" :stop-color="body" />
        <stop offset="1" stop-color="#070912" />
      </linearGradient>
      <radialGradient :id="`glow-${props.kind}`" cx="0.5" cy="0.55" r="0.6">
        <stop offset="0" :stop-color="accent" stop-opacity="0.34" />
        <stop offset="1" :stop-color="accent" stop-opacity="0" />
      </radialGradient>
    </defs>

    <!-- Sky behind / above the room -->
    <rect width="200" height="130" :fill="`url(#sky-${kind})`" />
    <!-- Soft accent glow centered in the room -->
    <rect width="200" height="130" :fill="`url(#glow-${kind})`" />

    <!-- Floor / body wash -->
    <rect x="0" y="60" width="200" height="70" :fill="`url(#floor-${kind})`" />
    <!-- Floor line -->
    <rect x="0" y="118" width="200" height="2" fill="#070912" opacity="0.6" />
    <!-- Ceiling subtle bar -->
    <rect x="0" y="60" width="200" height="1.5" :fill="accent" opacity="0.26" />

    <!-- ─── Per-kind motif ─── -->
    <g v-if="kind === 'lobby'">
      <!-- Two pillars + a glowing chandelier -->
      <rect x="20" y="62" width="6" height="56" :fill="accent" opacity="0.3" />
      <rect x="174" y="62" width="6" height="56" :fill="accent" opacity="0.3" />
      <circle cx="100" cy="78" r="6" :fill="accent" opacity="0.85" />
      <line x1="100" y1="60" x2="100" y2="72" :stroke="accent" stroke-width="1" opacity="0.5" />
      <!-- Reception desk -->
      <rect x="80" y="100" width="40" height="14" rx="2" :fill="accent" opacity="0.5" />
      <rect x="84" y="103" width="32" height="3" fill="#fff" opacity="0.7" />
    </g>

    <g v-else-if="kind === 'office'">
      <!-- Desks + monitors row -->
      <g v-for="i in 3" :key="i">
        <rect :x="20 + (i - 1) * 60" y="92" width="46" height="22" rx="1.5" :fill="body" opacity="0.65" />
        <rect :x="32 + (i - 1) * 60" y="78" width="22" height="14" rx="1" :fill="accent" opacity="0.85" />
        <rect :x="42 + (i - 1) * 60" y="92" width="2" height="6" :fill="body" />
      </g>
    </g>

    <g v-else-if="kind === 'condo'">
      <!-- Bed + nightstand + lamp -->
      <rect x="30" y="98" width="80" height="16" rx="2" :fill="accent" opacity="0.6" />
      <rect x="30" y="84" width="20" height="14" rx="2" :fill="accent" opacity="0.85" />
      <rect x="120" y="100" width="22" height="14" rx="1.5" :fill="accent" opacity="0.4" />
      <circle cx="131" cy="92" r="5" :fill="accent" opacity="0.9" />
      <line x1="131" y1="97" x2="131" y2="100" :stroke="accent" stroke-width="1" />
    </g>

    <g v-else-if="kind === 'hotel'">
      <!-- Three doors, carpet -->
      <rect x="20" y="115" width="160" height="3" :fill="accent" opacity="0.6" />
      <g v-for="i in 3" :key="i">
        <rect :x="22 + (i - 1) * 56" y="78" width="40" height="36" rx="2" :fill="accent" opacity="0.45" />
        <circle :cx="56 + (i - 1) * 56" cy="96" r="1.5" fill="#fff" opacity="0.85" />
      </g>
    </g>

    <g v-else-if="kind === 'restaurant'">
      <!-- Hanging pendants + 3 round tables -->
      <g v-for="i in 3" :key="i">
        <line :x1="40 + (i - 1) * 60" y1="60" :x2="40 + (i - 1) * 60" y2="74" :stroke="accent" stroke-width="0.8" opacity="0.6" />
        <circle :cx="40 + (i - 1) * 60" cy="76" r="3.5" :fill="accent" opacity="0.95" />
        <ellipse :cx="40 + (i - 1) * 60" cy="104" rx="14" ry="4" :fill="accent" opacity="0.55" />
      </g>
    </g>

    <g v-else-if="kind === 'cafe'">
      <!-- Awning stripes + counter + steam -->
      <g>
        <rect x="0" y="60" width="20" height="6" :fill="accent" opacity="0.85" />
        <rect x="20" y="60" width="20" height="6" fill="#fff" opacity="0.6" />
        <rect x="40" y="60" width="20" height="6" :fill="accent" opacity="0.85" />
        <rect x="60" y="60" width="20" height="6" fill="#fff" opacity="0.6" />
        <rect x="80" y="60" width="20" height="6" :fill="accent" opacity="0.85" />
        <rect x="100" y="60" width="20" height="6" fill="#fff" opacity="0.6" />
        <rect x="120" y="60" width="20" height="6" :fill="accent" opacity="0.85" />
        <rect x="140" y="60" width="20" height="6" fill="#fff" opacity="0.6" />
        <rect x="160" y="60" width="20" height="6" :fill="accent" opacity="0.85" />
        <rect x="180" y="60" width="20" height="6" fill="#fff" opacity="0.6" />
      </g>
      <rect x="40" y="92" width="120" height="22" rx="2" :fill="accent" opacity="0.45" />
      <circle cx="80" cy="86" r="4" :fill="accent" opacity="0.85" />
      <circle cx="100" cy="86" r="4" :fill="accent" opacity="0.85" />
      <circle cx="120" cy="86" r="4" :fill="accent" opacity="0.85" />
    </g>

    <g v-else-if="kind === 'shop'">
      <!-- Shelving + price tags -->
      <g v-for="i in 3" :key="i">
        <rect :x="20 + (i - 1) * 56" y="82" width="44" height="6" :fill="accent" opacity="0.7" />
        <rect :x="20 + (i - 1) * 56" y="100" width="44" height="6" :fill="accent" opacity="0.55" />
        <rect :x="22 + (i - 1) * 56" y="76" width="6" height="6" :fill="accent" opacity="0.95" />
        <rect :x="34 + (i - 1) * 56" y="92" width="6" height="6" :fill="accent" opacity="0.95" />
      </g>
    </g>

    <g v-else-if="kind === 'cinema'">
      <!-- Curtain folds + screen rectangle -->
      <g v-for="i in 6" :key="i">
        <path
          :d="`M ${(i - 1) * 33} 60 Q ${(i - 1) * 33 + 8} 90, ${(i - 1) * 33 + 16} 60`"
          :fill="accent"
          opacity="0.3"
        />
      </g>
      <rect x="40" y="78" width="120" height="32" rx="2" :fill="accent" opacity="0.7" />
      <rect x="44" y="82" width="112" height="24" :fill="body" opacity="0.6" />
      <circle cx="100" cy="94" r="3" fill="#fff" opacity="0.85" />
    </g>

    <g v-else-if="kind === 'party-hall'">
      <!-- Disco-ball + dance dots -->
      <circle cx="100" cy="74" r="6" :fill="accent" opacity="0.95" />
      <line x1="80" y1="70" x2="120" y2="78" :stroke="accent" stroke-width="0.6" opacity="0.55" />
      <line x1="80" y1="78" x2="120" y2="70" :stroke="accent" stroke-width="0.6" opacity="0.55" />
      <g v-for="i in 5" :key="i">
        <circle :cx="40 + i * 24" :cy="105 - (i % 2) * 6" r="3" :fill="accent" opacity="0.85" />
      </g>
    </g>

    <g v-else-if="kind === 'data-center'">
      <!-- Server racks with blinking LED columns -->
      <g v-for="i in 5" :key="i">
        <rect :x="14 + (i - 1) * 36" y="72" width="22" height="44" rx="1" :fill="body" opacity="0.85" />
        <rect :x="16 + (i - 1) * 36" y="76" width="18" height="2" :fill="accent" opacity="0.95" />
        <rect :x="16 + (i - 1) * 36" y="82" width="18" height="2" :fill="accent" opacity="0.65" />
        <rect :x="16 + (i - 1) * 36" y="88" width="18" height="2" :fill="accent" opacity="0.95" />
        <rect :x="16 + (i - 1) * 36" y="94" width="18" height="2" :fill="accent" opacity="0.45" />
        <rect :x="16 + (i - 1) * 36" y="100" width="18" height="2" :fill="accent" opacity="0.95" />
      </g>
    </g>

    <g v-else-if="kind === 'rooftop-garden'">
      <!-- Trees + bench + grass tufts -->
      <circle cx="44" cy="84" r="14" :fill="accent" opacity="0.8" />
      <rect x="42" y="92" width="4" height="20" :fill="body" />
      <circle cx="156" cy="86" r="12" :fill="accent" opacity="0.7" />
      <rect x="154" y="92" width="4" height="20" :fill="body" />
      <rect x="80" y="105" width="40" height="6" rx="1.5" :fill="accent" opacity="0.65" />
      <g v-for="i in 8" :key="i">
        <line :x1="(i - 1) * 26 + 14" y1="115" :x2="(i - 1) * 26 + 18" y2="111" :stroke="accent" stroke-width="0.8" opacity="0.6" />
      </g>
    </g>

    <g v-else-if="kind === 'rooftop-bar'">
      <!-- Backbar bottle wall + neon sign -->
      <g v-for="i in 12" :key="i">
        <rect :x="14 + (i - 1) * 14" y="74" width="6" height="20" rx="1" :fill="accent" :opacity="0.55 + ((i % 3) * 0.15)" />
      </g>
      <rect x="40" y="100" width="120" height="14" rx="2" :fill="accent" opacity="0.45" />
      <line x1="50" y1="68" x2="150" y2="68" :stroke="accent" stroke-width="1.5" opacity="0.95" />
    </g>

    <g v-else-if="kind === 'library'">
      <!-- Bookshelves with vertical book spines -->
      <g v-for="row in 3" :key="row">
        <rect :x="14" :y="74 + (row - 1) * 14" width="172" height="10" :fill="body" opacity="0.6" />
        <g v-for="i in 24" :key="i">
          <rect
            :x="14 + (i - 1) * 7.4"
            :y="74 + (row - 1) * 14"
            :width="6"
            height="10"
            :fill="accent"
            :opacity="0.45 + (((i + row) * 0.13) % 0.5)"
          />
        </g>
      </g>
    </g>

    <g v-else-if="kind === 'clinic'">
      <!-- Big plus + bed -->
      <rect x="80" y="74" width="40" height="10" :fill="accent" opacity="0.85" />
      <rect x="95" y="64" width="10" height="30" :fill="accent" opacity="0.85" />
      <rect x="40" y="100" width="120" height="14" rx="2" :fill="accent" opacity="0.4" />
      <rect x="40" y="96" width="20" height="6" :fill="accent" opacity="0.7" />
    </g>

    <g v-else-if="kind === 'gym'">
      <!-- Dumbbells -->
      <rect x="50" y="92" width="40" height="6" :fill="accent" opacity="0.85" />
      <rect x="44" y="86" width="10" height="18" rx="1.5" :fill="accent" opacity="0.95" />
      <rect x="86" y="86" width="10" height="18" rx="1.5" :fill="accent" opacity="0.95" />
      <rect x="110" y="92" width="40" height="6" :fill="accent" opacity="0.65" />
      <rect x="104" y="86" width="10" height="18" rx="1.5" :fill="accent" opacity="0.75" />
      <rect x="146" y="86" width="10" height="18" rx="1.5" :fill="accent" opacity="0.75" />
    </g>

    <g v-else-if="kind === 'coworking'">
      <!-- Long bench + 4 laptops -->
      <rect x="20" y="100" width="160" height="6" rx="1.5" :fill="accent" opacity="0.5" />
      <g v-for="i in 4" :key="i">
        <rect :x="32 + (i - 1) * 36" y="86" width="20" height="14" rx="1" :fill="accent" opacity="0.85" />
        <line :x1="32 + (i - 1) * 36" y1="100" :x2="52 + (i - 1) * 36" y2="100" :stroke="body" stroke-width="0.6" />
      </g>
    </g>

    <g v-else-if="kind === 'podcast-studio'">
      <!-- Foam wedges (zig-zag wall) + microphones -->
      <path
        d="M 0 70 L 8 60 L 16 70 L 24 60 L 32 70 L 40 60 L 48 70 L 56 60 L 64 70 L 72 60 L 80 70 L 88 60 L 96 70 L 104 60 L 112 70 L 120 60 L 128 70 L 136 60 L 144 70 L 152 60 L 160 70 L 168 60 L 176 70 L 184 60 L 192 70 L 200 60 L 200 76 L 0 76 Z"
        :fill="accent"
        opacity="0.4"
      />
      <circle cx="80" cy="92" r="4" :fill="accent" opacity="0.95" />
      <line x1="80" y1="96" x2="80" y2="110" :stroke="accent" stroke-width="1.5" />
      <circle cx="120" cy="92" r="4" :fill="accent" opacity="0.95" />
      <line x1="120" y1="96" x2="120" y2="110" :stroke="accent" stroke-width="1.5" />
    </g>

    <g v-else-if="kind === 'art-gallery'">
      <!-- Three framed canvases + spotlight -->
      <g v-for="i in 3" :key="i">
        <rect :x="20 + (i - 1) * 56" y="74" width="44" height="32" :fill="accent" opacity="0.85" />
        <rect :x="22 + (i - 1) * 56" y="76" width="40" height="28" fill="#fff" opacity="0.6" />
      </g>
    </g>

    <g v-else-if="kind === 'yoga-studio'">
      <!-- 3 yoga mats + candle -->
      <g v-for="i in 3" :key="i">
        <ellipse :cx="40 + (i - 1) * 60" cy="106" rx="22" ry="5" :fill="accent" opacity="0.6" />
      </g>
      <rect x="96" y="80" width="8" height="14" :fill="body" />
      <circle cx="100" cy="78" r="3" :fill="accent" opacity="0.95" />
    </g>

    <g v-else-if="kind === 'cathedral'">
      <!-- Stained-glass arches -->
      <g v-for="i in 3" :key="i">
        <path
          :d="`M ${28 + (i - 1) * 56} 110 L ${28 + (i - 1) * 56} 80 Q ${50 + (i - 1) * 56} 64, ${72 + (i - 1) * 56} 80 L ${72 + (i - 1) * 56} 110 Z`"
          :fill="accent"
          :opacity="0.55 + (i * 0.1)"
        />
      </g>
    </g>

    <g v-else-if="kind === 'metro'">
      <!-- Tracks + train silhouette -->
      <rect x="0" y="106" width="200" height="2" :fill="accent" opacity="0.7" />
      <rect x="0" y="112" width="200" height="2" :fill="accent" opacity="0.7" />
      <rect x="40" y="78" width="120" height="24" rx="3" :fill="accent" opacity="0.85" />
      <rect x="50" y="84" width="14" height="10" fill="#fff" opacity="0.7" />
      <rect x="74" y="84" width="14" height="10" fill="#fff" opacity="0.7" />
      <rect x="98" y="84" width="14" height="10" fill="#fff" opacity="0.7" />
      <rect x="122" y="84" width="14" height="10" fill="#fff" opacity="0.7" />
      <rect x="146" y="84" width="14" height="10" fill="#fff" opacity="0.7" />
    </g>

    <g v-else-if="kind === 'elevator-shaft'">
      <!-- Two cab doors + line -->
      <rect x="80" y="64" width="40" height="50" :fill="body" opacity="0.85" />
      <rect x="82" y="66" width="17" height="46" :fill="accent" opacity="0.85" />
      <rect x="101" y="66" width="17" height="46" :fill="accent" opacity="0.85" />
      <line x1="60" y1="118" x2="140" y2="118" :stroke="accent" stroke-width="1" opacity="0.5" />
    </g>

    <g v-else-if="kind === 'stairs'">
      <!-- Ascending stair-step polygons -->
      <g v-for="i in 6" :key="i">
        <rect :x="(i - 1) * 30 + 10" :y="116 - i * 8" width="30" height="8" :fill="accent" opacity="0.7" />
      </g>
    </g>

    <g v-else-if="kind === 'security' || kind === 'housekeeping'">
      <!-- Console + screens / supply rack -->
      <rect x="20" y="98" width="160" height="14" rx="2" :fill="accent" opacity="0.45" />
      <g v-for="i in 4" :key="i">
        <rect :x="22 + (i - 1) * 40" y="74" width="36" height="22" rx="1" :fill="accent" opacity="0.7" />
        <rect :x="24 + (i - 1) * 40" y="76" width="32" height="18" :fill="body" opacity="0.85" />
      </g>
    </g>

    <g v-else-if="kind === 'warehouse'">
      <!-- Stacked crates -->
      <g v-for="i in 3" :key="i">
        <rect :x="20 + (i - 1) * 56" y="82" width="44" height="32" rx="1" :fill="accent" opacity="0.7" />
        <line :x1="20 + (i - 1) * 56" y1="98" :x2="64 + (i - 1) * 56" y2="98" :stroke="body" stroke-width="0.6" />
        <line :x1="42 + (i - 1) * 56" y1="82" :x2="42 + (i - 1) * 56" y2="114" :stroke="body" stroke-width="0.6" />
      </g>
    </g>

    <g v-else-if="kind === 'ev-charger'">
      <!-- Charging post + lightning bolt -->
      <rect x="60" y="80" width="14" height="34" :fill="accent" opacity="0.85" />
      <circle cx="67" cy="86" r="3" fill="#fff" />
      <path d="M 130 78 L 122 96 L 132 96 L 124 110 L 142 92 L 132 92 Z" :fill="accent" opacity="0.95" />
    </g>

    <!-- Default fallback -->
    <g v-else>
      <rect x="60" y="80" width="80" height="32" rx="2" :fill="accent" opacity="0.6" />
    </g>
  </svg>
</template>

<style scoped>
.room-preview {
  width: 100%;
  height: 100%;
  display: block;
  border-radius: inherit;
}
</style>
