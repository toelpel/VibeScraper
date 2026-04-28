// Generate PWA icons (192/512 + maskable 512) from a single SVG template.
// Uses Playwright (already a dev dependency) to render at exact pixel sizes.
// Run from repo root: `node scripts/generate-pwa-icons.mjs`.
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const OUT = resolve("apps/web/public/icons");
await mkdir(OUT, { recursive: true });

// Limelight-style gold "VS" tower-skyline glyph on the deep night-sky bg.
// Maskable variant adds a 12% safe-zone padding so the OS can crop a circle
// or squircle without nibbling the artwork.
function svg({ size, maskable }) {
  const pad = maskable ? size * 0.12 : 0;
  const inner = size - pad * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs>
    <radialGradient id="bg" cx="50%" cy="38%" r="70%">
      <stop offset="0%" stop-color="#2b244e"/>
      <stop offset="60%" stop-color="#0f1430"/>
      <stop offset="100%" stop-color="#07091a"/>
    </radialGradient>
    <linearGradient id="gold" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#ffe5a8"/>
      <stop offset="50%" stop-color="#f5c451"/>
      <stop offset="100%" stop-color="#b88a2a"/>
    </linearGradient>
    <linearGradient id="window" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#fff2c8"/>
      <stop offset="100%" stop-color="#f5c451"/>
    </linearGradient>
  </defs>
  <rect width="${size}" height="${size}" rx="${size * 0.18}" fill="url(#bg)"/>
  <g transform="translate(${pad} ${pad})">
    <!-- Cross-section tower silhouette (3 stepped tiers, art-deco-esque) -->
    <g fill="url(#gold)" opacity="0.95">
      <!-- base -->
      <rect x="${inner * 0.18}" y="${inner * 0.74}" width="${inner * 0.64}" height="${inner * 0.18}" rx="${inner * 0.012}"/>
      <!-- middle -->
      <rect x="${inner * 0.26}" y="${inner * 0.5}" width="${inner * 0.48}" height="${inner * 0.26}" rx="${inner * 0.012}"/>
      <!-- top -->
      <rect x="${inner * 0.36}" y="${inner * 0.28}" width="${inner * 0.28}" height="${inner * 0.24}" rx="${inner * 0.012}"/>
      <!-- spire -->
      <polygon points="${inner * 0.5},${inner * 0.14} ${inner * 0.44},${inner * 0.3} ${inner * 0.56},${inner * 0.3}"/>
    </g>
    <!-- Window grid (lit cells) -->
    <g fill="url(#window)" opacity="0.85">
      ${gridWindows({ inner })}
    </g>
    <!-- Ground line -->
    <rect x="${inner * 0.06}" y="${inner * 0.92}" width="${inner * 0.88}" height="${inner * 0.012}" fill="#3a2a1a"/>
  </g>
</svg>`;
}

function gridWindows({ inner }) {
  const cells = [];
  // tier 1 (base)
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 6; col++) {
      const x = inner * (0.22 + col * 0.095);
      const y = inner * (0.78 + row * 0.07);
      cells.push(rect(x, y, inner * 0.05, inner * 0.04));
    }
  }
  // tier 2 (mid)
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 4; col++) {
      const x = inner * (0.3 + col * 0.105);
      const y = inner * (0.54 + row * 0.07);
      cells.push(rect(x, y, inner * 0.05, inner * 0.04));
    }
  }
  // tier 3 (top)
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 2; col++) {
      const x = inner * (0.42 + col * 0.1);
      const y = inner * (0.34 + row * 0.075);
      cells.push(rect(x, y, inner * 0.05, inner * 0.04));
    }
  }
  return cells.join("");
}
function rect(x, y, w, h) {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`;
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1024, height: 1024 } });
const page = await ctx.newPage();

const variants = [
  { file: "icon-192.png", size: 192, maskable: false },
  { file: "icon-512.png", size: 512, maskable: false },
  { file: "icon-maskable-512.png", size: 512, maskable: true },
];

for (const v of variants) {
  const html = `<!doctype html><html><head><style>
    html,body{margin:0;padding:0;background:transparent}
    body{display:flex;align-items:center;justify-content:center;width:${v.size}px;height:${v.size}px}
  </style></head><body>${svg(v)}</body></html>`;
  await page.setViewportSize({ width: v.size, height: v.size });
  await page.setContent(html);
  const buf = await page.screenshot({ omitBackground: true, type: "png" });
  const out = resolve(OUT, v.file);
  await writeFile(out, buf);
  console.log(`wrote ${out} (${buf.length} bytes)`);
}

await browser.close();
