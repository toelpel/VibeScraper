#!/usr/bin/env node
// Captures a screenshot of an in-progress game state. Pre-fills the page with
// a richer scenario than the empty-tower default so visual reviews see real
// rooms, rivals, and lighting at the expected complexity. Sets up a localStorage
// flag that the dev page can read to skip the start screen.
//
// Usage: node scripts/screenshot-game.mjs [--url <url>] [--out <path>] [--phase morning|noon|sunset|night]

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { chromium } from "playwright";

function parseArgs() {
  const args = process.argv.slice(2);
  const out = {
    url: "http://localhost:5174",
    outPath: `f:/tmp/vibescraper-game-${Date.now()}.png`,
    viewport: "1600x900",
    phase: "evening",
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const next = args[i + 1];
    if (a === "--url") (out.url = next), i++;
    else if (a === "--out") (out.outPath = next), i++;
    else if (a === "--viewport") (out.viewport = next), i++;
    else if (a === "--phase") (out.phase = next), i++;
  }
  return out;
}

const { url, outPath, viewport, phase } = parseArgs();
const [w, h] = viewport.split("x").map(Number);
mkdirSync(dirname(outPath), { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: w, height: h },
  deviceScaleFactor: 2,
});
const page = await ctx.newPage();

page.on("console", (msg) => {
  const t = msg.type();
  console.log(`[page:${t}] ${msg.text()}`);
});
page.on("pageerror", (err) => console.error(`[page:exception] ${err.message}`));

await page.goto(url, { waitUntil: "networkidle", timeout: 15_000 });

// Click "Neuer Tower" to open the dialog, then submit.
await page.getByRole("button", { name: /Neuer Tower/i }).first().click();
await page.waitForTimeout(300);
await page.getByRole("button", { name: /starten/i }).click();
await page.waitForTimeout(1500);

// Build a richer tower programmatically by reaching into Pinia stores via the Vue app instance.
// The store registers itself globally, so we tap into the `app.config.globalProperties.$pinia`
// indirectly via the exposed `__APP__` if present, or fall back to repeated UI clicks.
await page.evaluate(({ phaseName }) => {
  // Walk the DOM to find the Pinia stores via Vue's internal app instance.
  const root = document.querySelector("#app");
  // @ts-expect-error - non-standard Vue internal
  const app = root && root.__vue_app__;
  if (!app) return;
  const piniaPlugin = app.config.globalProperties.$pinia;
  if (!piniaPlugin) return;
  const stores = piniaPlugin._s;
  const game = stores.get("game");
  const clock = stores.get("clock");
  if (!game) return;
  // Place a varied tower: 8 floors, mixed room types, elevators on left.
  const placements = [
    { kind: "lobby", floor: 0, x: -2 },
    { kind: "lobby", floor: 0, x: -1 },
    { kind: "lobby", floor: 0, x: 0 },
    { kind: "lobby", floor: 0, x: 1 },
    { kind: "shop", floor: 0, x: 2 },
    { kind: "shop", floor: 0, x: 4 },
    { kind: "elevator-shaft", floor: 0, x: -3 },
    { kind: "elevator-shaft", floor: 1, x: -3 },
    { kind: "elevator-shaft", floor: 2, x: -3 },
    { kind: "elevator-shaft", floor: 3, x: -3 },
    { kind: "elevator-shaft", floor: 4, x: -3 },
    { kind: "elevator-shaft", floor: 5, x: -3 },
    { kind: "elevator-shaft", floor: 6, x: -3 },
    { kind: "stairs", floor: 0, x: 6 },
    { kind: "stairs", floor: 1, x: 6 },
    { kind: "stairs", floor: 2, x: 6 },
    { kind: "office", floor: 1, x: -2 },
    { kind: "office", floor: 1, x: 0 },
    { kind: "office", floor: 1, x: 2 },
    { kind: "office", floor: 1, x: 4 },
    { kind: "restaurant", floor: 2, x: -2 },
    { kind: "restaurant", floor: 2, x: 1 },
    { kind: "condo", floor: 3, x: -2 },
    { kind: "condo", floor: 3, x: 0 },
    { kind: "condo", floor: 3, x: 2 },
    { kind: "condo", floor: 3, x: 4 },
    { kind: "hotel", floor: 4, x: -2 },
    { kind: "hotel", floor: 4, x: -1 },
    { kind: "hotel", floor: 4, x: 0 },
    { kind: "hotel", floor: 4, x: 1 },
    { kind: "hotel", floor: 4, x: 2 },
    { kind: "hotel", floor: 4, x: 3 },
    { kind: "hotel", floor: 4, x: 4 },
    { kind: "hotel", floor: 4, x: 5 },
    { kind: "coworking", floor: 5, x: -2 },
    { kind: "coworking", floor: 5, x: 1 },
    { kind: "data-center", floor: 5, x: 4 },
    { kind: "rooftop-garden", floor: 6, x: -2 },
    { kind: "rooftop-garden", floor: 6, x: 1 },
    { kind: "rooftop-garden", floor: 6, x: 4 },
  ];
  for (const p of placements) {
    game.placeRoom(p.kind, p.floor, p.x);
  }
  game.state.cash = 5_000_000;
  game.state.stars = 3;
  // Set tick to control day phase visualisation.
  // Tick 0 = 06:00 (start of day). MIN_PER_DAY = 1440.
  // Want morning ~8AM = 120 ticks; noon = 360; sunset ~19h = 780; night ~22h = 960; evening ~17h = 660.
  // Tick is in sim-minutes; 1440 = full day. We add 3000 base ticks so rival
  // towers have grown enough to be visible silhouettes (their logistic curve
  // midpoint is ~1500–2250).
  const phaseMap = {
    sunrise: 360,
    morning: 540,
    noon: 720,
    afternoon: 900,
    sunset: 1140,
    evening: 1200,
    night: 1320,
    midnight: 1500,
  };
  const phaseTick = phaseMap[phaseName] ?? 1140;
  game.state.tick = phaseTick + 3000;
  // Pause clock so screenshot doesn't shift.
  if (clock) clock.pause();
}, { phaseName: phase });

