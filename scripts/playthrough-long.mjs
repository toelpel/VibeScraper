#!/usr/bin/env node
// Extended playthrough — place more rooms, run sim faster, capture the full
// HUD with news ticker in action.
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const URL = process.env.URL || "http://localhost:5173";
const OUT_DIR = process.env.OUT_DIR || "f:/tmp/vibescraper-play2";
mkdirSync(OUT_DIR, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 900 },
  deviceScaleFactor: 2,
});
const page = await ctx.newPage();
page.on("console", (msg) => {
  if (msg.type() === "error") console.error("[err]", msg.text());
});

await page.goto(URL, { waitUntil: "networkidle" });
await page.waitForTimeout(1200);

await page.getByRole("button", { name: /Neuer Tower/ }).click();
await page.waitForTimeout(300);
await page.getByRole("button", { name: /^starten$/i }).click();
await page.waitForTimeout(1500);

const viewport = page.viewportSize();
const cx = viewport.width / 2;

// Place a bunch of rooms across a few floors
async function place(kind, clicks) {
  await page.getByRole("button", { name: new RegExp(kind) }).first().click();
  for (const [dx, dy] of clicks) {
    await page.mouse.click(cx + dx, viewport.height * dy);
    await page.waitForTimeout(120);
  }
}

await place("Büro", [
  [-120, 0.65],
  [-50, 0.65],
  [20, 0.65],
  [90, 0.65],
]);
await place("Condo", [
  [-120, 0.54],
  [-50, 0.54],
  [20, 0.54],
]);
await place("Shop", [
  [-120, 0.75],
  [50, 0.75],
]);
await place("Treppe", [[-130, 0.65]]);

// Escape to cancel build mode
await page.keyboard.press("Escape");

// Switch to 9x speed to get news ticker triggering
await page.keyboard.press("3");
await page.waitForTimeout(5000);

await page.screenshot({ path: `${OUT_DIR}/full-v3.png` });
await browser.close();
console.log(`saved ${OUT_DIR}/full-v3.png`);
