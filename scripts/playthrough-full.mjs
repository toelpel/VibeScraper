#!/usr/bin/env node
// Full playthrough: builds a mini-tower with elevators, then inspects a room.
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const URL = process.env.URL || "http://localhost:5173";
const OUT_DIR = process.env.OUT_DIR || "f:/tmp/vibescraper-play3";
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

async function select(name) {
  await page.getByRole("button", { name: new RegExp(name) }).first().click();
  await page.waitForTimeout(120);
}
async function click(dx, dy) {
  await page.mouse.click(cx + dx, viewport.height * dy);
  await page.waitForTimeout(120);
}

// Ground floor shops
await select("Shop");
await click(-120, 0.78);
await click(60, 0.78);

// Elevator column
await select("Aufzug");
for (let floor = 1; floor <= 6; floor++) {
  await click(100, 0.78 - floor * 0.032);
}

// Offices
await select("Büro");
await click(-110, 0.72);
await click(-50, 0.72);
await click(10, 0.72);

// Condos
await select("Condo");
await click(-110, 0.66);
await click(-50, 0.66);

// Datacenter
await select("Datacenter");
await click(-80, 0.60);

// Cancel + run sim
await page.keyboard.press("Escape");
await page.keyboard.press("3");
await page.waitForTimeout(3500);

await page.screenshot({ path: `${OUT_DIR}/01-built.png` });

// Click on a condo to open detail pane
await page.mouse.click(cx - 110, viewport.height * 0.66);
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT_DIR}/02-detail.png` });

await browser.close();
console.log(`saved ${OUT_DIR}/01-built.png and 02-detail.png`);
