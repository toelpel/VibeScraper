import {
  CELL_PX,
  FLOOR_PX,
  ROOM_SPECS,
  type PlacedRoom,
  type TowerStars,
  type Vibe,
} from "@vibescraper/shared";
import { Container, Graphics } from "pixi.js";

/**
 * Star-tier facade FX — the visible upgrade you get for every star you reach,
 * tinted by the tower's current vibe so two players never see the same crown.
 *
 * Tier layers (additive, all enabled at the corresponding star count):
 *   2★ : Marquee LED strip above the ground-floor footprint with a chase
 *        animation. Bulb count, color and warmth follow the vibe palette.
 *   3★ : Marquee gets a doorway arch with a denser bulb cluster and
 *        secondary "rope-light" ribbon under the lit slab edge — feels like
 *        a theatre entrance.
 *   4★ : Two flagpoles flanking the ground floor with vibe-tinted banners
 *        that wave via per-segment sine displacement. At night the tower
 *        bleeds a soft vibe-glow halo into the parallax sky.
 *   5★ : Vibe-specific crown geometry on the topmost floor — each vibe has
 *        a *signature silhouette* so a 5★ Bohemian skyline reads completely
 *        differently from a 5★ Corporate one. The crown also emits a slow
 *        beacon pulse synced to the day phase (warm at night, dim at noon).
 *
 * The whole module is driven by a single per-frame `update()`. It writes to
 * one Graphics layer plus a thin "always-on-top" layer for the crown so it
 * doesn't get clipped by other room overlays. Pure deterministic animation —
 * `elapsed` (ms) is the only time source, so pausing the sim leaves the
 * effect frozen along with everything else.
 */

export interface FacadeFXOpts {
  rooms: readonly PlacedRoom[];
  vibe: Vibe;
  stars: TowerStars;
  /** 0..1; 0 ≈ noon, 0.5 ≈ midnight (matches game-scene's `dayPhase`). */
  dayPhase: number;
  /** ms since scene start; same clock the rest of the renderer uses. */
  elapsed: number;
  enabled: boolean;
}

export interface FacadeFXLayer {
  /** Container the caller adds to the world graph at the right z-order. */
  container: Container;
  /** Redraw every frame; cheap when disabled or below 2★. */
  update(opts: FacadeFXOpts): void;
  destroy(): void;
}

/**
 * Per-vibe palette used by every layer. Numbers chosen so:
 *   - `primary` is the dominant color (banner field, crown body, marquee bulb default)
 *   - `accent` reads against `primary` (banner trim, crown highlights, alternating bulbs)
 *   - `glow` is what spills into the sky at night — usually the same hue as
 *     `primary` but pushed warmer/cooler so the night halo doesn't go muddy
 *   - `lampWarmth` is the lit-bulb interior, picked for legibility against
 *     the dark sky (Corporate stays cool-white, Gritty goes orange, etc.)
 */
const VIBE_FACADE: Record<Vibe, {
  primary: number;
  accent: number;
  glow: number;
  lampWarmth: number;
}> = {
  neutral:   { primary: 0xf5c451, accent: 0xfff0d4, glow: 0xf5c451, lampWarmth: 0xfff0d4 },
  corporate: { primary: 0x7dc5ff, accent: 0xc6e0ff, glow: 0x6aa0e0, lampWarmth: 0xd6e8ff },
  luxe:      { primary: 0xf5c451, accent: 0xfff0d4, glow: 0xffd97a, lampWarmth: 0xfff0d4 },
  bohemian:  { primary: 0xff8ae0, accent: 0xb877c8, glow: 0xff8ae0, lampWarmth: 0xffb6e0 },
  eco:       { primary: 0x9de6a8, accent: 0xc0ffd4, glow: 0x6aff9e, lampWarmth: 0xc8ffd4 },
  gritty:    { primary: 0xff7a4a, accent: 0xa0a8c0, glow: 0xff7a4a, lampWarmth: 0xffa468 },
};

function paletteFor(v: Vibe) {
  return VIBE_FACADE[v] ?? VIBE_FACADE.neutral;
}

interface TowerShape {
  /** Cell-x of the leftmost edge of the *ground floor* footprint. */
  groundLeft: number;
  /** Cell-x of the rightmost edge of the ground floor footprint (exclusive). */
  groundRight: number;
  /** Floor-index of the topmost room cell (NOT exclusive). */
  topFloor: number;
  /** Cell-x of the leftmost edge of the topmost-floor footprint. */
  topLeft: number;
  /** Cell-x of the rightmost edge of the topmost-floor footprint (exclusive). */
  topRight: number;
  /**
   * Per-floor horizontal extents — used to trace pinstripes along the actual
   * silhouette (which steps as floors above the ground get narrower / wider).
   * Floors are sorted ascending.
   */
  perFloor: Array<{ floor: number; minX: number; maxX: number }>;
}

function shapeFromRooms(rooms: readonly PlacedRoom[]): TowerShape | null {
  let groundLeft = Infinity;
  let groundRight = -Infinity;
  let topFloor = -Infinity;
  let topLeft = Infinity;
  let topRight = -Infinity;
  let foundGround = false;
  const byFloor = new Map<number, { minX: number; maxX: number }>();
  for (const r of rooms) {
    const spec = ROOM_SPECS[r.kind];
    for (let f = r.floor; f < r.floor + spec.height; f++) {
      const ext = byFloor.get(f);
      const left = r.x;
      const right = r.x + spec.width;
      if (!ext) byFloor.set(f, { minX: left, maxX: right });
      else {
        ext.minX = Math.min(ext.minX, left);
        ext.maxX = Math.max(ext.maxX, right);
      }
    }
    const left = r.x;
    const right = r.x + spec.width;
    const top = r.floor + spec.height - 1;
    if (r.floor === 0) {
      foundGround = true;
      if (left < groundLeft) groundLeft = left;
      if (right > groundRight) groundRight = right;
    }
    if (top > topFloor) {
      topFloor = top;
      topLeft = left;
      topRight = right;
    } else if (top === topFloor) {
      if (left < topLeft) topLeft = left;
      if (right > topRight) topRight = right;
    }
  }
  if (!foundGround || topFloor === -Infinity) return null;
  const perFloor = [...byFloor.entries()]
    .map(([floor, ext]) => ({ floor, minX: ext.minX, maxX: ext.maxX }))
    .sort((a, b) => a.floor - b.floor);
  return { groundLeft, groundRight, topFloor, topLeft, topRight, perFloor };
}

/**
 * Soft additive glow pool spilling from the lobby onto the sidewalk. Reads
 * as a literal "marquee carpet of light" — the kind a luxury hotel paints
 * onto its forecourt at night. Vibe-tinted; gets stronger from 3★ → 5★.
 */
