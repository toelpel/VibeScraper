/**
 * Dev-only screenshot harness for the star-tier facade FX. Spins up
 * Playwright, navigates to the running dev server, creates a fresh
 * tower, and then for each (vibe × stars) combination injects a
 * deterministic GameState via the `window.__vs` dev hook and grabs a
 * PNG. Output goes to f:/tmp/vibescraper-facades-*.png.
 *
 * Run with the dev server already up: `pnpm dev` then `node scripts/screenshot-facades.mjs`.
 */
import { chromium } from "playwright";

const VIBES = ["luxe", "bohemian", "corporate", "eco", "gritty", "neutral"];

// Per-vibe room mix that pushes vibe.ts's compute toward the target. We use
// rectangular layouts spanning ~6 cells wide × 8 floors so the marquee on the
// ground floor and the crown at the top both have room to render.
//
// Each entry is [kind, count] — we stack them onto floors 1..7 and add the
// signature vibe rooms on the ground floor where appropriate.
const VIBE_RECIPES = {
  luxe:      ["hotel", "hotel", "restaurant", "shop", "cathedral", "rooftop-garden"],
  bohemian:  ["cafe", "library", "cinema", "party-hall", "coworking", "rooftop-garden"],
  corporate: ["office", "office", "data-center", "coworking", "security", "clinic"],
  eco:       ["rooftop-garden", "ev-charger", "library", "gym", "cafe", "cafe"],
  gritty:    ["warehouse", "housekeeping", "warehouse", "shop", "office", "security"],
  neutral:   ["office", "shop", "cafe", "condo", "gym", "library"],
};

