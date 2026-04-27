import {
  BoxGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
} from "three";
import type { RoomKind } from "@vibescraper/shared";

/**
 * Room interior decoration for the 3D diorama view.
 *
 * Each room kind gets a hand-tuned set of low-poly "furniture" boxes that
 * read from a far orbit camera (no micro detail), but enough zones + branded
 * planes to feel like a real space when the player zooms in.
 *
 * Coordinates are local to a room group whose origin sits at the room's
 * geometric center. Floor is at -h/2; back wall at -d/2; open front at +d/2.
 *
 * Branding signs are simple emissive PlaneGeometries colored by a deterministic
 * FNV-1a hash of the roomId — no text textures (overkill at this zoom).
 */

// ---------------------------------------------------------------------------
// Brand pools — deterministically picked from roomId so each restaurant /
// shop / lobby has a stable name across renders without changing room.id.
// ---------------------------------------------------------------------------

const RESTAURANT_BRANDS = ["BISTRO", "TRATTORIA", "RAMEN", "OSTERIA", "GRILL", "SUSHI", "TACO"] as const;
const SHOP_BRANDS = ["TREND & CO", "URBAN", "MODE", "BLOOM", "STAPLE", "PLAY", "PEAK"] as const;
const BRAND_COLORS = [
  0xff6a8a, // pink
  0xf5c451, // gold
  0x6aa8ff, // blue
  0x9de6a8, // mint
  0xff9050, // amber
  0xc4a8ff, // lilac
  0xe8615a, // coral
] as const;

/** FNV-1a 32-bit hash over a string — fast, deterministic, no deps. */
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return h >>> 0;
}

function pick<T>(arr: readonly T[], hash: number, salt: number): T {
  return arr[(hash ^ salt) % arr.length] as T;
}

// ---------------------------------------------------------------------------
// Material factory: tiny pool keeps GC noise down across hundreds of rooms.
// MeshStandardMaterial constructor is cheap enough; we just don't bother
// caching since each room has its own scale/depth and disposes together.
// ---------------------------------------------------------------------------

function mat(color: number, emissive: number = 0x000000, ei: number = 0, roughness: number = 0.8): MeshStandardMaterial {
  return new MeshStandardMaterial({ color, emissive, emissiveIntensity: ei, roughness });
}

function basic(color: number, opacity: number = 1, transparent: boolean = false): MeshBasicMaterial {
  return new MeshBasicMaterial({ color, transparent, opacity, side: DoubleSide, depthWrite: !transparent });
}

// ---------------------------------------------------------------------------
// Helpers used by every room kind
// ---------------------------------------------------------------------------

function box(
  group: Group,
  width: number,
  height: number,
  depth: number,
  x: number,
  y: number,
  z: number,
  m: MeshStandardMaterial | MeshBasicMaterial,
): Mesh {
  const b = new Mesh(new BoxGeometry(width, height, depth), m);
  b.position.set(x, y + height / 2, z);
  b.castShadow = true;
  b.receiveShadow = true;
  group.add(b);
  return b;
}

function plane(group: Group, width: number, height: number, x: number, y: number, z: number, m: MeshBasicMaterial | MeshStandardMaterial): Mesh {
  const p = new Mesh(new PlaneGeometry(width, height), m);
  p.position.set(x, y, z);
  group.add(p);
  return p;
}

/**
 * Branded sign — small emissive plane with a contrasting frame box. The frame
 * gives the sign physical presence even at distant orbit; the emissive plane
 * carries the brand color.
 */
function brandSign(group: Group, w: number, h: number, x: number, y: number, z: number, color: number): void {
  // Frame backing
  box(group, w + 0.06, h + 0.06, 0.04, x, y - h / 2, z - 0.02, mat(0x0a0e18, 0x000000, 0, 0.85));
  // Emissive plate
  box(group, w, h, 0.02, x, y - h / 2, z, mat(color, color, 1.1, 0.4));
}

/** Topfpflanze: dark soil pot + green leaves block on top. */
function plant(group: Group, x: number, y: number, z: number, scale: number = 1): void {
  box(group, 0.22 * scale, 0.18 * scale, 0.22 * scale, x, y, z, mat(0x4a2820, 0x000000, 0, 0.95)); // pot
  box(group, 0.32 * scale, 0.42 * scale, 0.32 * scale, x, y + 0.18 * scale, z, mat(0x3a8a4a, 0x000000, 0, 0.9));
  box(group, 0.18 * scale, 0.18 * scale, 0.18 * scale, x, y + 0.6 * scale, z, mat(0x5aa86a, 0x000000, 0, 0.9));
}

/** Hanging pendant lamp — short rod + glowing shade. */
function pendant(group: Group, x: number, ceilY: number, z: number, color: number = 0xff9050): void {
  box(group, 0.04, 0.4, 0.04, x, ceilY - 0.4, z, mat(0x2a2a30));
  box(group, 0.28, 0.18, 0.28, x, ceilY - 0.6, z, mat(color, color, 1.0, 0.4));
}

/** Curtain hint — vertical slim boxes against the back wall. */
function curtains(group: Group, w: number, h: number, backZ: number, floorY: number, color: number): void {
  const folds = Math.max(4, Math.floor(w / 0.3));
  for (let i = 0; i < folds; i++) {
    const fx = -w / 2 + 0.15 + (i + 0.5) * ((w - 0.3) / folds);
    const fh = h * 0.55;
    box(group, 0.08, fh, 0.04, fx, floorY + h * 0.4, backZ + 0.02, mat(color, 0x000000, 0, 0.95));
  }
}

// ===========================================================================
// Per-room decorators
// ===========================================================================

