#!/usr/bin/env node
// Place one row each of office / restaurant / condo / lobby on consecutive
// floors and screenshot the bottom strip of the canvas to compare them.

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { chromium } from "playwright";

const URL = process.env.DEV_URL ?? "http://localhost:5176";
const OUT = "f:/tmp/all_rooms_test.png";

mkdirSync(dirname(OUT), { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 900 },
  deviceScaleFactor: 1,
});
const page = await ctx.newPage();
page.on("console", (m) => {
  const t = m.type();
  if (t === "error") console.error(`[page:error] ${m.text()}`);
});
page.on("pageerror", (err) => console.error(`[page:exception] ${err.message}`));

await page.goto(URL, { waitUntil: "networkidle", timeout: 15_000 });
await page.waitForTimeout(1000);

await page.locator('button:has-text("Neuer Tower")').first().click();
await page.waitForTimeout(400);
await page.locator('button:has-text("starten")').first().click();
await page.waitForTimeout(2500);

// Dismiss tutorial.
for (const txt of ["Überspringen", "Schliessen", "Schließen", "Weiter"]) {
  const btn = page.locator(`button:has-text("${txt}")`).first();
  for (let i = 0; i < 5; i++) {
    if (!(await btn.isVisible().catch(() => false))) break;
    await btn.click({ timeout: 1000 }).catch(() => {});
    await page.waitForTimeout(250);
  }
}
await page.waitForTimeout(500);

const canvas = page.locator("canvas").first();
const box = await canvas.boundingBox();
if (!box) throw new Error("canvas not found");
const groundY = box.y + box.height * 0.58;
const centerX = box.x + box.width * 0.5;

// Floor offsets in screen pixels at zoom 1: each floor is FLOOR_PX=36 above
// the previous. We place a row per floor for each room kind.
async function pickKind(label) {
  const btn = page.locator(`button[aria-label^="${label}"]`).first();
  if (!(await btn.isVisible().catch(() => false))) {
    console.error(`build-menu button missing for "${label}"`);
    return false;
  }
  await btn.click();
  await page.waitForTimeout(300);
  return true;
}

async function placeRow(kindLabel, floor, dxList) {
  if (!(await pickKind(kindLabel))) return;
  const y = groundY - (floor + 0.5) * 36;
  for (const dx of dxList) {
    await page.mouse.click(centerX + dx, y);
    await page.waitForTimeout(280);
  }
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
}

// Office is 2-cell, restaurant 3-cell, condo 2-cell, lobby 1-cell.
// Spacings chosen so adjacent placements don't overlap (cell snaps).
await placeRow("Büro", 1, [-200, -130, -60, 10, 80, 150]); // 6 offices, floor 1
// Restaurant is 3 cells wide (96px world @ zoom 1), so spacings must be ≥96.
await placeRow("Restaurant", 2, [-300, -190, -80, 30, 140]);
await placeRow("Condo", 3, [-200, -130, -60, 10, 80, 150]);  // 6 condos, floor 3
// Lobby placement is restricted (ground floor / specific cells), so we place
// a few at the ground row alongside the auto-generated lobby.
await placeRow("Lobby", 0, [-180, -100, -50, 60, 130]);      // 5 lobbies, floor 0

// Wait for asset textures to fully load (sprites pop in async).
await page.waitForTimeout(2500);

// Take a SECOND screenshot at high zoom to verify the blur filter softens
// the sprites against the background.
await page.mouse.click(centerX, box.y + 60); // canvas focus
for (let i = 0; i < 18; i++) {
  await page.keyboard.press("+");
  await page.waitForTimeout(40);
}
await page.waitForTimeout(800);
await page.screenshot({
  path: "f:/tmp/all_rooms_zoomed.png",
  clip: { x: box.x + 100, y: box.y + 100, width: 1200, height: 700 },
});

// Take a default-zoom full-canvas screenshot showing all 4 placed rows
// plus the surrounding skyline context.
await page.screenshot({
  path: OUT,
  clip: { x: box.x, y: box.y, width: box.width - 320 /* hide quest panel */, height: box.height },
});
await browser.close();
console.log("wrote", OUT);
