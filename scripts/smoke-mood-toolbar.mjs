#!/usr/bin/env node
// Smoke screenshots for the new icon toolbar + mood overlay.
// Variants:
//   1) Tutorial dismissed, build menu open, mood OFF — shows the new icon grid.
//   2) Same scene, mood ON — verifies the heatmap tints rooms.

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { chromium } from "playwright";

const URL = "http://localhost:5176";
const OUT_DIR = "f:/tmp";

mkdirSync(OUT_DIR, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 900 },
  deviceScaleFactor: 2,
});
const page = await ctx.newPage();

page.on("console", (m) => {
  if (m.type() === "error") console.error(`[page:error] ${m.text()}`);
});

await page.addInitScript(() => {
  // Skip tutorial completely.
  localStorage.setItem("vibescraper:tutorial-done", "1");
});

await page.goto(URL, { waitUntil: "networkidle", timeout: 15_000 });
await page.getByRole("button", { name: /Neuer Tower/i }).first().click();
await page.waitForTimeout(300);
await page.getByRole("button", { name: /starten/i }).click();
await page.waitForTimeout(2000);

// Populate a varied tower so mood overlay has signal.
await page.evaluate(() => {
  const root = document.querySelector("#app");
  // @ts-expect-error - non-standard
  const app = root && root.__vue_app__;
  if (!app) return;
  const stores = app.config.globalProperties.$pinia._s;
  const game = stores.get("game");
  const clock = stores.get("clock");
  if (!game) return;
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
    { kind: "hotel", floor: 4, x: 0 },
    { kind: "hotel", floor: 4, x: 2 },
    { kind: "coworking", floor: 5, x: -2 },
    { kind: "rooftop-garden", floor: 5, x: 1 },
  ];
  for (const p of placements) game.placeRoom(p.kind, p.floor, p.x);
  game.state.cash = 5_000_000;
  game.state.stars = 3;
  game.state.tick = 1140 + 3000;
  if (clock) clock.pause();
});

await page.waitForTimeout(2200);

// Variant 1: mood OFF — shows the new icon toolbar layout.
await page.screenshot({ path: `${OUT_DIR}/smoke-toolbar-no-mood.png`, fullPage: false });
console.log(`${OUT_DIR}/smoke-toolbar-no-mood.png`);

// Variant 2: enable mood via M hotkey, snap again.
await page.keyboard.press("KeyM");
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT_DIR}/smoke-mood-on.png`, fullPage: false });
console.log(`${OUT_DIR}/smoke-mood-on.png`);

await browser.close();
