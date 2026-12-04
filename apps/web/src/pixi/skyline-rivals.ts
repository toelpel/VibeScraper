import { mixColor } from "./skyline-art.js";
import type { RivalTower } from "@vibescraper/shared";
import { Container, Graphics, Text } from "pixi.js";

export interface RivalsLayer {
  /** Container that should sit between mid-skyline and the world layer. */
  container: Container;
  /** Updates positions and animation; call once per ticker frame. */
  update(opts: {
    rivals: RivalTower[];
    cameraX: number;
    /** Vertical delta from the screen-fixed horizon (camera.y - horizonScreenY). */
    cameraYDelta: number;
    elapsed: number;
    dayPhase: number;
    horizonScreenY: number;
    viewportW: number;
    parallaxFactor: number;
    showLabels: boolean;
  }): void;
  destroy(): void;
}

interface RivalGfx {
  body: Graphics;
  windows: Graphics;
  topGlow: Graphics;
  scaffold: Graphics;
  label: Text;
}

const FLOOR_PX = 8; // visual scale for skyline rivals — independent from gameplay grid

export function createRivalsLayer(): RivalsLayer {
  const container = new Container();
  const rivalGfx = new Map<string, RivalGfx>();

  function ensureGfx(rival: RivalTower): RivalGfx {
    let g = rivalGfx.get(rival.id);
    if (g) return g;
    const body = new Graphics();
    const windows = new Graphics();
    const topGlow = new Graphics();
    const scaffold = new Graphics();
    const label = new Text({
      text: rival.name,
      style: {
        fontFamily: "Inter, sans-serif",
        fontSize: 9,
        fill: 0xf5f5f0,
        align: "center",
        letterSpacing: 1.2,
      },
    });
    label.alpha = 0;
    label.anchor.set(0.5, 1);
    container.addChild(body, windows, topGlow, scaffold, label);
    g = { body, windows, topGlow, scaffold, label };
    rivalGfx.set(rival.id, g);
    return g;
  }

  function update(opts: {
    rivals: RivalTower[];
    cameraX: number;
    /**
     * Vertical camera-y delta from the screen-fixed horizon. Positive when
     * the player has panned the world ground line below the original
     * horizon (e.g. zoomed in or scrolled up). Used to anchor the rival
     * tower bases to the same ground line as the player tower so they never
     * appear to "float" when the camera is moved.
     */
    cameraYDelta: number;
    elapsed: number;
    dayPhase: number;
    horizonScreenY: number;
    viewportW: number;
    parallaxFactor: number;
    showLabels: boolean;
  }): void {
    const { rivals, cameraX, cameraYDelta, elapsed, dayPhase, horizonScreenY, viewportW, parallaxFactor, showLabels } = opts;
    // Track which rivals are still present this frame and clear any orphans.
    const seen = new Set<string>();
    for (const rival of rivals) {
      seen.add(rival.id);
      const gfx = ensureGfx(rival);
      // Anchor rival ground line to player's world ground line. We follow
      // cameraYDelta at 0.97 (slightly less than 1.0 to retain a faint sense
      // of depth difference vs. the player tower).
      const baseY = horizonScreenY + 36 + cameraYDelta * 0.97;
      const towerH = rival.floors * FLOOR_PX;
      // Anchor across the full screen, then apply parallax against camera pan.
      const anchorPx = rival.anchorX * viewportW;
      // Parallax: rivals drift in the same direction as the player tower at
      // `parallaxFactor` of its speed. Wrap mod viewportW so distant rivals
      // tile infinitely as you pan.
      const x = anchorPx + (cameraX * parallaxFactor) % viewportW - viewportW * 0.5;
      const y = baseY - towerH;
      // Body — flat silhouette darkened toward the bottom for visual weight.
      gfx.body.clear();
      // By day the rivals stand in sunlight like everything else: the dark
      // night silhouette lifts toward a hazy slate, with a lit left edge
      // and a glazing grid so the facade is not a blank slab.
      const bodyColor = mixColor(rival.body, mixColor(rival.tint, 0x8a9cc0, 0.75), dayPhase * 0.62);
      gfx.body.rect(x, y, rival.width, towerH).fill({ color: bodyColor, alpha: 0.96 });
      gfx.body.rect(x + rival.width * 0.7, y, rival.width * 0.3, towerH).fill({ color: 0x000000, alpha: 0.14 });
      gfx.body.rect(x, y, 2, towerH).fill({ color: 0xffffff, alpha: 0.1 + 0.22 * dayPhase });
      gfx.body.rect(x, y, rival.width, 1.5).fill({ color: 0xffffff, alpha: 0.12 + 0.25 * dayPhase });
      gfx.body.rect(x, y + towerH * 0.6, rival.width, towerH * 0.4).fill({ color: 0x000000, alpha: 0.14 });
      if (dayPhase > 0.2) {
        const gCols = Math.max(3, Math.floor(rival.width / 9));
        const gW = (rival.width - gCols * 2 - 4) / gCols;
        for (let gy = y + 5; gy < y + towerH - 6; gy += 9) {
          for (let c = 0; c < gCols; c++) {
            gfx.body
              .rect(x + 3 + c * (gW + 2), gy, gW, 4)
              .fill({ color: 0xdff0ff, alpha: 0.16 * dayPhase });
          }
        }
      }
      // Tier-based crown: taller rivals get a stepped silhouette
      if (rival.growth > 0.55) {
        const crownH = Math.min(20, rival.floors * 0.4);
        gfx.body
          .rect(x + rival.width * 0.18, y - crownH, rival.width * 0.64, crownH)
          .fill({ color: bodyColor, alpha: 0.96 });
      }
      if (rival.growth > 0.78) {
        gfx.body
          .rect(x + rival.width * 0.46, y - 28, 2, 14)
          .fill({ color: bodyColor, alpha: 0.96 });
        gfx.body.circle(x + rival.width * 0.5, y - 28, 2).fill({ color: 0xff7060, alpha: 0.85 });
      }

      // Windows — irregular cluster pattern with per-vibe color temperatures.
      // We sample a 2D pseudo-noise field so lit windows form natural clusters
      // (one floor mostly-on, neighboring mostly-off) instead of a uniform grid.
      gfx.windows.clear();
      const cols = Math.max(3, Math.floor(rival.width / 9));
      const rows = Math.max(4, Math.floor(towerH / 9));
      const winW = (rival.width - cols * 2 - 4) / cols;
      const winH = 4;
      const nightFactor = Math.max(0, 1 - dayPhase * 1.3);
      // Per-vibe color temperature: corporate stays cold-white, luxe warm gold,
      // eco neutral-warm, gritty sodium-orange, bohemian magenta-tinted.
      const tempByVibe: Record<string, [number, number]> = {
        corporate: [0xb8d8ff, 0xffeac0],
        luxe: [0xffe2a0, 0xffd079],
        eco: [0xffe6b0, 0xb6e6c0],
        gritty: [0xffaa6a, 0xff8050],
        bohemian: [0xffaadc, 0xe0a0ff],
      };
      const palette = tempByVibe[rival.vibe] ?? [rival.tint, rival.tint];
      let s = rival.windowSeed | 0;
      for (let r = 0; r < rows; r++) {
        // Per-floor lit-density: floors closer to ground stay lit longer (reception, lobby);
        // upper floors are mixed; rooftops dim out — emulates real building activity.
        const floorWeight = 1 - Math.pow(r / rows, 1.3);
        for (let c = 0; c < cols; c++) {
          s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
          const noise = ((s >>> 0) % 1000) / 1000;
          // 2-octave clustering: combine fine noise with a coarser per-region modulation.
          const region = Math.sin(c * 0.7 + r * 1.3 + rival.windowSeed * 0.0001) * 0.5 + 0.5;
          const litChance = floorWeight * (0.35 + region * 0.45);
          if (noise > litChance) continue;
          // Gentle, low-frequency shimmer. Two slightly detuned sines per
          // window (seeded by `s`) keep it from feeling synchronized without
          // ever strobing. No threshold-based effects — distant rivals should
          // read as "lived-in", not as a TV wall.
          const phase = s * 0.0001;
          const flick =
            0.62 +
            0.34 * Math.sin(elapsed * 0.0011 + phase) +
            0.20 * Math.sin(elapsed * 0.0022 + phase * 2.3);
          const colorIdx = (s & 7) < 5 ? 0 : 1;
          const wColor = palette[colorIdx]!;
          const wx = x + 3 + c * (winW + 2);
          const wy = y + 4 + r * (winH + 5);
          gfx.windows.rect(wx, wy, winW, winH).fill({
            color: wColor,
            alpha: 0.7 * flick * nightFactor,
          });
          // Soft bloom — alpha scales smoothly with brightness so the halo
          // breathes with the window instead of popping in/out at a threshold.
          if (nightFactor > 0.6) {
            const bloomA = Math.max(0, flick - 0.78) * 0.45;
            if (bloomA > 0.01) {
              gfx.windows.rect(wx - 1, wy - 1, winW + 2, winH + 2).fill({
                color: wColor,
                alpha: bloomA * nightFactor,
              });
            }
          }
        }
      }

      // Top glow — rooftop accent in vibe color (visible day & night, subtle)
      gfx.topGlow.clear();
      const accentY = y + 1;
      gfx.topGlow.rect(x, accentY, rival.width, 1).fill({ color: rival.tint, alpha: 0.5 });

      // Scaffolding — drawn while the rival is mid-growth so they read as "actively building"
      gfx.scaffold.clear();
      if (rival.growth > 0.05 && rival.growth < 0.92) {
        const scaffoldH = Math.min(24, towerH * 0.12);
        const scaffoldY = y - scaffoldH;
        gfx.scaffold
          .rect(x + 2, scaffoldY, rival.width - 4, 1)
          .fill({ color: 0xf5c451, alpha: 0.5 });
        // diagonal lines
        for (let i = 0; i < 3; i++) {
          const sx1 = x + 4 + i * (rival.width / 3);
          gfx.scaffold
            .moveTo(sx1, scaffoldY)
            .lineTo(sx1 + 6, scaffoldY + scaffoldH)
            .stroke({ color: 0xf5c451, width: 0.6, alpha: 0.4 });
        }
        // Crane swing arm
        const armPhase = Math.sin(elapsed * 0.0008 + rival.windowSeed * 0.00001);
        const armBaseX = x + rival.width * 0.5;
        const armBaseY = scaffoldY - 4;
        const armEndX = armBaseX + armPhase * 18;
        const armEndY = armBaseY - 2;
        gfx.scaffold
          .moveTo(armBaseX, armBaseY)
          .lineTo(armEndX, armEndY)
          .stroke({ color: 0xf5c451, width: 1, alpha: 0.7 });
        gfx.scaffold.circle(armBaseX, armBaseY, 1.5).fill({ color: 0xf5c451, alpha: 0.8 });
      }

      // Label — only when toggled on
      gfx.label.alpha = showLabels ? 0.65 : 0;
      gfx.label.x = x + rival.width / 2;
      gfx.label.y = y - (rival.growth > 0.78 ? 36 : rival.growth > 0.55 ? 26 : 6);
    }
    // Hide any rival graphics that weren't updated this frame (e.g. rival removed).
    for (const [id, gfx] of rivalGfx) {
      if (seen.has(id)) continue;
      gfx.body.clear();
      gfx.windows.clear();
      gfx.topGlow.clear();
      gfx.scaffold.clear();
      gfx.label.alpha = 0;
    }
  }

  function destroy(): void {
    container.removeFromParent();
    container.destroy({ children: true });
    rivalGfx.clear();
  }

  return { container, update, destroy };
}
