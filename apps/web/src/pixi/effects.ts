import { Container, Graphics, Text, type Application } from "pixi.js";

/**
 * Small self-contained "effects" subsystem layered on top of the game scene.
 * It draws into its own Container above the world so things like confetti
 * bursts and floating damage-numbers don't conflict with world rendering.
 *
 * Effects drive themselves on the Pixi ticker. Each effect is a disposable
 * object with an update(dtMs) returning `true` when finished.
 */
export interface Effects {
  burstConfetti: (sx: number, sy: number) => void;
  floatText: (sx: number, sy: number, text: string, opts?: FloatTextOpts) => void;
  destroy: () => void;
}

export interface FloatTextOpts {
  color?: number;
  size?: number;
  rise?: number;
  ttlMs?: number;
  weight?: "400" | "500" | "600" | "700";
}

interface ActiveEffect {
  update(dtMs: number): boolean;
  dispose(): void;
}

const CONFETTI_COLORS = [
  0xf5c451, 0x9de6a8, 0xff8ae0, 0x7dc5ff, 0xffb86a, 0xb877c8, 0xffeac2,
];

export function createEffects(app: Application, host: Container): Effects {
  const layer = new Container();
  host.addChild(layer);
  const active: ActiveEffect[] = [];

  const tickerFn = (ticker: { deltaMS: number }) => {
    const dt = ticker.deltaMS;
    for (let i = active.length - 1; i >= 0; i--) {
      const done = active[i]!.update(dt);
      if (done) {
        active[i]!.dispose();
        active.splice(i, 1);
      }
    }
  };
  app.ticker.add(tickerFn);

  function burstConfetti(sx: number, sy: number) {
    const count = 48;
    const container = new Container();
    container.x = sx;
    container.y = sy;
    layer.addChild(container);
    interface Piece {
      gfx: Graphics;
      vx: number;
      vy: number;
      rot: number;
      rotSpeed: number;
      life: number;
      ttl: number;
      color: number;
      size: number;
    }
    const pieces: Piece[] = [];
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 180 + Math.random() * 420;
      const color = CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)]!;
      const size = 3 + Math.random() * 4;
      const g = new Graphics();
      g.rect(-size / 2, -size / 2, size, size * 1.5).fill({ color });
      container.addChild(g);
      pieces.push({
        gfx: g,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 200, // bias upward
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.02,
        life: 0,
        ttl: 1400 + Math.random() * 700,
        color,
        size,
      });
    }

    active.push({
      update(dtMs) {
        const dtS = dtMs / 1000;
        let alive = false;
        for (const p of pieces) {
          p.life += dtMs;
          if (p.life > p.ttl) {
            p.gfx.visible = false;
            continue;
          }
          alive = true;
          p.vy += 1400 * dtS; // gravity
          p.vx *= 0.985;
          p.gfx.x += p.vx * dtS;
          p.gfx.y += p.vy * dtS;
          p.rot += p.rotSpeed * dtMs;
          p.gfx.rotation = p.rot;
          const t = p.life / p.ttl;
          p.gfx.alpha = t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25;
        }
        return !alive;
      },
      dispose() {
        layer.removeChild(container);
        container.destroy({ children: true });
      },
    });
  }

  function floatText(sx: number, sy: number, text: string, opts: FloatTextOpts = {}) {
    const {
      color = 0xf5c451,
      size = 14,
      rise = 46,
      ttlMs = 900,
      weight = "600",
    } = opts;
    const t = new Text({
      text,
      style: {
        fontFamily: "Inter, sans-serif",
        fontSize: size,
        fontWeight: weight,
        fill: color,
        dropShadow: {
          color: 0x000000,
          alpha: 0.45,
          blur: 3,
          distance: 1,
          angle: Math.PI / 2,
        },
      },
    });
    t.anchor.set(0.5, 0.5);
    t.x = sx;
    t.y = sy;
    layer.addChild(t);

    let life = 0;
    active.push({
      update(dtMs) {
        life += dtMs;
        const p = life / ttlMs;
        if (p >= 1) return true;
        const ease = 1 - Math.pow(1 - p, 3);
        t.y = sy - ease * rise;
        t.alpha = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3;
        return false;
      },
      dispose() {
        layer.removeChild(t);
        t.destroy();
      },
    });
  }

  function destroy() {
    app.ticker.remove(tickerFn);
    for (const e of active) e.dispose();
    active.length = 0;
    host.removeChild(layer);
    layer.destroy({ children: true });
  }

  return { burstConfetti, floatText, destroy };
}