function decorateOffice(group: Group, w: number, h: number, _d: number, hash: number, floorY: number, frontZ: number, backZ: number, ceilY: number): void {
  // Desk cluster: 2 rows facing each other when the room is wide enough.
  const cols = Math.max(2, Math.min(6, Math.floor(w / 1.2)));
  const twoRows = w > 4.5;
  const deskMat = mat(0x3a4258, 0x000000, 0, 0.7);
  const monitorMat = mat(0x0a0e18, 0xcfe4ff, 0.6, 0.5);
  const chairMat = mat(0x202028, 0x000000, 0, 0.85);

  const rows = twoRows ? 2 : 1;
  for (let r = 0; r < rows; r++) {
    const rz = twoRows ? backZ + 0.4 + r * 0.95 : backZ + 0.55;
    for (let i = 0; i < cols; i++) {
      const dx = -w / 2 + (w / (cols + 1)) * (i + 1);
      // Desk top + leg slab
      box(group, 0.85, 0.05, 0.5, dx, floorY + 0.45, rz, deskMat);
      box(group, 0.78, 0.4, 0.06, dx, floorY + 0.05, rz - 0.18, deskMat);
      // Monitor
      box(group, 0.5, 0.32, 0.05, dx, floorY + 0.55, rz - 0.18, monitorMat);
      // Chair (small box facing the desk row inward)
      const chairZ = twoRows ? (r === 0 ? rz + 0.32 : rz - 0.32) : rz + 0.32;
      box(group, 0.32, 0.4, 0.32, dx, floorY + 0.05, chairZ, chairMat);
    }
  }

  // Cubicle dividers between desks (only if multi-col single row, keeps it readable).
  if (!twoRows && cols >= 3) {
    const dividerMat = mat(0xb8b0a4, 0x000000, 0, 0.95);
    for (let i = 1; i < cols; i++) {
      const dx = -w / 2 + (w / (cols + 1)) * i + (w / (cols + 1)) * 0.5;
      box(group, 0.04, 0.7, 0.5, dx, floorY + 0.05, backZ + 0.55, dividerMat);
    }
  }

  // Standing lamp in a corner
  box(group, 0.12, 1.4, 0.12, w / 2 - 0.3, floorY + 0.05, frontZ - 0.3, mat(0x2a2a30));
  box(group, 0.36, 0.18, 0.36, w / 2 - 0.3, floorY + 1.45, frontZ - 0.3, mat(0xfff0c0, 0xfff0c0, 0.8, 0.4));

  // Wall art — small emissive plane on the back wall, color from hash
  const artColor = pick(BRAND_COLORS, hash, 13);
  brandSign(group, Math.min(0.9, w * 0.22), 0.55, -w * 0.32, ceilY - 0.55, backZ - 0.08, artColor);

  // Plants in two corners
  plant(group, -w / 2 + 0.3, floorY + 0.05, frontZ - 0.3);
  if (w > 3) plant(group, w / 2 - 0.7, floorY + 0.05, backZ + 0.3, 0.85);

  // Conference room glass wall: a transparent blue-tinted plane on one side
  // when the office is wide enough to sustain a sub-room.
  if (w > 5) {
    const glassMat = new MeshStandardMaterial({
      color: 0x7ad3ff,
      emissive: 0x6aa8ff,
      emissiveIntensity: 0.08,
      transparent: true,
      opacity: 0.22,
      roughness: 0.1,
      metalness: 0.1,
    });
    plane(group, 1.6, h - 0.4, w / 2 - 1.4, floorY + h / 2, backZ + 1.6, glassMat);
    // Conference table behind glass
    box(group, 1.0, 0.05, 0.5, w / 2 - 0.7, floorY + 0.45, backZ + 0.5, mat(0x6a5040));
  }
}

