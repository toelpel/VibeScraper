/**
 * Photo-mode capture pipeline.
 *
 * Photo Mode and the auto-memory hook funnel through here so the album and
 * the manual export share one rendering path: take a base64 PNG of the
 * Pixi canvas, downsample it for storage, and stamp an Art-Deco frame onto
 * the export-quality version. Stamps live here (not in CSS) because the
 * exported PNG must include them — they can't be DOM overlays.
 */

const STAMP_HEIGHT = 88;
const STAMP_PADDING = 28;

export interface StampInfo {
  towerName: string;
  /** "Tag 87 · Sommer · Mi" */
  dateLine: string;
  vibeLabel: string;
  stars: number;
}

export interface DownscaleOptions {
  /** Max width in pixels. Aspect ratio is preserved. */
  maxWidth: number;
  /** JPEG/WEBP quality 0..1 — only honored if `format !== "png"`. */
  quality?: number;
  format?: "png" | "jpeg" | "webp";
}

/**
 * Render a base64 PNG into a smaller base64 of the given format. We default
 * to JPEG for thumbnails so 24 album entries fit under ~1.5 MB of save data.
 */
export async function downscaleDataUrl(
  src: string,
  opts: DownscaleOptions,
): Promise<string> {
  const img = await loadImage(src);
  const targetW = Math.min(opts.maxWidth, img.width);
  const ratio = targetW / img.width;
  const targetH = Math.round(img.height * ratio);
  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2d context unavailable");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, targetW, targetH);
  const fmt = opts.format ?? "jpeg";
  const mime =
    fmt === "png" ? "image/png" : fmt === "webp" ? "image/webp" : "image/jpeg";
  return canvas.toDataURL(mime, opts.quality ?? 0.82);
}

/**
 * Compose the original frame with an Art-Deco stamp band along the bottom.
 * The result is returned as a PNG data URL ready for download.
 */
export async function stampFrame(
  src: string,
  info: StampInfo,
): Promise<string> {
  const img = await loadImage(src);
  const w = img.width;
  const h = img.height + STAMP_HEIGHT;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2d context unavailable");
  ctx.drawImage(img, 0, 0);

  // Stamp band: dark surface with thin gold line on top, soft inner shadow.
  const bandY = img.height;
  const grad = ctx.createLinearGradient(0, bandY, 0, h);
  grad.addColorStop(0, "rgba(8, 10, 22, 0.94)");
  grad.addColorStop(1, "rgba(4, 6, 16, 0.98)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, bandY, w, STAMP_HEIGHT);

  // Top hairline (gold)
  ctx.strokeStyle = "rgba(245, 196, 81, 0.45)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, bandY + 0.5);
  ctx.lineTo(w, bandY + 0.5);
  ctx.stroke();

  // Left: brand "VIBESCRAPER" in display caps + small line.
  ctx.fillStyle = "#f5c451";
  ctx.font = "700 22px 'Limelight','Cinzel Decorative',serif";
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  const brandY = bandY + 36;
  ctx.fillText("VIBESCRAPER", STAMP_PADDING, brandY);
  ctx.fillStyle = "rgba(245, 245, 240, 0.7)";
  ctx.font = "500 12px 'Inter',sans-serif";
  ctx.fillText(info.dateLine, STAMP_PADDING, brandY + 22);

  // Right: tower name + star row + vibe pill.
  ctx.textAlign = "right";
  ctx.fillStyle = "#f5f5f0";
  ctx.font = "600 18px 'Inter',sans-serif";
  ctx.fillText(info.towerName, w - STAMP_PADDING, brandY);

  // Stars row + vibe label below the name.
  const stars = "★".repeat(info.stars) + "·".repeat(Math.max(0, 5 - info.stars));
  ctx.font = "500 14px 'Inter',sans-serif";
  ctx.fillStyle = "rgba(245, 196, 81, 0.85)";
  ctx.fillText(stars, w - STAMP_PADDING, brandY + 22);

  // Vibe chip — drawn to the left of the stars on the same line.
  ctx.font = "500 11px 'Inter',sans-serif";
  ctx.fillStyle = "rgba(200, 200, 195, 0.85)";
  const vibeText = info.vibeLabel.toUpperCase();
  const vibeWidth = ctx.measureText(vibeText).width;
  const starWidth = ctx.measureText(stars).width;
  ctx.fillText(
    vibeText,
    w - STAMP_PADDING - starWidth - 14 - vibeWidth + vibeWidth,
    brandY + 22,
  );

  return canvas.toDataURL("image/png");
}

/**
 * Trigger a browser download of a data URL. Mostly a thin wrapper to keep
 * the call sites compact.
 */
export function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image load failed"));
    img.src = src;
  });
}

/** Format a sim-tick to the stamp's date line: "Tag 87 · Sommer · Mi 14:30". */
export function formatStampDate(
  dayIndex: number,
  seasonLabel: string,
  weekdayShort: string,
  hour: number,
  minute: number,
): string {
  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");
  return `Tag ${dayIndex} · ${seasonLabel} · ${weekdayShort} ${hh}:${mm}`;
}
