#!/usr/bin/env node
// Visual verification for the new sprite-rendered office room.
// Flow: New tower → starten → Büro select → place 3 offices in a row at
// floor 1 → screenshot the bottom strip of the canvas (where they sit) at
// 4× crop so we can read the sprites.

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { chromium } from "playwright";

const URL = process.env.DEV_URL ?? "http://localhost:5175";
const OUT = "f:/tmp/office_sprite_test.png";

mkdirSync(dirname(OUT), { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 900 },
  deviceScaleFactor: 1,
});
const page = await ctx.newPage();
page.on("console", (msg) => {
  const t = msg.type();
  if (t === "error" || t === "warning") console.error(`[page:${t}] ${msg.text()}`);
});
page.on("pageerror", (err) => console.error(`[page:exception] ${err.message}`));

await page.goto(URL, { waitUntil: "networkidle", timeout: 15_000 });
await page.waitForTimeout(1000);

// Open new-tower dialog → starten.
await page.locator('button:has-text("Neuer Tower")').first().click();
await page.waitForTimeout(400);
await page.locator('button:has-text("starten")').first().click();
await page.waitForTimeout(2500);

// Dismiss tutorial if visible.
for (const txt of ["Überspringen", "Schliessen", "Schließen", "Weiter"]) {
  const btn = page.locator(`button:has-text("${txt}")`).first();
  for (let i = 0; i < 5; i++) {
    if (!(await btn.isVisible().catch(() => false))) break;
    await btn.click({ timeout: 1000 }).catch(() => {});
    await page.waitForTimeout(250);
  }
}
await page.waitForTimeout(600);

// Select office.
await page.locator('button[aria-label^="Büro"]').first().click();
await page.waitForTimeout(400);

// Place 3 offices side-by-side at floor 1. Office is 2 cells wide × 1
// floor; CELL_PX=32, FLOOR_PX=36. Floor 1 center ≈ groundY - 1.5*FLOOR_PX.
// We click at three increasingly-right positions to get a nice row.
const canvas = page.locator("canvas").first();
const box = await canvas.boundingBox();
if (!box) throw new Error("canvas not found");
const groundY = box.y + box.height * 0.58;
const floor1Y = groundY - 54;
const centerX = box.x + box.width * 0.5;
// Place 6 offices side-by-side to surface per-instance variation —
// wall colors, plant presence (~70%), tint shifts, and 2px x-jitter
// should produce visibly different rooms across the row.
for (const dx of [-200, -130, -60, 10, 80, 150]) {
  await page.mouse.click(centerX + dx, floor1Y);
  await page.waitForTimeout(350);
}

// Cancel build mode and let the layout settle.
await page.keyboard.press("Escape");
await page.waitForTimeout(800);

// Take a tightly cropped screenshot of the bottom strip where the offices
// sit, scaled up so the small sprites read clearly. Crop region: 700px wide,
// 200px tall, centered horizontally on placement column, anchored to the
// ground row.
const clip = {
  x: Math.max(0, centerX - 450),
  y: Math.max(0, floor1Y - 80),
  width: 900,
  height: 200,
};
await page.screenshot({ path: OUT, clip });
await browser.close();
console.log("wrote", OUT);