function decorateCondo(group: Group, w: number, h: number, _d: number, hash: number, floorY: number, frontZ: number, backZ: number, ceilY: number): void {
  // Room split: living zone (left) | bedroom zone (right) | kitchen strip (back).
  const splitX = -w * 0.05;
  // Soft divider wall (low, half-height)
  box(group, 0.06, h * 0.45, 0.7, splitX, floorY + 0.05, backZ + 0.5, mat(0xb8a888, 0x000000, 0, 0.95));

  // --- Living zone (left of split) ---
  // Couch (L-shape hint: long base + arm)
  const couchMat = mat(0x40384a, 0x000000, 0, 0.85);
  box(group, w * 0.4, 0.35, 0.55, -w * 0.28, floorY + 0.05, backZ + 0.5, couchMat);
  box(group, w * 0.4, 0.35, 0.18, -w * 0.28, floorY + 0.4, backZ + 0.2, couchMat); // back rest
  box(group, 0.18, 0.45, 0.55, -w * 0.45, floorY + 0.05, backZ + 0.5, couchMat); // arm
  // Coffee table
  box(group, w * 0.22, 0.06, 0.35, -w * 0.28, floorY + 0.32, frontZ - 0.55, mat(0x3a2820));
  // TV on the back wall
  box(group, 0.9, 0.5, 0.06, -w * 0.28, floorY + h * 0.55, backZ - 0.04, mat(0x0a0e18, 0x6aa8ff, 0.7, 0.4));
  // Rug
  plane(group, w * 0.4, 0.6, -w * 0.28, floorY + 0.012, backZ + 0.6, basic(pick([0x6a4a3a, 0x4a3a5a, 0x3a5a4a], hash, 7), 0.95, true));

  // --- Bedroom zone (right of split) ---
  const bedMat = mat(0xe8d8a8);
  const sheetMat = mat(0xfff0c0);
  box(group, w * 0.32, 0.3, 0.7, w * 0.25, floorY + 0.05, backZ + 0.55, bedMat); // mattress
  box(group, w * 0.32, 0.08, 0.7, w * 0.25, floorY + 0.35, backZ + 0.55, sheetMat); // bedding
  box(group, w * 0.18, 0.12, 0.2, w * 0.18, floorY + 0.43, backZ + 0.3, mat(0xffe8c0)); // pillow
  // Headboard
  box(group, w * 0.34, 0.55, 0.08, w * 0.25, floorY + 0.05, backZ + 0.18, mat(0x6a5040));
  // Nightstand + lamp
  box(group, 0.28, 0.4, 0.28, w * 0.45, floorY + 0.05, backZ + 0.5, mat(0x4a3a28));
  box(group, 0.18, 0.18, 0.18, w * 0.45, floorY + 0.45, backZ + 0.5, mat(0xffd097, 0xffd097, 0.9, 0.4));

  // --- Kitchen strip (back wall, left half) ---
  const kitchenMat = mat(0x2a2a36, 0x000000, 0, 0.7);
  const cabinetMat = mat(0xc8a878, 0x000000, 0, 0.8);
  for (let i = 0; i < 4; i++) {
    const kx = -w / 2 + 0.4 + i * 0.45;
    if (kx > splitX - 0.2) break;
    box(group, 0.38, 0.45, 0.3, kx, floorY + 0.05, backZ + 0.18, kitchenMat);
    // Upper cabinet
    box(group, 0.38, 0.28, 0.22, kx, ceilY - 0.45, backZ + 0.14, cabinetMat);
  }

  // Plants — two corners
  plant(group, -w / 2 + 0.3, floorY + 0.05, frontZ - 0.3, 0.9);
  plant(group, w / 2 - 0.3, floorY + 0.05, frontZ - 0.3, 0.85);
  // Lavender accent (purple plant) near bedroom
  if (w > 3) plant(group, w * 0.42, floorY + 0.05, frontZ - 0.5, 0.7);
}

function decorateRestaurant(group: Group, w: number, h: number, _d: number, hash: number, floorY: number, frontZ: number, backZ: number, ceilY: number): void {
  // Brand sign on the back wall (e.g. "BISTRO 7")
  const brand = pick(RESTAURANT_BRANDS, hash, 1);
  const num = (hash % 90) + 1;
  void brand; void num; // names live in the abstract; sign color is enough
  const signColor = pick(BRAND_COLORS, hash, 3);
  brandSign(group, Math.min(2.0, w * 0.5), 0.45, 0, ceilY - 0.5, backZ - 0.06, signColor);

  // Bar counter at front
  const barMat = mat(0x4a2818, 0x000000, 0, 0.7);
  const barTopMat = mat(0xa07252, 0x000000, 0, 0.6);
  box(group, w * 0.7, 0.85, 0.35, 0, floorY + 0.05, frontZ - 0.4, barMat);
  box(group, w * 0.72, 0.06, 0.4, 0, floorY + 0.9, frontZ - 0.4, barTopMat);
  // Bar stools
  const stools = Math.max(2, Math.floor(w * 0.7 / 0.6));
  for (let i = 0; i < stools; i++) {
    const sx = -w * 0.32 + (i + 0.5) * (w * 0.64 / stools);
    box(group, 0.22, 0.55, 0.22, sx, floorY + 0.05, frontZ - 0.7, mat(0x2a1810));
    box(group, 0.3, 0.06, 0.3, sx, floorY + 0.6, frontZ - 0.7, mat(0xc8a878));
  }

  // Tables in 1-2 rows behind the bar
  const tables = Math.max(2, Math.floor(w / 1.4));
  for (let i = 0; i < tables; i++) {
    const tx = -w / 2 + (w / (tables + 1)) * (i + 1);
    box(group, 0.5, 0.05, 0.5, tx, floorY + 0.45, backZ + 0.7, mat(0x6a5040));
    box(group, 0.08, 0.45, 0.08, tx, floorY + 0.05, backZ + 0.7, mat(0x4a3a28));
    // Two facing chairs
    box(group, 0.28, 0.4, 0.28, tx - 0.45, floorY + 0.05, backZ + 0.7, mat(0x202028));
    box(group, 0.28, 0.4, 0.28, tx + 0.45, floorY + 0.05, backZ + 0.7, mat(0x202028));
    // Pendant lamp above each table
    pendant(group, tx, ceilY - 0.05, backZ + 0.7, 0xff9050);
  }

  // Hanging plants from ceiling at edges
  plant(group, -w / 2 + 0.4, ceilY - 0.55, backZ + 0.4, 0.7);
  plant(group, w / 2 - 0.4, ceilY - 0.55, backZ + 0.4, 0.7);
}