function drawGroundGlow(
  g: Graphics,
  shape: TowerShape,
  vibe: Vibe,
  stars: TowerStars,
  dayPhase: number,
  elapsed: number,
): void {
  const pal = paletteFor(vibe);
  const cx = ((shape.groundLeft + shape.groundRight) / 2) * CELL_PX;
  const groundY = 4;
  const tierK = Math.max(0, stars - 2);              // 0 at 2★, 3 at 5★
  const breathe = 0.5 + 0.5 * Math.sin(elapsed * 0.0018);
  const nightT = nightFactor(dayPhase);
  // Wide elliptical pool — width scales with both ground footprint and tier.
  const widthK = (shape.groundRight - shape.groundLeft) * CELL_PX;
  const radiusX = widthK * 0.95 + 18 * tierK + 8 * breathe;
  const radiusY = 18 + 4 * tierK + 2 * breathe;
  // Three concentric ellipses with falling alpha to fake a soft ellipse.
  const layers = [
    { rxMul: 1.0, ryMul: 1.0, alpha: 0.05 },
    { rxMul: 0.7, ryMul: 0.85, alpha: 0.10 },
    { rxMul: 0.4, ryMul: 0.62, alpha: 0.18 },
  ];
  for (const l of layers) {
    const rx = radiusX * l.rxMul;
    const ry = radiusY * l.ryMul;
    g.ellipse(cx, groundY, rx, ry).fill({
      color: pal.glow,
      alpha: l.alpha * (0.5 + 0.5 * nightT) * (0.6 + 0.2 * tierK),
    });
  }
  // A bright lobby-warmth core right at the entrance: vertical "lamp throw".
  const coreH = 14 + 3 * tierK;
  for (let i = 0; i < 3; i++) {
    const u = i / 2;
    const w = (radiusX * 0.32) * (1 - u * 0.5);
    g.rect(cx - w / 2, groundY - coreH * (1 - u), w, coreH * 0.45).fill({
      color: pal.lampWarmth,
      alpha: 0.18 * (1 - u) * (0.6 + 0.4 * nightT),
    });
  }
}

/**
 * Vertical pinstripes running along the tower's outermost edges, hugging
 * the actual silhouette as it steps in/out floor by floor. Reads like
 * architectural LED accents on a modern skyscraper. 4★ unlocks; 5★ adds
 * a slow upward "running light" wave so the stripe pulses upward.
 */
function drawEdgePinstripes(
  g: Graphics,
  shape: TowerShape,
  vibe: Vibe,
  stars: TowerStars,
  elapsed: number,
  dayPhase: number,
): void {
  if (shape.perFloor.length === 0) return;
  const pal = paletteFor(vibe);
  const nightT = nightFactor(dayPhase);
  // Stripe width + glow scale with tier (4★ subtle, 5★ pronounced).
  const tierK = stars >= 5 ? 1.0 : 0.6;
  const stripeAlpha = 0.55 * tierK * (0.5 + 0.5 * nightT);
  const glowAlpha = 0.18 * tierK * nightT;
  // Trace left + right edges as polylines following the per-floor extents.
  // Convert to a list of vertical segments + small horizontal "step" segments
  // where the silhouette steps in or out.
  const leftPts: Array<{ x: number; y: number }> = [];
  const rightPts: Array<{ x: number; y: number }> = [];
  for (const f of shape.perFloor) {
    const yBot = -f.floor * FLOOR_PX;
    const yTop = -(f.floor + 1) * FLOOR_PX;
    leftPts.push({ x: f.minX * CELL_PX, y: yBot });
    leftPts.push({ x: f.minX * CELL_PX, y: yTop });
    rightPts.push({ x: f.maxX * CELL_PX, y: yBot });
    rightPts.push({ x: f.maxX * CELL_PX, y: yTop });
  }
  // Running-light wave (5★): a bright pulse rides up the stripe at a fixed
  // pixel speed, looping every 6 sec.
  const totalH = -(shape.topFloor + 1) * FLOOR_PX;
  const waveProgress = stars >= 5 ? ((elapsed / 6000) % 1) : -1;
  const waveY = waveProgress * totalH;
  const waveSpan = 80;

  for (const pts of [leftPts, rightPts]) {
    if (pts.length < 2) continue;
    // Soft outer glow first.
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      // Glow as a fat semi-translucent line: stack 3 strokes of decreasing alpha.
      const segMidY = (a.y + b.y) / 2;
      let waveK = 0;
      if (stars >= 5) {
        const dist = Math.abs(segMidY - waveY);
        waveK = Math.max(0, 1 - dist / waveSpan);
      }
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.stroke({ color: pal.glow, width: 5, alpha: glowAlpha + 0.45 * waveK });
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.stroke({ color: pal.primary, width: 1.5, alpha: stripeAlpha + 0.4 * waveK });
      // Tiny lit core.
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.stroke({ color: pal.lampWarmth, width: 0.7, alpha: 0.85 * (0.4 + 0.6 * waveK) });
    }
  }
}

/**
 * Marquee strip + entrance arch + rope-light. Drawn above the ground-floor
 * slab. Bulb count scales with star tier so the upgrade feels visible.
 */
function drawMarquee(
  g: Graphics,
  shape: TowerShape,
  vibe: Vibe,
  stars: TowerStars,
  elapsed: number,
): void {
  const pal = paletteFor(vibe);
  // Pixel coords. Y=0 is ground; tower goes up in -Y.
  const xLeft = shape.groundLeft * CELL_PX;
  const xRight = shape.groundRight * CELL_PX;
  // The marquee sits just *below* floor 1, hugging the bottom edge of the
  // ground-floor ceiling slab. (Pixi y is inverted — "below floor 1" = y closer to 0.)
  const slabY = -1 * FLOOR_PX;
  const stripY = slabY + 2;          // just under the slab line
  const stripH = 4;
  const width = xRight - xLeft;

  // 1) Background marquee strip — a dark velvet band so the bulbs pop.
  g.rect(xLeft, stripY, width, stripH).fill({ color: 0x140a1f, alpha: 0.85 });
  // Thin gold trim above + below to hint at art-deco metalwork.
  g.rect(xLeft, stripY - 1, width, 1).fill({ color: pal.accent, alpha: 0.55 });
  g.rect(xLeft, stripY + stripH, width, 1).fill({ color: pal.accent, alpha: 0.35 });

  // 2) Sequential chase bulbs. Density scales with stars.
  const bulbCount = stars >= 4 ? 22 : stars >= 3 ? 16 : 10;
  const period = bulbCount;
  const t = (elapsed / 110) % period;
  for (let i = 0; i < bulbCount; i++) {
    const px = xLeft + ((i + 0.5) / bulbCount) * width;
    const py = stripY + stripH / 2;
    // Distance to the running "lit" slot — wraps around for a smooth chase.
    let dist = Math.abs(((i - t) % period + period) % period);
    if (dist > period / 2) dist = period - dist;
    // Fall-off over ~3 bulbs.
    const lit = Math.max(0, 1 - dist / 3);
    const baseAlpha = 0.25;
    const peakAlpha = 1;
    const alpha = baseAlpha + (peakAlpha - baseAlpha) * lit;
    const color = i % 2 === 0 ? pal.lampWarmth : pal.primary;
    // Glow halo for the brightest bulbs.
    if (lit > 0.4) {
      g.circle(px, py, 4 + lit * 3).fill({ color: pal.glow, alpha: 0.18 * lit });
    }
    g.circle(px, py, 1.6 + lit * 0.6).fill({ color, alpha });
  }

  // 3) Tier-3+ entrance arch: a denser bulb cluster above the lobby with an
  // arched outline. We center it on the ground-floor footprint.
  if (stars >= 3) {
    const archCenterX = (xLeft + xRight) / 2;
    const archW = Math.min(64, width * 0.6);
    const archH = 18;
    const archY = stripY - archH - 2;
    // Draw a subtle outline arc using rotated rects — Pixi v8 has graphics arcs
    // but we want a "pointed" deco-arch, so build it from two slanted rects.
    const halfW = archW / 2;
    g.moveTo(archCenterX - halfW, archY + archH);
    g.lineTo(archCenterX, archY);
    g.lineTo(archCenterX + halfW, archY + archH);
    g.stroke({ color: pal.accent, width: 1.5, alpha: 0.7 });

    // Bulb cluster along the arch outline.
    const archBulbs = 14;
    for (let i = 0; i < archBulbs; i++) {
      const u = i / (archBulbs - 1);
      // V-shape: ramp up then down.
      const triU = u < 0.5 ? u * 2 : (1 - u) * 2;
      const px = archCenterX - halfW + u * archW;
      const py = archY + archH - triU * archH;
      const lit = 0.5 + 0.5 * Math.sin(elapsed * 0.004 + i * 0.6);
      g.circle(px, py, 2.8 + lit * 0.8).fill({ color: pal.glow, alpha: 0.18 + 0.2 * lit });
      g.circle(px, py, 1.3).fill({ color: pal.lampWarmth, alpha: 0.7 + 0.3 * lit });
    }

    // Rope-light ribbon under the slab — a thin animated underline.
    const ropeY = stripY + stripH + 3;
    const ropeSeg = 28;
    for (let i = 0; i < ropeSeg; i++) {
      const u = i / (ropeSeg - 1);
      const px = xLeft + u * width;
      const phase = elapsed * 0.005 + i * 0.4;
      const a = 0.35 + 0.4 * (0.5 + 0.5 * Math.sin(phase));
      g.circle(px, ropeY, 0.9).fill({ color: pal.lampWarmth, alpha: a });
    }
  }
}

