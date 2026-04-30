#!/usr/bin/env node
// Capture a screenshot of the running dev server for visual review.
// Usage: node scripts/screenshot.mjs [--url <url>] [--out <path>] [--viewport 1600x900] [--wait 1200] [--scale 2]

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { chromium } from "playwright";

function parseArgs() {
  const args = process.argv.slice(2);
  const out = {
    url: "http://localhost:5173",
    outPath: `f:/tmp/vibescraper-${Date.now()}.png`,
    viewport: "1600x900",
    wait: 1200,
    fullPage: false,
    scale: 2,
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const next = args[i + 1];
    if (a === "--url") (out.url = next), i++;
    else if (a === "--out") (out.outPath = next), i++;
    else if (a === "--viewport") (out.viewport = next), i++;
    else if (a === "--wait") (out.wait = Number(next)), i++;
    else if (a === "--scale") (out.scale = Number(next)), i++;
    else if (a === "--full") out.fullPage = true;
  }
  return out;
}

const { url, outPath, viewport, wait, fullPage, scale } = parseArgs();
const [w, h] = viewport.split("x").map(Number);

mkdirSync(dirname(outPath), { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: w, height: h },
  deviceScaleFactor: scale,
});
const page = await ctx.newPage();

page.on("console", (msg) => {
  const t = msg.type();
  if (t === "error") console.error(`[page:error] ${msg.text()}`);
  else if (t === "log" || t === "info") console.log(`[page:${t}] ${msg.text()}`);
});
page.on("pageerror", (err) => console.error(`[page:exception] ${err.message}`));

try {
  await page.goto(url, { waitUntil: "networkidle", timeout: 15_000 });
} catch (err) {
  console.error(`failed to load ${url}: ${err.message}`);
  await browser.close();
  process.exit(1);
}

await page.waitForTimeout(wait);
await page.screenshot({ path: outPath, fullPage });
await browser.close();

console.log(outPath);