function decorateShop(group: Group, w: number, h: number, _d: number, hash: number, floorY: number, frontZ: number, backZ: number, ceilY: number): void {
  // Brand sign
  const signColor = pick(BRAND_COLORS, hash, 5);
  brandSign(group, Math.min(2.2, w * 0.55), 0.5, 0, ceilY - 0.55, backZ - 0.06, signColor);

  // Back wall display shelves (2 levels)
  box(group, w * 0.85, 0.05, 0.35, 0, floorY + 0.55, backZ + 0.25, mat(0x6a5040));
  box(group, w * 0.85, 0.05, 0.35, 0, floorY + 1.0, backZ + 0.25, mat(0x6a5040));
  box(group, w * 0.85, 0.05, 0.35, 0, floorY + 1.45, backZ + 0.25, mat(0x6a5040));
  // Items on shelves
  const items = Math.max(4, Math.floor(w / 0.45));
  const itemColors = [0xe8615a, 0xf5c451, 0x9de6a8, 0x6aa8ff, 0xc4a8ff, 0xff9050];
  for (let lvl = 0; lvl < 3; lvl++) {
    const ly = floorY + 0.6 + lvl * 0.45;
    for (let i = 0; i < items; i++) {
      const ix = -w * 0.4 + i * (w * 0.8 / Math.max(1, items - 1));
      const c = itemColors[(i + lvl + (hash >>> (lvl * 3))) % itemColors.length] as number;
      box(group, 0.16, 0.28, 0.16, ix, ly, backZ + 0.25, mat(c));
    }
  }

  // Center display table
  box(group, w * 0.5, 0.45, 0.7, 0, floorY + 0.05, 0, mat(0x4a3a28));
  box(group, w * 0.5, 0.05, 0.7, 0, floorY + 0.5, 0, mat(0x8a6850));
  // Folded items on the center table
  for (let i = 0; i < 3; i++) {
    const fx = -w * 0.18 + i * w * 0.18;
    const c = itemColors[(i + (hash >>> 4)) % itemColors.length] as number;
    box(group, w * 0.12, 0.1, 0.3, fx, floorY + 0.55, 0, mat(c));
  }

  // Mannequin trio at the front (vertical box stacks)
  const mannequinSkin = 0xe8c8a8;
  for (let i = 0; i < 3; i++) {
    const mx = -w * 0.32 + i * w * 0.32;
    // Base
    box(group, 0.18, 0.04, 0.18, mx, floorY + 0.05, frontZ - 0.5, mat(0x2a2a30));
    // Body (slim torso)
    const torsoColor = pick(BRAND_COLORS, hash, 17 + i * 3);
    box(group, 0.32, 0.7, 0.22, mx, floorY + 0.1, frontZ - 0.5, mat(torsoColor));
    // Head ball
    box(group, 0.22, 0.22, 0.22, mx, floorY + 0.85, frontZ - 0.5, mat(mannequinSkin));
  }

  // Cash counter
  box(group, 0.6, 0.7, 0.5, w / 2 - 0.5, floorY + 0.05, frontZ - 0.4, mat(0x3a2820));
  box(group, 0.3, 0.18, 0.2, w / 2 - 0.5, floorY + 0.78, frontZ - 0.45, mat(0x0a0e18, 0x9de6a8, 0.6, 0.4));
}

function decorateHotel(group: Group, w: number, h: number, _d: number, hash: number, floorY: number, frontZ: number, backZ: number, ceilY: number): void {
  // Curtains across back wall — color from hash
  const curtainColor = pick([0x6a3a4a, 0x3a4a6a, 0x4a3a5a, 0x5a4a3a], hash, 11);
  curtains(group, w, h, backZ + 0.05, floorY, curtainColor);

  // Beds: one or two depending on width
  const twoBeds = w > 4.0;
  const bedMat = mat(0xe8d8a8);
  const sheetMat = mat(0xfff0c0);
  if (twoBeds) {
    for (let i = 0; i < 2; i++) {
      const bx = i === 0 ? -w * 0.28 : w * 0.28;
      box(group, w * 0.32, 0.3, 0.7, bx, floorY + 0.05, backZ + 0.55, bedMat);
      box(group, w * 0.32, 0.08, 0.7, bx, floorY + 0.35, backZ + 0.55, sheetMat);
      box(group, w * 0.18, 0.12, 0.2, bx, floorY + 0.43, backZ + 0.3, mat(0xffe8c0));
      box(group, w * 0.34, 0.5, 0.06, bx, floorY + 0.05, backZ + 0.2, mat(0x6a5040));
    }
    // Nightstand between beds
    box(group, 0.32, 0.4, 0.32, 0, floorY + 0.05, backZ + 0.5, mat(0x4a3a28));
    box(group, 0.18, 0.18, 0.18, 0, floorY + 0.45, backZ + 0.5, mat(0xffd097, 0xffd097, 0.9, 0.4));
  } else {
    box(group, w * 0.55, 0.35, 0.7, -w * 0.12, floorY + 0.05, backZ + 0.55, bedMat);
    box(group, w * 0.55, 0.08, 0.7, -w * 0.12, floorY + 0.4, backZ + 0.55, sheetMat);
    box(group, w * 0.2, 0.12, 0.2, -w * 0.32, floorY + 0.48, backZ + 0.3, mat(0xffe8c0));
    box(group, w * 0.2, 0.12, 0.2, -w * 0.05, floorY + 0.48, backZ + 0.3, mat(0xffe8c0));
    box(group, w * 0.58, 0.55, 0.06, -w * 0.12, floorY + 0.05, backZ + 0.2, mat(0x6a5040));
    // Nightstand + lamp
    box(group, 0.28, 0.4, 0.28, w * 0.25, floorY + 0.05, backZ + 0.4, mat(0x4a3a28));
    box(group, 0.18, 0.18, 0.18, w * 0.25, floorY + 0.45, backZ + 0.4, mat(0xffd097, 0xffd097, 0.9, 0.4));
  }

  // Couch corner near the front
  box(group, w * 0.35, 0.35, 0.45, -w * 0.25, floorY + 0.05, frontZ - 0.5, mat(0x4a3848));
  box(group, w * 0.35, 0.35, 0.15, -w * 0.25, floorY + 0.4, frontZ - 0.65, mat(0x4a3848));
  // Side lamp
  box(group, 0.12, 1.2, 0.12, w / 2 - 0.3, floorY + 0.05, frontZ - 0.3, mat(0x2a2a30));
  box(group, 0.32, 0.18, 0.32, w / 2 - 0.3, floorY + 1.25, frontZ - 0.3, mat(0xfff0c0, 0xfff0c0, 0.7, 0.4));
  // Plant
  plant(group, -w / 2 + 0.3, floorY + 0.05, frontZ - 0.3, 0.85);
}