function buildState(vibe, stars) {
  const recipe = VIBE_RECIPES[vibe] ?? VIBE_RECIPES.neutral;
  const rooms = [
    { id: "lobby-0", kind: "lobby", floor: 0, x: 0 },
    { id: "lobby-1", kind: "lobby", floor: 0, x: 1 },
    { id: "lobby-2", kind: "lobby", floor: 0, x: 2 },
    { id: "lobby-3", kind: "lobby", floor: 0, x: 3 },
    { id: "lobby-4", kind: "lobby", floor: 0, x: 4 },
    { id: "lobby-5", kind: "lobby", floor: 0, x: 5 },
    { id: "shaft-0", kind: "elevator-shaft", floor: 1, x: 5 },
    { id: "shaft-1", kind: "elevator-shaft", floor: 2, x: 5 },
    { id: "shaft-2", kind: "elevator-shaft", floor: 3, x: 5 },
    { id: "shaft-3", kind: "elevator-shaft", floor: 4, x: 5 },
    { id: "shaft-4", kind: "elevator-shaft", floor: 5, x: 5 },
  ];
  // Stack 2 rooms per floor across 6 floors.
  let id = 100;
  for (let f = 1; f <= 6; f++) {
    let x = 0;
    for (let i = 0; i < 2; i++) {
      const kind = recipe[((f - 1) * 2 + i) % recipe.length];
      // Rough room widths used to step x along — keeps layout dense.
      const width =
        kind === "cathedral" || kind === "cinema" || kind === "party-hall" ? 3 :
        kind === "hotel" || kind === "ev-charger" || kind === "security" || kind === "housekeeping" ? 1 :
        kind === "data-center" ? 2 :
        2;
      rooms.push({ id: `r-${id++}`, kind, floor: f, x });
      x += width;
      if (x >= 5) break;
    }
  }
  // Crown the topmost floor with the vibe-signature room when applicable.
  if (vibe === "luxe") {
    rooms.push({ id: "crown-0", kind: "cathedral", floor: 7, x: 0 });
  } else if (vibe === "bohemian") {
    rooms.push({ id: "crown-0", kind: "party-hall", floor: 7, x: 0 });
  } else if (vibe === "corporate") {
    rooms.push({ id: "crown-0", kind: "office", floor: 7, x: 0 });
    rooms.push({ id: "crown-1", kind: "office", floor: 7, x: 2 });
  } else if (vibe === "eco") {
    rooms.push({ id: "crown-0", kind: "rooftop-garden", floor: 7, x: 0 });
  } else if (vibe === "gritty") {
    rooms.push({ id: "crown-0", kind: "warehouse", floor: 7, x: 0 });
  } else {
    rooms.push({ id: "crown-0", kind: "office", floor: 7, x: 0 });
  }

  return {
    schemaVersion: 4,
    seed: 42,
    tick: 22 * 60, // 22:00 — night so the FX glow against dark sky
    stars,
    cash: 5_000_000,
    rooms,
    events: [],
    completedQuests: [],
    persons: [],
    techPoints: 5,
    unlockedNodes: [],
    starTechRewardsClaimed: [1, 2, 3, 4, 5],
    wedding: null,
    completedAt: null,
  };
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
const page = await ctx.newPage();

// Pre-mark tutorial as dismissed so it doesn't block the tower on first paint.
await ctx.addInitScript(() => {
  localStorage.setItem("vibescraper:tutorial-done", "1");
});

await page.goto("http://localhost:5173/");
await page.waitForTimeout(1500);

const newBtn = page.locator('button:has-text("NEUER TOWER")').first();
await newBtn.click();
await page.waitForTimeout(700);
const startBtn = page.locator('button:has-text("Tower starten"), button:has-text("Starten"), button:has-text("Start")').first();
if (await startBtn.count() > 0) await startBtn.click();
await page.waitForTimeout(2000);

await page.waitForFunction(() => Boolean(window.__vs?.game), null, { timeout: 5000 });

// Pause the sim + close all panels + dismiss the tutorial overlay.
await page.evaluate(() => {
  window.dispatchEvent(new KeyboardEvent("keydown", { key: " ", code: "Space" }));
  window.__vs.ui.closeTopPanel();
  window.__vs.ui.selectRoom(null);
  window.__vs.ui.selectPerson(null);
  window.__vs.ui.tutorialFinish();
  window.__vs.ui.setBuildMenuCollapsed(true);
});
await page.waitForTimeout(300);

const tasks = [];
for (const stars of [3, 4, 5]) {
  for (const vibe of VIBES) {
    tasks.push({ stars, vibe });
  }
}

async function snapshot(stars, vibe, suffix = "") {
  const state = buildState(vibe, stars);
  await page.evaluate((s) => {
    window.__vs.game.loadState(s);
    window.__vs.ui.selectRoom(null);
    window.__vs.ui.selectPerson(null);
    window.__vs.ui.closeTopPanel();
    window.__vs.ui.tutorialFinish();
    window.__vs.ui.setBuildMenuCollapsed(true);
    window.__vs.toasts.list = [];
  }, state);
  await page.waitForTimeout(900);
  await page.keyboard.press("0");
  await page.waitForTimeout(400);
  await page.evaluate(() => { window.__vs.toasts.list = []; });
  await page.waitForTimeout(150);
  const out = `f:/tmp/vibescraper-facade-${stars}-${vibe}${suffix}.png`;
  await page.screenshot({ path: out, fullPage: false });
  console.log(`[ok] ${out}`);
}

for (const { stars, vibe } of tasks) {
  await snapshot(stars, vibe);
}

// Fireworks showcase: for 3 vibes (luxe, bohemian, corporate) at 5★, fire
// the celebration FX and capture mid-show.
console.log("[firework showcase]");
for (const vibe of ["luxe", "bohemian", "corporate", "eco", "gritty"]) {
  await snapshot(5, vibe);
  await page.evaluate(() => {
    window.__vs.toasts.list = [];
    window.__vs.effects.celebrateBig(11000);
  });
  // First grab: ~1.6s in — first shells exploding, more rising.
  await page.waitForTimeout(1600);
  await page.screenshot({ path: `f:/tmp/vibescraper-fireworks-${vibe}-A.png`, fullPage: false });
  console.log(`[ok] firework-${vibe}-A`);
  // Second grab: peak of the show.
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `f:/tmp/vibescraper-fireworks-${vibe}-B.png`, fullPage: false });
  console.log(`[ok] firework-${vibe}-B`);
}

await browser.close();
console.log("done");
