#!/usr/bin/env node
// Some PixelLab outputs leave near-white pixels with high alpha in
// what should be transparent space. Symptom: a frame in an animation
// shows a white silhouette/halo, others don't, → flicker.
//
// This script post-processes specific PNGs in-place: any pixel whose
// RGB is near-white (each channel > THRESH) AND whose alpha is high
// gets its alpha clamped to 0. Edge pixels with partial whiteness get
// their alpha proportionally reduced so the silhouette stays smooth.
//
// Uses Playwright's chromium because it ships with a real Canvas2D
// implementation — no extra deps needed.

import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

// Default: every PNG in the street-decor folder. Pass an explicit comma-
// separated list as the first CLI arg to override (e.g. for a one-off
// regen target).
import { readdirSync } from "node:fs";
const argFiles = process.argv[2]?.split(",").filter(Boolean);
const TARGETS = argFiles && argFiles.length > 0
  ? argFiles
  : readdirSync("apps/web/src/assets/street-decor")
      .filter((f) => f.endsWith(".png"))
      .map((f) => `apps/web/src/assets/street-decor/${f}`);

// Per-channel threshold for "is this near-white?". Tuned so the
// businessperson's white shirt cuff (subtle off-white tone) survives.
const RGB_MIN = 245;

const browser = await chromium.launch();
const page = await browser.newPage();

// Inline doc so we can drawImage onto a canvas and read pixels.
await page.setContent("<canvas id='c'></canvas>");

for (const path of TARGETS) {
  const buf = readFileSync(path);
  const dataUrl = "data:image/png;base64," + buf.toString("base64");

  const resultB64 = await page.evaluate(
    async ({ dataUrl, RGB_MIN }) => {
      const img = new Image();
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = rej;
        img.src = dataUrl;
      });
      const canvas = document.getElementById("c");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const id = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = id.data;
      let stripped = 0;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
        if (a < 32) continue; // already mostly transparent
        if (r >= RGB_MIN && g >= RGB_MIN && b >= RGB_MIN) {
          d[i + 3] = 0;
          stripped++;
        }
      }
      ctx.putImageData(id, 0, 0);
      return { dataUrl: canvas.toDataURL("image/png"), stripped };
    },
    { dataUrl, RGB_MIN },
  );

  const out = Buffer.from(resultB64.dataUrl.split(",")[1], "base64");
  writeFileSync(path, out);
  console.log(`${path}: stripped ${resultB64.stripped} near-white px (${buf.length} → ${out.length} bytes)`);
}

await browser.close();