function decorateCoworking(group: Group, w: number, h: number, _d: number, hash: number, floorY: number, frontZ: number, backZ: number, ceilY: number): void {
  // Whiteboard sign on back
  brandSign(group, Math.min(1.4, w * 0.3), 0.4, w * 0.32, ceilY - 0.45, backZ - 0.06, 0xffffff);

  // Hot-desk cluster — staggered, more casual than office
  const desks = Math.max(3, Math.min(6, Math.floor(w / 1.0)));
  for (let i = 0; i < desks; i++) {
    const dx = -w / 2 + (w / (desks + 1)) * (i + 1);
    const dz = backZ + 0.45 + (i % 2) * 0.4;
    box(group, 0.7, 0.05, 0.5, dx, floorY + 0.42, dz, mat(0xa07252)); // wood top
    box(group, 0.62, 0.4, 0.06, dx, floorY + 0.05, dz - 0.18, mat(0x3a2820));
    box(group, 0.42, 0.28, 0.05, dx, floorY + 0.5, dz - 0.18, mat(0x0a0e18, 0xcfe4ff, 0.6, 0.4)); // laptop
    box(group, 0.32, 0.4, 0.32, dx, floorY + 0.05, dz + 0.32, mat(pick([0xff6a8a, 0x6aa8ff, 0xf5c451, 0x9de6a8], hash, i * 5)));
  }

  // Sofa lounge near front
  box(group, w * 0.45, 0.32, 0.55, -w * 0.22, floorY + 0.05, frontZ - 0.45, mat(0x6a5078));
  box(group, w * 0.45, 0.3, 0.18, -w * 0.22, floorY + 0.37, frontZ - 0.6, mat(0x6a5078));
  // Standing table with plant
  box(group, 0.04, 0.9, 0.04, w * 0.32, floorY + 0.05, frontZ - 0.4, mat(0x2a2a30));
  box(group, 0.4, 0.06, 0.4, w * 0.32, floorY + 0.95, frontZ - 0.4, mat(0xa07252));
  plant(group, w * 0.32, floorY + 1.0, frontZ - 0.4, 0.5);
  // Corner plant
  plant(group, -w / 2 + 0.3, floorY + 0.05, frontZ - 0.3);
}

function decorateLobby(group: Group, w: number, h: number, _d: number, hash: number, floorY: number, frontZ: number, backZ: number, ceilY: number): void {
  // "TOWER" sign behind reception
  brandSign(group, Math.min(2.4, w * 0.45), 0.45, 0, ceilY - 0.5, backZ - 0.06, 0xf5c451);

  // Reception desk (front, curved hint via two boxes)
  box(group, w * 0.5, 0.85, 0.4, 0, floorY + 0.05, backZ + 0.5, mat(0x4a4258));
  box(group, w * 0.55, 0.08, 0.5, 0, floorY + 0.9, backZ + 0.5, mat(0xa07252));
  // Reception monitor + small lamp on desk
  box(group, 0.45, 0.28, 0.06, 0, floorY + 0.9, backZ + 0.4, mat(0x0a0e18, 0x6aa8ff, 0.5, 0.4));

  // Pillars
  const pillars = Math.max(2, Math.floor(w / 1.8));
  for (let i = 0; i < pillars; i++) {
    const px = -w / 2 + (w / (pillars + 1)) * (i + 1);
    box(group, 0.3, h - 0.3, 0.3, px, floorY + 0.05, frontZ - 0.4, mat(0xc8a878));
    // Gold cap
    box(group, 0.4, 0.08, 0.4, px, floorY + h - 0.3, frontZ - 0.4, mat(0xf5c451, 0xf5c451, 0.5, 0.4));
  }

  // Lounge sofa group at front-left
  box(group, w * 0.35, 0.35, 0.5, -w * 0.25, floorY + 0.05, frontZ - 0.65, mat(0x40384a));
  box(group, w * 0.35, 0.32, 0.16, -w * 0.25, floorY + 0.4, frontZ - 0.8, mat(0x40384a));
  box(group, 0.4, 0.05, 0.4, -w * 0.05, floorY + 0.32, frontZ - 0.55, mat(0x6a5040)); // coffee table

  // Big planters
  plant(group, w / 2 - 0.35, floorY + 0.05, frontZ - 0.35, 1.4);
  plant(group, -w / 2 + 0.35, floorY + 0.05, backZ + 0.3, 1.2);

  // Elevator hint at the back-right
  box(group, 0.7, h * 0.85, 0.06, w * 0.4, floorY + 0.05, backZ + 0.04, mat(0x2a2a38, 0xf5c451, 0.3, 0.5));
  void hash;
}