/**
 * Two flagpoles + animated banners flanking the ground floor.
 * Banner cloth is rendered as a series of horizontal segments whose right
 * edges are sine-displaced so it reads as fabric rippling in wind.
 */
function drawBanners(
  g: Graphics,
  shape: TowerShape,
  vibe: Vibe,
  elapsed: number,
): void {
  const pal = paletteFor(vibe);
  const polePadding = 8;
  const xLeftPole = shape.groundLeft * CELL_PX - polePadding;
  const xRightPole = shape.groundRight * CELL_PX + polePadding;
  const poleTop = -2 * FLOOR_PX - 4;
  const poleBottom = 0;
  const bannerTop = poleTop + 10;
  const bannerBottom = -1.1 * FLOOR_PX;

  for (const [side, poleX] of [["left", xLeftPole], ["right", xRightPole]] as const) {
    // Pole + ornate finial: lamp-like orb with a glow.
    g.rect(poleX - 0.5, poleTop, 1.5, poleBottom - poleTop)
      .fill({ color: 0x2a3050, alpha: 0.95 });
    g.rect(poleX - 1.4, poleTop + 4, 3, 1.2).fill({ color: pal.accent, alpha: 0.7 });
    g.circle(poleX, poleTop, 4.2).fill({ color: pal.glow, alpha: 0.22 });
    g.circle(poleX, poleTop, 2.4).fill({ color: pal.lampWarmth, alpha: 0.95 });

    // Cross-arm holding the banner.
    const dir = side === "left" ? 1 : -1;
    const bannerW = 24;
    g.rect(poleX, poleTop + 8, dir * (bannerW + 2), 1.4)
      .fill({ color: 0x2a3050, alpha: 0.95 });

    // Banner cloth — woven with two layers (back + slight overlay) for depth.
    const strips = 14;
    const stripH = (bannerBottom - bannerTop) / strips;
    for (let i = 0; i < strips; i++) {
      const yTop = bannerTop + i * stripH;
      const t = i / strips;
      // Stronger sway at the bottom; phase-shifted between sides.
      const sway = Math.sin(elapsed * 0.003 + i * 0.5 + (side === "left" ? 0 : Math.PI)) * 3 * t;
      // Slight in-and-out pull at the inner edge, like the wind catching.
      const pull = Math.sin(elapsed * 0.0021 + i * 0.3) * 1.5;
      const xStart = poleX + dir * 1;
      const xEnd = xStart + dir * (bannerW + sway);
      const left = Math.min(xStart, xEnd);
      const w = Math.abs(xEnd - xStart) + Math.abs(pull) * 0.4;
      const stripeBlock = Math.floor(i / 5);
      const color = stripeBlock % 2 === 0 ? pal.primary : pal.accent;
      g.rect(left, yTop, w, stripH + 0.5).fill({ color, alpha: 0.92 });
      // Subtle highlight on the upper edge of each stripe — fakes silk sheen.
      g.rect(left, yTop, w, 0.6).fill({ color: 0xffffff, alpha: 0.12 });
    }
    // Vibe emblem: a small symbol at the banner's center.
    drawBannerEmblem(g, vibe, poleX + dir * (bannerW / 2 + 1), (bannerTop + bannerBottom) / 2, elapsed);

    // Tassels at the bottom corner.
    const tasselX = poleX + dir * (bannerW + 1);
    for (let i = 0; i < 3; i++) {
      const tx = tasselX - dir * (i * 1.6);
      g.rect(tx - 0.4, bannerBottom, 0.8, 4 + Math.sin(elapsed * 0.004 + i + (side === "left" ? 0 : 1.7)) * 1.2)
        .fill({ color: pal.accent, alpha: 0.85 });
    }
    // Bottom-edge weight shadow.
    g.rect(
      Math.min(poleX + dir, poleX + dir * bannerW),
      bannerBottom - 1,
      bannerW,
      1,
    ).fill({ color: 0x000000, alpha: 0.4 });
  }
}

/**
 * Compact vibe emblem rendered at the banner center. Each vibe gets a
 * stylized glyph drawn from primitives — no fonts needed and it stays
 * crisp at the tower's typical zoom.
 */
