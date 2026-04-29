#!/usr/bin/env node
import { chromium } from "playwright";

const URL = process.env.DEV_URL ?? "http://localhost:5175";

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
const page = await ctx.newPage();
page.on("console", (m) => {
  if (m.text().includes("ReadPixels")) return;
  console.log(`[${m.type()}]`, m.text().substring(0, 300));
});
page.on("pageerror", (e) => console.log("[err]", e.message));

await page.goto(URL, { waitUntil: "networkidle" });
await page.waitForTimeout(1000);

// Probe the import.meta.glob result via a tiny inline module
const probe = await page.evaluate(async () => {
  try {
    const mod = await import(
      /* @vite-ignore */ "/src/pixi/street-decor-asset-loader.ts"
    );
    return {
      hasAssets: mod.hasDecorAssets(),
      total: mod.getDecorAssetsForSeason("tree", "all").length
        + mod.getDecorAssetsForSeason("lamp", "all").length
        + mod.getDecorAssetsForSeason("bus_stop", "all").length
        + mod.getDecorAssetsForSeason("pedestrian", "all").length
        + mod.getDecorAssetsForSeason("hydrant", "all").length
        + mod.getDecorAssetsForSeason("bench", "all").length
        + mod.getDecorAssetsForSeason("trash_bin", "all").length
        + mod.getDecorAssetsForSeason("bicycle_rack", "all").length,
      trees: mod.getDecorAssetsForSeason("tree", "summer").map((a) => a.id),
      lamps: mod.getDecorAssetsForSeason("lamp", "all").map((a) => a.id),
      pedestrians: mod.getDecorAssetsForSeason("pedestrian", "all").map((a) => a.id),
    };
  } catch (e) {
    return { error: e.message };
  }
});
console.log("--- decor loader state ---");
console.log(JSON.stringify(probe, null, 2));

await browser.close();
