#!/usr/bin/env node
// Place rows of all 7 sprite-rendered room kinds and screenshot the strip.
// office (floor 1) / restaurant (floor 2) / condo (floor 3) / lobby (floor 0)
// + new: hotel (floor 4) / shop (floor 5) / gym (floor 6)

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { chromium } from "playwright";

const URL = process.env.DEV_URL ?? "http://localhost:5179";
const OUT = "f:/tmp/all_7_rooms.png";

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

await page.goto(URL, { waitUntil: "networkidle", timeout: 15_000 });
await page.waitForTimeout(1000);

// Recovery-code modal may pop up on first run — its primary button is
// labeled "verstanden" (lowercase). `:has-text` is case-INsensitive.
for (const txt of ["verstanden", "weiter", "schliessen", "schließen"]) {
  const btn = page.locator(`button:has-text("${txt}")`).first();
  if (await btn.isVisible().catch(() => false)) {
    await btn.click({ timeout: 1000 }).catch(() => {});
    await page.waitForTimeout(400);
  }
}

await page.locator('button:has-text("Neuer Tower")').first().click();
await page.waitForTimeout(400);
await page.locator('button:has-text("starten")').first().click();
await page.waitForTimeout(2500);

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

async function pickKind(label) {
  const btn = page.locator(`button[aria-label^="${label}"]`).first();
  if (!(await btn.isVisible().catch(() => false))) {
    // Some kinds are tech-locked at start; skip silently.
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

// Use floor 1 for the four-up row of CORE rooms (these are starter-tier).
await placeRow("Büro", 1, [-260, -180, -100, -20, 60, 140]);  // 6 offices, 2-cell each
await placeRow("Condo", 2, [-260, -180, -100, -20, 60, 140]); // 6 condos, 2-cell each
await placeRow("Lobby", 0, [-180, -120, -60, 0, 60, 120, 180]); // 7 lobbies (1-cell)
// Restaurant, hotel, shop, gym likely all need higher floors / are unlocked
// via the tech tree. Try anyway — pickKind silently skips if missing.
await placeRow("Restaurant", 3, [-200, -80, 40, 160]); // 4 restaurants, 3-cell
await placeRow("Hotel", 4, [-200, -150, -100, -50, 0, 50, 100, 150]); // 1-cell hotels
await placeRow("Shop", 5, [-200, -120, -40, 40, 120]); // 5 shops, 2-cell
await placeRow("Gym", 6, [-200, -120, -40, 40, 120]); // 5 gyms, 2-cell

await page.waitForTimeout(2500); // texture warm-up

// Wide tall crop covering all 7 rows.
await page.screenshot({
  path: OUT,
  clip: {
    x: Math.max(0, centerX - 480),
    y: Math.max(0, groundY - 7 * 36 - 40),
    width: 960,
    height: 7 * 36 + 70,
  },
});
await browser.close();
console.log("wrote", OUT);