function decorateDataCenter(group: Group, w: number, h: number, _d: number, _hash: number, floorY: number, frontZ: number, backZ: number, ceilY: number): MeshStandardMaterial[] {
  const ledMats: MeshStandardMaterial[] = [];
  // Dense server racks: two rows when wide enough
  const racks = Math.max(4, Math.min(10, Math.floor(w / 0.55)));
  const rows = w > 4 ? 2 : 1;
  const colors = [0x6aa8ff, 0x9de6a8, 0xf5c451];
  for (let r = 0; r < rows; r++) {
    const rz = rows === 2 ? backZ + 0.4 + r * 1.0 : backZ + 0.6;
    for (let i = 0; i < racks; i++) {
      const rx = -w / 2 + (w / (racks + 1)) * (i + 1);
      box(group, 0.42, h * 0.75, 0.5, rx, floorY + 0.05, rz, mat(0x0a0e18, 0x000000, 0, 0.6));
      // LED strip — cached so loop can flicker it
      const ledColor = colors[(i + r) % colors.length] as number;
      const ledM = mat(ledColor, ledColor, 0.95, 0.4);
      const led = new Mesh(new BoxGeometry(0.34, h * 0.55, 0.04), ledM);
      led.position.set(rx, floorY + h * 0.4, rz + 0.27);
      group.add(led);
      ledMats.push(ledM);
    }
  }
  // Cooling fan units on the ceiling
  const fans = Math.max(2, Math.floor(w / 1.0));
  for (let i = 0; i < fans; i++) {
    const fx = -w / 2 + (w / (fans + 1)) * (i + 1);
    box(group, 0.5, 0.12, 0.5, fx, ceilY - 0.18, 0, mat(0x4a4a52));
    box(group, 0.4, 0.04, 0.4, fx, ceilY - 0.22, 0, mat(0x6aa8ff, 0x6aa8ff, 0.6, 0.4));
  }
  // Floor cable trays
  box(group, w * 0.85, 0.04, 0.1, 0, floorY + 0.04, frontZ - 0.5, mat(0x202028, 0xff6a8a, 0.4, 0.4));
  return ledMats;
}

function decorateGarden(group: Group, w: number, h: number, _d: number, hash: number, floorY: number, frontZ: number, backZ: number, ceilY: number): void {
  // Beds (raised dark planters with greenery on top)
  const beds = Math.max(3, Math.floor(w / 0.9));
  for (let i = 0; i < beds; i++) {
    const bx = -w / 2 + (w / (beds + 1)) * (i + 1);
    box(group, 0.7, 0.18, 0.45, bx, floorY + 0.05, backZ + 0.5, mat(0x4a2a18, 0x000000, 0, 0.95));
    // Mounded greenery
    box(group, 0.6, 0.25, 0.38, bx, floorY + 0.23, backZ + 0.5, mat(0x3a8a4a));
    // A few flower pops
    const fc = pick([0xff6a8a, 0xf5c451, 0xc4a8ff], hash, i * 7);
    box(group, 0.12, 0.1, 0.12, bx - 0.12, floorY + 0.5, backZ + 0.5, mat(fc, fc, 0.4, 0.7));
    box(group, 0.12, 0.1, 0.12, bx + 0.1, floorY + 0.5, backZ + 0.5, mat(fc, fc, 0.4, 0.7));
  }
  // Wooden pathway between beds and front
  box(group, w * 0.85, 0.04, 0.5, 0, floorY + 0.04, 0, mat(0x8a6840, 0x000000, 0, 0.95));

  // Bench + small plant + tiny garden shed in one corner
  box(group, w * 0.45, 0.15, 0.18, 0, floorY + 0.2, frontZ - 0.55, mat(0x6a4830));
  box(group, w * 0.45, 0.04, 0.4, 0, floorY + 0.32, frontZ - 0.55, mat(0x6a4830));
  box(group, 0.06, 0.4, 0.18, -w * 0.22, floorY + 0.05, frontZ - 0.55, mat(0x6a4830));
  box(group, 0.06, 0.4, 0.18, w * 0.22, floorY + 0.05, frontZ - 0.55, mat(0x6a4830));

  // Garden shed (corner)
  box(group, 0.7, 0.9, 0.6, w / 2 - 0.5, floorY + 0.05, frontZ - 0.4, mat(0x6a4830));
  box(group, 0.78, 0.12, 0.7, w / 2 - 0.5, floorY + 0.95, frontZ - 0.4, mat(0x4a3024));
  // Door on shed
  box(group, 0.3, 0.6, 0.04, w / 2 - 0.5, floorY + 0.05, frontZ - 0.1, mat(0x3a2418, 0xf5c451, 0.3, 0.5));

  // Trellis plant in the other corner
  plant(group, -w / 2 + 0.4, floorY + 0.05, frontZ - 0.4, 1.3);
  void ceilY;
}

function decorateCinemaParty(group: Group, kind: RoomKind, w: number, h: number, _d: number, hash: number, floorY: number, frontZ: number, backZ: number, ceilY: number): void {
  // Stage
  box(group, w * 0.78, 0.22, 0.55, 0, floorY + 0.05, backZ + 0.5, mat(0x4a1a30));
  // Stage glow
  box(group, w * 0.6, 0.05, 0.45, 0, floorY + 0.3, backZ + 0.5, mat(0xff8ac0, 0xff8ac0, 1.0, 0.4));
  // Curtain (red drape) hanging from ceiling
  curtains(group, w * 0.95, h * 0.5, backZ + 0.06, floorY + h * 0.5, 0x8a1a2a);

  // Multiple seat rows
  const rows = 4;
  for (let r = 0; r < rows; r++) {
    const rz = backZ + 1.4 + r * 0.5;
    if (rz > frontZ - 0.3) break;
    const seats = Math.max(4, Math.floor(w / 0.45));
    for (let s = 0; s < seats; s++) {
      const sx = -w / 2 + 0.3 + s * ((w - 0.6) / Math.max(1, seats - 1));
      box(group, 0.3, 0.32, 0.32, sx, floorY + 0.05, rz, mat(0x1a1224));
      box(group, 0.3, 0.4, 0.06, sx, floorY + 0.32, rz - 0.13, mat(0x2a1830));
    }
  }

  if (kind === "party-hall") {
    // Disco ball — emissive sphere hanging from ceiling
    const ballMat = mat(0xc8c8e8, 0xffffff, 0.9, 0.2);
    const ball = new Mesh(new SphereGeometry(0.28, 12, 8), ballMat);
    ball.position.set(0, ceilY - 0.5, 0);
    group.add(ball);
    box(group, 0.04, 0.4, 0.04, 0, ceilY - 0.4, 0, mat(0x2a2a30));
    // Spotlight cones on stage (small emissive boxes)
    const colors = [0xff6a8a, 0x6aa8ff, 0x9de6a8];
    for (let i = 0; i < 3; i++) {
      const sx = -w * 0.25 + i * w * 0.25;
      const c = colors[i] as number;
      box(group, 0.18, 0.18, 0.18, sx, ceilY - 0.2, backZ + 0.5, mat(c, c, 1.2, 0.3));
    }
  } else {
    // Cinema: projection beam hint + screen sign
    brandSign(group, Math.min(2.0, w * 0.5), 0.35, 0, ceilY - 0.4, backZ - 0.06, 0xf5c451);
  }
  void hash;
}