function drawBannerEmblem(
  g: Graphics,
  vibe: Vibe,
  cx: number,
  cy: number,
  elapsed: number,
): void {
  const pal = paletteFor(vibe);
  // Soft halo behind every emblem for legibility.
  g.circle(cx, cy, 5).fill({ color: 0x000000, alpha: 0.25 });
  switch (vibe) {
    case "luxe": {
      // Diamond
      g.poly([cx, cy - 4, cx + 3, cy, cx, cy + 4, cx - 3, cy])
        .fill({ color: pal.lampWarmth, alpha: 0.95 });
      g.poly([cx, cy - 4, cx + 3, cy, cx, cy + 4, cx - 3, cy])
        .stroke({ color: pal.accent, width: 0.6, alpha: 0.9 });
      // Sparkle cross
      g.rect(cx - 0.3, cy - 5, 0.6, 1.2).fill({ color: 0xffffff, alpha: 0.95 });
      g.rect(cx - 1.2, cy - 0.3, 2.4, 0.6).fill({ color: 0xffffff, alpha: 0.5 });
      break;
    }
    case "bohemian": {
      // Stylized flame
      g.poly([cx, cy - 4, cx + 2.5, cy, cx + 1.2, cy + 3, cx - 1.2, cy + 3, cx - 2.5, cy])
        .fill({ color: pal.primary, alpha: 0.95 });
      g.poly([cx, cy - 2, cx + 1.4, cy + 0.6, cx, cy + 2, cx - 1.4, cy + 0.6])
        .fill({ color: pal.lampWarmth, alpha: 0.92 });
      break;
    }
    case "corporate": {
      // Stacked-triangle (skyscraper glyph)
      g.poly([cx - 3, cy + 3, cx + 3, cy + 3, cx, cy - 4]).fill({ color: pal.lampWarmth, alpha: 0.95 });
      g.rect(cx - 0.5, cy - 5.5, 1, 1.5).fill({ color: pal.accent, alpha: 0.9 });
      break;
    }
    case "eco": {
      // Leaf
      g.ellipse(cx, cy, 3, 4).fill({ color: pal.primary, alpha: 0.95 });
      g.rect(cx - 0.3, cy, 0.6, 4).fill({ color: 0x3a2a1a, alpha: 0.85 });
      g.moveTo(cx, cy - 4); g.lineTo(cx, cy + 4);
      g.stroke({ color: 0x3a2a1a, width: 0.5, alpha: 0.6 });
      break;
    }
    case "gritty": {
      // Cog
      const teeth = 8;
      const r1 = 2.2;
      const r2 = 3.4;
      const rot = elapsed * 0.0008;
      const verts: number[] = [];
      for (let i = 0; i < teeth * 2; i++) {
        const a = rot + (i / (teeth * 2)) * Math.PI * 2;
        const r = i % 2 === 0 ? r2 : r1;
        verts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      g.poly(verts).fill({ color: pal.primary, alpha: 0.95 });
      g.circle(cx, cy, 1.1).fill({ color: 0x141414, alpha: 0.95 });
      break;
    }
    case "neutral":
    default: {
      // Simple star
      const verts: number[] = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
        const r = i % 2 === 0 ? 4 : 1.6;
        verts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      g.poly(verts).fill({ color: pal.lampWarmth, alpha: 0.95 });
      break;
    }
  }
}

/**
 * Vibe-specific crown drawn on the topmost floor — the signature silhouette
 * the player sees from across the city. Each vibe gets its own geometry so
 * a Bohemian 5★ tower reads completely differently from a Corporate one,
 * even at full zoom-out.
 *
 * All crowns sit centered on the topmost-floor footprint and extend a few
 * floors *above* the tower so the silhouette pokes into the sky.
 */
function drawCrown(
  g: Graphics,
  shape: TowerShape,
  vibe: Vibe,
  elapsed: number,
  dayPhase: number,
): void {
  const pal = paletteFor(vibe);
  const cx = ((shape.topLeft + shape.topRight) / 2) * CELL_PX;
  const baseY = -(shape.topFloor + 1) * FLOOR_PX;     // top of topmost room
  const widthPx = (shape.topRight - shape.topLeft) * CELL_PX;
  // How "lit" the crown reads — bright at night, dim at noon. dayPhase is
  // the scene's day-ness (0 = night, 1 = noon) — see nightFactor.
  const nightT = nightFactor(dayPhase);
  const beacon = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(elapsed * 0.0025));

  switch (vibe) {
    case "corporate": {
      // Tall obelisk with a glass-curtain pattern, cool spotlight beam,
      // and 3 expanding aircraft-warning rings.
      const h = FLOOR_PX * 2.7;
      const halfW = Math.max(9, widthPx * 0.18);
      // Stepped body: 3 stacked sections narrowing upward.
      g.poly([
        cx - halfW, baseY,
        cx + halfW, baseY,
        cx + halfW * 0.78, baseY - h * 0.4,
        cx - halfW * 0.78, baseY - h * 0.4,
      ]).fill({ color: 0x141a30, alpha: 0.97 });
      g.poly([
        cx - halfW * 0.78, baseY - h * 0.4,
        cx + halfW * 0.78, baseY - h * 0.4,
        cx + halfW * 0.5, baseY - h * 0.78,
        cx - halfW * 0.5, baseY - h * 0.78,
      ]).fill({ color: 0x1a2342, alpha: 0.97 });
      g.poly([
        cx - halfW * 0.5, baseY - h * 0.78,
        cx + halfW * 0.5, baseY - h * 0.78,
        cx + halfW * 0.18, baseY - h * 0.92,
        cx - halfW * 0.18, baseY - h * 0.92,
      ]).fill({ color: 0x1f2a4e, alpha: 0.97 });
      // Spire tip.
      g.poly([
        cx - 1.2, baseY - h * 0.92,
        cx + 1.2, baseY - h * 0.92,
        cx, baseY - h,
      ]).fill({ color: pal.primary, alpha: 0.97 });

      // Glass-curtain pattern: a grid of lit window cells across the body.
      const cols = 4, rows = 8;
      const bodyTop = baseY - h * 0.92;
      const bodyBot = baseY - 4;
      const ww = (halfW * 1.4) / cols;
      const wh = (bodyBot - bodyTop) / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          // Body narrows with height — clip horizontally.
          const yT = bodyTop + (r + 0.1) * wh;
          const u = (yT - bodyTop) / (bodyBot - bodyTop);
          const halfHere = halfW * (0.18 + (1 - u) * 0.6);
          const wx = cx - halfHere + (c / cols) * halfHere * 2 + ww * 0.2;
          if (wx + ww > cx + halfHere) continue;
          // Each window flickers on a different phase.
          const seed = (r * 17 + c * 31) | 0;
          const flick = 0.5 + 0.5 * Math.sin(elapsed * 0.0018 + seed);
          const lit = flick > 0.35 ? 1 : 0.25;
          g.rect(wx, yT, ww * 0.6, wh * 0.55).fill({
            color: pal.lampWarmth,
            alpha: 0.55 * lit * (0.4 + 0.6 * nightT),
          });
        }
      }

      // Vertical spotlight beam.
      const beamH = h * 1.8 * nightT;
      const beamPeakW = halfW * 1.6;
      const beamSteps = 10;
      for (let i = 0; i < beamSteps; i++) {
        const u = i / (beamSteps - 1);
        const y = baseY - h - u * beamH;
        const w = beamPeakW * (0.25 + u);
        g.rect(cx - w / 2, y, w, 1.5).fill({
          color: pal.glow,
          alpha: 0.22 * (1 - u) * beacon * nightT,
        });
      }
      // 3 expanding aircraft-warning rings, phase-staggered.
      for (let i = 0; i < 3; i++) {
        const ringPhase = (elapsed * 0.0014 + i * 0.33) % 1;
        const r = 4 + ringPhase * (halfW * 2.4);
        const a = (1 - ringPhase) * 0.45 * nightT;
        g.circle(cx, baseY - h, r).stroke({ color: pal.primary, width: 1, alpha: a });
      }
      // Beacon orb at apex.
      g.circle(cx, baseY - h, 3.5 + 2 * beacon).fill({
        color: pal.lampWarmth,
        alpha: 0.78 + 0.22 * beacon,
      });
      g.circle(cx, baseY - h, 9 + 5 * beacon).fill({
        color: pal.glow,
        alpha: 0.2 * beacon * nightT,
      });
      // Antenna lines flanking the spire.
      g.moveTo(cx - 5, baseY - h * 0.95); g.lineTo(cx - 5, baseY - h - 6);
      g.moveTo(cx + 5, baseY - h * 0.95); g.lineTo(cx + 5, baseY - h - 6);
      g.stroke({ color: 0x4a5878, width: 0.6, alpha: 0.85 });
      break;
    }

    case "bohemian": {
      // Onion dome + multi-layer festoons + swinging color-cycling orbs
      // with motion trails. Reads as a Berlin rooftop bar by way of an
      // art-house carnival.
      const domeR = Math.max(14, widthPx * 0.36);
      const domeY = baseY;
      // ONION dome shape: tall middle bulge tapering to a tip.
      const slices = 14;
      for (let i = 0; i < slices; i++) {
        const u = i / slices;
        // Onion profile: widest around 0.3-0.5, narrows above.
        const profile = Math.sin(u * Math.PI * 0.95) * (1 - u * 0.3);
        const w = domeR * 2 * profile;
        const y = domeY - u * domeR * 1.3;
        g.rect(cx - w / 2, y - 2, w, 2.4).fill({ color: 0x3a1838, alpha: 0.96 });
        // Vertical ribbed stripes to read as a tiled dome.
        if (i % 3 === 0 && w > 4) {
          for (let s = 0; s < 4; s++) {
            const sx = cx - w / 2 + (s / 3) * w;
            g.rect(sx, y - 2, 0.6, 2).fill({ color: pal.accent, alpha: 0.4 });
          }
        }
      }
      // Spire tip with a finial orb.
      const spireY = domeY - domeR * 1.32;
      g.rect(cx - 0.6, spireY - 4, 1.2, 5).fill({ color: 0x3a1838, alpha: 0.95 });
      g.circle(cx, spireY - 5, 2.2).fill({ color: pal.accent, alpha: 0.95 });
      g.circle(cx, spireY - 5, 4.5).fill({ color: pal.glow, alpha: 0.3 * nightT });

      // Two layered festoon arcs hanging from the dome rim outward — rich.
      for (let layer = 0; layer < 2; layer++) {
        const arcSpan = domeR * (2.3 + layer * 0.4);
        const arcDepth = 9 + layer * 4;
        const arcY = domeY - 4 - layer * 2;
        const segments = 22 + layer * 4;
        const verts: Array<[number, number]> = [];
        for (let i = 0; i <= segments; i++) {
          const u = i / segments;
          const x = cx - arcSpan / 2 + u * arcSpan;
          const sag = Math.sin(u * Math.PI) * arcDepth
            + Math.sin(elapsed * 0.002 + u * 4 + layer) * 1.6;
          const y = arcY + sag;
          verts.push([x, y]);
        }
        // Draw the cord.
        for (let i = 0; i < verts.length - 1; i++) {
          g.moveTo(verts[i]![0], verts[i]![1]);
          g.lineTo(verts[i + 1]![0], verts[i + 1]![1]);
        }
        g.stroke({ color: 0x6a4060, width: 0.6, alpha: 0.7 });
        // Tiny lights along the cord.
        for (let i = 1; i < verts.length; i += 2) {
          const [x, y] = verts[i]!;
          const phase = elapsed * 0.003 + i * 0.4 + layer * 1.3;
          const flick = 0.5 + 0.5 * Math.sin(phase);
          const r = 1.4 + 0.6 * flick;
          g.circle(x, y, r * 1.8).fill({ color: pal.glow, alpha: 0.22 * flick * nightT });
          g.circle(x, y, r).fill({ color: pal.lampWarmth, alpha: 0.85 });
        }
      }

      // Big swinging orb cluster above the dome — 5 orbs, each on a pendulum.
      const orbCount = 5;
      for (let i = 0; i < orbCount; i++) {
        const u = (i - (orbCount - 1) / 2) / orbCount;
        const swingPhase = elapsed * 0.0017 + i * 0.6;
        const swing = Math.sin(swingPhase) * 4;
        const ox = cx + u * domeR * 1.3 + swing;
        const oy = domeY - domeR * 1.6 - 4 - Math.abs(u) * 3;
        // Cycling RGB: pink ↔ gold ↔ cyan, staggered.
        const cyclePhase = elapsed * 0.0015 + i * 0.7;
        const cyc = 0.5 + 0.5 * Math.sin(cyclePhase);
        const cycB = 0.5 + 0.5 * Math.sin(cyclePhase + Math.PI * 0.66);
        const r8 = Math.round(220 + 35 * cyc);
        const g8 = Math.round(140 + 90 * cycB);
        const b8 = Math.round(180 + 60 * (1 - cyc));
        const color = (r8 << 16) | (g8 << 8) | b8;
        // Motion trail — 3 ghosts behind.
        for (let t = 1; t <= 3; t++) {
          const trailPhase = swingPhase - t * 0.15;
          const trailSwing = Math.sin(trailPhase) * 4;
          const tx = cx + u * domeR * 1.3 + trailSwing;
          g.circle(tx, oy, 3 - t * 0.4).fill({ color, alpha: 0.18 / t * nightT });
        }
        // Cord up to dome tip.
        g.moveTo(ox, oy); g.lineTo(cx, spireY - 5);
        g.stroke({ color: 0x4a3848, width: 0.5, alpha: 0.55 });
        // Orb with bloom.
        g.circle(ox, oy, 7).fill({ color: pal.glow, alpha: 0.32 * nightT });
        g.circle(ox, oy, 3.6).fill({ color, alpha: 0.95 });
        g.circle(ox, oy, 1.6).fill({ color: 0xffffff, alpha: 0.7 });
      }
      break;
    }

    case "luxe": {
      // Art-deco ziggurat: 4-tier (was 3) with gold filigree, faceted sides,
      // 12 sunrays in two layers, big-bloom diamond, lens-flare cross.
      const h = FLOOR_PX * 3.0;
      const baseHalf = Math.max(13, widthPx * 0.46);
      const tiers = [
        { wMul: 1.00, hStart: 0.00, hEnd: 0.30 },
        { wMul: 0.74, hStart: 0.30, hEnd: 0.55 },
        { wMul: 0.50, hStart: 0.55, hEnd: 0.78 },
        { wMul: 0.26, hStart: 0.78, hEnd: 0.93 },
      ];
      for (const tier of tiers) {
        const halfW = baseHalf * tier.wMul;
        // Each tier slightly narrower at its top → trapezoid silhouette.
        const halfWTop = halfW * 0.88;
        const yBot = baseY - h * tier.hStart;
        const yTop = baseY - h * tier.hEnd;
        // Body fill — deep warm shadow.
        g.poly([
          cx - halfW, yBot,
          cx + halfW, yBot,
          cx + halfWTop, yTop,
          cx - halfWTop, yTop,
        ]).fill({ color: 0x1a1208, alpha: 0.97 });
        // Faceted center band on each tier — vertical gold pinstripe + lit dots.
        const centerStripeH = (yBot - yTop) * 0.5;
        g.rect(cx - 0.7, yTop + (yBot - yTop) * 0.25, 1.4, centerStripeH)
          .fill({ color: pal.primary, alpha: 0.6 });
        // Trim along the tier's outer slope.
        g.moveTo(cx - halfW, yBot);
        g.lineTo(cx - halfWTop, yTop);
        g.lineTo(cx + halfWTop, yTop);
        g.lineTo(cx + halfW, yBot);
        g.stroke({ color: pal.primary, width: 1.4, alpha: 0.92 });
        // Filigree corner dots.
        for (const cornerX of [cx - halfW, cx + halfW]) {
          g.circle(cornerX, yBot - 1, 1.2).fill({ color: pal.lampWarmth, alpha: 0.85 });
        }
      }
      // Central diamond at apex — pulsing bloom.
      const diaY = baseY - h * 0.93 - 5;
      const diaR = 6;
      const diaPulse = 0.7 + 0.3 * beacon;
      g.circle(cx, diaY, diaR * 2.4 * diaPulse).fill({ color: pal.glow, alpha: 0.28 * beacon * nightT });
      g.poly([
        cx, diaY - diaR,
        cx + diaR * 0.8, diaY,
        cx, diaY + diaR,
        cx - diaR * 0.8, diaY,
      ]).fill({ color: pal.accent, alpha: 0.97 });
      // Inner facet highlight.
      g.poly([
        cx, diaY - diaR * 0.5,
        cx + diaR * 0.4, diaY,
        cx, diaY + diaR * 0.5,
        cx - diaR * 0.4, diaY,
      ]).fill({ color: 0xffffff, alpha: 0.55 });

      // 12 sunrays in two interleaved layers — long thin + short fat.
      const rayPhaseA = elapsed * 0.00065;
      const rayPhaseB = -elapsed * 0.00045;
      for (let i = 0; i < 12; i++) {
        const angle = rayPhaseA + (i / 12) * Math.PI * 2;
        const len = baseHalf * 1.05;
        const x2 = cx + Math.cos(angle) * len;
        const y2 = diaY + Math.sin(angle) * len;
        g.moveTo(cx, diaY);
        g.lineTo(x2, y2);
        g.stroke({ color: pal.glow, width: 1, alpha: 0.22 * beacon * nightT });
      }
      for (let i = 0; i < 12; i++) {
        const angle = rayPhaseB + (i / 12) * Math.PI * 2;
        const len = baseHalf * 0.65;
        const x2 = cx + Math.cos(angle) * len;
        const y2 = diaY + Math.sin(angle) * len;
        g.moveTo(cx + Math.cos(angle) * 6, diaY + Math.sin(angle) * 6);
        g.lineTo(x2, y2);
        g.stroke({ color: pal.primary, width: 1.4, alpha: 0.4 * beacon * nightT });
      }

      // Lens-flare cross — always somewhat visible; intensifies with beacon.
      const flareS = 6 + 6 * beacon;
      g.rect(cx - flareS, diaY - 0.5, flareS * 2, 1).fill({ color: 0xffffff, alpha: 0.7 * beacon });
      g.rect(cx - 0.5, diaY - flareS, 1, flareS * 2).fill({ color: 0xffffff, alpha: 0.7 * beacon });
      g.rect(cx - flareS * 0.7, diaY - 0.3, flareS * 1.4, 0.6).fill({ color: pal.lampWarmth, alpha: 0.85 * beacon });

      // Hot center.
      g.circle(cx, diaY, 1.4).fill({ color: 0xffffff, alpha: 0.95 });
      break;
    }

    case "eco": {
      // Living-greenhouse crown: a glowing glass orb housing a stylized
      // tree, with vines coiling down the sides, a ring of orbital leaves
      // floating around the orb, drifting leaf particles, and a green halo.
      const trunkH = FLOOR_PX * 0.7;
      const canopyR = Math.max(14, widthPx * 0.42);
      const trunkW = 6;

      // Glass-greenhouse silhouette (faint outer ellipse).
      const orbR = canopyR + 6;
      const topY = baseY - trunkH - canopyR * 0.55;
      g.circle(cx, topY, orbR + 2).fill({ color: 0x0e1a14, alpha: 0.55 });
      g.circle(cx, topY, orbR).stroke({ color: pal.accent, width: 0.8, alpha: 0.5 });
      // Glass meridian lines (3 vertical arcs).
      for (let i = 0; i < 3; i++) {
        const t = -1 + (i / 2) * 2;
        const arcX = cx + t * orbR * 0.6;
        g.moveTo(arcX, topY - orbR * 0.85);
        g.lineTo(arcX, topY + orbR * 0.55);
        g.stroke({ color: pal.accent, width: 0.4, alpha: 0.35 });
      }

      // Trunk + branches.
      g.rect(cx - trunkW / 2, baseY - trunkH, trunkW, trunkH)
        .fill({ color: 0x3a2a1a, alpha: 0.95 });
      // Two angled branches.
      g.moveTo(cx, baseY - trunkH);
      g.lineTo(cx - canopyR * 0.45, topY + canopyR * 0.4);
      g.moveTo(cx, baseY - trunkH);
      g.lineTo(cx + canopyR * 0.45, topY + canopyR * 0.4);
      g.stroke({ color: 0x3a2a1a, width: 1.6, alpha: 0.92 });

      // Canopy — 4 overlapping foliage clouds with organic shape.
      g.circle(cx, topY, canopyR).fill({ color: 0x2a4030, alpha: 0.96 });
      g.circle(cx - canopyR * 0.52, topY + 4, canopyR * 0.7).fill({ color: 0x355038, alpha: 0.95 });
      g.circle(cx + canopyR * 0.52, topY + 4, canopyR * 0.7).fill({ color: 0x355038, alpha: 0.95 });
      g.circle(cx, topY - canopyR * 0.45, canopyR * 0.62).fill({ color: 0x2a4534, alpha: 0.95 });

      // Lit "fairy lights" buried in the canopy.
      const leafLights = 9;
      for (let i = 0; i < leafLights; i++) {
        const seed = i * 0.7;
        const angle = (i / leafLights) * Math.PI * 2 + elapsed * 0.00055;
        const r = canopyR * (0.3 + 0.45 * Math.sin(elapsed * 0.0009 + seed));
        const lx = cx + Math.cos(angle) * r;
        const ly = topY + Math.sin(angle) * r * 0.7;
        const flick = 0.5 + 0.5 * Math.sin(elapsed * 0.0045 + seed * 1.3);
        g.circle(lx, ly, 3 + flick * 1.2).fill({ color: pal.glow, alpha: 0.18 * flick * nightT });
        g.circle(lx, ly, 1.6 + flick * 0.6).fill({ color: pal.lampWarmth, alpha: 0.75 + 0.25 * flick });
      }

      // ORBITAL LEAF RING — 8 leaves slowly orbiting the orb.
      const ringLeaves = 10;
      for (let i = 0; i < ringLeaves; i++) {
        const a = elapsed * 0.0006 + (i / ringLeaves) * Math.PI * 2;
        const r = orbR + 4 + Math.sin(elapsed * 0.0015 + i) * 1.5;
        const lx = cx + Math.cos(a) * r;
        const ly = topY + Math.sin(a) * r * 0.85;
        // Leaf as small ellipse with a little stem.
        g.ellipse(lx, ly, 1.6, 2.6).fill({ color: pal.glow, alpha: 0.85 });
        g.ellipse(lx, ly, 0.7, 1.4).fill({ color: pal.lampWarmth, alpha: 0.55 });
      }

      // Drifting leaf particles rising from the canopy.
      const leafCount = 12;
      for (let i = 0; i < leafCount; i++) {
        const seed = i * 0.71;
        const t = (elapsed * 0.00007 + seed) % 1;
        const driftX = Math.sin(seed * 4 + elapsed * 0.0014) * canopyR * 1.5;
        const driftY = -t * canopyR * 2.2 + Math.sin(elapsed * 0.002 + seed) * 4;
        const lx = cx + driftX;
        const ly = topY - canopyR * 0.4 + driftY;
        const alpha = (1 - t) * 0.75;
        // Tiny leaf — diamond shape.
        g.poly([
          lx, ly - 1.5,
          lx + 1, ly,
          lx, ly + 1.5,
          lx - 1, ly,
        ]).fill({ color: pal.glow, alpha });
      }

      // Vines coiling down the sides — short helical curves.
      for (const side of [-1, 1]) {
        const startX = cx + side * canopyR * 0.85;
        const verts: Array<[number, number]> = [];
        for (let i = 0; i <= 18; i++) {
          const u = i / 18;
          const wob = Math.sin(u * Math.PI * 4 + elapsed * 0.0018 + (side > 0 ? 0 : 1.5)) * 4;
          const vx = startX + side * wob;
          const vy = topY + canopyR * 0.55 + u * (FLOOR_PX * 1.5);
          verts.push([vx, vy]);
        }
        for (let i = 0; i < verts.length - 1; i++) {
          g.moveTo(verts[i]![0], verts[i]![1]);
          g.lineTo(verts[i + 1]![0], verts[i + 1]![1]);
        }
        g.stroke({ color: 0x4a7038, width: 1.2, alpha: 0.85 });
        // Tiny leaves along the vine.
        for (let i = 2; i < verts.length; i += 4) {
          const [x, y] = verts[i]!;
          g.ellipse(x + side * 1.4, y, 1.3, 2).fill({ color: pal.primary, alpha: 0.75 });
        }
      }

      // Soft green halo at night, breathing.
      g.circle(cx, topY, orbR + 14 * beacon).fill({
        color: pal.glow,
        alpha: 0.16 * beacon * nightT,
      });
      break;
    }

    case "gritty": {
      // Industrial signal tower: skeletal frame + 4 rotating searchlights,
      // smoke columns rising from the platform, antennae with blinking
      // marker-lights, occasional lightning flashes.
      const h = FLOOR_PX * 2.5;
      const halfW = Math.max(11, widthPx * 0.32);
      const frameY0 = baseY;
      const frameY1 = baseY - h;

      // Smoke columns — drawn FIRST so the frame stamps over them.
      // Two columns offset horizontally, each is 5 puffs at varying heights.
      for (const col of [-1, 1]) {
        const colX = cx + col * halfW * 0.55;
        for (let i = 0; i < 6; i++) {
          const seed = i + (col > 0 ? 6 : 0);
          const phase = (elapsed * 0.0004 + seed * 0.18) % 1;
          const py = frameY1 - phase * (FLOOR_PX * 2.5);
          const drift = Math.sin(elapsed * 0.001 + seed) * 4 * phase;
          const r = 4 + phase * 9;
          g.circle(colX + drift, py, r).fill({ color: 0x4a4a55, alpha: 0.18 * (1 - phase) });
          g.circle(colX + drift, py, r * 0.55).fill({ color: 0x6a6a78, alpha: 0.22 * (1 - phase) });
        }
      }

      // Skeletal frame: 4 corner beams.
      g.rect(cx - halfW, frameY1, 1.6, h).fill({ color: 0x1a1c20, alpha: 0.95 });
      g.rect(cx + halfW - 1.6, frameY1, 1.6, h).fill({ color: 0x1a1c20, alpha: 0.95 });
      // X cross-braces (4 levels — denser than before).
      for (let i = 0; i < 4; i++) {
        const yA = frameY0 - (i / 4) * h;
        const yB = frameY0 - ((i + 1) / 4) * h;
        g.moveTo(cx - halfW, yA); g.lineTo(cx + halfW, yB);
        g.moveTo(cx + halfW, yA); g.lineTo(cx - halfW, yB);
        // Horizontal at each junction.
        g.moveTo(cx - halfW, yA); g.lineTo(cx + halfW, yA);
      }
      g.stroke({ color: 0x2a2e35, width: 0.8, alpha: 0.9 });

      // Top platform.
      g.rect(cx - halfW - 2, frameY1 - 2, halfW * 2 + 4, 2)
        .fill({ color: 0x12141a, alpha: 0.96 });

      // Hazard stripes on the platform edge.
      const stripes = 8;
      for (let i = 0; i < stripes; i++) {
        const sx = cx - halfW - 2 + (i / stripes) * (halfW * 2 + 4);
        const w = (halfW * 2 + 4) / stripes / 2;
        g.rect(sx, frameY1, w, 1.2).fill({
          color: i % 2 === 0 ? pal.primary : 0x141414,
          alpha: 0.92,
        });
      }

      // 4 rotating searchlight cones — two at base, two on the platform.
      const beamCount = 4;
      const beamRot = elapsed * 0.0009;
      for (let b = 0; b < beamCount; b++) {
        const baseAngle = beamRot + (b / beamCount) * Math.PI * 2;
        const baseY2 = b < 2 ? frameY1 - 2 : frameY1 + h * 0.4;
        const baseX = cx + (b % 2 === 0 ? -halfW * 0.5 : halfW * 0.5);
        const segs = 14;
        const beamLen = halfW * 4 + 36;
        for (let i = 0; i < segs; i++) {
          const u = i / (segs - 1);
          const len = u * beamLen;
          const halfBeam = 1.5 + u * 11;
          const ax = baseX + Math.cos(baseAngle) * len;
          const ay = baseY2 + Math.sin(baseAngle) * len * 0.55;
          g.circle(ax, ay, halfBeam).fill({
            color: pal.glow,
            alpha: 0.12 * (1 - u) * beacon * nightT,
          });
        }
        // Lamp head.
        g.circle(baseX, baseY2, 3).fill({ color: pal.lampWarmth, alpha: 0.95 });
        g.circle(baseX, baseY2, 6).fill({ color: pal.glow, alpha: 0.35 * nightT });
      }

      // Antennae with blinking marker-lights.
      for (const ax of [cx - halfW * 0.3, cx + halfW * 0.3]) {
        g.rect(ax - 0.4, frameY1 - 12, 0.8, 12).fill({ color: 0x2a2e35, alpha: 0.95 });
        // Three guy-wires.
        g.moveTo(ax, frameY1 - 12); g.lineTo(ax + 6, frameY1 + 4);
        g.moveTo(ax, frameY1 - 12); g.lineTo(ax - 6, frameY1 + 4);
        g.stroke({ color: 0x2a2e35, width: 0.4, alpha: 0.6 });
        // Marker light blink — period ~1s.
        const blink = (elapsed * 0.001 + ax * 0.07) % 1;
        if (blink < 0.4) {
          g.circle(ax, frameY1 - 12, 1.4).fill({ color: 0xff3a30, alpha: 0.95 });
          g.circle(ax, frameY1 - 12, 4).fill({ color: 0xff3a30, alpha: 0.4 * nightT });
        }
      }

      // Occasional lightning flash — a quick bright fork above the platform.
      // Triggered by a hashed time-bucket so it fires roughly every 6 seconds.
      const lightningBucket = Math.floor(elapsed / 6000);
      const lightningPhase = (elapsed - lightningBucket * 6000) / 6000;
      if (lightningPhase < 0.08) {
        const flashAlpha = (1 - lightningPhase / 0.08) * 0.85;
        // Zigzag fork.
        const fy = frameY1 - 4;
        let fx = cx;
        let fyCur = fy - 38;
        const verts: number[] = [fx, fyCur];
        for (let i = 0; i < 4; i++) {
          fx += ((lightningBucket * 7 + i * 11) % 10 - 5);
          fyCur += 10;
          verts.push(fx, fyCur);
        }
        for (let i = 0; i < verts.length - 2; i += 2) {
          g.moveTo(verts[i]!, verts[i + 1]!);
          g.lineTo(verts[i + 2]!, verts[i + 3]!);
        }
        g.stroke({ color: 0xfff8d4, width: 1.5, alpha: flashAlpha });
        // Flash glow at the strike point.
        g.circle(fx, fyCur, 18).fill({ color: 0xfff8d4, alpha: flashAlpha * 0.5 });
      }
      break;
    }

    case "neutral":
    default: {
      // Classic gold beacon spire.
      const h = FLOOR_PX * 1.8;
      const halfW = Math.max(8, widthPx * 0.14);
      g.poly([
        cx - halfW, baseY,
        cx + halfW, baseY,
        cx, baseY - h,
      ]).fill({ color: 0x141a30, alpha: 0.97 });
      g.moveTo(cx - halfW, baseY);
      g.lineTo(cx, baseY - h);
      g.lineTo(cx + halfW, baseY);
      g.stroke({ color: pal.primary, width: 1, alpha: 0.85 });
      // Beacon orb pulsing at apex.
      g.circle(cx, baseY - h, 3 + 2 * beacon).fill({
        color: pal.lampWarmth,
        alpha: 0.7 + 0.3 * beacon,
      });
      g.circle(cx, baseY - h, 8 + 4 * beacon).fill({
        color: pal.glow,
        alpha: 0.16 * beacon * nightT,
      });
      break;
    }
  }
}

