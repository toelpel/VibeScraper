#!/usr/bin/env node
// Snaps the EventsHud with a couple of synthetic active events injected,
// so we can review the new chip design without waiting for the random roll.

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { chromium } from "playwright";

const url = process.argv.includes("--url")
  ? process.argv[process.argv.indexOf("--url") + 1]
  : "http://localhost:5174";
const outPath = process.argv.includes("--out")
  ? process.argv[process.argv.indexOf("--out") + 1]
  : `f:/tmp/events-hud-${Date.now()}.png`;

mkdirSync(dirname(outPath), { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 900 },
  deviceScaleFactor: 2,
});
// Suppress the tutorial overlay before the app even mounts.
await ctx.addInitScript(() => {
  try { localStorage.setItem("vibescraper:tutorial-done", "1"); } catch {}
});

const page = await ctx.newPage();
page.on("pageerror", (err) => console.error(`[page:exception] ${err.message}`));

await page.goto(url, { waitUntil: "networkidle", timeout: 15_000 });

// Skip the start screen entirely (no API needed) by jumping directly into
// the game session via Pinia.
await page.evaluate(() => {
  // Hide the tutorial overlay before mount so it never appears.
  try { localStorage.setItem("vibescraper:tutorial-done", "true"); } catch {}
  const root = document.querySelector("#app");
  // @ts-expect-error
  const app = root && root.__vue_app__;
  if (!app) return;
  const stores = app.config.globalProperties.$pinia._s;
  const session = stores.get("session");
  const ui = stores.get("ui");
  if (ui) {
    if (typeof ui.tutorialFinish === "function") ui.tutorialFinish();
    // Fallback for old / refactored signatures.
    if ("tutorialStep" in ui) ui.tutorialStep = -1;
  }
  if (session) session.enterGame(null, "Demo Tower");
});
await page.waitForTimeout(800);

// If the tutorial overlay is still up (init script timing), skip it.
const skipBtn = page.locator(".tutorial-card__skip").first();
if (await skipBtn.isVisible().catch(() => false)) {
  await skipBtn.click().catch(() => {});
  await page.waitForTimeout(200);
}

const debug = await page.evaluate(() => {
  const root = document.querySelector("#app");
  // @ts-expect-error
  const app = root && root.__vue_app__;
  if (!app) return { error: "no app" };
  const stores = app.config.globalProperties.$pinia._s;
  const game = stores.get("game");
  const clock = stores.get("clock");
  if (!game) return { error: "no game store" };
  if (clock) clock.pause();
  // Place a few rooms so the tower isn't empty.
  const placements = [
    { kind: "lobby", floor: 0, x: 0 },
    { kind: "lobby", floor: 0, x: 1 },
    { kind: "shop", floor: 0, x: 2 },
    { kind: "office", floor: 1, x: 0 },
    { kind: "office", floor: 1, x: 2 },
    { kind: "restaurant", floor: 2, x: 0 },
    { kind: "hotel", floor: 3, x: 0 },
    { kind: "hotel", floor: 3, x: 1 },
  ];
  for (const p of placements) game.placeRoom(p.kind, p.floor, p.x);
  game.state.tick = 1140 + 3000;
  // Inject synthetic events covering positive + negative + neutral.
  game.state.events = [
    {
      id: "demo-1",
      kind: "vip-visit",
      startTick: game.state.tick - 30,
      durationMin: 180,
      title: "VIP-Besuch",
      blurb: "Eine Berühmtheit checkt ein.",
      icon: "✨",
      incomeMul: 1.25,
      roomMul: { hotel: 1.6, restaurant: 1.4, "party-hall": 1.3 },
      severity: "positive",
    },
    {
      id: "demo-2",
      kind: "blackout",
      startTick: game.state.tick - 10,
      durationMin: 90,
      title: "Blackout",
      blurb: "Stromausfall.",
      icon: "⚡",
      incomeMul: 0.55,
      severity: "negative",
    },
  ];
  return {
    eventCount: game.state.events?.length ?? 0,
    firstId: game.state.events?.[0]?.id,
    tick: game.state.tick,
    rooms: game.state.rooms.length,
  };
});
console.log("[debug]", JSON.stringify(debug));

// Close any side panels that would obscure the bottom-right EventsHud.
await page.evaluate(() => {
  const root = document.querySelector("#app");
  // @ts-expect-error
  const app = root && root.__vue_app__;
  const stores = app?.config.globalProperties.$pinia?._s;
  const ui = stores?.get("ui");
  if (ui) {
    if ("showTenantsPanel" in ui) ui.showTenantsPanel = false;
    if ("showQuestsPanel" in ui) ui.showQuestsPanel = false;
    if ("showRivalsPanel" in ui) ui.showRivalsPanel = false;
    if ("showTechTree" in ui) ui.showTechTree = false;
  }
  const build = stores?.get("build");
  if (build) {
    if ("isOpen" in build) build.isOpen = false;
    if ("collapsed" in build) build.collapsed = true;
  }
});
// Clear toast stack so it doesn't cover the EventsHud area.
await page.evaluate(() => {
  const root = document.querySelector("#app");
  // @ts-expect-error
  const app = root && root.__vue_app__;
  const stores = app?.config.globalProperties.$pinia?._s;
  const toasts = stores?.get("toasts");
  if (toasts && Array.isArray(toasts.list)) toasts.list = [];
});
await page.waitForTimeout(800);
// Debug: where does each candidate render?
const hudInfo = await page.evaluate(() => {
  const hud = document.querySelector(".events-hud");
  const chips = document.querySelectorAll(".events-hud__chip");
  return {
    hudExists: !!hud,
    hudInnerHTML: hud ? hud.outerHTML.slice(0, 600) : null,
    chipCount: chips.length,
    bbox: hud ? (() => {
      const r = hud.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    })() : null,
  };
});
console.log("[hudInfo]", JSON.stringify(hudInfo));
// Take both a wide overview and a tight crop of the EventsHud region.
await page.screenshot({ path: outPath, fullPage: false });
const cropOut = outPath.replace(/\.png$/, "-crop.png");
const hud = await page.locator(".events-hud").first().boundingBox();
if (hud) {
  await page.screenshot({
    path: cropOut,
    clip: {
      x: Math.max(0, hud.x - 24),
      y: Math.max(0, hud.y - 24),
      width: Math.min(1600 - Math.max(0, hud.x - 24), hud.width + 48),
      height: Math.min(900 - Math.max(0, hud.y - 24), hud.height + 48),
    },
  });
  console.log("[crop]", cropOut);
} else {
  console.log("[crop] events-hud bounding box not found");
}
await browser.close();
console.log(outPath);
