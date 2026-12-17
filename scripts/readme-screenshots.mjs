#!/usr/bin/env node
// Regenerates the screenshots in docs/screenshots/ that the README shows.
//
//   pnpm --filter @vibescraper/shared build
//   pnpm --filter @vibescraper/web dev -- --port 5183      (in another shell)
//   URL=http://localhost:5183 node scripts/readme-screenshots.mjs
//
// Instead of clicking a tower together, it loads a hand-laid 5★ showcase tower
// through the dev-only `window.__vs` hook (see apps/web/src/main.ts).
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { createInitialState, ROOM_SPECS, TECH_NODES } from "../packages/shared/dist/index.js";

const URL = process.env.URL || "http://localhost:5173";
const OUT = process.env.OUT_DIR || "docs/screenshots";
mkdirSync(OUT, { recursive: true });

const WIDTH = 20;
/** Three elevator columns, so the showcase tower does not drown in queues. */
const SHAFTS = [3, 10, 16];

/** Fill [from, to) on `floor` with `kinds`, cycling; pad leftovers with `filler`. */
function pack(rooms, floor, from, to, kinds, filler) {
  let x = from;
  let i = 0;
  let misses = 0;
  while (x < to) {
    const kind = kinds[i % kinds.length];
    const spec = ROOM_SPECS[kind];
    if (!spec) throw new Error(`unknown room kind ${kind}`);
    if (x + spec.width <= to) {
      rooms.push({ id: `r${rooms.length}`, kind, floor, x });
      x += spec.width;
      misses = 0;
    } else if (++misses > kinds.length) {
      rooms.push({ id: `r${rooms.length}`, kind: filler, floor, x });
      x += ROOM_SPECS[filler].width;
      misses = 0;
    }
    i++;
  }
}

function showcaseRooms() {
  const rooms = [];
  const floors = {
    "-2": [["parking", "wine-cellar", "laundry", "storage"], ["speakeasy", "workshop", "boiler-room", "storage"]],
    "-1": [["parking", "storage", "wine-cellar"], ["speakeasy", "laundry", "workshop", "storage"]],
    1: [["restaurant", "shop", "cafe"], ["shop", "restaurant", "cafe"]],
    2: [["office", "coworking"], ["data-center", "office"]],
    3: [["coworking", "office"], ["office", "podcast-studio"]],
    4: [["office", "data-center"], ["coworking", "office"]],
    5: [["clinic", "library", "gym"], ["library", "gym", "clinic"]],
    6: [["condo"], ["condo"]],
    7: [["condo"], ["condo"]],
    8: [["condo"], ["condo"]],
    9: [["yoga-studio", "hotel"], ["hotel"]],
    10: [["hotel"], ["yoga-studio", "hotel"]],
    11: [["rooftop-bar", "art-gallery"], ["art-gallery", "rooftop-bar"]],
    12: [["rooftop-garden"], ["rooftop-garden"]],
  };
  for (const [f, [left, right]] of Object.entries(floors)) {
    const floor = Number(f);
    const filler = floor < 0 ? "stairs" : "hotel";
    const segments = [[0, SHAFTS[0]], [SHAFTS[0] + 1, SHAFTS[1]], [SHAFTS[1] + 1, SHAFTS[2]], [SHAFTS[2] + 1, WIDTH]];
    segments.forEach(([from, to], i) => pack(rooms, floor, from, to, i % 2 ? right : left, filler));
  }
  for (let x = 0; x < WIDTH; x++) {
    if (!SHAFTS.includes(x)) rooms.push({ id: `r${rooms.length}`, kind: "lobby", floor: 0, x });
  }
  for (const x of SHAFTS) {
    for (let floor = -2; floor <= 12; floor++) {
      rooms.push({ id: `r${rooms.length}`, kind: "elevator-shaft", floor, x });
    }
  }
  // The crown: two-storey halls on the roof.
  rooms.push({ id: `r${rooms.length}`, kind: "cathedral", floor: 13, x: 0 });
  rooms.push({ id: `r${rooms.length}`, kind: "cinema", floor: 13, x: 7 });
  rooms.push({ id: `r${rooms.length}`, kind: "party-hall", floor: 13, x: 13 });
  return rooms;
}

function showcaseState(hour) {
  const base = createInitialState(4242);
  const day = 24;
  return {
    ...base,
    tick: day * 1440 + Math.round(hour * 60),
    stars: 5,
    cash: 48_250_000,
    rooms: showcaseRooms(),
    techPoints: 12,
    unlockedNodes: TECH_NODES.map((n) => n.id),
    starTechRewardsClaimed: [1, 2, 3, 4, 5],
  };
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => localStorage.setItem("vibescraper:tutorial-done", "1"));
const page = await ctx.newPage();
page.on("console", (m) => m.type() === "error" && console.error("[page]", m.text()));
page.on("pageerror", (e) => console.error("[page]", e.message));

await page.goto(URL, { waitUntil: "networkidle" });
await page.waitForTimeout(2500);
await page.screenshot({ path: `${OUT}/start-screen.png` });

await page.getByText("Szenarien").first().click();
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/scenarios.png` });
await page.keyboard.press("Escape");
await page.waitForTimeout(400);

await page.getByText("Neuer Tower").click();
await page.getByRole("button", { name: "starten" }).click();
await page.waitForFunction(() => Boolean(window.__vs?.game));
await page.waitForTimeout(800);

async function loadTower(hour) {
  await page.evaluate((state) => {
    window.__vs.game.loadState(state);
    window.__vs.ui.tutorialFinish?.();
    window.__vs.ui.closeTopPanel?.();
  }, showcaseState(hour));
  await page.waitForTimeout(600);
  await page.keyboard.press("0"); // frame the whole tower
  await page.keyboard.press("1"); // normal speed so people move
  await page.waitForTimeout(5000);
  await clearToasts();
}

/** Achievement and warning toasts would cover half of the picture. */
async function clearToasts() {
  await page.evaluate(() => {
    const t = window.__vs.toasts;
    for (const item of [...t.list]) t.dismiss(item.id);
  });
  await page.waitForTimeout(700);
}

await loadTower(11);
await page.screenshot({ path: `${OUT}/tower-day.png` });

await loadTower(19.6);
await page.screenshot({ path: `${OUT}/tower-dusk.png` });

// Close-up on the interiors.
const box = await page.locator("canvas").first().boundingBox();
await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
for (let i = 0; i < 4; i++) {
  await page.mouse.wheel(0, -240);
  await page.waitForTimeout(150);
}
await page.waitForTimeout(1500);
await clearToasts();
await page.screenshot({ path: `${OUT}/interiors.png` });

await page.keyboard.press("t");
await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}/tech-tree.png` });

await browser.close();
console.log(`screenshots written to ${OUT}/`);