/**
 * How strongly night lighting should show, 0..1. `dayPhase` is the scene's
 * day-ness: 0 = deep night, 1 = noon. Every glow in this file used to treat
 * it the other way round (`|dayPhase| * 2`), so marquee glow, lobby light
 * pool and crown beam all peaked at midday and went dark at midnight.
 */
function nightFactor(dayPhase: number): number {
  return Math.max(0, Math.min(1, 1 - dayPhase * 1.5));
}

/**
 * Subtle vibe-tinted halo around the tower at night. Sits BEHIND the rooms
 * (drawn into the lower layer) and adds atmospheric color — a Bohemian
 * tower bathes the surrounding sky pink, an Eco one pushes it green.
 */
function drawNightHalo(
  g: Graphics,
  shape: TowerShape,
  vibe: Vibe,
  dayPhase: number,
  elapsed: number,
  stars: TowerStars,
): void {
  const pal = paletteFor(vibe);
  // Strongest in deep night, gone by full daylight. (This used to be
  // `|dayPhase| * 2` — i.e. inverted: three hard-edged discs glowing over
  // the roof at noon and nothing at midnight.)
  const nightT = nightFactor(dayPhase);
  if (nightT < 0.05) return;
  const cx = ((shape.topLeft + shape.topRight) / 2) * CELL_PX;
  const cy = -(shape.topFloor + 1) * FLOOR_PX - 8;
  const breathe = 0.5 + 0.5 * Math.sin(elapsed * 0.0015);
  const radius = 110 + 30 * breathe + (stars - 4) * 24;
  const peak = 0.05 * nightT * (stars - 3);
  // Many thin layers with a quadratic falloff read as one soft bloom; the
  // old three discs showed their edges as rings.
  const STEPS = 14;
  for (let i = 0; i < STEPS; i++) {
    const t = i / (STEPS - 1);
    const r = radius * (1 - t * 0.88);
    g.circle(cx, cy, r).fill({ color: t > 0.8 ? pal.lampWarmth : pal.glow, alpha: peak * (0.12 + t * t * 0.5) });
  }
}