function decorateCathedral(group: Group, w: number, h: number, _d: number, _hash: number, floorY: number, frontZ: number, backZ: number, ceilY: number): void {
  // Stained glass on back — colorful emissive panels
  const cols = Math.max(3, Math.floor(w / 0.7));
  const colors = [0xff6a8a, 0x6aa8ff, 0xf5c451, 0x9de6a8, 0xc4a8ff];
  for (let i = 0; i < cols; i++) {
    const px = -w / 2 + 0.4 + i * ((w - 0.8) / Math.max(1, cols - 1));
    const c = colors[i % colors.length] as number;
    box(group, 0.45, h * 0.55, 0.04, px, floorY + h * 0.35, backZ + 0.04, mat(c, c, 1.0, 0.3));
  }
  // Pews
  const rows = Math.min(4, Math.max(2, Math.floor((frontZ - backZ - 1.5) / 0.6)));
  for (let r = 0; r < rows; r++) {
    const rz = backZ + 1.5 + r * 0.6;
    box(group, w * 0.7, 0.32, 0.18, 0, floorY + 0.05, rz, mat(0x6a4830));
    box(group, w * 0.7, 0.4, 0.05, 0, floorY + 0.3, rz - 0.08, mat(0x4a3024));
  }
  // Altar
  box(group, w * 0.35, 0.5, 0.45, 0, floorY + 0.05, backZ + 0.6, mat(0xc8a878, 0xf5c451, 0.5, 0.5));
  void ceilY;
}

function decorateHousekeeping(group: Group, w: number, h: number, _d: number, _hash: number, floorY: number, frontZ: number, backZ: number, ceilY: number): void {
  // Carts + shelving with linens
  const carts = Math.max(2, Math.floor(w / 1.2));
  for (let i = 0; i < carts; i++) {
    const cx = -w / 2 + (w / (carts + 1)) * (i + 1);
    box(group, 0.55, 0.6, 0.4, cx, floorY + 0.05, frontZ - 0.6, mat(0xc8c8d4));
    // Stack of linens (white box on top)
    box(group, 0.5, 0.18, 0.35, cx, floorY + 0.65, frontZ - 0.6, mat(0xffffff));
  }
  // Linen shelves on back wall
  for (let lvl = 0; lvl < 3; lvl++) {
    box(group, w * 0.85, 0.04, 0.3, 0, floorY + 0.5 + lvl * 0.45, backZ + 0.2, mat(0x6a5040));
    // Folded towels stacks
    for (let i = 0; i < 4; i++) {
      const tx = -w * 0.35 + i * (w * 0.7 / 3);
      const tc = [0xffffff, 0xffe8c0, 0xc8e8e4, 0xffd097][i] as number;
      box(group, w * 0.14, 0.16, 0.22, tx, floorY + 0.55 + lvl * 0.45, backZ + 0.2, mat(tc));
    }
  }
  void ceilY; void h;
}

function decorateSecurity(group: Group, w: number, h: number, _d: number, _hash: number, floorY: number, frontZ: number, backZ: number, ceilY: number): void {
  // Wall of monitors
  const cols = Math.max(2, Math.min(4, Math.floor(w / 0.7)));
  const rowsM = 2;
  for (let r = 0; r < rowsM; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = -w / 2 + (w / (cols + 1)) * (c + 1);
      const cy = floorY + h * 0.4 + r * 0.45;
      box(group, 0.42, 0.32, 0.05, cx, cy, backZ + 0.05, mat(0x0a0e18, 0x6aa8ff, 0.5, 0.4));
    }
  }
  // Console desk
  box(group, w * 0.7, 0.4, 0.5, 0, floorY + 0.05, backZ + 0.55, mat(0x2a2a36));
  box(group, w * 0.7, 0.06, 0.55, 0, floorY + 0.45, backZ + 0.55, mat(0x4a4a52));
  // Operator chair
  box(group, 0.4, 0.5, 0.4, 0, floorY + 0.05, backZ + 1.05, mat(0x202028));
  // Standing locker / cabinet
  box(group, 0.4, h * 0.7, 0.4, w / 2 - 0.3, floorY + 0.05, frontZ - 0.4, mat(0x4a5878));
  void ceilY;
}