// Allow the renderer to react.
await page.waitForTimeout(2200);

// Optionally open the rivals panel before snapping.
if (process.argv.includes("--rivals-panel")) {
  await page.getByRole("button", { name: /Skyline/i }).first().click();
  await page.waitForTimeout(600);
}
// Optionally collapse the right-side build menu so the tower has full breathing room.
if (process.argv.includes("--collapse-build")) {
  // Click the collapse arrow inside the build-menu header.
  const arrow = page.locator(".build-menu__collapse").first();
  if (await arrow.isVisible().catch(() => false)) {
    await arrow.click();
    await page.waitForTimeout(400);
  }
}
// Optionally enable the 3D mode via the visual-options HUD toggle.
if (process.argv.includes("--mode3d")) {
  const btn = page.locator('.visual-opts__btn[title*="3D"]').first();
  if (await btn.isVisible().catch(() => false)) {
    await btn.click();
    // 3D scene needs more time to bootstrap (lazy import + WebGL init).
    await page.waitForTimeout(2500);
  }
}
// Optionally open the People (Menschen) panel before snapping.
if (process.argv.includes("--people-panel")) {
  const peopleBtn = page.getByRole("button", { name: /Menschen/i }).first();
  if (await peopleBtn.isVisible().catch(() => false)) {
    await peopleBtn.click();
    await page.waitForTimeout(400);
  }
}
// Optionally select a room (e.g. condo or hotel) to surface the room-detail pane with people.
if (process.argv.includes("--select-room")) {
  await page.evaluate(() => {
    const root = document.querySelector("#app");
    // @ts-expect-error - non-standard Vue internal
    const app = root && root.__vue_app__;
    if (!app) return;
    const stores = app.config.globalProperties.$pinia._s;
    const ui = stores.get("ui");
    const game = stores.get("game");
    if (!ui || !game) return;
    // Pick a condo if available, otherwise lobby.
    const condo = game.state.rooms.find((r) => r.kind === "condo" || r.kind === "hotel");
    if (condo) ui.selectRoom(condo.id);
  });
  await page.waitForTimeout(400);
}
await page.screenshot({ path: outPath, fullPage: false });
await browser.close();

console.log(outPath);