export function createFacadeFX(): FacadeFXLayer {
  const container = new Container();
  // Two passes:
  //   - haloLayer is additive so the night-glow blends softly into the sky.
  //   - mainLayer is normal-blend so marquee bulbs and crown geometry stay
  //     readable against bright daytime sky.
  const haloLayer = new Graphics();
  haloLayer.blendMode = "add";
  const mainLayer = new Graphics();
  container.addChild(haloLayer, mainLayer);

  function update(opts: FacadeFXOpts) {
    haloLayer.clear();
    mainLayer.clear();
    if (!opts.enabled) return;
    if (opts.stars < 2) return;
    const shape = shapeFromRooms(opts.rooms);
    if (!shape) return;

    // Halo / glow pass — additive blend, behind the body.
    if (opts.stars >= 3) {
      drawGroundGlow(haloLayer, shape, opts.vibe, opts.stars, opts.dayPhase, opts.elapsed);
    }
    if (opts.stars >= 4) {
      drawNightHalo(haloLayer, shape, opts.vibe, opts.dayPhase, opts.elapsed, opts.stars);
    }
    // Edge pinstripes also live on the additive layer so the lit-line glow
    // reads as light, not paint.
    if (opts.stars >= 4) {
      drawEdgePinstripes(haloLayer, shape, opts.vibe, opts.stars, opts.elapsed, opts.dayPhase);
    }

    // 2★+ marquee on the ground floor.
    drawMarquee(mainLayer, shape, opts.vibe, opts.stars, opts.elapsed);

    if (opts.stars >= 4) {
      drawBanners(mainLayer, shape, opts.vibe, opts.elapsed);
    }
    if (opts.stars >= 5) {
      drawCrown(mainLayer, shape, opts.vibe, opts.elapsed, opts.dayPhase);
    }
  }

  function destroy() {
    haloLayer.destroy();
    mainLayer.destroy();
    container.destroy({ children: true });
  }

  return { container, update, destroy };
}