function decorateMetro(group: Group, w: number, h: number, _d: number, _hash: number, floorY: number, frontZ: number, backZ: number, ceilY: number): void {
  // Platform edge stripe
  box(group, w * 0.95, 0.04, 0.06, 0, floorY + 0.04, frontZ - 0.6, mat(0xf5c451, 0xf5c451, 0.7, 0.4));
  // Bench
  box(group, w * 0.45, 0.15, 0.32, 0, floorY + 0.2, backZ + 0.45, mat(0x6a4830));
  box(group, w * 0.45, 0.4, 0.06, 0, floorY + 0.05, backZ + 0.32, mat(0x6a4830));
  // Map sign
  brandSign(group, Math.min(0.9, w * 0.25), 0.4, -w * 0.32, floorY + h * 0.65, backZ - 0.06, 0x7ad3ff);
  brandSign(group, Math.min(0.9, w * 0.25), 0.4, w * 0.32, floorY + h * 0.65, backZ - 0.06, 0xf5c451);
  // Subway tile pattern hint on back wall (alternating tone slabs)
  for (let i = 0; i < 6; i++) {
    const tx = -w / 2 + 0.2 + i * ((w - 0.4) / 5);
    box(group, (w - 0.4) / 6 - 0.04, 0.18, 0.02, tx, floorY + h * 0.25, backZ + 0.04, mat(i % 2 === 0 ? 0xc8d4e0 : 0xa0b0c0));
  }
  void ceilY;
}

function decorateEvCharger(group: Group, w: number, h: number, _d: number, _hash: number, floorY: number, frontZ: number, backZ: number, ceilY: number): void {
  // Charging columns
  const cols = Math.max(2, Math.floor(w / 1.0));
  for (let i = 0; i < cols; i++) {
    const cx = -w / 2 + (w / (cols + 1)) * (i + 1);
    box(group, 0.32, h * 0.7, 0.32, cx, floorY + 0.05, backZ + 0.5, mat(0x4a5848));
    // LED screen
    box(group, 0.24, 0.28, 0.04, cx, floorY + h * 0.5, backZ + 0.68, mat(0x9de6a8, 0x9de6a8, 1.0, 0.4));
    // Cable curl on side
    box(group, 0.06, 0.5, 0.06, cx + 0.2, floorY + 0.05, backZ + 0.55, mat(0x2a2a30));
  }
  // Parking stripes on floor
  for (let i = 0; i < cols; i++) {
    const cx = -w / 2 + (w / (cols + 1)) * (i + 1);
    box(group, 0.06, 0.02, 0.6, cx - 0.45, floorY + 0.04, 0, mat(0xfff0c0, 0xfff0c0, 0.4, 0.5));
    box(group, 0.06, 0.02, 0.6, cx + 0.45, floorY + 0.04, 0, mat(0xfff0c0, 0xfff0c0, 0.4, 0.5));
  }
  void ceilY;
}

// ===========================================================================
// Public entry — dispatches to the per-kind decorator and returns a list of
// emissive materials that the host can animate (e.g. flickering data-center
// LEDs). Empty for kinds with no animated material.
// ===========================================================================

export interface FurnitureResult {
  /** Emissive materials that should subtly pulse/flicker each frame. */
  animatedEmissives: MeshStandardMaterial[];
}

export function addRoomFurniture(
  group: Group,
  kind: RoomKind,
  w: number,
  h: number,
  d: number,
  roomId: string,
): FurnitureResult {
  const floorY = -h / 2;
  const ceilY = h / 2;
  const frontZ = d / 2 - 0.05;
  const backZ = -d / 2 + 0.4;
  const hash = fnv1a(roomId || "x");

  const result: FurnitureResult = { animatedEmissives: [] };

  switch (kind) {
    case "office":
      decorateOffice(group, w, h, d, hash, floorY, frontZ, backZ, ceilY);
      break;
    case "condo":
      decorateCondo(group, w, h, d, hash, floorY, frontZ, backZ, ceilY);
      break;
    case "restaurant":
      decorateRestaurant(group, w, h, d, hash, floorY, frontZ, backZ, ceilY);
      break;
    case "shop":
      decorateShop(group, w, h, d, hash, floorY, frontZ, backZ, ceilY);
      break;
    case "hotel":
      decorateHotel(group, w, h, d, hash, floorY, frontZ, backZ, ceilY);
      break;
    case "coworking":
      decorateCoworking(group, w, h, d, hash, floorY, frontZ, backZ, ceilY);
      break;
    case "lobby":
      decorateLobby(group, w, h, d, hash, floorY, frontZ, backZ, ceilY);
      break;
    case "data-center":
      result.animatedEmissives = decorateDataCenter(group, w, h, d, hash, floorY, frontZ, backZ, ceilY);
      break;
    case "rooftop-garden":
      decorateGarden(group, w, h, d, hash, floorY, frontZ, backZ, ceilY);
      break;
    case "cinema":
    case "party-hall":
      decorateCinemaParty(group, kind, w, h, d, hash, floorY, frontZ, backZ, ceilY);
      break;
    case "cathedral":
      decorateCathedral(group, w, h, d, hash, floorY, frontZ, backZ, ceilY);
      break;
    case "housekeeping":
      decorateHousekeeping(group, w, h, d, hash, floorY, frontZ, backZ, ceilY);
      break;
    case "security":
      decorateSecurity(group, w, h, d, hash, floorY, frontZ, backZ, ceilY);
      break;
    case "metro":
      decorateMetro(group, w, h, d, hash, floorY, frontZ, backZ, ceilY);
      break;
    case "ev-charger":
      decorateEvCharger(group, w, h, d, hash, floorY, frontZ, backZ, ceilY);
      break;
    case "stairs":
    case "elevator-shaft":
      // Transport rooms are sealed boxes outside; nothing to decorate inside.
      break;
    default:
      // Unknown kind (e.g. one I'm not yet aware of) — silently skip rather
      // than crash. Lets the user's parallel work add new kinds without
      // breaking the 3D layer.
      break;
  }

  return result;
}
