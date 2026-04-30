import { CELL_PX, FLOOR_PX, ROOM_SPECS, type PlacedRoom, type RoomKind } from "@vibescraper/shared";
import { Graphics } from "pixi.js";
import {
  AWNING_PALETTES,
  CONDO_COUCH_COLORS,
  DATACENTER_LED_PALETTES,
  GARDEN_PALETTES,
  GYM_BRAND_COLORS,
  HOTEL_CURTAIN_COLORS,
  HOTEL_LAMP_COLORS,
  LOBBY_FLAG_COLORS,
  OFFICE_APP_PALETTES,
  Rng,
  SHOP_DISPLAY_PALETTES,
  TABLECLOTH_STYLES,
  seedFromId,
} from "./room-variants";

type Category = "residential" | "commercial" | "service" | "transport" | "entertainment" | "special" | "underground";

const CATEGORY_OF: Record<RoomKind, Category> = {
  lobby: "residential",
  condo: "residential",
  hotel: "residential",
  office: "commercial",
  shop: "commercial",
  restaurant: "commercial",
  housekeeping: "service",
  security: "service",
  stairs: "transport",
  "elevator-shaft": "transport",
  metro: "transport",
  cinema: "entertainment",
  "party-hall": "entertainment",
  cathedral: "special",
  "rooftop-garden": "special",
  coworking: "commercial",
  "data-center": "commercial",
  "ev-charger": "transport",
  warehouse: "service",
  gym: "entertainment",
  cafe: "commercial",
  library: "special",
  clinic: "service",
  "rooftop-bar": "entertainment",
  "yoga-studio": "service",
  "podcast-studio": "commercial",
  "art-gallery": "special",
  // Untergrund — eigene Kategorie für Bar/Stack-Density-LOD-Tönung
  parking: "underground",
  storage: "underground",
  "boiler-room": "underground",
  workshop: "underground",
  laundry: "underground",
  speakeasy: "underground",
  "wine-cellar": "underground",
};

const CATEGORY_TINT: Record<Category, number> = {
  residential: 0xb58a5c,
  commercial: 0x6fa8d6,
  service: 0x8fc8bc,
  transport: 0xa8a8b4,
  entertainment: 0xb877c8,
  special: 0xe8c06a,
  // Untergrund: kupfer-bernstein, klar abgesetzt vom Rest.
  underground: 0xa07c5c,
};

const BODY_BASE = 0x101828;
const BODY_VARIANT: Partial<Record<RoomKind, number>> = {
  lobby: 0x1a1e30,
  "elevator-shaft": 0x0a0e18,
  stairs: 0x0d1220,
  cathedral: 0x1a1530,
  "rooftop-garden": 0x152018,
  "data-center": 0x0a1422,
  cinema: 0x14101e,
  "party-hall": 0x1c1024,
  "rooftop-bar": 0x1a1024,
  "yoga-studio": 0x16221a,
  "podcast-studio": 0x0c0c14,
  "art-gallery": 0x1c1c20,
};

const WINDOW_COLOR: Record<RoomKind, number> = {
  lobby: 0xffd79a,
  office: 0xcfe4ff,
  condo: 0xffbf85,
  hotel: 0xffd097,
  restaurant: 0xffb06a,
  shop: 0xffdfa0,
  housekeeping: 0xc8e8e4,
  security: 0xb8c0f0,
  cinema: 0xff8ac0,
  "party-hall": 0xffaae0,
  metro: 0x7ad3ff,
  cathedral: 0xffe8a0,
  stairs: 0xe8dac0,
  "elevator-shaft": 0xffd079,
  "rooftop-garden": 0x9de6a8,
  coworking: 0xbfa0ff,
  "data-center": 0x6aa8ff,
  "ev-charger": 0x9de6a8,
  warehouse: 0xc4b078,
  gym: 0x6ad8c4,
  cafe: 0xffb878,
  library: 0xc8a878,
  clinic: 0xb8e0d4,
  "rooftop-bar": 0xff8a8a,
  "yoga-studio": 0xc4e0a8,
  "podcast-studio": 0xa8a0e8,
  "art-gallery": 0xffe0a8,
  // Untergrund: warme Sodium-/Kerzen-/Glut-Töne
  parking: 0xf0b878,
  storage: 0xf5cf8a,
  "boiler-room": 0xff8c50,
  workshop: 0xffc068,
  laundry: 0xcce8ff,
  speakeasy: 0xff7878,
  "wine-cellar": 0xffa050,
};

/**
 * Visual-depth styling: each room is rendered as a thin volume with a 3px
 * "right wall" and 2px "top edge" giving the impression of a shallow room
 * carved into the tower. The right wall is darker (in shadow), the top edge
 * is lighter (catches sky light). Combined across the tower this reads as a
 * soft isometric thickness without breaking the cross-section view.
 */
const ISO_DEPTH = 3;
const ISO_TOP = 2;

interface RoomRenderContext {
  /** dayPhase 0=night, 1=noon — drives interior lit-state */
  dayPhase: number;
  /** Per-room occupancy fill 0..1 — drives how many windows are lit */
  occupancy: number;
  /** Continuous time in ms for subtle window-flicker */
  elapsed: number;
  /**
   * True when the room is below ground level. Underground rooms have no
   * external windows, so their interior reads bright and warm 24/7 — unlike
   * above-ground rooms which dim during daylight (when daylight dominates the
   * facade). Set in `drawRoom` based on `room.floor < 0`.
   */
  isUnderground?: boolean;
}

export function drawRoom(g: Graphics, room: PlacedRoom, ctx?: RoomRenderContext) {
  const spec = ROOM_SPECS[room.kind];
  const category = CATEGORY_OF[room.kind];
  const tint = CATEGORY_TINT[category];
  const body = BODY_VARIANT[room.kind] ?? BODY_BASE;
  const winColor = WINDOW_COLOR[room.kind];
  // Untergrund-Flag in den Context spiegeln (überschreibt nichts, was bereits
  // gesetzt wurde — z.B. wenn der Showroom einen festen Wert für Mockups
  // setzt). Greift sowohl für die untergrund-only Räume als auch für die
  // wenigen Mehrzweck-Räume (data-center, ev-charger), die unten gebaut
  // werden können — die kriegen dann automatisch das warme Untergrund-Licht.
  if (ctx && ctx.isUnderground === undefined) {
    ctx.isUnderground = room.floor < 0;
  }
  const w = spec.width * CELL_PX;
  const h = spec.height * FLOOR_PX;
  const x = room.x * CELL_PX;
  const y = -(room.floor + spec.height) * FLOOR_PX;

  // Body
  g.rect(x, y, w, h).fill({ color: body });

  // Soft inner shadow (creates "atmospheric" depth inside the room)
  g.rect(x, y + h * 0.55, w, h * 0.45).fill({ color: 0x000000, alpha: 0.22 });
  g.rect(x, y + h - 4, w, 4).fill({ color: 0x000000, alpha: 0.3 });

  // Iso "thickness" — top-edge highlight (catches sky light) and right-wall shadow
  // give the room a 3D carved feel without breaking the readable cross-section.
  g.rect(x, y, w, ISO_TOP).fill({ color: 0x2a3450, alpha: 0.85 });
  g.rect(x + w - ISO_DEPTH, y + ISO_TOP, ISO_DEPTH, h - ISO_TOP).fill({
    color: 0x000000,
    alpha: 0.28,
  });
  // Tiny corner highlight where top meets the left wall
  g.rect(x, y, 1, 2).fill({ color: 0x4a5478, alpha: 0.9 });

  // Thin warm interior baseline
  g.rect(x + 2, y + h - 3, w - 4 - ISO_DEPTH, 1).fill({ color: winColor, alpha: 0.35 });

  // Category tint ribbon at top (inside the iso-top edge)
  g.rect(x, y + ISO_TOP, w, 1.5).fill({ color: tint, alpha: 0.72 });

  // Interior motif per kind (hero rooms get bespoke detail; rest get the grid)
  const inner = {
    x: x + 1,
    y: y + ISO_TOP + 2,
    w: w - 1 - ISO_DEPTH,
    h: h - ISO_TOP - 4,
  };
  // Per-instance variation seed — same id always produces the same look.
  const variantSeed = seedFromId(room.id);
  if (room.kind === "stairs") {
    drawStairs(g, inner, tint);
  } else if (room.kind === "elevator-shaft") {
    drawElevatorShaft(g, inner, tint, winColor);
  } else if (room.kind === "hotel") {
    drawHotelInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "office" || room.kind === "coworking") {
    drawOfficeInterior(g, inner, winColor, room.kind === "coworking", variantSeed, ctx);
  } else if (room.kind === "restaurant") {
    drawRestaurantInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "condo") {
    drawCondoInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "lobby") {
    drawLobbyInterior(g, inner, winColor, tint, ctx);
  } else if (room.kind === "shop") {
    drawShopInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "rooftop-garden") {
    drawGardenInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "data-center") {
    drawDataCenterInterior(g, inner, winColor, ctx);
  } else if (room.kind === "cinema" || room.kind === "party-hall") {
    drawVenueInterior(g, inner, winColor, ctx);
  } else if (room.kind === "warehouse") {
    drawWarehouseInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "gym") {
    drawGymInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "cafe") {
    drawCafeInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "library") {
    drawLibraryInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "clinic") {
    drawClinicInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "housekeeping") {
    drawHousekeepingInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "security") {
    drawSecurityInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "metro") {
    drawMetroInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "cathedral") {
    drawCathedralInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "ev-charger") {
    drawEvChargerInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "rooftop-bar") {
    drawRooftopBarInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "yoga-studio") {
    drawYogaStudioInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "podcast-studio") {
    drawPodcastStudioInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "art-gallery") {
    drawArtGalleryInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "parking") {
    drawParkingInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "storage") {
    drawStorageInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "boiler-room") {
    drawBoilerRoomInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "workshop") {
    drawWorkshopInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "laundry") {
    drawLaundryInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "speakeasy") {
    drawSpeakeasyInterior(g, inner, winColor, variantSeed, ctx);
  } else if (room.kind === "wine-cellar") {
    drawWineCellarInterior(g, inner, winColor, variantSeed, ctx);
  } else {
    drawWindowGrid(g, inner, winColor, spec.width, spec.height, ctx);
  }

  // Outline: very subtle, slightly warm
  g.rect(x, y, w, h).stroke({ color: 0x050810, width: 1, alpha: 0.9 });
  // Floor shelf hint: the room's bottom edge
  g.rect(x, y + h - 1, w, 1).fill({ color: tint, alpha: 0.28 });
}

/**
 * Drop shadows beneath each room — drawn before the rooms so they sit on
 * the slabs below and read as cast shadows. The shadow horizontal offset
 * tracks the sun position via `sunDx`; a low sun (early/late) casts a long
 * raking shadow, noon casts a near-vertical shadow.
 */
export function drawRoomShadow(
  g: Graphics,
  room: PlacedRoom,
  sunDx: number,
  intensity: number,
) {
  const spec = ROOM_SPECS[room.kind];
  const w = spec.width * CELL_PX;
  const x = room.x * CELL_PX;
  const y = -(room.floor + spec.height) * FLOOR_PX;
  // Cast a soft horizontal shadow on the slab directly below this room's bottom.
  const shadowY = y + spec.height * FLOOR_PX;
  const offsetSign = sunDx >= 0 ? 1 : -1;
  const length = Math.min(w * 0.6, Math.abs(sunDx) * 14);
  const sx = sunDx >= 0 ? x + ISO_DEPTH : x;
  // Two-layer shadow: dense core under the room, falling off in the sun direction
  g.rect(sx, shadowY, w - ISO_DEPTH, 2).fill({ color: 0x000000, alpha: 0.42 * intensity });
  if (length > 1) {
    const tailX = offsetSign > 0 ? sx + (w - ISO_DEPTH) : x - length;
    g.rect(tailX, shadowY, length, 1).fill({
      color: 0x000000,
      alpha: 0.22 * intensity,
    });
  }
}

function drawWindowGrid(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  cellsW: number,
  cellsH: number,
  ctx?: RoomRenderContext,
) {
  const cols = Math.max(2, cellsW * 2);
  const rows = Math.max(1, cellsH);
  const padX = 5;
  const padY = 4;
  const availW = inner.w - padX * 2;
  const availH = inner.h - padY * 2;
  const winW = Math.max(3, (availW - (cols - 1) * 4) / cols);
  const winH = Math.min(8, (availH - (rows - 1) * 6) / rows);
  const lit = computeLitFraction(ctx);
  let i = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = inner.x + padX + c * (winW + 4);
      const wy = inner.y + padY + r * (winH + 6);
      const isLit = (i * 2654435761 >>> 0) / 0xffffffff < lit;
      i++;
      // Outer glow
      g.rect(wx - 1, wy - 1, winW + 2, winH + 2).fill({
        color: winColor,
        alpha: isLit ? 0.18 : 0.06,
      });
      g.rect(wx, wy, winW, winH).fill({ color: winColor, alpha: isLit ? 0.78 : 0.18 });
    }
  }
}

function drawStairs(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  tint: number,
) {
  // Diagonal flight of steps with handrail. Reads as a switchback from any
  // tower-cross-section angle — alternates direction per floor implicitly via
  // the room.id seeding in the caller (we just render one flight here).
  // Concrete back-wall wash
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, inner.h - 1.5).fill({
    color: 0x1a1e26, alpha: 0.6,
  });
  // Step treads ascending diagonally
  const stepCount = Math.max(5, Math.floor(inner.w / 1.2));
  const stepW = (inner.w - 2) / stepCount;
  const startY = inner.y + inner.h - 2.5;
  const endY = inner.y + 1.5;
  const dy = (endY - startY) / stepCount;
  for (let i = 0; i < stepCount; i++) {
    const sx = inner.x + 1 + i * stepW;
    const sy = startY + i * dy;
    // Riser (vertical face — darker)
    g.rect(sx, sy, stepW + 0.1, -dy + 0.3).fill({ color: 0x2a3040, alpha: 0.95 });
    // Tread (top edge — light catches it)
    g.rect(sx, sy, stepW + 0.1, 0.5).fill({ color: lighten(tint, 0.15), alpha: 0.85 });
    // Step shadow underneath
    g.rect(sx, sy + 0.5, stepW + 0.1, 0.18).fill({ color: 0x000000, alpha: 0.4 });
  }
  // Handrail — a slanted line above the steps following the same diagonal
  const railTop = inner.y + 1;
  const railBottom = inner.y + inner.h - 4;
  // We draw the rail as a series of small rects following the diagonal
  for (let i = 0; i < stepCount; i++) {
    const rx = inner.x + 1 + i * stepW;
    const ry = railBottom + i * dy + 0.2;
    g.rect(rx, ry, stepW + 0.2, 0.4).fill({ color: 0xc8a04a, alpha: 0.95 });
  }
  // Handrail balusters (small vertical posts)
  for (let i = 0; i < stepCount; i += 2) {
    const rx = inner.x + 1 + i * stepW + stepW * 0.5;
    const ry = railBottom + i * dy + 0.4;
    const stepY = startY + i * dy;
    g.rect(rx - 0.1, ry, 0.2, stepY - ry).fill({ color: 0x6a4a2a, alpha: 0.95 });
  }
  void railTop;
}

function drawElevatorShaft(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  tint: number,
  winColor: number,
) {
  // Shaft back-wall (dark)
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, inner.h - 1.5).fill({
    color: 0x05080f, alpha: 0.95,
  });
  // Vertical guide rails (left + right inside the shaft)
  g.rect(inner.x + 2.2, inner.y + 1, 0.4, inner.h - 2).fill({ color: 0x4a4a55, alpha: 0.95 });
  g.rect(inner.x + inner.w - 2.6, inner.y + 1, 0.4, inner.h - 2).fill({
    color: 0x4a4a55, alpha: 0.95,
  });
  // Center cable running floor to ceiling
  g.rect(inner.x + inner.w / 2 - 0.15, inner.y + 0.8, 0.3, inner.h - 1.6).fill({
    color: 0x6a6a72, alpha: 0.95,
  });
  // Counterweight on a side rail (small block)
  g.rect(inner.x + inner.w - 4, inner.y + inner.h * 0.25, 1.4, 1.6).fill({
    color: 0x3a3a40, alpha: 0.97,
  });
  g.rect(inner.x + inner.w - 4, inner.y + inner.h * 0.25, 1.4, 0.3).fill({
    color: 0x6a6a72, alpha: 0.85,
  });
  // Elevator cab (centered) — taller box with door split + interior light
  const cabW = inner.w - 4;
  const cabH = Math.min(inner.h - 4, 6);
  const cabX = inner.x + 2;
  const cabY = inner.y + (inner.h - cabH) / 2;
  // Cab outer frame (brass-ish)
  g.rect(cabX - 0.3, cabY - 0.3, cabW + 0.6, cabH + 0.6).fill({
    color: 0xc89a4a, alpha: 0.97,
  });
  // Cab body
  g.rect(cabX, cabY, cabW, cabH).fill({ color: lighten(tint, 0.05), alpha: 0.95 });
  // Inner light box (warm interior glow)
  g.rect(cabX + 0.4, cabY + 0.4, cabW - 0.8, cabH - 0.8).fill({
    color: winColor, alpha: 0.92,
  });
  // Door split line down the middle
  g.rect(cabX + cabW / 2 - 0.15, cabY, 0.3, cabH).fill({ color: 0x2a1a10, alpha: 0.85 });
  // Floor-indicator panel above the cab
  g.rect(cabX + cabW / 2 - 0.7, cabY - 1.2, 1.4, 0.7).fill({ color: 0x1a1a20, alpha: 0.95 });
  g.rect(cabX + cabW / 2 - 0.5, cabY - 1, 1, 0.4).fill({
    color: 0x9de6a8, alpha: 0.97,
  });
  // Soft halo of warm light spilling from the cab
  g.rect(cabX - 1, cabY + 1, cabW + 2, cabH - 2).fill({ color: winColor, alpha: 0.12 });
}

function drawHotelInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const rng = new Rng(seed);
  const lit = computeLitFraction(ctx, 0.55, 0.85);
  // Variation knobs (drawn first so order is stable).
  const mirrored = rng.chance(0.5);
  const lampColor = rng.pick(HOTEL_LAMP_COLORS);
  const pillowCount = rng.int(2, 3);
  const curtainColor = rng.pick(HOTEL_CURTAIN_COLORS);
  const hasSuitcase = rng.chance(0.35);
  const hasTray = rng.chance(0.25);
  const artHue = rng.pick([0xc4a070, 0x7a8aa0, 0x8a6a3a, 0xa86a8a]);
  const carpetTint = rng.pick([0x4a2a2a, 0x3a3a4a, 0x4a3a2a]);

  // Soft carpet strip on the floor — adds warm bottom layer
  g.rect(inner.x + 1, inner.y + inner.h - 2, inner.w - 2, 1.5).fill({
    color: carpetTint,
    alpha: 0.4,
  });

  // Bed dimensions
  const bedW = inner.w * 0.55;
  const bedH = Math.min(5, inner.h * 0.35);
  // Bed sits on the left or right depending on mirror.
  const bedX = mirrored ? inner.x + inner.w - bedW - 2 : inner.x + 2;
  const bedY = inner.y + inner.h - bedH - 2;
  // Mattress base (slight shadow underneath)
  g.rect(bedX, bedY + bedH - 0.5, bedW, 0.6).fill({ color: 0x000000, alpha: 0.35 });
  g.rect(bedX, bedY, bedW, bedH).fill({ color: 0xe8d8a8, alpha: 0.6 });
  // Duvet top highlight
  g.rect(bedX, bedY, bedW, 1.2).fill({ color: 0xfff0c0, alpha: 0.75 });
  // Folded blanket at foot of bed
  const footX = mirrored ? bedX + 0.5 : bedX + bedW - 2.8;
  g.rect(footX, bedY + 0.6, 2.3, bedH - 0.8).fill({ color: 0x9a3a4a, alpha: 0.7 });
  g.rect(footX, bedY + 0.6, 2.3, 0.4).fill({ color: 0xc05a6a, alpha: 0.85 });
  // Headboard at the outer wall side — wider, softer
  const headboardX = mirrored ? bedX + bedW - 2.5 : bedX;
  g.rect(headboardX, bedY - 3, 2.5, bedH + 3).fill({ color: 0x4a3a28, alpha: 0.85 });
  g.rect(headboardX, bedY - 3, 2.5, 0.5).fill({ color: 0x6a4a30, alpha: 0.85 });
  // Pillows along the headboard — layered (back row darker, front row bright)
  for (let p = 0; p < pillowCount; p++) {
    const offset = 0.6 + p * 1.7;
    const px = mirrored ? bedX + bedW - 3.4 - offset : bedX + 1.2 + offset;
    // back pillow
    g.rect(px, bedY + 0.2, 1.4, 1.4).fill({ color: 0xe0d0a8, alpha: 0.85 });
    // front pillow highlight
    g.rect(px + 0.15, bedY + 0.4, 1.1, 1.1).fill({ color: 0xfff5e0, alpha: 0.95 });
  }
  // Wall art above the bed (frame + abstract canvas)
  const artW = Math.min(bedW * 0.5, 6);
  const artX = bedX + (bedW - artW) / 2;
  const artY = bedY - 5;
  if (artY > inner.y) {
    g.rect(artX - 0.4, artY - 0.4, artW + 0.8, 2.8).fill({ color: 0x2a1a10, alpha: 0.9 });
    g.rect(artX, artY, artW, 2).fill({ color: artHue, alpha: 0.85 });
    g.rect(artX + artW * 0.2, artY + 0.4, artW * 0.4, 0.4).fill({
      color: lighten(artHue, 0.3),
      alpha: 0.85,
    });
  }
  // Nightstand + lamp on the inner side of the bed
  const standX = mirrored ? bedX - 3.5 : bedX + bedW + 1;
  const standY = bedY + 1.5;
  if (standX >= inner.x && standX + 3 <= inner.x + inner.w) {
    g.rect(standX, standY, 3, bedH - 1.5).fill({ color: 0x4a3022, alpha: 0.9 });
    g.rect(standX, standY, 3, 0.4).fill({ color: 0x6a4a30, alpha: 0.85 });
    // Glass of water on nightstand
    g.rect(standX + 0.4, standY - 0.9, 0.8, 0.9).fill({ color: 0x9ed0e8, alpha: 0.7 });
    g.rect(standX + 0.4, standY - 0.9, 0.8, 0.2).fill({ color: 0xfff5e0, alpha: 0.5 });
    // Lamp on nightstand
    const lampX = standX + 2.2;
    const lampY = standY - 1;
    if (lit > 0.4) {
      // Glow halo (radial-ish: 3 rings)
      g.circle(lampX, lampY, 5).fill({ color: lampColor, alpha: 0.12 });
      g.circle(lampX, lampY, 3).fill({ color: lampColor, alpha: 0.28 });
      g.circle(lampX, lampY, 1.4).fill({ color: lampColor, alpha: 0.95 });
      // Lamp base
      g.rect(lampX - 0.4, lampY + 0.6, 0.8, 0.6).fill({ color: 0x2a1a10, alpha: 0.9 });
    } else {
      // Lamp body when off
      g.rect(lampX - 0.6, lampY - 1, 1.2, 2).fill({ color: 0x3a2a20, alpha: 0.85 });
      g.rect(lampX - 0.4, lampY + 0.6, 0.8, 0.6).fill({ color: 0x2a1a10, alpha: 0.9 });
    }
  }
  // Window: opposite the bed
  const winW = Math.min(8, inner.w * 0.3);
  const winH = Math.min(4, inner.h * 0.3);
  const winX = mirrored ? inner.x + 2 : inner.x + inner.w - winW - 2 - 1;
  const winY = inner.y + 1;
  g.rect(winX, winY, winW, winH).fill({ color: winColor, alpha: lit > 0.3 ? 0.75 : 0.2 });
  g.rect(winX + winW / 2, winY, 1, winH).fill({ color: 0x000000, alpha: 0.45 });
  g.rect(winX, winY + winH / 2, winW, 0.5).fill({ color: 0x000000, alpha: 0.4 });
  // Curtain panel on the side of the window facing the bed — with vertical fold strokes
  const curtainW = 1.6;
  const curtainX = mirrored ? winX + winW : winX - curtainW;
  g.rect(curtainX, winY, curtainW, winH + 0.5).fill({ color: curtainColor, alpha: 0.9 });
  // Vertical fold hints
  for (let f = 0; f < 3; f++) {
    g.rect(curtainX + 0.2 + f * 0.45, winY + 0.2, 0.1, winH).fill({
      color: lighten(curtainColor, 0.25),
      alpha: 0.55,
    });
  }
  // Tieback midway
  g.rect(curtainX, winY + winH * 0.55, curtainW, 0.3).fill({
    color: lighten(curtainColor, 0.35),
    alpha: 0.85,
  });
  // Suitcase on the floor near the bed
  if (hasSuitcase) {
    const sx = mirrored ? bedX + bedW * 0.6 : bedX + bedW * 0.1;
    const sy = bedY + bedH + 0.5;
    if (sy + 1.5 < inner.y + inner.h) {
      g.rect(sx, sy, 3, 1.5).fill({ color: 0x4a2a1a, alpha: 0.9 });
      g.rect(sx, sy, 3, 0.3).fill({ color: 0x7a4a2a, alpha: 0.85 });
      g.rect(sx + 1, sy - 0.5, 1, 0.5).fill({ color: 0x2a1a10, alpha: 0.9 });
    }
  }
  // Service tray on the bed
  if (hasTray) {
    const tx = bedX + bedW * 0.45;
    g.rect(tx, bedY + 0.3, 3, 1.2).fill({ color: 0xc0a070, alpha: 0.9 });
    g.rect(tx, bedY + 0.3, 3, 0.25).fill({ color: 0xe8c890, alpha: 0.85 });
    g.circle(tx + 0.7, bedY + 0.7, 0.5).fill({ color: 0xfff5e0, alpha: 0.95 });
    g.circle(tx + 2.2, bedY + 0.7, 0.4).fill({ color: 0x6a3a2a, alpha: 0.95 });
  }
}

function drawOfficeInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  isCoworking: boolean,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const rng = new Rng(seed);
  const lit = computeLitFraction(ctx, 0.4, 0.92);

  // Variation: desk density (-1..+1 desks vs. baseline), plant in a corner,
  // whiteboard on a wall, monitor orientation flips.
  const baselineDesks = Math.floor(inner.w / 8);
  const deskDelta = rng.int(-1, 1);
  const deskCount = Math.max(1, baselineDesks + deskDelta);
  const hasPlant = rng.chance(0.65);
  const plantOnLeft = rng.chance(0.5);
  const hasWhiteboard = rng.chance(0.55);
  const whiteboardLeft = rng.chance(0.5);
  const hasDoor = rng.chance(0.6);
  const doorOnLeft = rng.chance(0.5);
  const monitorFlipMask = rng.int(0, 0xff); // bitmask: which desks face away
  const appPaletteIdx = rng.int(0, OFFICE_APP_PALETTES.length - 1);
  // Coworking flavor: standing desk and sofa nook variations
  const hasStandDesk = isCoworking && rng.chance(0.7);
  const hasSofa = isCoworking && rng.chance(0.55);
  const hasLockers = isCoworking && rng.chance(0.4);

  // Floor tone
  g.rect(inner.x + 1, inner.y + inner.h - 1.5, inner.w - 2, 1).fill({
    color: 0x1a1e2a,
    alpha: 0.5,
  });

  const deskH = 3;
  const deskY = inner.y + inner.h - deskH - 2;
  const deskSpacing = deskCount > 0 ? Math.min(8, (inner.w - 4) / deskCount) : 8;
  for (let i = 0; i < deskCount; i++) {
    const dx = inner.x + 2 + i * deskSpacing;
    if (dx + 6 > inner.x + inner.w - 1) break;
    // Desk top + leg shadow
    g.rect(dx, deskY + deskH - 0.4, 6, 0.5).fill({ color: 0x000000, alpha: 0.35 });
    g.rect(dx, deskY, 6, deskH).fill({ color: 0x3a4258, alpha: 0.85 });
    g.rect(dx, deskY, 6, 0.4).fill({ color: 0x5a6480, alpha: 0.7 });
    // Chair behind desk (small back-rest hint)
    const chairX = dx + 1.5;
    g.rect(chairX, deskY + deskH + 0.2, 3, 1.6).fill({ color: 0x2a2a3a, alpha: 0.85 });
    g.rect(chairX + 0.5, deskY + deskH + 0.2, 2, 0.4).fill({ color: 0x4a4a5a, alpha: 0.85 });
    // Monitor: position varies by flip mask (front of desk vs. back).
    const flipped = (monitorFlipMask >> (i & 7)) & 1;
    const monX = flipped ? dx + 1 : dx + 2;
    const monW = 3.2;
    const monH = 2.2;
    const monY = deskY - monH;
    // Monitor frame
    g.rect(monX - 0.2, monY - 0.2, monW + 0.4, monH + 0.4).fill({
      color: 0x05080f,
      alpha: 0.95,
    });
    const blink = (i * 13 + (ctx?.elapsed ? Math.floor(ctx.elapsed / 200) : 0)) % 3 !== 0;
    if (blink && lit > 0.3) {
      // App-like screen content: 3 colored stripes from the palette
      const palette = OFFICE_APP_PALETTES[(appPaletteIdx + i) % OFFICE_APP_PALETTES.length]!;
      g.rect(monX, monY, monW, monH).fill({ color: palette[0]!, alpha: 0.95 });
      // Top bar (toolbar/menu)
      g.rect(monX, monY, monW, 0.4).fill({ color: palette[1]!, alpha: 0.85 });
      // Body lines (code/chart hint)
      g.rect(monX + 0.3, monY + 0.7, monW * 0.6, 0.25).fill({
        color: palette[2]!,
        alpha: 0.85,
      });
      g.rect(monX + 0.3, monY + 1.1, monW * 0.4, 0.25).fill({
        color: palette[1]!,
        alpha: 0.7,
      });
      g.rect(monX + 0.3, monY + 1.5, monW * 0.7, 0.25).fill({
        color: palette[2]!,
        alpha: 0.7,
      });
      // Screen glow
      g.rect(monX - 0.5, monY - 0.5, monW + 1, monH + 1).fill({
        color: winColor,
        alpha: 0.12,
      });
    } else {
      g.rect(monX, monY, monW, monH).fill({ color: 0x1a1e30, alpha: 0.85 });
    }
    // Monitor stand
    g.rect(monX + monW / 2 - 0.4, deskY - 0.5, 0.8, 0.6).fill({ color: 0x1a1e30, alpha: 0.85 });
    g.rect(monX + monW / 2 - 1, deskY - 0.1, 2, 0.3).fill({ color: 0x1a1e30, alpha: 0.85 });
  }
  // Window strip across the top — full-bleed skyline window with city silhouette behind it.
  // The reference shows wide aluminum-framed windows with a hazy daytime city visible through.
  const stripY = inner.y + 1;
  const stripH = Math.min(5, inner.h * 0.35);
  const stripX = inner.x + 2;
  const stripW = inner.w - 4;
  const isDay = (ctx?.dayPhase ?? 0.6) > 0.35;
  // Sky wash inside the window — pale blue by day, warm-amber-on-dark by night
  const skyColor = isDay ? 0xbcd4ee : winColor;
  g.rect(stripX, stripY, stripW, stripH).fill({
    color: skyColor,
    alpha: isDay ? 0.85 : (lit > 0.4 ? 0.78 : 0.18),
  });
  // Distant skyline silhouette — varying-height building blocks along the bottom of the window
  const sBuildings = Math.max(6, Math.floor(stripW / 2.4));
  const skylineColor = isDay ? 0x7a96b8 : 0x1a2438;
  for (let s = 0; s < sBuildings; s++) {
    const bx = stripX + s * (stripW / sBuildings);
    // Pseudo-random heights using bit shifts of seed (deterministic per-room).
    const hH = 1.2 + ((seed >> (s & 7)) & 7) * 0.32 + (s % 3) * 0.4;
    const bw = stripW / sBuildings - 0.25;
    g.rect(bx, stripY + stripH - hH, bw, hH).fill({
      color: skylineColor,
      alpha: isDay ? 0.85 : 0.92,
    });
    // Tiny lit window dots on far skyline at night
    if (!isDay && lit > 0.3 && s % 2 === 0) {
      g.rect(bx + bw * 0.3, stripY + stripH - hH * 0.6, 0.25, 0.25).fill({
        color: 0xffd07a,
        alpha: 0.85,
      });
    }
  }
  // Aluminum window frame (top + middle mullion + outer borders)
  g.rect(stripX, stripY, stripW, 0.4).fill({ color: 0x6a7488, alpha: 0.95 });
  g.rect(stripX, stripY + stripH - 0.4, stripW, 0.4).fill({ color: 0x4a5468, alpha: 0.95 });
  // Vertical mullions split the window into 3-4 panes
  const segs = isCoworking ? 4 : 3;
  for (let i = 1; i < segs; i++) {
    const mx = stripX + i * (stripW / segs);
    g.rect(mx - 0.2, stripY, 0.4, stripH).fill({ color: 0x4a5468, alpha: 0.95 });
  }
  // Horizontal mullion midway
  g.rect(stripX, stripY + stripH * 0.55, stripW, 0.3).fill({ color: 0x4a5468, alpha: 0.85 });
  // Door frame on a side
  if (hasDoor) {
    const doorW = 2;
    const doorH = Math.min(5, inner.h * 0.45);
    const doorX = doorOnLeft ? inner.x + 0.5 : inner.x + inner.w - doorW - 0.5;
    const doorY = inner.y + inner.h - doorH - 1.5;
    // Frame
    g.rect(doorX - 0.3, doorY - 0.3, doorW + 0.6, doorH + 0.3).fill({
      color: 0x4a3022,
      alpha: 0.85,
    });
    // Door panel
    g.rect(doorX, doorY, doorW, doorH).fill({ color: 0x6a4a30, alpha: 0.9 });
    // Doorknob
    g.circle(doorX + (doorOnLeft ? doorW - 0.3 : 0.3), doorY + doorH * 0.55, 0.25).fill({
      color: 0xf5c451,
      alpha: 0.95,
    });
  }
  // Whiteboard on a side wall (just below the window strip).
  if (hasWhiteboard) {
    const wbW = Math.min(7, inner.w * 0.3);
    const wbX = whiteboardLeft ? inner.x + 2 : inner.x + inner.w - wbW - 2;
    const wbY = stripY + stripH + 0.5;
    if (wbY + 3.5 < deskY - 2) {
      // Frame
      g.rect(wbX - 0.3, wbY - 0.3, wbW + 0.6, 3.6).fill({ color: 0x2a2a30, alpha: 0.85 });
      g.rect(wbX, wbY, wbW, 3).fill({ color: 0xf5f5f0, alpha: 0.92 });
      // Marker scribbles — multiple lines, mixed colors (notes look)
      g.rect(wbX + 0.6, wbY + 0.5, 1.4, 0.25).fill({ color: 0xd84a4a, alpha: 0.85 });
      g.rect(wbX + 2.2, wbY + 0.5, 0.8, 0.25).fill({ color: 0x4a8a4a, alpha: 0.85 });
      g.rect(wbX + 0.6, wbY + 1.1, 2.6, 0.25).fill({ color: 0x3a7ad8, alpha: 0.85 });
      g.rect(wbX + 0.6, wbY + 1.7, 1.8, 0.25).fill({ color: 0x2a2a30, alpha: 0.7 });
      g.rect(wbX + 0.6, wbY + 2.3, 2.2, 0.25).fill({ color: 0xd84a4a, alpha: 0.7 });
      // Sticky notes corner
      g.rect(wbX + wbW - 1.3, wbY + 0.4, 0.7, 0.7).fill({ color: 0xfff58a, alpha: 0.9 });
      g.rect(wbX + wbW - 1, wbY + 1.2, 0.7, 0.7).fill({ color: 0xff9aa8, alpha: 0.9 });
    }
  }
  // Potted plant in a corner — multi-leaf cluster for depth.
  if (hasPlant) {
    const px = plantOnLeft ? inner.x + 2 : inner.x + inner.w - 4;
    const py = deskY + deskH - 0.5;
    // Pot
    g.rect(px, py - 1, 2.4, 1.6).fill({ color: 0x6a3a28, alpha: 0.95 });
    g.rect(px, py - 1, 2.4, 0.3).fill({ color: 0x8a4a30, alpha: 0.85 });
    // Foliage clusters (3 layered greens)
    g.circle(px + 1.2, py - 1.3, 1.8).fill({ color: 0x2a6a3a, alpha: 0.9 });
    g.circle(px + 0.4, py - 2.3, 1.2).fill({ color: 0x4aa86a, alpha: 0.9 });
    g.circle(px + 1.9, py - 2.4, 1.1).fill({ color: 0x4aa86a, alpha: 0.9 });
    g.circle(px + 1.1, py - 3.1, 1).fill({ color: 0x6ac84a, alpha: 0.9 });
    // Leaf vein hints
    g.rect(px + 1, py - 3, 0.2, 1.2).fill({ color: 0x2a6a3a, alpha: 0.5 });
  }

  // Coworking extras: standing desk, sofa nook, lockers along back wall
  if (hasStandDesk) {
    const sdX = doorOnLeft ? inner.x + inner.w - 5 : inner.x + 2;
    const sdY = deskY - 1;
    g.rect(sdX, sdY - 2, 4, 0.6).fill({ color: 0x6a4a30, alpha: 0.9 });
    g.rect(sdX + 1.7, sdY - 1.4, 0.6, 1.4).fill({ color: 0x2a2a30, alpha: 0.85 });
    // Small plant on standing desk
    g.circle(sdX + 0.7, sdY - 2.3, 0.7).fill({ color: 0x4aa86a, alpha: 0.9 });
    g.rect(sdX + 0.4, sdY - 2, 0.6, 0.6).fill({ color: 0x6a3a28, alpha: 0.85 });
  }
  if (hasSofa) {
    const sfW = Math.min(7, inner.w * 0.35);
    const sfX = plantOnLeft ? inner.x + inner.w - sfW - 2 : inner.x + 2;
    const sfY = deskY - 0.3;
    g.rect(sfX, sfY, sfW, 1.6).fill({ color: 0x4a3a5a, alpha: 0.9 });
    g.rect(sfX, sfY - 1.2, sfW, 1.4).fill({ color: 0x6a4a7a, alpha: 0.9 });
    // Pillow
    g.rect(sfX + 0.4, sfY - 1.5, 1.2, 1.2).fill({ color: 0xf5c451, alpha: 0.85 });
  }
  if (hasLockers) {
    const lkX = inner.x + inner.w * 0.5 - 3;
    const lkY = stripY + stripH + 0.5;
    if (lkY + 4 < deskY - 1) {
      const lockerCount = 3;
      for (let i = 0; i < lockerCount; i++) {
        const lx = lkX + i * 2;
        g.rect(lx, lkY, 1.8, 4).fill({ color: 0x4a5a7a, alpha: 0.9 });
        g.rect(lx, lkY, 1.8, 0.3).fill({ color: 0x6a7a9a, alpha: 0.85 });
        // Latch
        g.rect(lx + 1.4, lkY + 1.8, 0.3, 0.4).fill({ color: 0x2a2a30, alpha: 0.95 });
      }
    }
  }
}

function drawRestaurantInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const rng = new Rng(seed);
  const lit = computeLitFraction(ctx, 0.55, 0.92);

  // Variation: pendant lamp count 2..4, tablecloth style, optional bar.
  const lampCount = rng.int(2, 4);
  const cloth = rng.pick(TABLECLOTH_STYLES);
  const hasBar = rng.chance(0.7) && inner.w > 14;
  const lampShade = rng.pick([0xff9050, 0xffb070, 0xffd07a, 0xff7a8a]);

  // Brick/wood back wall — gives the bistro a warm trattoria feel
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, inner.h - 2.5).fill({
    color: 0x2a1a0e,
    alpha: 0.55,
  });
  // Subtle brick row hints
  for (let r = 0; r < 4; r++) {
    g.rect(inner.x + 1, inner.y + 1 + r * 1.6, inner.w - 2, 0.12).fill({
      color: 0x4a2a16,
      alpha: 0.5,
    });
  }
  // Floor — dark wood with subtle grain
  g.rect(inner.x + 1, inner.y + inner.h - 1.8, inner.w - 2, 1.6).fill({
    color: 0x1a1208,
    alpha: 0.85,
  });
  for (let p = 0; p < 8; p++) {
    g.rect(inner.x + 1 + p * (inner.w - 2) / 8, inner.y + inner.h - 1, 0.4, 0.2).fill({
      color: 0x3a2a18, alpha: 0.6,
    });
  }

  // Brand sign on the left side wall — "BISTRO" plaque w/ glyph stripes
  const signX = inner.x + 1.5;
  const signY = inner.y + 0.8;
  const signW = Math.min(7, inner.w * 0.28);
  const signH = 1.6;
  g.rect(signX - 0.2, signY - 0.2, signW + 0.4, signH + 0.4).fill({ color: 0x4a3022, alpha: 0.95 });
  g.rect(signX, signY, signW, signH).fill({ color: 0x1a2018, alpha: 0.97 });
  // Faux-letter glyph stripes on the chalkboard
  const glyphY = signY + 0.42;
  const glyphH = 0.7;
  let gX = signX + 0.4;
  let gSeed = seed >>> 3;
  while (gX + 0.5 < signX + signW - 0.3) {
    const wlen = 0.5 + ((gSeed >> 1) & 3) * 0.12;
    g.rect(gX, glyphY, wlen, glyphH).fill({ color: 0xfff5e0, alpha: 0.92 });
    gX += wlen + 0.2;
    gSeed = (gSeed * 1103515245 + 12345) >>> 0;
  }
  // Tiny accent number block on the sign
  g.rect(signX + signW - 1.2, glyphY, 0.9, glyphH).fill({ color: 0xffd07a, alpha: 0.95 });

  const lampSpacing = inner.w / (lampCount + 1);
  for (let i = 0; i < lampCount; i++) {
    const lx = inner.x + lampSpacing * (i + 1);
    const ly = inner.y + 4;
    // Cord
    g.rect(lx - 0.3, inner.y + 1, 0.6, 3).fill({ color: 0x2a2a30, alpha: 0.85 });
    // Lamp shade rim
    g.rect(lx - 1.6, ly - 0.5, 3.2, 0.6).fill({ color: 0x2a2a30, alpha: 0.95 });
    g.circle(lx, ly + 0.2, 1.8).fill({ color: lampShade, alpha: lit > 0.3 ? 0.92 : 0.3 });
    if (lit > 0.4) {
      g.circle(lx, ly + 0.2, 7).fill({ color: lampShade, alpha: 0.08 });
      g.circle(lx, ly + 0.2, 5).fill({ color: lampShade, alpha: 0.16 });
      g.circle(lx, ly + 0.2, 3).fill({ color: lampShade, alpha: 0.28 });
    }
  }
  // Tables — fewer tables (one per lamp) but with chairs & full settings
  const tableY = inner.y + inner.h - 3;
  const tableWidth = 7;
  for (let i = 0; i < lampCount; i++) {
    const lx = inner.x + lampSpacing * (i + 1);
    const tx = lx - tableWidth / 2;
    // Chair backs (taller, rounded)
    g.rect(tx - 1.6, tableY - 1, 1.2, 3).fill({ color: 0x2a2230, alpha: 0.95 });
    g.rect(tx - 1.4, tableY - 0.8, 0.8, 1.4).fill({ color: 0x4a4050, alpha: 0.6 });
    g.rect(tx + tableWidth + 0.4, tableY - 1, 1.2, 3).fill({ color: 0x2a2230, alpha: 0.95 });
    g.rect(tx + tableWidth + 0.6, tableY - 0.8, 0.8, 1.4).fill({ color: 0x4a4050, alpha: 0.6 });
    // Chair legs hints
    g.rect(tx - 1.5, tableY + 1.8, 0.2, 1.3).fill({ color: 0x1a1218, alpha: 0.9 });
    g.rect(tx + tableWidth + 1.4, tableY + 1.8, 0.2, 1.3).fill({ color: 0x1a1218, alpha: 0.9 });
    // Tablecloth
    g.rect(tx, tableY + 1.6, tableWidth, 0.4).fill({ color: 0x000000, alpha: 0.35 });
    g.rect(tx, tableY, tableWidth, 1.5).fill({ color: cloth.base, alpha: 0.95 });
    g.rect(tx, tableY + 1.4, tableWidth, 0.5).fill({ color: 0x6a5040, alpha: 0.9 });
    if (cloth.striped && cloth.accent !== 0) {
      const stripeCount = 4;
      for (let s = 0; s < stripeCount; s++) {
        const sx = tx + (s + 0.5) * (tableWidth / stripeCount) - 0.35;
        g.rect(sx, tableY, 0.7, 1.5).fill({ color: cloth.accent, alpha: 0.7 });
      }
    }
    if (lit > 0.5) {
      const plateA = tx + tableWidth * 0.3;
      const plateB = tx + tableWidth * 0.7;
      g.circle(plateA, tableY + 0.7, 0.85).fill({ color: 0xfff5e0, alpha: 0.95 });
      g.circle(plateA, tableY + 0.7, 0.38).fill({ color: 0xffd09a, alpha: 0.85 });
      g.circle(plateB, tableY + 0.7, 0.85).fill({ color: 0xfff5e0, alpha: 0.95 });
      g.circle(plateB, tableY + 0.7, 0.38).fill({ color: 0x9a4a3a, alpha: 0.85 });
      // Wine glasses
      g.rect(tx + tableWidth * 0.45, tableY - 0.4, 0.3, 0.9).fill({ color: 0x6a2030, alpha: 0.85 });
      g.rect(tx + tableWidth * 0.55, tableY - 0.4, 0.3, 0.9).fill({ color: 0x6a2030, alpha: 0.85 });
      // Candle
      g.rect(tx + tableWidth / 2 - 0.18, tableY - 0.5, 0.36, 0.7).fill({
        color: 0xfff5e0, alpha: 0.9,
      });
      g.circle(tx + tableWidth / 2, tableY - 0.7, 0.35).fill({ color: 0xffd07a, alpha: 0.95 });
    }
  }
  // Bar counter — coffee/espresso bar against the right wall
  if (hasBar) {
    const barW = Math.min(inner.w * 0.32, 9);
    const barX = inner.x + inner.w - barW - 1.5;
    const barY = inner.y + inner.h - 5;
    // Counter front (wood)
    g.rect(barX, barY + 1, barW, 2.2).fill({ color: 0x3a2a1a, alpha: 0.97 });
    // Counter top (brass strip)
    g.rect(barX, barY + 0.7, barW, 0.4).fill({ color: 0xc89a4a, alpha: 0.95 });
    // Front panel grooves (vertical)
    for (let v = 0; v < 4; v++) {
      g.rect(barX + (v + 0.5) * (barW / 4) - 0.08, barY + 1.2, 0.16, 1.8).fill({
        color: 0x1a1208, alpha: 0.7,
      });
    }
    // Bottle / glass shelf above the bar
    const shelfY = barY - 2.5;
    g.rect(barX, shelfY + 1.4, barW, 0.3).fill({ color: 0x4a3022, alpha: 0.95 });
    g.rect(barX, shelfY - 0.3, barW, 0.3).fill({ color: 0x4a3022, alpha: 0.95 });
    const bottleColors = [0x4a8a4a, 0x9a3a3a, 0x3a5a8a, 0xc89a4a, 0xfff5e0];
    for (let b = 0; b < 5; b++) {
      const bx = barX + 0.4 + b * (barW - 0.8) / 5;
      const bColor = bottleColors[b % bottleColors.length]!;
      g.rect(bx, shelfY, 0.6, 1.4).fill({ color: bColor, alpha: 0.9 });
      g.rect(bx + 0.15, shelfY - 0.3, 0.3, 0.4).fill({ color: bColor, alpha: 0.95 });
    }
    // Espresso machine on bar (silver box)
    const emX = barX + 0.5;
    g.rect(emX, barY - 0.6, 1.8, 1.3).fill({ color: 0xc8c8d0, alpha: 0.95 });
    g.rect(emX, barY - 0.6, 1.8, 0.25).fill({ color: 0xfff5e0, alpha: 0.7 });
    g.rect(emX + 0.7, barY + 0.4, 0.4, 0.3).fill({ color: 0x2a2a30, alpha: 0.95 });
    // Bar stools facing the counter
    const stoolCount = Math.max(2, Math.floor(barW / 3));
    for (let s = 0; s < stoolCount; s++) {
      const sx = barX + (s + 0.5) * (barW / stoolCount);
      g.circle(sx, barY + 3.5, 0.6).fill({ color: 0x6a4a30, alpha: 0.95 });
      g.rect(sx - 0.12, barY + 3.5, 0.24, 1.3).fill({ color: 0x2a2a30, alpha: 0.92 });
    }
  }
}

function drawCondoInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const rng = new Rng(seed);
  const lit = computeLitFraction(ctx, 0.4, 0.85);

  // Variations
  const couchColor = rng.pick(CONDO_COUCH_COLORS);
  const cabinetColor = rng.pick([0xe8d8a8, 0xd0b884, 0xc8a47a, 0xb89060]);
  const fridgeWhite = rng.chance(0.7);
  const artColor = rng.pick([0xd84a4a, 0xf5c451, 0x4aa86a, 0x9a4ac8, 0x6aa8ff]);
  const mirrored = rng.chance(0.5);
  const cushionColor = rng.pick([0xfff5e0, 0xf5c451, 0xff9aa8, 0x9de6a8]);

  // Three-zone split — kitchen | living | bath. Living is the dominant middle zone.
  // Mirror swaps kitchen and bath ends.
  const kitchenW = inner.w * 0.32;
  const livingW = inner.w * 0.42;
  const bathW = inner.w * 0.26;
  const kitchenX = mirrored ? inner.x + livingW + bathW : inner.x;
  const livingX = mirrored ? inner.x + bathW : inner.x + kitchenW;
  const bathX = mirrored ? inner.x : inner.x + kitchenW + livingW;

  // Warm wood floor wash spans full width
  g.rect(inner.x, inner.y + inner.h - 1.6, inner.w, 1.4).fill({
    color: 0x4a3022,
    alpha: 0.7,
  });
  for (let p = 0; p < 6; p++) {
    g.rect(inner.x + 1 + (p * (inner.w - 2)) / 6, inner.y + inner.h - 0.6, 0.4, 0.25).fill({
      color: 0x6a4a30,
      alpha: 0.5,
    });
  }
  // Wall dividers between zones
  g.rect(livingX - 0.2, inner.y + 0.5, 0.3, inner.h - 1.5).fill({ color: 0x05080f, alpha: 0.85 });
  g.rect(livingX + livingW - 0.1, inner.y + 0.5, 0.3, inner.h - 1.5).fill({ color: 0x05080f, alpha: 0.85 });

  // ===== KITCHEN ZONE =====
  // Slightly warmer wall tone behind kitchen
  g.rect(kitchenX, inner.y, kitchenW, inner.h - 0.5).fill({ color: 0x1f1a14, alpha: 0.45 });
  // Tall fridge against the outer wall
  const fridgeW = Math.min(3, kitchenW * 0.3);
  const fridgeH = inner.h - 4;
  const fridgeX = kitchenX + 0.4;
  const fridgeY = inner.y + 1.5;
  g.rect(fridgeX, fridgeY, fridgeW, fridgeH).fill({
    color: fridgeWhite ? 0xe8e8e0 : 0xc8c8b8,
    alpha: 0.95,
  });
  g.rect(fridgeX, fridgeY, fridgeW, 0.4).fill({ color: 0xfff5e0, alpha: 0.85 });
  // Door split (freezer over fridge)
  g.rect(fridgeX, fridgeY + fridgeH * 0.38, fridgeW, 0.18).fill({ color: 0x9a9a90, alpha: 0.85 });
  // Vertical handles
  g.rect(fridgeX + fridgeW - 0.35, fridgeY + 0.6, 0.18, fridgeH * 0.32).fill({ color: 0x6a6a60, alpha: 0.95 });
  g.rect(fridgeX + fridgeW - 0.35, fridgeY + fridgeH * 0.5, 0.18, fridgeH * 0.42).fill({ color: 0x6a6a60, alpha: 0.95 });

  // Counter + lower cabinets along the rest of the kitchen wall
  const counterX = fridgeX + fridgeW + 0.4;
  const counterRight = kitchenX + kitchenW - 0.4;
  const counterW = counterRight - counterX;
  const counterY = inner.y + inner.h - 5;
  if (counterW > 2) {
    // Lower cabinet face
    g.rect(counterX, counterY + 0.7, counterW, 3).fill({ color: cabinetColor, alpha: 0.95 });
    // Countertop slab
    g.rect(counterX, counterY, counterW, 0.7).fill({ color: 0x3a3a40, alpha: 0.95 });
    g.rect(counterX, counterY, counterW, 0.2).fill({ color: 0x9a9aa0, alpha: 0.85 });
    // Cabinet door splits
    const cabSplit = Math.max(2, Math.floor(counterW / 1.6));
    for (let c = 1; c < cabSplit; c++) {
      g.rect(counterX + (c * counterW) / cabSplit - 0.08, counterY + 0.9, 0.16, 2.6).fill({
        color: 0x4a3022,
        alpha: 0.7,
      });
    }
    for (let c = 0; c < cabSplit; c++) {
      g.rect(counterX + ((c + 0.5) * counterW) / cabSplit - 0.4, counterY + 1.4, 0.8, 0.16).fill({
        color: 0x4a3022,
        alpha: 0.95,
      });
    }
    // Stove top (4 burners)
    if (counterW > 3.5) {
      const stoveX = counterX + counterW * 0.18;
      const stoveW = Math.min(2.4, counterW * 0.35);
      g.rect(stoveX, counterY + 0.05, stoveW, 0.6).fill({ color: 0x1a1a1a, alpha: 0.95 });
      g.circle(stoveX + stoveW * 0.25, counterY + 0.25, 0.22).fill({ color: 0x4a4a4a, alpha: 0.95 });
      g.circle(stoveX + stoveW * 0.7, counterY + 0.25, 0.22).fill({ color: 0x4a4a4a, alpha: 0.95 });
      g.circle(stoveX + stoveW * 0.25, counterY + 0.5, 0.22).fill({ color: 0x4a4a4a, alpha: 0.95 });
      g.circle(stoveX + stoveW * 0.7, counterY + 0.5, 0.22).fill({ color: 0x4a4a4a, alpha: 0.95 });
    }
    // Sink basin
    if (counterW > 5) {
      const sinkX = counterX + counterW * 0.6;
      g.rect(sinkX, counterY + 0.1, 1.6, 0.5).fill({ color: 0x6a7884, alpha: 0.95 });
      g.rect(sinkX + 0.1, counterY + 0.18, 1.4, 0.34).fill({ color: 0x2a3038, alpha: 0.95 });
      g.rect(sinkX + 0.7, counterY - 0.5, 0.18, 0.7).fill({ color: 0x9aa0a8, alpha: 0.95 });
      g.rect(sinkX + 0.7, counterY - 0.5, 0.5, 0.13).fill({ color: 0x9aa0a8, alpha: 0.95 });
    }
    // Upper cabinets / shelf
    const upperY = inner.y + 1.5;
    g.rect(counterX, upperY, counterW, 1.6).fill({ color: cabinetColor, alpha: 0.92 });
    g.rect(counterX, upperY, counterW, 0.3).fill({ color: lighten(cabinetColor, 0.2), alpha: 0.9 });
    g.rect(counterX + counterW / 2 - 0.08, upperY + 0.2, 0.16, 1.2).fill({ color: 0x4a3022, alpha: 0.7 });
    // Pendant cabinet light
    if (lit > 0.3) {
      g.circle(counterX + counterW * 0.5, counterY - 0.6, 0.4).fill({ color: 0xffd07a, alpha: 0.95 });
      g.circle(counterX + counterW * 0.5, counterY - 0.6, 1.2).fill({ color: 0xffd07a, alpha: 0.18 });
    }
  }

  // ===== LIVING ZONE =====
  // Living window with skyline silhouette
  const winW = Math.min(7, livingW * 0.55);
  const winH = inner.h * 0.5;
  const winX = livingX + (livingW - winW) / 2;
  const winY = inner.y + 1.5;
  const isDay = (ctx?.dayPhase ?? 0.6) > 0.35;
  g.rect(winX, winY, winW, winH).fill({
    color: isDay ? 0xbcd4ee : winColor,
    alpha: isDay ? 0.85 : lit > 0.3 ? 0.7 : 0.2,
  });
  const skylineColor = isDay ? 0x7a96b8 : 0x1a2438;
  for (let s = 0; s < 5; s++) {
    const bx = winX + s * (winW / 5);
    const bh = 0.6 + ((seed >> (s + 3)) & 3) * 0.4;
    g.rect(bx, winY + winH - bh, winW / 5 - 0.15, bh).fill({ color: skylineColor, alpha: 0.85 });
  }
  // Window frame
  g.rect(winX - 0.2, winY - 0.2, winW + 0.4, 0.4).fill({ color: 0x4a3022, alpha: 0.95 });
  g.rect(winX - 0.2, winY + winH - 0.2, winW + 0.4, 0.4).fill({ color: 0x4a3022, alpha: 0.95 });
  g.rect(winX + winW / 2 - 0.15, winY, 0.3, winH).fill({ color: 0x4a3022, alpha: 0.85 });

  // Couch beneath the window — main feature
  const couchY = inner.y + inner.h - 4;
  const couchX = livingX + 0.8;
  const couchW = livingW - 1.6;
  g.rect(couchX, couchY + 2.7, couchW, 0.4).fill({ color: 0x000000, alpha: 0.4 });
  g.rect(couchX, couchY, couchW, 2.8).fill({ color: couchColor, alpha: 0.95 });
  g.rect(couchX, couchY - 1.4, couchW, 1.4).fill({ color: lighten(couchColor, 0.18), alpha: 0.92 });
  g.rect(couchX, couchY - 1.4, couchW, 0.3).fill({ color: lighten(couchColor, 0.4), alpha: 0.85 });
  // Cushion divider
  g.rect(couchX + couchW / 2 - 0.15, couchY, 0.3, 2.8).fill({ color: 0x000000, alpha: 0.3 });
  // Two throw pillows on the back
  g.rect(couchX + 0.4, couchY - 1.7, 1.3, 1.1).fill({ color: cushionColor, alpha: 0.95 });
  g.rect(couchX + couchW - 1.7, couchY - 1.7, 1.3, 1.1).fill({
    color: lighten(cushionColor, 0.2),
    alpha: 0.9,
  });

  // Side table + floor lamp
  const lampX = couchX + couchW + 0.3;
  if (lampX + 1 < bathX - 0.3 && lampX + 1 < livingX + livingW) {
    // Side table
    g.rect(lampX, couchY + 0.5, 1.2, 1.4).fill({ color: 0x4a3022, alpha: 0.95 });
    g.rect(lampX, couchY + 0.5, 1.2, 0.3).fill({ color: 0x6a4a30, alpha: 0.9 });
  }

  // Framed art above couch
  const artW = Math.min(3.6, livingW * 0.32);
  const artX = couchX + (couchW - artW) / 2;
  const artY = couchY - 4;
  if (artY > inner.y + 1) {
    g.rect(artX - 0.3, artY - 0.3, artW + 0.6, 2.4).fill({ color: 0x2a1a10, alpha: 0.95 });
    g.rect(artX, artY, artW, 1.8).fill({ color: artColor, alpha: 0.92 });
    g.poly([
      artX + artW * 0.1,
      artY + 1.4,
      artX + artW * 0.45,
      artY + 0.4,
      artX + artW * 0.8,
      artY + 1.4,
    ]).fill({ color: lighten(artColor, 0.4), alpha: 0.75 });
    g.circle(artX + artW * 0.3, artY + 0.4, 0.22).fill({ color: 0xfff5e0, alpha: 0.85 });
  }

  // Pendant ceiling light over the living area
  if (lit > 0.35) {
    const cx = livingX + livingW / 2;
    g.rect(cx - 0.15, inner.y + 0.3, 0.3, 1.6).fill({ color: 0x2a2a30, alpha: 0.9 });
    g.rect(cx - 1, inner.y + 1.7, 2, 0.4).fill({ color: 0x2a2a30, alpha: 0.95 });
    g.circle(cx, inner.y + 2.4, 0.7).fill({ color: 0xffd07a, alpha: 0.95 });
    g.circle(cx, inner.y + 2.4, 2).fill({ color: 0xffd07a, alpha: 0.16 });
  }

  // ===== BATHROOM ZONE =====
  g.rect(bathX, inner.y, bathW, inner.h - 0.5).fill({ color: 0x1c2028, alpha: 0.5 });
  // Tile floor
  const tileFloorY = inner.y + inner.h - 2.4;
  g.rect(bathX, tileFloorY, bathW, 1.8).fill({ color: 0x3a4048, alpha: 0.85 });
  for (let t = 0; t < 6; t++) {
    g.rect(bathX + 0.3 + (t * (bathW - 0.6)) / 6, tileFloorY + 0.5, 0.13, 0.13).fill({
      color: 0x6a7488,
      alpha: 0.6,
    });
  }
  // Wall tile band (subtle teal)
  g.rect(bathX, inner.y + 0.5, bathW, inner.h - 3).fill({ color: 0x6a8ea0, alpha: 0.18 });
  for (let t = 0; t < 4; t++) {
    g.rect(bathX, inner.y + 1 + t * 1.5, bathW, 0.1).fill({ color: 0x000000, alpha: 0.22 });
  }

  // Toilet (bowl + tank) on left of bath zone
  const toiX = bathX + 0.4;
  const toiY = inner.y + inner.h - 5;
  g.rect(toiX, toiY, 1.7, 1.8).fill({ color: 0xfff5e0, alpha: 0.95 });
  g.rect(toiX, toiY, 1.7, 0.25).fill({ color: 0xc8c0b0, alpha: 0.85 });
  g.rect(toiX + 0.65, toiY + 0.4, 0.4, 0.25).fill({ color: 0x9a9a90, alpha: 0.95 });
  g.rect(toiX, toiY + 1.8, 1.7, 1.4).fill({ color: 0xfff5e0, alpha: 0.95 });
  g.rect(toiX + 0.15, toiY + 1.95, 1.4, 1.1).fill({ color: 0xc8d4d8, alpha: 0.85 });
  g.rect(toiX, toiY + 1.8, 1.7, 0.18).fill({ color: 0xc8c0b0, alpha: 0.85 });

  // Sink + mirror on the right of bath zone
  const sinkX = bathX + bathW - 2.4;
  if (sinkX > toiX + 1.9) {
    const sinkY = inner.y + inner.h - 4.4;
    // Pedestal cabinet
    g.rect(sinkX, sinkY + 0.9, 2.1, 2.4).fill({ color: 0x6a7488, alpha: 0.95 });
    g.rect(sinkX, sinkY + 0.9, 2.1, 0.25).fill({ color: 0x9aa4b8, alpha: 0.85 });
    // Basin
    g.rect(sinkX - 0.2, sinkY + 0.3, 2.5, 0.65).fill({ color: 0xfff5e0, alpha: 0.95 });
    g.rect(sinkX, sinkY + 0.5, 2.1, 0.4).fill({ color: 0xc8d4d8, alpha: 0.85 });
    // Faucet
    g.rect(sinkX + 1, sinkY - 0.4, 0.18, 0.7).fill({ color: 0x9aa0a8, alpha: 0.95 });
    g.rect(sinkX + 1, sinkY - 0.4, 0.4, 0.13).fill({ color: 0x9aa0a8, alpha: 0.95 });
    // Mirror above
    const mirH = inner.h * 0.4;
    const mirY = inner.y + 1.4;
    if (mirY + mirH < sinkY) {
      g.rect(sinkX - 0.3, mirY - 0.3, 2.7, mirH + 0.3).fill({ color: 0x4a3022, alpha: 0.95 });
      g.rect(sinkX, mirY, 2.1, mirH).fill({ color: 0xb6e0e8, alpha: 0.65 });
      g.rect(sinkX + 0.3, mirY + 0.3, 0.5, mirH - 0.6).fill({ color: 0xfff5e0, alpha: 0.25 });
    }
  }

  // Bath wall sconce above mirror
  if (lit > 0.3) {
    g.circle(bathX + bathW * 0.65, inner.y + 1.1, 0.5).fill({ color: 0xfff5e0, alpha: 0.92 });
    g.circle(bathX + bathW * 0.65, inner.y + 1.1, 1.4).fill({ color: 0xfff5e0, alpha: 0.18 });
  }
}

/** Brighten a 0xRRGGBB color by mixing toward white. */
function lighten(color: number, amount: number): number {
  const r = (color >> 16) & 0xff;
  const g = (color >> 8) & 0xff;
  const b = color & 0xff;
  const nr = Math.min(255, r + Math.round((255 - r) * amount));
  const ng = Math.min(255, g + Math.round((255 - g) * amount));
  const nb = Math.min(255, b + Math.round((255 - b) * amount));
  return (nr << 16) | (ng << 8) | nb;
}

function drawLobbyInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  tint: number,
  ctx?: RoomRenderContext,
) {
  // Tall pillars + bright entrance — lobby always feels alive
  const lit = Math.max(0.6, computeLitFraction(ctx, 0.55, 0.95));
  // Lobby uses room id-derived seed via inner.x+y so it varies per-instance.
  const flagColor = LOBBY_FLAG_COLORS[((inner.x | 0) + (inner.y | 0) >>> 0) % LOBBY_FLAG_COLORS.length]!;

  // Marble floor base (lighter than the body)
  const floorY = inner.y + inner.h - 2.5;
  g.rect(inner.x + 1, floorY, inner.w - 2, 2).fill({ color: 0x2a2438, alpha: 0.85 });
  // Marble diamond pattern — subtle diagonal lines
  for (let i = 0; i < 8; i++) {
    const tx = inner.x + 2 + i * (inner.w - 4) / 8;
    g.rect(tx, floorY + 0.4, 0.4, 0.4).fill({ color: lighten(tint, 0.3), alpha: 0.4 });
    g.rect(tx + (inner.w - 4) / 16, floorY + 1, 0.4, 0.4).fill({
      color: lighten(tint, 0.3),
      alpha: 0.35,
    });
  }
  // Floor reflection sheen
  g.rect(inner.x + 1, floorY, inner.w - 2, 0.3).fill({ color: winColor, alpha: 0.4 });

  // Tall pillars
  const pillarCount = Math.max(3, Math.floor(inner.w / 6));
  for (let i = 1; i < pillarCount; i++) {
    const px = inner.x + (inner.w / pillarCount) * i;
    g.rect(px - 0.5, inner.y + 1, 1, inner.h - 3).fill({ color: tint, alpha: 0.55 });
    // Pillar capital
    g.rect(px - 0.9, inner.y + 1, 1.8, 0.5).fill({ color: lighten(tint, 0.3), alpha: 0.7 });
    // Pillar base
    g.rect(px - 0.9, inner.y + inner.h - 3.5, 1.8, 0.5).fill({
      color: lighten(tint, 0.2),
      alpha: 0.7,
    });
  }

  // Door arch — main entrance in middle
  const doorW = Math.min(8, inner.w * 0.35);
  const doorX = inner.x + inner.w / 2 - doorW / 2;
  g.rect(doorX, inner.y + inner.h - 5, doorW, 4).fill({
    color: winColor,
    alpha: lit * 0.9,
  });
  // Door split line
  g.rect(doorX + doorW / 2 - 0.2, inner.y + inner.h - 5, 0.4, 4).fill({
    color: 0x2a2030,
    alpha: 0.6,
  });

  // Concierge desk (left of center)
  const deskW = Math.min(7, inner.w * 0.25);
  const deskX = inner.x + 2;
  const deskY = inner.y + inner.h - 4.5;
  g.rect(deskX, deskY, deskW, 2.5).fill({ color: 0x4a3022, alpha: 0.95 });
  g.rect(deskX, deskY, deskW, 0.4).fill({ color: 0x6a4a30, alpha: 0.9 });
  g.rect(deskX, deskY + 0.5, deskW, 0.3).fill({ color: 0xc89a4a, alpha: 0.85 });
  // Tiny computer monitor on the desk
  g.rect(deskX + deskW * 0.2, deskY - 1.4, 1.6, 1.3).fill({ color: 0x05080f, alpha: 0.95 });
  if (lit > 0.3) {
    g.rect(deskX + deskW * 0.2 + 0.15, deskY - 1.25, 1.3, 1).fill({
      color: winColor,
      alpha: 0.75,
    });
  }
  // Telephone hint
  g.rect(deskX + deskW * 0.7, deskY - 0.5, 1, 0.5).fill({ color: 0x2a2a30, alpha: 0.95 });

  // Sitting area (right of center): couch + small table + plant
  const sitX = inner.x + inner.w - 9;
  if (sitX > doorX + doorW + 1) {
    const sitY = inner.y + inner.h - 4;
    // Couch
    g.rect(sitX, sitY, 5, 2).fill({ color: 0x4a3a5a, alpha: 0.92 });
    g.rect(sitX, sitY - 1.3, 5, 1.5).fill({ color: 0x6a4a7a, alpha: 0.92 });
    // Pillow
    g.rect(sitX + 0.4, sitY - 1.5, 1, 1).fill({ color: 0xf5c451, alpha: 0.9 });
    // Coffee table
    g.rect(sitX + 5.3, sitY + 0.4, 1.6, 1).fill({ color: 0x4a3022, alpha: 0.95 });
    // Plant in tall pot
    g.rect(sitX + 7.2, sitY - 1.4, 1.4, 3).fill({ color: 0x4a2a18, alpha: 0.95 });
    g.circle(sitX + 7.9, sitY - 2, 1.4).fill({ color: 0x2a6a3a, alpha: 0.92 });
    g.circle(sitX + 7.4, sitY - 2.8, 0.9).fill({ color: 0x4aa86a, alpha: 0.92 });
    g.circle(sitX + 8.4, sitY - 2.8, 0.9).fill({ color: 0x4aa86a, alpha: 0.92 });
  }

  // Flag/banner above the concierge — small triangular tail
  const flagX = deskX + deskW * 0.5;
  const flagY = inner.y + 1.5;
  g.rect(flagX - 0.3, flagY, 0.4, 4).fill({ color: 0x2a2a30, alpha: 0.95 });
  g.rect(flagX, flagY + 0.4, 3.2, 1.6).fill({ color: flagColor, alpha: 0.95 });
  g.rect(flagX + 3.2, flagY + 0.4, 0.6, 1.6).fill({ color: 0x000000, alpha: 0.4 });
  // Tiny logo dot on flag
  g.circle(flagX + 1.6, flagY + 1.2, 0.4).fill({ color: 0xf5c451, alpha: 0.95 });

  // Elevator-door indicators (light strip near door arch)
  for (let e = 0; e < 2; e++) {
    const ex = doorX + doorW / 2 + (e === 0 ? -doorW / 2 - 0.6 : doorW / 2 + 0.2);
    g.rect(ex, inner.y + inner.h - 6, 0.4, 1).fill({
      color: e === 0 ? 0x9de6a8 : 0xff7a8a,
      alpha: 0.95,
    });
  }
}

function drawShopInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const rng = new Rng(seed);
  const lit = computeLitFraction(ctx, 0.5, 0.95);

  // Variations
  const awning = rng.pick(AWNING_PALETTES);
  const displayPalette = rng.pick(SHOP_DISPLAY_PALETTES);
  const hasMannequin = rng.chance(0.45);
  const hasRegister = rng.chance(0.7);
  const sideOnLeft = rng.chance(0.5);

  // Shopfront window — full glass behind everything
  g.rect(inner.x + 1, inner.y + 3, inner.w - 2, inner.h - 6).fill({
    color: winColor,
    alpha: lit > 0.3 ? 0.32 : 0.1,
  });
  // Window frame mullions (vertical) — divides window into 3 panes
  for (let m = 1; m < 3; m++) {
    g.rect(inner.x + 1 + (m * (inner.w - 2)) / 3 - 0.2, inner.y + 3, 0.4, inner.h - 6).fill({
      color: 0x05080f,
      alpha: 0.85,
    });
  }
  // Top + bottom window frame
  g.rect(inner.x + 1, inner.y + 3, inner.w - 2, 0.4).fill({ color: 0x05080f, alpha: 0.85 });
  g.rect(inner.x + 1, inner.y + inner.h - 3.4, inner.w - 2, 0.4).fill({ color: 0x05080f, alpha: 0.85 });

  // Branded sign banner across the top — solid color block + faux-letter glyph stripes
  // Reads as a storefront marquee at any zoom level.
  const signY = inner.y + 0.4;
  const signH = 2.2;
  g.rect(inner.x + 1, signY, inner.w - 2, signH).fill({ color: awning.a, alpha: 0.97 });
  g.rect(inner.x + 1, signY + signH - 0.35, inner.w - 2, 0.35).fill({ color: 0x000000, alpha: 0.35 });
  g.rect(inner.x + 1, signY, inner.w - 2, 0.3).fill({ color: lighten(awning.a, 0.3), alpha: 0.85 });
  // Faux-letter glyph blocks (three short words)
  const letterColor = 0xfff5e0;
  const letterY = signY + 0.7;
  const letterH = 0.95;
  // Generate a deterministic pseudo-text pattern: blocks of width 0.7-1.1 with 0.25 gaps
  let cx = inner.x + 2.5;
  const maxX = inner.x + inner.w - 2.5;
  let letterSeed = seed;
  while (cx < maxX) {
    const wlen = 0.7 + ((letterSeed >> 1) & 3) * 0.18;
    const skip = ((letterSeed & 7) === 7);
    if (!skip && cx + wlen <= maxX) {
      g.rect(cx, letterY, wlen, letterH).fill({ color: letterColor, alpha: 0.95 });
    }
    cx += wlen + 0.25 + (skip ? 0.6 : 0);
    letterSeed = (letterSeed * 1103515245 + 12345) >>> 0;
  }

  // Tile floor with subtle pattern
  const floorY = inner.y + inner.h - 1.8;
  g.rect(inner.x + 1, floorY, inner.w - 2, 1.6).fill({ color: 0x2a2228, alpha: 0.9 });
  for (let t = 0; t < 8; t++) {
    g.rect(inner.x + 1 + t * (inner.w - 2) / 8, floorY + 0.5, 0.2, 0.2).fill({
      color: 0x4a4048, alpha: 0.7,
    });
  }

  // Tall product shelves — 3 columns of stacked goods filling the back wall
  const shelfTop = inner.y + 3.5;
  const shelfBottom = inner.y + inner.h - 4;
  const shelfH = shelfBottom - shelfTop;
  if (shelfH > 4) {
    const shelfCols = 3;
    const colSpacing = (inner.w - 4) / shelfCols;
    for (let c = 0; c < shelfCols; c++) {
      const sx = inner.x + 2 + c * colSpacing;
      const sw = colSpacing - 0.6;
      // Cabinet/shelf back panel
      g.rect(sx, shelfTop, sw, shelfH).fill({ color: 0x2a1a10, alpha: 0.92 });
      // Vertical side rails
      g.rect(sx, shelfTop, 0.3, shelfH).fill({ color: 0x4a3022, alpha: 0.95 });
      g.rect(sx + sw - 0.3, shelfTop, 0.3, shelfH).fill({ color: 0x4a3022, alpha: 0.95 });
      // 3-4 horizontal shelf boards
      const tiers = Math.max(3, Math.floor(shelfH / 1.7));
      for (let t = 0; t < tiers; t++) {
        const ty = shelfTop + (t + 1) * (shelfH / tiers) - 0.3;
        g.rect(sx + 0.3, ty, sw - 0.6, 0.35).fill({ color: 0x6a4a30, alpha: 0.95 });
      }
      // Products on each tier — bag/box silhouettes per slot
      for (let t = 0; t < tiers; t++) {
        const tierY = shelfTop + t * (shelfH / tiers);
        const tierH = shelfH / tiers - 0.3;
        const slots = Math.max(2, Math.floor((sw - 0.6) / 0.9));
        for (let i = 0; i < slots; i++) {
          const ix = sx + 0.5 + i * ((sw - 1) / slots);
          const itemH = tierH * (0.55 + ((seed >> (c * 7 + t * 3 + i)) & 3) * 0.1);
          const color = displayPalette[(c + t + i) % displayPalette.length]!;
          g.rect(ix, tierY + tierH - itemH, (sw - 1) / slots - 0.15, itemH).fill({
            color, alpha: 0.95,
          });
          // Highlight
          g.rect(ix, tierY + tierH - itemH, (sw - 1) / slots - 0.15, 0.2).fill({
            color: 0xfff5e0, alpha: 0.35,
          });
          // Bag-handle hint at top of tall items
          if (itemH > tierH * 0.7) {
            g.rect(ix + (sw - 1) / slots * 0.25, tierY + tierH - itemH - 0.3, 0.2, 0.4).fill({
              color: 0x000000, alpha: 0.6,
            });
          }
        }
      }
    }
  }

  // Cash register / counter near the floor
  if (hasRegister) {
    const rX = sideOnLeft ? inner.x + 1.5 : inner.x + inner.w - 5;
    const rY = inner.y + inner.h - 4;
    g.rect(rX, rY, 3.5, 2.2).fill({ color: 0x4a3022, alpha: 0.97 });
    g.rect(rX, rY, 3.5, 0.35).fill({ color: 0x6a4a30, alpha: 0.92 });
    // Wood grain
    g.rect(rX, rY + 0.8, 3.5, 0.15).fill({ color: 0x2a1a10, alpha: 0.6 });
    // Register on counter
    g.rect(rX + 0.6, rY - 1.4, 2.2, 1.4).fill({ color: 0x2a2a30, alpha: 0.95 });
    g.rect(rX + 0.8, rY - 1.25, 1.8, 0.45).fill({
      color: lit > 0.3 ? winColor : 0x1a1a24, alpha: 0.92,
    });
  }

  // Mannequin in the window
  if (hasMannequin) {
    const mX = sideOnLeft ? inner.x + inner.w - 3.5 : inner.x + 1.5;
    const mY = inner.y + inner.h - 8;
    if (mY > inner.y + 4) {
      g.rect(mX + 0.7, mY + 5.5, 0.5, 1.2).fill({ color: 0x2a2a30, alpha: 0.9 });
      g.rect(mX + 0.2, mY + 6.5, 1.6, 0.35).fill({ color: 0x2a2a30, alpha: 0.9 });
      g.rect(mX + 0.4, mY + 1.5, 1.2, 4).fill({ color: 0xc89a4a, alpha: 0.95 });
      const outfitColor = displayPalette[1 % displayPalette.length]!;
      g.rect(mX + 0.5, mY + 2, 1, 2.5).fill({ color: outfitColor, alpha: 0.95 });
      g.circle(mX + 1, mY + 0.9, 0.65).fill({ color: 0xc89a4a, alpha: 0.95 });
    }
  }

  // Potted plants flanking the storefront
  for (let s = 0; s < 2; s++) {
    const onLeft = s === 0;
    const px = onLeft ? inner.x + 1.5 : inner.x + inner.w - 3.5;
    const py = inner.y + inner.h - 3;
    g.rect(px, py - 0.5, 1.8, 1.4).fill({ color: 0x4a2a18, alpha: 0.95 });
    g.rect(px, py - 0.5, 1.8, 0.3).fill({ color: 0x6a3a28, alpha: 0.85 });
    g.circle(px + 0.9, py - 1.4, 1.4).fill({ color: 0x2a6a3a, alpha: 0.92 });
    g.circle(px + 0.3, py - 2.2, 0.9).fill({ color: 0x4aa86a, alpha: 0.92 });
    g.circle(px + 1.5, py - 2.2, 0.9).fill({ color: 0x4aa86a, alpha: 0.92 });
    g.circle(px + 0.9, py - 2.8, 0.7).fill({ color: 0x6ac84a, alpha: 0.92 });
  }
}

function drawGardenInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const rng = new Rng(seed);
  const palette = rng.pick(GARDEN_PALETTES);
  const hasBench = rng.chance(0.55) && inner.w > 10;
  const benchOnLeft = rng.chance(0.5);
  const hasFountain = rng.chance(0.5) && inner.w > 12;
  const fountainOnLeft = rng.chance(0.5);
  // Pre-roll a flower mask so each plant either has a bloom or doesn't.
  const flowerMask = rng.int(0, 0xffff);

  // Earth/grass strip at the floor
  g.rect(inner.x + 1, inner.y + inner.h - 2, inner.w - 2, 1.5).fill({
    color: 0x2a3a1a,
    alpha: 0.7,
  });
  g.rect(inner.x + 1, inner.y + inner.h - 2, inner.w - 2, 0.4).fill({
    color: lighten(palette.stem, 0.15),
    alpha: 0.6,
  });

  // Stone path — small grey stones along the bottom
  const stoneCount = Math.max(4, Math.floor(inner.w / 3));
  for (let i = 0; i < stoneCount; i++) {
    const sx = inner.x + 2 + i * (inner.w - 4) / stoneCount;
    const stoneShade = ((seed >> i) & 1) ? 0x6a6a70 : 0x8a8a90;
    g.rect(sx, inner.y + inner.h - 1.5, 1.4, 0.7).fill({ color: stoneShade, alpha: 0.8 });
    g.rect(sx, inner.y + inner.h - 1.5, 1.4, 0.2).fill({ color: 0xb0b0b8, alpha: 0.5 });
  }

  // Plant silhouettes — multi-layer leaf depth, denser at bottom, swaying gently
  const sway = ctx ? Math.sin(ctx.elapsed * 0.0008) : 0;
  const plantCount = Math.max(4, Math.floor(inner.w / 4));
  for (let i = 0; i < plantCount; i++) {
    const px = inner.x + 2 + i * (inner.w - 4) / plantCount + (i % 2 === 0 ? sway * 0.6 : -sway * 0.6);
    const ph = 3 + (i % 3) * 1.5;
    // Stem
    g.rect(px - 0.5, inner.y + inner.h - ph - 1, 1, ph).fill({ color: palette.stem, alpha: 0.9 });
    // Back/dark leaves
    g.circle(px, inner.y + inner.h - ph - 0.5, 1.7).fill({ color: palette.stem, alpha: 0.85 });
    // Mid leaves
    g.circle(px - 0.6, inner.y + inner.h - ph - 1.2, 1.3).fill({ color: palette.leaf, alpha: 0.92 });
    g.circle(px + 0.6, inner.y + inner.h - ph - 1.2, 1.3).fill({ color: palette.leaf, alpha: 0.92 });
    // Front bright leaves
    g.circle(px, inner.y + inner.h - ph - 2, 1).fill({
      color: lighten(palette.leaf, 0.2),
      alpha: 0.95,
    });
    // Optional flower cluster on top
    if (palette.flower !== 0 && ((flowerMask >> (i & 15)) & 1) === 1) {
      g.circle(px, inner.y + inner.h - ph - 2.6, 0.8).fill({ color: palette.flower, alpha: 0.98 });
      g.circle(px - 0.5, inner.y + inner.h - ph - 2.2, 0.5).fill({
        color: palette.flower,
        alpha: 0.92,
      });
      g.circle(px + 0.5, inner.y + inner.h - ph - 2.2, 0.5).fill({
        color: palette.flower,
        alpha: 0.92,
      });
      // Center accent
      g.circle(px, inner.y + inner.h - ph - 2.6, 0.3).fill({ color: 0xfff5e0, alpha: 0.9 });
    }
  }

  // Bench (sometimes)
  if (hasBench) {
    const benchW = Math.min(6, inner.w * 0.35);
    const bx = benchOnLeft ? inner.x + 2 : inner.x + inner.w - benchW - 2;
    const by = inner.y + inner.h - 3;
    g.rect(bx, by, benchW, 0.9).fill({ color: 0x8a6a3a, alpha: 0.95 });
    g.rect(bx, by, benchW, 0.3).fill({ color: 0xa8845a, alpha: 0.85 });
    g.rect(bx, by + 0.9, 0.7, 1.3).fill({ color: 0x6a4a2a, alpha: 0.95 });
    g.rect(bx + benchW - 0.7, by + 0.9, 0.7, 1.3).fill({ color: 0x6a4a2a, alpha: 0.95 });
    // Backrest
    g.rect(bx, by - 1.6, benchW, 0.3).fill({ color: 0x6a4a2a, alpha: 0.9 });
    g.rect(bx, by - 1.4, benchW, 0.3).fill({ color: 0x6a4a2a, alpha: 0.9 });
  }

  // Small fountain — square pool with a pillar and a bright sparkle
  if (hasFountain) {
    const fW = 3.5;
    const fX = fountainOnLeft ? inner.x + 2 : inner.x + inner.w - fW - 2;
    const fY = inner.y + inner.h - 4;
    // Pool
    g.rect(fX, fY, fW, 1.6).fill({ color: 0x3a6a8a, alpha: 0.95 });
    g.rect(fX, fY, fW, 0.4).fill({ color: 0x6aa8c8, alpha: 0.9 });
    // Rim
    g.rect(fX - 0.3, fY + 1.5, fW + 0.6, 0.4).fill({ color: 0x8a8a90, alpha: 0.95 });
    // Center pillar
    g.rect(fX + fW / 2 - 0.4, fY - 1, 0.8, 1).fill({ color: 0x8a8a90, alpha: 0.95 });
    // Water sparkle
    g.circle(fX + fW / 2, fY - 1.2, 0.5).fill({ color: 0x9ed0e8, alpha: 0.95 });
    g.circle(fX + fW / 2, fY - 1.2, 0.2).fill({ color: 0xfff5e0, alpha: 0.95 });
  }

  // Sun-warmth glow on the right
  if (ctx && ctx.dayPhase > 0.3) {
    g.circle(inner.x + inner.w - 3, inner.y + 3, 5).fill({
      color: winColor,
      alpha: 0.18 * ctx.dayPhase,
    });
    g.circle(inner.x + inner.w - 3, inner.y + 3, 3).fill({
      color: winColor,
      alpha: 0.28 * ctx.dayPhase,
    });
  }
}

function drawDataCenterInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  ctx?: RoomRenderContext,
) {
  // Cable tray on the floor
  g.rect(inner.x + 1, inner.y + inner.h - 1.5, inner.w - 2, 1).fill({
    color: 0x1a1e2a,
    alpha: 0.95,
  });
  // Color-coded cable runs along floor
  const cableColors = [0xff7a4a, 0x6aa8ff, 0x9de6a8, 0xffd07a];
  for (let c = 0; c < 4; c++) {
    g.rect(inner.x + 1.5, inner.y + inner.h - 1.3 + c * 0.2, inner.w - 3, 0.15).fill({
      color: cableColors[c]!,
      alpha: 0.85,
    });
  }

  // AC unit at the top — a wide vent box with a power LED
  const acH = 1.6;
  g.rect(inner.x + 1, inner.y + 1, inner.w - 2, acH).fill({ color: 0x2a3040, alpha: 0.95 });
  // Vent slats
  for (let v = 0; v < 8; v++) {
    g.rect(inner.x + 2 + v * (inner.w - 4) / 8, inner.y + 1.4, (inner.w - 4) / 8 - 0.4, 0.25).fill({
      color: 0x4a5060,
      alpha: 0.95,
    });
  }
  // AC status LED (slow pulse)
  if (ctx) {
    const acPhase = (Math.sin(ctx.elapsed * 0.002) + 1) / 2;
    g.circle(inner.x + 2, inner.y + 1.8, 0.5).fill({
      color: 0x9de6a8,
      alpha: 0.4 + acPhase * 0.55,
    });
  } else {
    g.circle(inner.x + 2, inner.y + 1.8, 0.5).fill({ color: 0x9de6a8, alpha: 0.85 });
  }

  // Server rack columns with multi-color blinking LEDs
  const rackCount = Math.max(3, Math.floor(inner.w / 4));
  const rackW = (inner.w - 4) / rackCount;
  const rackH = inner.h - 4 - acH;
  for (let i = 0; i < rackCount; i++) {
    const rx = inner.x + 2 + i * rackW;
    const ry = inner.y + 2 + acH;
    g.rect(rx, ry, rackW * 0.85, rackH).fill({ color: 0x05080f, alpha: 0.98 });
    // Rack frame highlights
    g.rect(rx, ry, rackW * 0.85, 0.3).fill({ color: 0x2a3040, alpha: 0.9 });
    g.rect(rx, ry, 0.25, rackH).fill({ color: 0x2a3040, alpha: 0.9 });
    // LED rows — palette-driven, multiple LEDs per row
    const ledRows = Math.floor(rackH / 1.5);
    for (let r = 0; r < ledRows; r++) {
      const phase = ctx ? ((ctx.elapsed * 0.001) + i * 0.3 + r * 0.7) : 0;
      const lit = (Math.sin(phase) + 1) / 2 > 0.4;
      const colorIdx = (r + i) % DATACENTER_LED_PALETTES.length;
      const led = DATACENTER_LED_PALETTES[colorIdx]!;
      // 3 small LEDs per row
      for (let k = 0; k < 3; k++) {
        const dim = (k * 7 + r * 3 + i * 5) % 4 === 0;
        g.rect(rx + 0.5 + k * 0.7, ry + 0.6 + r * 1.5, 0.5, 0.4).fill({
          color: led,
          alpha: lit && !dim ? 0.95 : 0.18,
        });
      }
      // Slim status bar
      g.rect(rx + 2.8, ry + 0.6 + r * 1.5, rackW * 0.85 - 3.2, 0.4).fill({
        color: 0x1a2030,
        alpha: 0.9,
      });
      if (lit) {
        g.rect(rx + 2.8, ry + 0.6 + r * 1.5, (rackW * 0.85 - 3.2) * 0.4, 0.4).fill({
          color: led,
          alpha: 0.85,
        });
      }
    }
    // Cooling fan blende at the top — circle with cross hint (rotates via phase)
    const fanX = rx + rackW * 0.42;
    const fanY = ry + 0.6;
    g.circle(fanX, fanY, 0.6).fill({ color: 0x2a3040, alpha: 0.95 });
    if (ctx) {
      const fanPhase = ctx.elapsed * 0.005 + i;
      const fanLit = ((Math.sin(fanPhase) + 1) / 2) > 0.5;
      g.rect(fanX - 0.5, fanY - 0.05, 1, 0.1).fill({
        color: fanLit ? 0x6aa8ff : 0x4a5060,
        alpha: 0.85,
      });
      g.rect(fanX - 0.05, fanY - 0.5, 0.1, 1).fill({
        color: fanLit ? 0x6aa8ff : 0x4a5060,
        alpha: 0.85,
      });
    }
  }
}

function drawVenueInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  ctx?: RoomRenderContext,
) {
  const phase = ctx ? ctx.elapsed * 0.003 : 0;
  // Marquee bar at the top — frame + pulsing bulbs
  g.rect(inner.x + 1, inner.y + 1, inner.w - 2, 2.4).fill({ color: 0x2a1a30, alpha: 0.95 });
  g.rect(inner.x + 1, inner.y + 1, inner.w - 2, 0.4).fill({ color: 0x4a2a50, alpha: 0.9 });
  const dotCount = Math.max(8, Math.floor(inner.w / 3));
  for (let i = 0; i < dotCount; i++) {
    const dx = inner.x + 2 + i * (inner.w - 4) / dotCount;
    const lit = ((Math.sin(phase + i * 0.5) + 1) / 2) > 0.3;
    g.circle(dx, inner.y + 2.2, 0.8).fill({
      color: winColor,
      alpha: lit ? 0.98 : 0.22,
    });
    if (lit) {
      g.circle(dx, inner.y + 2.2, 1.6).fill({ color: winColor, alpha: 0.18 });
    }
  }

  // Stage area at the bottom: curtain panels with vertical fold lines
  const stageY = inner.y + inner.h - 5;
  const stageH = 4;
  // Stage floor
  g.rect(inner.x + 1, inner.y + inner.h - 1.5, inner.w - 2, 1).fill({
    color: 0x4a2a30,
    alpha: 0.95,
  });
  g.rect(inner.x + 1, inner.y + inner.h - 1.5, inner.w - 2, 0.25).fill({
    color: 0xc89a4a,
    alpha: 0.85,
  });
  // Curtain backdrop (rich red velvet hint)
  g.rect(inner.x + 1, stageY, inner.w - 2, stageH).fill({ color: 0x6a1020, alpha: 0.95 });
  // Curtain folds — vertical highlights
  const foldCount = Math.max(6, Math.floor(inner.w / 2.5));
  for (let f = 0; f < foldCount; f++) {
    const fx = inner.x + 1.5 + f * (inner.w - 3) / foldCount;
    g.rect(fx, stageY, 0.3, stageH).fill({ color: 0x9a2030, alpha: 0.7 });
    g.rect(fx + 0.4, stageY, 0.2, stageH).fill({ color: 0x4a0810, alpha: 0.6 });
  }
  // Curtain top valance
  g.rect(inner.x + 1, stageY, inner.w - 2, 0.6).fill({ color: 0xc89a4a, alpha: 0.95 });

  // Spotlight cones from above onto the stage
  const spotCount = 2;
  for (let s = 0; s < spotCount; s++) {
    const sx = inner.x + (s + 1) * inner.w / (spotCount + 1);
    const lit = ((Math.sin(phase * 1.3 + s) + 1) / 2) > 0.3;
    if (lit) {
      // Cone — 3 layered triangular hints via stacked rects
      for (let k = 0; k < 4; k++) {
        const t = (k + 1) / 4;
        const halfW = 0.5 + t * 2.5;
        g.rect(sx - halfW, inner.y + 4 + (stageY - inner.y - 4) * t, halfW * 2, 0.8).fill({
          color: winColor,
          alpha: 0.13 - k * 0.02,
        });
      }
      // Bright spot at apex
      g.circle(sx, inner.y + 4, 0.6).fill({ color: winColor, alpha: 0.95 });
    }
  }

  // Seat rows in the middle (between marquee and stage)
  const seatTop = inner.y + 4;
  const seatBottom = stageY - 0.5;
  const rowSpace = 1.4;
  const rows = Math.max(2, Math.floor((seatBottom - seatTop) / rowSpace));
  for (let r = 0; r < rows; r++) {
    const sy = seatTop + r * rowSpace;
    if (sy + 1.2 > seatBottom) break;
    // Seat back row (dark)
    g.rect(inner.x + 2, sy, inner.w - 4, 0.9).fill({ color: 0x2a1a30, alpha: 0.95 });
    g.rect(inner.x + 2, sy, inner.w - 4, 0.2).fill({ color: 0x4a2a50, alpha: 0.85 });
    // Heads of audience members — small circles peeking above seats
    const headCount = Math.max(3, Math.floor(inner.w / 2));
    for (let h = 0; h < headCount; h++) {
      const hx = inner.x + 2.5 + h * (inner.w - 5) / headCount;
      // Skip occasional heads (some seats empty)
      if (((r * 7 + h * 3) % 5) === 0) continue;
      const skin = [0xc89a78, 0x9a6a4a, 0xe8c4a0, 0x6a4a30][(r + h) % 4]!;
      g.circle(hx, sy - 0.3, 0.35).fill({ color: skin, alpha: 0.95 });
    }
  }
}

/**
 * How much of the interior should read as "lit" right now.
 * Combines occupancy, day phase, and per-room baseline.
 */
function computeLitFraction(ctx: RoomRenderContext | undefined, base = 0.4, peak = 0.85): number {
  if (!ctx) return 0.7;
  // Untergrund-Räume haben keine Außenfenster — ihr Innenlicht wird vom
  // Tagesgang nicht überstrahlt. Wir cappen sie auf einen warmen Sockelwert
  // ab und addieren Belegungs-Anstieg, damit ein voller Speakeasy abends
  // leuchtet, aber selbst leere Räume nicht ausgehen.
  if (ctx.isUnderground) {
    const occBoost = Math.min(1, ctx.occupancy * 1.3);
    return Math.min(1, base + (peak - base) * (0.55 + 0.45 * occBoost));
  }
  // At night, occupancy drives lit count more strongly. By day, even occupied
  // rooms read as dimly-lit because daylight dominates.
  const nightWeight = 1 - ctx.dayPhase * 0.7;
  const lit = base + (peak - base) * Math.min(1, ctx.occupancy * 1.3);
  return Math.max(0.05, lit * nightWeight + 0.1 * (1 - nightWeight));
}

/**
 * Warehouse interior — pallet stacks, garage door, forklift hint, tape lines
 * on the floor. Reads as utility/logistics at a glance.
 */
function drawWarehouseInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const lit = computeLitFraction(ctx, 0.3, 0.8);

  // Brick/concrete back wall
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, inner.h - 2.5).fill({
    color: 0x2a2624,
    alpha: 0.85,
  });
  // Faint mortar lines suggesting cinder-block wall
  for (let r = 0; r < 5; r++) {
    g.rect(inner.x + 1, inner.y + 1.5 + r * 1.6, inner.w - 2, 0.1).fill({
      color: 0x1a1612, alpha: 0.8,
    });
  }

  // Concrete floor with painted yellow tape line
  g.rect(inner.x + 1, inner.y + inner.h - 2, inner.w - 2, 1.8).fill({
    color: 0x3a3836, alpha: 0.95,
  });
  g.rect(inner.x + 1, inner.y + inner.h - 2, inner.w - 2, 0.18).fill({
    color: 0x6a6a68, alpha: 0.7,
  });
  // Yellow safety tape strip running across the floor
  g.rect(inner.x + 1.5, inner.y + inner.h - 0.6, inner.w - 3, 0.3).fill({
    color: 0xf5c451, alpha: 0.95,
  });

  // Industrial fluorescent strip light at the ceiling
  if (lit > 0.2) {
    const lampW = inner.w * 0.5;
    const lampX = inner.x + (inner.w - lampW) / 2;
    g.rect(lampX, inner.y + 0.7, lampW, 0.3).fill({ color: 0x4a4a50, alpha: 0.95 });
    g.rect(lampX + 0.3, inner.y + 0.85, lampW - 0.6, 0.18).fill({
      color: winColor, alpha: 0.95 * lit,
    });
    g.rect(lampX - 1, inner.y + 1, lampW + 2, 1).fill({ color: winColor, alpha: 0.16 * lit });
  }

  // Roll-up garage door on the LEFT side — with horizontal slats
  const doorW = Math.min(inner.w * 0.22, 5);
  const doorX = inner.x + 1;
  const doorY = inner.y + 1.5;
  const doorH = inner.h - 4;
  g.rect(doorX, doorY, doorW, doorH).fill({ color: 0x4a4a50, alpha: 0.97 });
  g.rect(doorX, doorY, doorW, 0.4).fill({ color: 0x6a6a70, alpha: 0.92 });
  // Horizontal slat lines
  const slatCount = Math.max(6, Math.floor(doorH / 0.7));
  for (let s = 1; s < slatCount; s++) {
    g.rect(doorX, doorY + (s * doorH) / slatCount - 0.08, doorW, 0.16).fill({
      color: 0x2a2a30, alpha: 0.85,
    });
  }
  // Door handle
  g.rect(doorX + doorW * 0.5 - 0.4, doorY + doorH - 1.2, 0.8, 0.3).fill({
    color: 0x1a1a20, alpha: 0.95,
  });

  // Tall metal shelving units (heavy-duty pallet rack) — fills most of the back wall.
  // Reference shows 2 racks with 3 tiers of cardboard boxes each.
  const rackStartX = doorX + doorW + 1.2;
  const rackEndX = inner.x + inner.w - 1.5;
  const rackArea = rackEndX - rackStartX;
  const rackCount = Math.max(2, Math.floor(rackArea / 8));
  const rackW = rackArea / rackCount - 0.3;
  const rackTop = inner.y + 1.6;
  const rackBottom = inner.y + inner.h - 2.4;
  const rackHeight = rackBottom - rackTop;
  const tiers = 3;
  const tierH = rackHeight / tiers;
  for (let r = 0; r < rackCount; r++) {
    const rx = rackStartX + r * (rackW + 0.3);
    // Vertical metal uprights
    g.rect(rx, rackTop, 0.4, rackHeight).fill({ color: 0x5a5a64, alpha: 0.97 });
    g.rect(rx + rackW - 0.4, rackTop, 0.4, rackHeight).fill({ color: 0x5a5a64, alpha: 0.97 });
    // Horizontal beams between tiers + at top/bottom
    for (let t = 0; t <= tiers; t++) {
      const beamY = rackTop + t * tierH - (t === 0 ? 0 : 0.25);
      g.rect(rx, beamY, rackW, 0.3).fill({ color: 0x3a3a44, alpha: 0.97 });
      g.rect(rx, beamY, rackW, 0.1).fill({ color: 0x6a6a74, alpha: 0.85 });
    }
    // Diagonal cross-braces (decorative — readable as "industrial rack")
    g.rect(rx + 0.4, rackTop + 0.3, rackW - 0.8, 0.1).fill({ color: 0x2a2a30, alpha: 0.7 });
    // Boxes stacked on each tier
    for (let t = 0; t < tiers; t++) {
      const boxRowY = rackTop + t * tierH + 0.4;
      const boxRowH = tierH - 0.7;
      const boxesPerRow = Math.max(2, Math.floor((rackW - 0.8) / 1.6));
      for (let b = 0; b < boxesPerRow; b++) {
        const bx = rx + 0.5 + b * ((rackW - 1) / boxesPerRow);
        const bw = (rackW - 1) / boxesPerRow - 0.2;
        // Slight stagger in box height
        const stagger = ((seed >> (r * 5 + t * 3 + b)) & 1) * 0.4;
        const bh = boxRowH * (0.85 - stagger * 0.15);
        const boxColor = ((r + t + b) % 2 === 0) ? 0xa8825a : 0xc8a070;
        g.rect(bx, boxRowY + boxRowH - bh, bw, bh).fill({ color: boxColor, alpha: 0.95 });
        // Top highlight
        g.rect(bx, boxRowY + boxRowH - bh, bw, 0.3).fill({
          color: lighten(boxColor, 0.25), alpha: 0.85,
        });
        // Tape seam
        g.rect(bx, boxRowY + boxRowH - bh / 2, bw, 0.15).fill({
          color: 0x6a4a2a, alpha: 0.85,
        });
        // Shipping label
        g.rect(bx + bw * 0.5, boxRowY + boxRowH - bh + 0.4, bw * 0.4, 0.45).fill({
          color: 0xfff5e0, alpha: 0.9,
        });
        g.rect(bx + bw * 0.55, boxRowY + boxRowH - bh + 0.55, bw * 0.3, 0.12).fill({
          color: 0x2a2a30, alpha: 0.75,
        });
      }
    }
  }

  // Forklift in the foreground — taking up the front-center area, facing left
  const fkX = inner.x + inner.w * 0.42;
  const fkY = inner.y + inner.h - 4.8;
  if (inner.w > 12) {
    // Wheels (back + front)
    g.circle(fkX + 0.6, fkY + 3, 0.7).fill({ color: 0x1a1a20, alpha: 0.97 });
    g.circle(fkX + 0.6, fkY + 3, 0.32).fill({ color: 0x4a4a50, alpha: 0.95 });
    g.circle(fkX + 3.4, fkY + 3, 0.7).fill({ color: 0x1a1a20, alpha: 0.97 });
    g.circle(fkX + 3.4, fkY + 3, 0.32).fill({ color: 0x4a4a50, alpha: 0.95 });
    // Chassis (yellow body)
    g.rect(fkX, fkY + 1.6, 4.2, 1.7).fill({ color: 0xe8a030, alpha: 0.97 });
    g.rect(fkX, fkY + 1.6, 4.2, 0.4).fill({ color: 0xffd07a, alpha: 0.92 });
    g.rect(fkX, fkY + 3.2, 4.2, 0.18).fill({ color: 0x000000, alpha: 0.5 });
    // Operator cab (open frame)
    g.rect(fkX + 1.8, fkY - 1.5, 0.3, 3.1).fill({ color: 0x4a4a50, alpha: 0.97 });
    g.rect(fkX + 3.6, fkY - 1.5, 0.3, 3.1).fill({ color: 0x4a4a50, alpha: 0.97 });
    g.rect(fkX + 1.8, fkY - 1.7, 2.1, 0.3).fill({ color: 0x4a4a50, alpha: 0.97 });
    // Seat
    g.rect(fkX + 2.3, fkY + 0.6, 1.3, 1).fill({ color: 0x2a2a30, alpha: 0.97 });
    g.rect(fkX + 2.3, fkY + 0.4, 1.3, 0.4).fill({ color: 0x4a4a50, alpha: 0.95 });
    // Mast (vertical upright with hydraulic) reaching up
    g.rect(fkX - 0.5, fkY - 2.5, 0.4, 5.5).fill({ color: 0x4a4a50, alpha: 0.97 });
    g.rect(fkX - 1, fkY - 2.5, 0.4, 5.5).fill({ color: 0x4a4a50, alpha: 0.97 });
    // Forks reaching out to the LEFT
    g.rect(fkX - 3, fkY + 2.3, 2.5, 0.3).fill({ color: 0x6a6a70, alpha: 0.97 });
    g.rect(fkX - 3, fkY + 2.9, 2.5, 0.3).fill({ color: 0x6a6a70, alpha: 0.97 });
    // Pallet on forks (small box visible)
    g.rect(fkX - 2.7, fkY + 1.3, 1.8, 1).fill({ color: 0xa8825a, alpha: 0.95 });
    g.rect(fkX - 2.7, fkY + 1.3, 1.8, 0.25).fill({ color: 0xc8a070, alpha: 0.85 });
    // Headlight glow
    if (lit > 0.3) {
      g.circle(fkX, fkY + 2, 0.45).fill({ color: 0xfff5e0, alpha: 0.92 });
      g.circle(fkX, fkY + 2, 1.5).fill({ color: 0xfff5e0, alpha: 0.18 });
    }
  }
}

/**
 * Gym interior — treadmills, weight rack, mirror wall, branding bar.
 * Reads as fitness/wellness at a glance.
 */
function drawGymInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const lit = computeLitFraction(ctx, 0.45, 0.9);
  const brand = GYM_BRAND_COLORS[(seed >>> 5) % GYM_BRAND_COLORS.length] ?? 0xff6a8a;

  // Rubber gym floor wash with subtle hex pattern hint
  g.rect(inner.x + 1, inner.y + inner.h - 1.8, inner.w - 2, 1.6).fill({
    color: 0x14181a, alpha: 0.92,
  });
  for (let p = 0; p < 8; p++) {
    g.rect(inner.x + 1 + p * (inner.w - 2) / 8, inner.y + inner.h - 1, 0.3, 0.18).fill({
      color: 0x2a3034, alpha: 0.7,
    });
  }

  // Window in the upper-left — narrow tall pane with city silhouette
  const winW = Math.min(5, inner.w * 0.18);
  const winH = inner.h * 0.45;
  const winX = inner.x + 1.2;
  const winY = inner.y + 1;
  const isDay = (ctx?.dayPhase ?? 0.6) > 0.35;
  g.rect(winX, winY, winW, winH).fill({
    color: isDay ? 0xbcd4ee : winColor,
    alpha: isDay ? 0.85 : (lit > 0.3 ? 0.7 : 0.18),
  });
  const skylineColor = isDay ? 0x6a86a8 : 0x1a2438;
  for (let s = 0; s < 4; s++) {
    const bx = winX + s * (winW / 4);
    const bh = 0.5 + ((seed >> (s + 2)) & 3) * 0.35;
    g.rect(bx, winY + winH - bh, winW / 4 - 0.12, bh).fill({ color: skylineColor, alpha: 0.85 });
  }
  // Window frame
  g.rect(winX, winY, winW, 0.3).fill({ color: 0x4a4a50, alpha: 0.95 });
  g.rect(winX, winY + winH - 0.3, winW, 0.3).fill({ color: 0x4a4a50, alpha: 0.95 });
  g.rect(winX + winW / 2 - 0.12, winY, 0.24, winH).fill({ color: 0x4a4a50, alpha: 0.85 });

  // Brand sign on the upper-right wall — "PEAK PERFORMANCE" with mountain glyph
  const signX = inner.x + inner.w * 0.4;
  const signY = inner.y + 1;
  const signW = inner.w - (signX - inner.x) - 1.5;
  const signH = 2;
  // Sign panel
  g.rect(signX, signY, signW, signH).fill({ color: 0x14181a, alpha: 0.97 });
  g.rect(signX, signY, signW, 0.3).fill({ color: brand, alpha: 0.95 });
  g.rect(signX, signY + signH - 0.3, signW, 0.3).fill({ color: brand, alpha: 0.85 });
  // Mountain logo on the LEFT of the sign
  const mtnX = signX + 0.7;
  const mtnY = signY + 0.5;
  const mtnW = 1.5;
  const mtnH = 1.2;
  g.poly([
    mtnX, mtnY + mtnH,
    mtnX + mtnW * 0.45, mtnY,
    mtnX + mtnW * 0.7, mtnY + mtnH * 0.5,
    mtnX + mtnW, mtnY + mtnH,
  ]).fill({ color: brand, alpha: 0.97 });
  // Snow cap on peak
  g.poly([
    mtnX + mtnW * 0.35, mtnY + mtnH * 0.3,
    mtnX + mtnW * 0.45, mtnY,
    mtnX + mtnW * 0.55, mtnY + mtnH * 0.3,
  ]).fill({ color: 0xfff5e0, alpha: 0.95 });
  // Faux-letter glyph stripes for "PEAK PERFORMANCE"
  const lY = signY + 0.6;
  const lH = 0.85;
  let lX = mtnX + mtnW + 0.5;
  let lSeed = seed >>> 7;
  while (lX + 0.5 < signX + signW - 0.4) {
    const wlen = 0.4 + ((lSeed >> 1) & 3) * 0.13;
    const skip = ((lSeed & 7) === 7);
    if (!skip) {
      g.rect(lX, lY, wlen, lH).fill({ color: 0xfff5e0, alpha: 0.95 });
    }
    lX += wlen + 0.18 + (skip ? 0.5 : 0);
    lSeed = (lSeed * 1103515245 + 12345) >>> 0;
  }

  // Mirror wall band on lower-back wall (between sign and floor)
  const mirrorY = inner.y + 3.5;
  const mirrorH = Math.max(2, inner.h * 0.25);
  g.rect(inner.x + 1, mirrorY, inner.w - 2, mirrorH).fill({
    color: 0xb6e8e0, alpha: 0.18 + 0.1 * lit,
  });
  for (let m = 0; m < 5; m++) {
    g.rect(inner.x + 2 + m * (inner.w - 4) / 5, mirrorY, 0.25, mirrorH).fill({
      color: 0xfff5e0, alpha: 0.1,
    });
  }

  // ===== TREADMILLS — main feature, row of 3 in front =====
  const tmAreaX = inner.x + 1.5;
  const tmAreaW = inner.w * 0.55;
  const tmCount = Math.max(2, Math.min(3, Math.floor(tmAreaW / 3.2)));
  const tmSpacing = tmAreaW / tmCount;
  const tmFloorY = inner.y + inner.h - 4.2;
  for (let t = 0; t < tmCount; t++) {
    const tX = tmAreaX + t * tmSpacing + 0.2;
    const tW = tmSpacing - 0.5;
    if (tW < 1.5) break;
    // Belt/deck (dark running surface)
    g.rect(tX, tmFloorY + 1.3, tW, 1.6).fill({ color: 0x14181a, alpha: 0.97 });
    g.rect(tX, tmFloorY + 1.3, tW, 0.2).fill({ color: 0x2a3034, alpha: 0.85 });
    // Side rails (silver)
    g.rect(tX - 0.15, tmFloorY + 1.3, 0.2, 1.6).fill({ color: 0x6a6a74, alpha: 0.95 });
    g.rect(tX + tW - 0.05, tmFloorY + 1.3, 0.2, 1.6).fill({ color: 0x6a6a74, alpha: 0.95 });
    // Belt motion stripes
    for (let s = 0; s < 4; s++) {
      g.rect(tX + 0.2 + s * (tW - 0.4) / 4, tmFloorY + 2, (tW - 0.4) / 4 - 0.1, 0.1).fill({
        color: 0x4a5054, alpha: 0.7,
      });
    }
    // Vertical handlebar uprights
    g.rect(tX + 0.1, tmFloorY - 2.5, 0.25, 4).fill({ color: 0x4a4a50, alpha: 0.97 });
    g.rect(tX + tW - 0.35, tmFloorY - 2.5, 0.25, 4).fill({ color: 0x4a4a50, alpha: 0.97 });
    // Console at top
    g.rect(tX, tmFloorY - 3, tW, 0.8).fill({ color: 0x2a2a30, alpha: 0.97 });
    g.rect(tX + 0.1, tmFloorY - 2.85, tW - 0.2, 0.5).fill({
      color: lit > 0.3 ? 0x6aa8ff : 0x1a2030, alpha: 0.92,
    });
    // Console screen detail (data bars)
    if (lit > 0.4) {
      for (let d = 0; d < 3; d++) {
        const dx = tX + 0.3 + d * (tW - 0.6) / 3;
        g.rect(dx, tmFloorY - 2.7, (tW - 0.6) / 3 * 0.6, 0.18).fill({
          color: 0xfff5e0, alpha: 0.85,
        });
      }
    }
    // Handlebars (horizontal grip)
    g.rect(tX + 0.05, tmFloorY - 1.5, tW - 0.1, 0.18).fill({ color: 0x6a6a74, alpha: 0.95 });
    // Brand strip on the side
    g.rect(tX, tmFloorY + 1.5, 0.4, 0.4).fill({ color: brand, alpha: 0.95 });
  }

  // ===== Weight machine on the right (cable cross / multi-station) =====
  const wmX = inner.x + inner.w * 0.62;
  const wmW = inner.w - (wmX - inner.x) - 1.5;
  const wmTop = inner.y + 3.5;
  const wmBottom = inner.y + inner.h - 2.4;
  if (wmW > 4) {
    // Outer frame uprights
    g.rect(wmX, wmTop, 0.4, wmBottom - wmTop).fill({ color: 0x3a3a44, alpha: 0.97 });
    g.rect(wmX + wmW - 0.4, wmTop, 0.4, wmBottom - wmTop).fill({ color: 0x3a3a44, alpha: 0.97 });
    // Crossbeam at top
    g.rect(wmX, wmTop, wmW, 0.4).fill({ color: 0x3a3a44, alpha: 0.97 });
    g.rect(wmX, wmTop, wmW, 0.15).fill({ color: 0x6a6a74, alpha: 0.85 });
    // Pulleys at top
    g.circle(wmX + 0.6, wmTop + 0.7, 0.4).fill({ color: 0x6a6a74, alpha: 0.97 });
    g.circle(wmX + wmW - 0.6, wmTop + 0.7, 0.4).fill({ color: 0x6a6a74, alpha: 0.97 });
    // Cables descending from pulleys
    g.rect(wmX + 0.55, wmTop + 1, 0.1, wmBottom - wmTop - 3).fill({ color: 0x2a2a30, alpha: 0.95 });
    g.rect(wmX + wmW - 0.65, wmTop + 1, 0.1, wmBottom - wmTop - 3).fill({ color: 0x2a2a30, alpha: 0.95 });
    // Handles at end of cables
    g.rect(wmX + 0.3, wmBottom - 2, 0.6, 0.3).fill({ color: 0x4a4a50, alpha: 0.95 });
    g.rect(wmX + wmW - 0.9, wmBottom - 2, 0.6, 0.3).fill({ color: 0x4a4a50, alpha: 0.95 });
    // Weight stack column in center
    const stackX = wmX + wmW / 2 - 0.6;
    const stackW = 1.2;
    const stackTop = wmTop + 0.6;
    const stackBottom = wmBottom - 0.4;
    const stackH = stackBottom - stackTop;
    g.rect(stackX, stackTop, stackW, stackH).fill({ color: 0x14181a, alpha: 0.95 });
    // Weight plates stacked
    const plateCount = Math.max(4, Math.floor(stackH / 0.5));
    for (let p = 0; p < plateCount; p++) {
      g.rect(stackX + 0.1, stackTop + 0.2 + p * 0.5, stackW - 0.2, 0.35).fill({
        color: p < plateCount * 0.4 ? brand : 0x4a4a50, alpha: 0.95,
      });
      g.rect(stackX + 0.1, stackTop + 0.2 + p * 0.5, stackW - 0.2, 0.1).fill({
        color: lighten(p < plateCount * 0.4 ? brand : 0x4a4a50, 0.3), alpha: 0.7,
      });
    }
    // Bench on the floor in front
    g.rect(wmX + 1, wmBottom - 0.8, wmW - 2, 0.6).fill({ color: 0x6a1020, alpha: 0.95 });
    g.rect(wmX + 1, wmBottom - 0.8, wmW - 2, 0.18).fill({ color: 0xa8404a, alpha: 0.85 });
  }

  // Potted plant in the front-left foreground
  if (inner.w > 14) {
    const ppX = inner.x + 1.5;
    const ppY = inner.y + inner.h - 2.4;
    g.rect(ppX, ppY, 1.4, 1.2).fill({ color: 0x4a2a18, alpha: 0.95 });
    g.rect(ppX, ppY, 1.4, 0.3).fill({ color: 0x6a3a28, alpha: 0.85 });
    g.circle(ppX + 0.7, ppY - 0.8, 1.1).fill({ color: 0x2a6a3a, alpha: 0.92 });
    g.circle(ppX + 0.2, ppY - 1.4, 0.7).fill({ color: 0x4aa86a, alpha: 0.92 });
    g.circle(ppX + 1.2, ppY - 1.4, 0.7).fill({ color: 0x4aa86a, alpha: 0.92 });
  }
}

/**
 * Cafe — espresso bar with pastry display + hanging plants + small bistro tables.
 * Reads as a daytime coffee shop at any zoom: bright counter, dome pastry case,
 * chalk menu, and warm window glow.
 */
function drawCafeInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const rng = new Rng(seed);
  const lit = computeLitFraction(ctx, 0.55, 0.95);
  const accentColor = rng.pick([0xd84a4a, 0xe8a040, 0x4a8a6a, 0x8a4a2a]);
  const hasHangingPlant = rng.chance(0.7);

  // Warm beige back-wall + plank floor
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, inner.h - 2.5).fill({
    color: 0x3a2a1c, alpha: 0.55,
  });
  // Wooden plank floor
  g.rect(inner.x + 1, inner.y + inner.h - 1.8, inner.w - 2, 1.6).fill({
    color: 0x2a1a0e, alpha: 0.92,
  });
  for (let p = 0; p < 5; p++) {
    g.rect(inner.x + 1 + p * (inner.w - 2) / 5, inner.y + inner.h - 0.6, 0.4, 0.2).fill({
      color: 0x4a2a16, alpha: 0.6,
    });
  }

  // Chalkboard menu (back-left wall) with chalk-line glyphs
  const cbX = inner.x + 1.5;
  const cbY = inner.y + 0.8;
  const cbW = Math.min(7, inner.w * 0.32);
  const cbH = 4.5;
  g.rect(cbX - 0.3, cbY - 0.3, cbW + 0.6, cbH + 0.6).fill({ color: 0x4a3022, alpha: 0.97 });
  g.rect(cbX, cbY, cbW, cbH).fill({ color: 0x1a2018, alpha: 0.97 });
  // Header — "MENU" hint as a longer chalk line
  g.rect(cbX + 0.4, cbY + 0.3, cbW - 0.8, 0.45).fill({ color: 0xfff5e0, alpha: 0.95 });
  // Menu rows
  for (let r = 0; r < 4; r++) {
    const lineY = cbY + 1.2 + r * 0.85;
    const lineW = cbW * (0.6 + ((seed >> r) & 3) * 0.08);
    g.rect(cbX + 0.4, lineY, lineW, 0.25).fill({
      color: r % 2 === 0 ? 0xfff5e0 : 0xffd07a, alpha: 0.85,
    });
    // Price column
    g.rect(cbX + cbW - 1.4, lineY, 1, 0.25).fill({ color: 0x9de6a8, alpha: 0.85 });
  }

  // Counter (front of cafe) with espresso machine
  const counterY = inner.y + inner.h - 5;
  const counterX = inner.x + (inner.w - Math.min(inner.w * 0.58, 14)) / 2;
  const counterW = Math.min(inner.w * 0.58, 14);
  g.rect(counterX, counterY + 0.8, counterW, 2.5).fill({ color: 0x3a2a1c, alpha: 0.97 });
  g.rect(counterX, counterY + 0.5, counterW, 0.5).fill({ color: 0x6a4a30, alpha: 0.95 });
  // Brass counter strip
  g.rect(counterX, counterY + 0.3, counterW, 0.25).fill({ color: 0xc89a4a, alpha: 0.95 });
  // Front panel slats
  for (let s = 0; s < 5; s++) {
    g.rect(counterX + (s + 0.5) * (counterW / 5) - 0.08, counterY + 1, 0.16, 2.2).fill({
      color: 0x1a1208, alpha: 0.7,
    });
  }
  // Espresso machine — chrome box on counter
  const emX = counterX + 0.6;
  g.rect(emX, counterY - 1.4, 2.6, 1.7).fill({ color: 0xc8c8d0, alpha: 0.97 });
  g.rect(emX, counterY - 1.4, 2.6, 0.35).fill({ color: 0xfff5e0, alpha: 0.85 });
  // Group heads (2 portafilters)
  g.rect(emX + 0.4, counterY - 0.2, 0.5, 0.5).fill({ color: 0x2a2a30, alpha: 0.97 });
  g.rect(emX + 1.6, counterY - 0.2, 0.5, 0.5).fill({ color: 0x2a2a30, alpha: 0.97 });
  // Steam wand
  g.rect(emX + 2.6, counterY - 1.2, 0.2, 1.5).fill({ color: 0x9aa0a8, alpha: 0.95 });
  // Pressure gauge (small circle)
  g.circle(emX + 1.3, counterY - 0.85, 0.3).fill({ color: 0x1a1a20, alpha: 0.97 });
  g.circle(emX + 1.3, counterY - 0.85, 0.18).fill({ color: 0xfff5e0, alpha: 0.85 });

  // Pastry display dome (right of espresso machine)
  const pdX = emX + 3.4;
  if (pdX + 3 < counterX + counterW) {
    // Glass dome (semi-circle approximated with stacked rects shrinking)
    g.rect(pdX, counterY + 0.3, 2.8, 0.3).fill({ color: 0x4a3022, alpha: 0.97 });
    for (let h = 0; h < 4; h++) {
      const hh = 0.4 + h * 0.1;
      const hx = pdX + (h * 0.15);
      const hw = 2.8 - h * 0.3;
      g.rect(hx, counterY + 0.3 - hh, hw, hh).fill({ color: 0xa8d4e8, alpha: 0.4 });
    }
    // Pastries inside (3 little colored circles)
    g.circle(pdX + 0.7, counterY + 0.15, 0.35).fill({ color: 0xc89a4a, alpha: 0.95 });
    g.circle(pdX + 1.4, counterY + 0.15, 0.35).fill({ color: 0xff7a8a, alpha: 0.95 });
    g.circle(pdX + 2.1, counterY + 0.15, 0.35).fill({ color: 0xa8804a, alpha: 0.95 });
  }

  // Small bistro table with two stools (front-right)
  if (inner.w > 9) {
    const tbX = counterX + counterW + 1;
    const tbY = inner.y + inner.h - 3.5;
    if (tbX + 3 < inner.x + inner.w) {
      // Pedestal table
      g.rect(tbX + 0.8, tbY + 1, 0.5, 1.6).fill({ color: 0x2a2a30, alpha: 0.97 });
      g.rect(tbX + 0.4, tbY + 2.5, 1.4, 0.3).fill({ color: 0x2a2a30, alpha: 0.97 });
      g.rect(tbX, tbY, 2.2, 1.2).fill({ color: 0x6a4a30, alpha: 0.97 });
      g.rect(tbX, tbY, 2.2, 0.3).fill({ color: 0x8a6a40, alpha: 0.95 });
      // Coffee mug + saucer on table
      g.circle(tbX + 1.1, tbY + 0.6, 0.5).fill({ color: 0xfff5e0, alpha: 0.95 });
      g.rect(tbX + 0.85, tbY + 0.05, 0.5, 0.6).fill({ color: 0xfff5e0, alpha: 0.95 });
      g.rect(tbX + 0.85, tbY + 0.05, 0.5, 0.2).fill({ color: 0x6a3a2a, alpha: 0.92 });
      // Stool (front)
      g.circle(tbX + 1.1, tbY + 3.2, 0.6).fill({ color: accentColor, alpha: 0.95 });
    }
  }

  // Hanging plant in upper right
  if (hasHangingPlant) {
    const hpX = inner.x + inner.w - 3;
    if (hpX > inner.x + 5) {
      // String
      g.rect(hpX + 0.7, inner.y + 0.4, 0.2, 1.5).fill({ color: 0x4a3022, alpha: 0.95 });
      // Pot
      g.rect(hpX, inner.y + 1.9, 1.6, 1).fill({ color: 0x4a2a18, alpha: 0.97 });
      // Trailing leaves
      g.circle(hpX + 0.3, inner.y + 3, 0.7).fill({ color: 0x4aa86a, alpha: 0.92 });
      g.circle(hpX + 1.3, inner.y + 3.2, 0.7).fill({ color: 0x4aa86a, alpha: 0.92 });
      g.circle(hpX + 0.8, inner.y + 4, 0.6).fill({ color: 0x6ac84a, alpha: 0.92 });
      g.circle(hpX - 0.1, inner.y + 4.3, 0.5).fill({ color: 0x6ac84a, alpha: 0.92 });
      g.circle(hpX + 1.5, inner.y + 4.4, 0.5).fill({ color: 0x6ac84a, alpha: 0.92 });
    }
  }

  // Pendant lamp above the counter (warm glow when lit)
  if (lit > 0.3) {
    const plX = counterX + counterW / 2;
    g.rect(plX - 0.15, inner.y + 0.5, 0.3, 1.8).fill({ color: 0x2a2a30, alpha: 0.95 });
    g.rect(plX - 1.2, inner.y + 2.3, 2.4, 0.4).fill({ color: 0x2a2a30, alpha: 0.97 });
    g.circle(plX, inner.y + 3, 0.9).fill({ color: 0xffd07a, alpha: 0.95 });
    g.circle(plX, inner.y + 3, 2.5).fill({ color: 0xffd07a, alpha: 0.18 });
  }
  void winColor;
}

/**
 * Library — wall of books, reading table with green banker's lamps, cozy chair.
 * Iconic green-shade desk lamp is the visual anchor.
 */
function drawLibraryInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const lit = computeLitFraction(ctx, 0.55, 0.92);

  // Carpet floor (deep red — classic library)
  g.rect(inner.x + 1, inner.y + inner.h - 1.8, inner.w - 2, 1.6).fill({
    color: 0x4a1a20, alpha: 0.92,
  });
  // Wood-panel back wall
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, inner.h - 2.5).fill({
    color: 0x2a1a0e, alpha: 0.85,
  });

  // Tall floor-to-ceiling bookshelves filling the back wall (multi-tier)
  const shelfTop = inner.y + 1;
  const shelfBottom = inner.y + inner.h - 4;
  const shelfH = shelfBottom - shelfTop;
  const tiers = 5;
  // Vertical side rails
  g.rect(inner.x + 1.5, shelfTop, 0.4, shelfH).fill({ color: 0x4a3022, alpha: 0.97 });
  g.rect(inner.x + inner.w - 1.9, shelfTop, 0.4, shelfH).fill({ color: 0x4a3022, alpha: 0.97 });
  for (let t = 0; t < tiers; t++) {
    const tierY = shelfTop + t * (shelfH / tiers);
    const tierH = shelfH / tiers - 0.3;
    // Shelf board
    g.rect(inner.x + 1.5, tierY + tierH + 0.1, inner.w - 3, 0.35).fill({
      color: 0x6a4a30, alpha: 0.97,
    });
    // Books — many vertical spines of varying heights and colors
    const bookCount = Math.max(8, Math.floor((inner.w - 4) / 0.8));
    for (let b = 0; b < bookCount; b++) {
      const bx = inner.x + 2 + b * ((inner.w - 4.5) / bookCount);
      const bw = (inner.w - 4.5) / bookCount - 0.1;
      const bh = tierH * (0.65 + ((seed >> (t * 5 + b)) & 7) * 0.04);
      const palette = [0x6a2030, 0x2a4a6a, 0x6a4a2a, 0x4a6a2a, 0x6a2a6a, 0xc89a4a, 0x8a3a3a];
      const color = palette[((b + t * 3 + seed) >>> 0) % palette.length]!;
      g.rect(bx, tierY + tierH - bh, bw, bh).fill({ color, alpha: 0.97 });
      // Spine highlight
      g.rect(bx, tierY + tierH - bh, 0.15, bh).fill({
        color: lighten(color, 0.3), alpha: 0.85,
      });
      // Title band (gold tape)
      if (bh > tierH * 0.7) {
        g.rect(bx, tierY + tierH - bh * 0.5, bw, 0.2).fill({
          color: 0xc89a4a, alpha: 0.85,
        });
      }
    }
  }

  // Reading desk in the foreground
  const deskW = Math.min(inner.w * 0.6, 14);
  const deskX = inner.x + (inner.w - deskW) / 2;
  const deskY = inner.y + inner.h - 3.5;
  // Desk top (rich wood)
  g.rect(deskX, deskY + 0.6, deskW, 1.4).fill({ color: 0x4a2a16, alpha: 0.97 });
  g.rect(deskX, deskY + 0.5, deskW, 0.3).fill({ color: 0x6a3a22, alpha: 0.95 });
  // Desk legs
  g.rect(deskX, deskY + 1.8, 0.4, 1.2).fill({ color: 0x2a1a0e, alpha: 0.97 });
  g.rect(deskX + deskW - 0.4, deskY + 1.8, 0.4, 1.2).fill({ color: 0x2a1a0e, alpha: 0.97 });
  // Open book on the desk
  const bookX = deskX + deskW * 0.3;
  g.rect(bookX, deskY + 0.2, 2.4, 0.5).fill({ color: 0xfff5e0, alpha: 0.97 });
  g.rect(bookX + 1.2 - 0.05, deskY + 0.2, 0.1, 0.5).fill({ color: 0x6a4a2a, alpha: 0.85 });
  // Tiny text lines on the open pages
  for (let l = 0; l < 3; l++) {
    g.rect(bookX + 0.2, deskY + 0.3 + l * 0.12, 0.9, 0.06).fill({ color: 0x2a1a10, alpha: 0.7 });
    g.rect(bookX + 1.3, deskY + 0.3 + l * 0.12, 0.9, 0.06).fill({ color: 0x2a1a10, alpha: 0.7 });
  }
  // Stack of books on the right of the desk
  const stackX = deskX + deskW - 3;
  for (let s = 0; s < 3; s++) {
    const sH = 0.4;
    const sColors = [0x4a6a2a, 0x6a2030, 0x2a4a6a];
    g.rect(stackX, deskY + 0.5 - (s + 1) * sH, 1.8, sH).fill({
      color: sColors[s]!, alpha: 0.97,
    });
    g.rect(stackX, deskY + 0.5 - (s + 1) * sH, 1.8, 0.1).fill({
      color: lighten(sColors[s]!, 0.3), alpha: 0.85,
    });
  }
  // Iconic green banker's lamp on left of desk
  const lampX = deskX + 1;
  const lampY = deskY - 1.7;
  // Lamp base + arm
  g.rect(lampX - 0.3, deskY + 0.2, 0.8, 0.4).fill({ color: 0xc89a4a, alpha: 0.97 });
  g.rect(lampX, lampY + 0.6, 0.2, 1.4).fill({ color: 0xc89a4a, alpha: 0.97 });
  // Iconic green glass shade (trapezoid via stacked rects)
  g.rect(lampX - 1, lampY, 2.4, 0.5).fill({ color: 0x1a4a30, alpha: 0.97 });
  g.rect(lampX - 0.8, lampY + 0.4, 2, 0.4).fill({ color: 0x2a6a3a, alpha: 0.97 });
  // Brass rim
  g.rect(lampX - 1, lampY, 2.4, 0.15).fill({ color: 0xc89a4a, alpha: 0.95 });
  // Warm interior glow
  if (lit > 0.4) {
    g.rect(lampX - 0.8, lampY + 0.55, 2, 0.25).fill({ color: 0xffd07a, alpha: 0.92 });
    g.rect(lampX - 2, lampY + 1, 4, 0.6).fill({ color: 0xffd07a, alpha: 0.18 });
  }

  // Reading chair (right of desk)
  if (inner.w > 14) {
    const chX = deskX + deskW + 0.5;
    if (chX + 3 < inner.x + inner.w) {
      const chY = deskY - 0.5;
      // Backrest
      g.rect(chX, chY - 1, 2.6, 4.2).fill({ color: 0x6a2030, alpha: 0.97 });
      g.rect(chX, chY - 1, 2.6, 0.4).fill({ color: 0x8a3040, alpha: 0.85 });
      // Seat cushion
      g.rect(chX - 0.3, chY + 1.6, 3, 1.4).fill({ color: 0x6a2030, alpha: 0.97 });
      g.rect(chX - 0.3, chY + 1.6, 3, 0.3).fill({ color: 0x8a3040, alpha: 0.85 });
      // Armrest
      g.rect(chX - 0.3, chY + 1.4, 0.4, 1.7).fill({ color: 0x4a1020, alpha: 0.97 });
    }
  }

  // "QUIET PLEASE" or similar small wall plaque (faux-letter glyphs)
  const sX = inner.x + 2;
  const sY = inner.y + 0.5;
  g.rect(sX, sY, 4, 0.9).fill({ color: 0xc89a4a, alpha: 0.97 });
  g.rect(sX, sY, 4, 0.2).fill({ color: 0xffd07a, alpha: 0.7 });
  // Tiny letter-block hints
  let lx2 = sX + 0.3;
  for (let i = 0; i < 6 && lx2 + 0.4 < sX + 3.8; i++) {
    const wlen = 0.3 + ((seed >> i) & 1) * 0.15;
    g.rect(lx2, sY + 0.3, wlen, 0.4).fill({ color: 0x2a1a10, alpha: 0.97 });
    lx2 += wlen + 0.18;
  }
  void winColor;
}

/**
 * Clinic — exam table with paper roll, medical cabinet with red cross sign,
 * eye chart on the wall. Reads as primary care at a glance.
 */
function drawClinicInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const lit = computeLitFraction(ctx, 0.6, 0.95);

  // Bright sterile back-wall (pale teal)
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, inner.h - 2.5).fill({
    color: 0xb6d4d4, alpha: 0.18,
  });
  // Tile floor
  g.rect(inner.x + 1, inner.y + inner.h - 1.8, inner.w - 2, 1.6).fill({
    color: 0xc8d4d8, alpha: 0.92,
  });
  for (let t = 0; t < 8; t++) {
    g.rect(inner.x + 1 + t * (inner.w - 2) / 8, inner.y + inner.h - 1, 0.18, 0.18).fill({
      color: 0x6a8888, alpha: 0.45,
    });
  }
  // Wall tile band (subtle)
  for (let r = 0; r < 4; r++) {
    g.rect(inner.x + 1, inner.y + 1 + r * 1.6, inner.w - 2, 0.08).fill({
      color: 0xffffff, alpha: 0.3,
    });
  }

  // Big red cross signage on the upper-left wall (most iconic clinic marker)
  const crossX = inner.x + 1.5;
  const crossY = inner.y + 0.7;
  const crossSize = 3;
  // Cross background panel
  g.rect(crossX - 0.3, crossY - 0.3, crossSize + 0.6, crossSize + 0.6).fill({
    color: 0xfff5e0, alpha: 0.97,
  });
  g.rect(crossX - 0.3, crossY - 0.3, crossSize + 0.6, 0.25).fill({
    color: 0xc8c0b0, alpha: 0.85,
  });
  // Vertical bar of cross
  g.rect(crossX + crossSize / 2 - 0.5, crossY + 0.3, 1, crossSize - 0.6).fill({
    color: 0xd02030, alpha: 0.97,
  });
  // Horizontal bar of cross
  g.rect(crossX + 0.3, crossY + crossSize / 2 - 0.5, crossSize - 0.6, 1).fill({
    color: 0xd02030, alpha: 0.97,
  });

  // Exam table — central foreground
  const exX = inner.x + (inner.w - Math.min(inner.w * 0.55, 12)) / 2;
  const exW = Math.min(inner.w * 0.55, 12);
  const exY = inner.y + inner.h - 3.5;
  // Base/leg structure
  g.rect(exX + 0.5, exY + 1.8, 0.5, 1.5).fill({ color: 0x2a2a30, alpha: 0.97 });
  g.rect(exX + exW - 1, exY + 1.8, 0.5, 1.5).fill({ color: 0x2a2a30, alpha: 0.97 });
  g.rect(exX, exY + 3, exW, 0.3).fill({ color: 0x4a4a50, alpha: 0.97 });
  // Padded surface (vinyl blue)
  g.rect(exX, exY + 0.6, exW, 1.4).fill({ color: 0x4a6a8a, alpha: 0.97 });
  g.rect(exX, exY + 0.6, exW, 0.3).fill({ color: 0x6a8aaa, alpha: 0.85 });
  // White paper roll covering top — distinctive signature
  g.rect(exX, exY + 0.55, exW, 0.4).fill({ color: 0xfff5e0, alpha: 0.97 });
  // Paper roll holder at the head (left)
  g.rect(exX - 0.4, exY + 0.4, 0.7, 0.7).fill({ color: 0x9aa0a8, alpha: 0.97 });
  g.circle(exX - 0.05, exY + 0.75, 0.3).fill({ color: 0xfff5e0, alpha: 0.97 });
  // Headrest pillow
  g.rect(exX + 0.4, exY + 0.2, 1.6, 0.5).fill({ color: 0xfff5e0, alpha: 0.97 });

  // Medical cabinet (right side) — glass-fronted, bottles inside
  const cabX = inner.x + inner.w - 4;
  const cabY = inner.y + 1.2;
  if (cabX > inner.x + 6) {
    g.rect(cabX, cabY, 3, inner.h - 4).fill({ color: 0xfff5e0, alpha: 0.97 });
    g.rect(cabX, cabY, 3, 0.3).fill({ color: 0xc8c0b0, alpha: 0.85 });
    // Glass doors
    g.rect(cabX + 0.2, cabY + 0.3, 1.3, inner.h - 4.6).fill({ color: 0xb6e0e8, alpha: 0.6 });
    g.rect(cabX + 1.5, cabY + 0.3, 1.3, inner.h - 4.6).fill({ color: 0xb6e0e8, alpha: 0.6 });
    // Vertical door split
    g.rect(cabX + 1.45, cabY + 0.3, 0.1, inner.h - 4.6).fill({ color: 0x6a6a6a, alpha: 0.95 });
    // Bottles inside (3 rows)
    const bottleColors = [0xff6a8a, 0x9de6a8, 0x6aa8ff, 0xffd07a];
    for (let row = 0; row < 3; row++) {
      const ry = cabY + 0.6 + row * 1.2;
      for (let i = 0; i < 4; i++) {
        const bx = cabX + 0.4 + i * 0.6;
        const c = bottleColors[((i + row * 2 + seed) >>> 0) % bottleColors.length]!;
        g.rect(bx, ry, 0.4, 0.9).fill({ color: c, alpha: 0.92 });
        g.rect(bx + 0.05, ry - 0.18, 0.3, 0.2).fill({ color: 0xfff5e0, alpha: 0.85 });
      }
    }
    // Cross sticker on cabinet
    g.rect(cabX + 1.3, cabY + 0.5, 0.4, 0.4).fill({ color: 0xd02030, alpha: 0.95 });
    g.rect(cabX + 1.4, cabY + 0.45, 0.2, 0.5).fill({ color: 0xd02030, alpha: 0.95 });
    g.rect(cabX + 1.25, cabY + 0.6, 0.5, 0.2).fill({ color: 0xd02030, alpha: 0.95 });
  }

  // Eye-chart on the wall above exam table — descending letter-block sizes
  if (inner.w > 8) {
    const ecX = exX + exW * 0.4;
    const ecY = inner.y + 1.2;
    g.rect(ecX - 0.3, ecY - 0.3, 3, 3).fill({ color: 0xfff5e0, alpha: 0.97 });
    g.rect(ecX - 0.3, ecY - 0.3, 3, 0.25).fill({ color: 0x2a2a30, alpha: 0.95 });
    // Big E on top
    g.rect(ecX + 1, ecY + 0.1, 0.8, 0.8).fill({ color: 0x2a1a10, alpha: 0.95 });
    g.rect(ecX + 1, ecY + 0.1, 0.4, 0.18).fill({ color: 0xfff5e0, alpha: 0.95 });
    g.rect(ecX + 1, ecY + 0.45, 0.4, 0.18).fill({ color: 0xfff5e0, alpha: 0.95 });
    g.rect(ecX + 1, ecY + 0.78, 0.4, 0.15).fill({ color: 0xfff5e0, alpha: 0.95 });
    // Smaller letter rows
    for (let row = 1; row < 4; row++) {
      const sz = 0.6 - row * 0.12;
      const ry = ecY + 1 + row * 0.5;
      for (let l = 0; l < row + 2; l++) {
        const lx = ecX + 0.3 + l * (2.4 / (row + 2));
        g.rect(lx, ry, sz, sz).fill({ color: 0x2a1a10, alpha: 0.95 });
      }
    }
  }

  // Doctor's stool (green or blue)
  if (inner.w > 10) {
    const stX = exX + exW + 0.7;
    if (stX + 1.2 < inner.x + inner.w - 1) {
      const stY = inner.y + inner.h - 3;
      g.circle(stX + 0.6, stY + 0.6, 0.7).fill({ color: 0x2a4a6a, alpha: 0.97 });
      g.rect(stX + 0.45, stY + 1, 0.3, 1.5).fill({ color: 0x9aa0a8, alpha: 0.95 });
      // Star-foot wheels
      for (let w = 0; w < 4; w++) {
        const ang = (w * Math.PI) / 2;
        g.circle(stX + 0.6 + Math.cos(ang) * 0.6, stY + 2.5 + Math.sin(ang) * 0.2, 0.18).fill({
          color: 0x2a2a30, alpha: 0.97,
        });
      }
    }
  }

  // Ceiling light (clean fluorescent)
  if (lit > 0.3) {
    g.rect(inner.x + inner.w * 0.3, inner.y + 0.8, inner.w * 0.4, 0.3).fill({
      color: 0xfff5e0, alpha: 0.95,
    });
    g.rect(inner.x + inner.w * 0.3, inner.y + 1.1, inner.w * 0.4, 0.6).fill({
      color: 0xfff5e0, alpha: 0.18,
    });
  }
  void winColor;
}

/**
 * Housekeeping — mop bucket on wheels, towel stack, cleaning supplies, broom rack.
 */
function drawHousekeepingInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const lit = computeLitFraction(ctx, 0.45, 0.85);
  const rng = new Rng(seed);
  const towelColor = rng.pick([0x4aa86a, 0xff6a8a, 0x6aa8ff, 0xf5c451]);

  // Tile floor
  g.rect(inner.x + 1, inner.y + inner.h - 1.6, inner.w - 2, 1.4).fill({
    color: 0x4a4a50, alpha: 0.95,
  });
  for (let t = 0; t < 4; t++) {
    g.rect(inner.x + 1 + t * (inner.w - 2) / 4, inner.y + inner.h - 0.9, 0.15, 0.15).fill({
      color: 0x6a6a70, alpha: 0.6,
    });
  }
  // Plain wall
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, inner.h - 2).fill({
    color: 0x2a2a35, alpha: 0.5,
  });

  // Pegboard with brooms / mops on the left wall (most iconic for janitor closet)
  g.rect(inner.x + 1.5, inner.y + 1, 0.4, inner.h - 4).fill({ color: 0x4a3022, alpha: 0.95 });
  // Three broom/mop handles leaning at slight angles
  for (let b = 0; b < 3; b++) {
    const bx = inner.x + 2.5 + b * 1.2;
    const handleColor = b === 0 ? 0x6a4a30 : b === 1 ? 0xc8c8d0 : 0x6a4a30;
    // Handle (vertical)
    g.rect(bx, inner.y + 1.2, 0.3, inner.h - 4.5).fill({ color: handleColor, alpha: 0.97 });
    // Head at the bottom — broom bristles or mop strings
    if (b === 1) {
      // Mop head (gray strings)
      g.rect(bx - 0.6, inner.y + inner.h - 3.5, 1.5, 1.4).fill({ color: 0x9aa0a8, alpha: 0.95 });
      // String hints
      for (let s = 0; s < 5; s++) {
        g.rect(bx - 0.5 + s * 0.3, inner.y + inner.h - 3.5, 0.1, 1.4).fill({
          color: 0xc8c8d0, alpha: 0.8,
        });
      }
    } else {
      // Broom bristles (yellow/tan fan)
      g.rect(bx - 0.5, inner.y + inner.h - 3.5, 1.3, 1.2).fill({ color: 0xc89a4a, alpha: 0.97 });
      g.rect(bx - 0.6, inner.y + inner.h - 3.5, 1.5, 0.3).fill({ color: 0x6a4a30, alpha: 0.97 });
    }
  }

  // Yellow mop bucket on wheels — front-right (signature feature)
  const mbX = inner.x + inner.w - 4;
  const mbY = inner.y + inner.h - 3.5;
  if (mbX > inner.x + 5) {
    // Bucket body
    g.rect(mbX, mbY, 3, 2.2).fill({ color: 0xf5c451, alpha: 0.97 });
    g.rect(mbX, mbY, 3, 0.4).fill({ color: 0xffd860, alpha: 0.85 });
    // "WET FLOOR" sign on the side (red triangle hint)
    g.rect(mbX + 0.5, mbY + 0.7, 0.6, 0.6).fill({ color: 0xd02030, alpha: 0.95 });
    g.rect(mbX + 0.65, mbY + 0.85, 0.3, 0.3).fill({ color: 0xfff5e0, alpha: 0.95 });
    // Wringer attachment (top)
    g.rect(mbX + 0.5, mbY - 0.5, 2, 0.6).fill({ color: 0xc8c8d0, alpha: 0.97 });
    g.rect(mbX + 1.2, mbY - 1.2, 0.6, 0.7).fill({ color: 0x6a6a70, alpha: 0.97 });
    // Wheels
    g.circle(mbX + 0.5, mbY + 2.4, 0.4).fill({ color: 0x1a1a20, alpha: 0.97 });
    g.circle(mbX + 2.5, mbY + 2.4, 0.4).fill({ color: 0x1a1a20, alpha: 0.97 });
    // Soapy water inside (curved blue surface)
    g.rect(mbX + 0.3, mbY + 0.2, 2.4, 0.4).fill({ color: 0x6aa8d8, alpha: 0.95 });
    g.rect(mbX + 0.3, mbY + 0.2, 2.4, 0.15).fill({ color: 0xfff5e0, alpha: 0.85 });
  }

  // Stacked towels in the upper area
  const tsX = inner.x + 2;
  const tsY = inner.y + 1.5;
  if (mbX > inner.x + 7) {
    for (let i = 0; i < 4; i++) {
      const c = i % 2 === 0 ? towelColor : lighten(towelColor, 0.3);
      g.rect(tsX, tsY + i * 0.5, 4, 0.42).fill({ color: c, alpha: 0.97 });
      // Folded edge stripe
      g.rect(tsX, tsY + i * 0.5, 4, 0.12).fill({
        color: lighten(c, 0.3), alpha: 0.85,
      });
    }
  }

  // Spray bottles on a small shelf (right wall, above bucket)
  const shX = inner.x + inner.w - 4;
  const shY = inner.y + 2;
  if (shX > inner.x + 5) {
    g.rect(shX, shY + 1.4, 3, 0.3).fill({ color: 0x4a3022, alpha: 0.95 });
    // 3 spray bottles
    const bColors = [0x6aa8ff, 0x9de6a8, 0xff6a8a];
    for (let i = 0; i < 3; i++) {
      const bx = shX + 0.3 + i * 0.95;
      g.rect(bx, shY + 0.5, 0.7, 1).fill({ color: bColors[i]!, alpha: 0.95 });
      g.rect(bx + 0.2, shY + 0.1, 0.3, 0.5).fill({ color: 0x2a2a30, alpha: 0.97 });
      g.rect(bx + 0.5, shY + 0.2, 0.4, 0.2).fill({ color: 0xc8c8d0, alpha: 0.95 });
    }
  }

  // Ceiling tube light
  if (lit > 0.3) {
    g.rect(inner.x + inner.w * 0.25, inner.y + 0.6, inner.w * 0.5, 0.25).fill({
      color: winColor, alpha: 0.95,
    });
    g.rect(inner.x + inner.w * 0.2, inner.y + 0.6, inner.w * 0.6, 0.7).fill({
      color: winColor, alpha: 0.18,
    });
  }
}

/**
 * Security — wall of CCTV monitors, security desk, swivel chair, keycard rack.
 */
function drawSecurityInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const lit = computeLitFraction(ctx, 0.6, 0.95);

  // Dark control-room wall
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, inner.h - 2).fill({
    color: 0x0a0e18, alpha: 0.95,
  });
  // Floor (carpeted)
  g.rect(inner.x + 1, inner.y + inner.h - 1.6, inner.w - 2, 1.4).fill({
    color: 0x1a1e26, alpha: 0.92,
  });

  // CCTV monitor wall — grid of small screens (signature feature)
  const monRows = 2;
  const monCols = 3;
  const monAreaX = inner.x + 1.5;
  const monAreaW = inner.w - 3;
  const monAreaY = inner.y + 1;
  const monAreaH = inner.h * 0.5;
  const cellW = monAreaW / monCols;
  const cellH = monAreaH / monRows;
  for (let r = 0; r < monRows; r++) {
    for (let c = 0; c < monCols; c++) {
      const mx = monAreaX + c * cellW;
      const my = monAreaY + r * cellH;
      // Bezel
      g.rect(mx, my, cellW - 0.3, cellH - 0.3).fill({ color: 0x1a1a20, alpha: 0.97 });
      // Screen
      const scX = mx + 0.3;
      const scY = my + 0.3;
      const scW = cellW - 0.9;
      const scH = cellH - 0.9;
      // Per-screen "feed" content — different camera views via colored noise
      const isOn = lit > 0.3;
      const seedHash = (r * 7 + c * 11 + seed) >>> 0;
      const tintIdx = seedHash % 4;
      const tints = [0x2a4a3a, 0x3a3a4a, 0x4a3a2a, 0x2a3a4a];
      g.rect(scX, scY, scW, scH).fill({
        color: isOn ? tints[tintIdx]! : 0x05080f, alpha: 0.97,
      });
      if (isOn) {
        // Subtle "scanline" / camera-feed hint — horizontal stripe
        g.rect(scX, scY + scH * 0.2, scW, 0.18).fill({ color: 0x000000, alpha: 0.4 });
        // Tiny "REC" red dot
        g.circle(scX + scW - 0.4, scY + 0.4, 0.18).fill({ color: 0xd02030, alpha: 0.97 });
        // Faux-figure silhouette (a tiny standing person on each feed)
        const figX = scX + scW * (0.3 + ((seedHash >> 3) & 3) * 0.15);
        const figY = scY + scH * 0.55;
        g.rect(figX - 0.15, figY, 0.3, scH * 0.4).fill({ color: 0x000000, alpha: 0.7 });
        g.circle(figX, figY - 0.2, 0.18).fill({ color: 0x000000, alpha: 0.7 });
      }
      // Screen reflection sheen
      g.rect(scX, scY, scW * 0.4, scH * 0.15).fill({ color: 0xfff5e0, alpha: 0.1 });
    }
  }

  // Security desk in front of monitors
  const deskW = inner.w - 3;
  const deskX = inner.x + 1.5;
  const deskY = inner.y + inner.h - 4;
  g.rect(deskX, deskY + 0.6, deskW, 1.4).fill({ color: 0x2a2a30, alpha: 0.97 });
  g.rect(deskX, deskY + 0.5, deskW, 0.3).fill({ color: 0x4a4a50, alpha: 0.95 });
  // Keyboard on desk (small dark rectangle with key dots)
  const kbX = deskX + deskW * 0.35;
  g.rect(kbX, deskY + 0.7, 3.5, 1).fill({ color: 0x1a1a20, alpha: 0.97 });
  for (let kr = 0; kr < 3; kr++) {
    for (let kc = 0; kc < 8; kc++) {
      g.rect(kbX + 0.2 + kc * 0.4, deskY + 0.85 + kr * 0.25, 0.25, 0.18).fill({
        color: 0x4a4a55, alpha: 0.85,
      });
    }
  }
  // Coffee mug (security cliché)
  g.rect(deskX + 0.5, deskY + 0.1, 0.7, 0.7).fill({ color: 0x4a2a16, alpha: 0.97 });
  g.rect(deskX + 0.5, deskY + 0.1, 0.7, 0.2).fill({ color: 0x6a3a22, alpha: 0.85 });
  // Walkie-talkie on the right
  g.rect(deskX + deskW - 1.5, deskY + 0.1, 0.7, 1.2).fill({ color: 0x1a1a20, alpha: 0.97 });
  g.rect(deskX + deskW - 1.4, deskY + 0.25, 0.5, 0.4).fill({ color: 0x2a2a30, alpha: 0.95 });
  g.rect(deskX + deskW - 1.3, deskY - 0.5, 0.3, 0.6).fill({ color: 0x1a1a20, alpha: 0.97 });

  // Swivel chair (back to viewer — silhouette of an officer)
  const chrX = deskX + deskW * 0.5;
  const chrY = deskY + 2;
  g.rect(chrX - 1, chrY, 2, 1.8).fill({ color: 0x2a2a30, alpha: 0.97 });
  g.rect(chrX - 0.9, chrY, 1.8, 0.4).fill({ color: 0x4a4a50, alpha: 0.85 });
  // Officer silhouette (head + shoulders)
  g.circle(chrX, chrY - 0.5, 0.55).fill({ color: 0x2a2a30, alpha: 0.97 });
  g.rect(chrX - 0.8, chrY, 1.6, 0.6).fill({ color: 0x14181a, alpha: 0.97 });
  // Star badge on shoulder
  g.rect(chrX - 0.5, chrY + 0.1, 0.3, 0.3).fill({ color: 0xc89a4a, alpha: 0.97 });

  // Keycard / badge rack on the side wall
  const krX = inner.x + 1.5;
  const krY = inner.y + inner.h - 6;
  if (krY > monAreaY + monAreaH + 0.3) {
    g.rect(krX, krY, 2.5, 1.4).fill({ color: 0x4a3022, alpha: 0.97 });
    // Hanging badges
    for (let b = 0; b < 4; b++) {
      const bx = krX + 0.2 + b * 0.55;
      g.rect(bx, krY + 0.2, 0.4, 0.6).fill({ color: 0xc89a4a, alpha: 0.97 });
      g.rect(bx + 0.05, krY + 0.3, 0.3, 0.1).fill({ color: 0x2a1a10, alpha: 0.85 });
    }
  }

  // Red "ALARM" panel light at top corner
  g.rect(inner.x + inner.w - 2.5, inner.y + 0.7, 1.4, 0.5).fill({ color: 0xd02030, alpha: 0.97 });
  g.rect(inner.x + inner.w - 2.5, inner.y + 0.7, 1.4, 0.15).fill({
    color: lighten(0xd02030, 0.4), alpha: 0.85,
  });
  void winColor;
}

/**
 * Metro — wide subway platform with train car at one end, tracks, signage, bench.
 * 6×1 = the widest of the small rooms; uses the width to suggest a real station.
 */
function drawMetroInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const lit = computeLitFraction(ctx, 0.6, 0.95);

  // Tunnel/platform back-wall (dark concrete)
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, inner.h - 2.5).fill({
    color: 0x1a1c22, alpha: 0.95,
  });
  // Subway tile stripes on the back wall (horizontal bands)
  for (let r = 0; r < 5; r++) {
    g.rect(inner.x + 1, inner.y + 1 + r * 0.7, inner.w - 2, 0.08).fill({
      color: 0xc8d0d8, alpha: 0.4,
    });
  }
  // Platform floor (gray concrete with edge)
  g.rect(inner.x + 1, inner.y + inner.h - 2, inner.w - 2, 1.8).fill({
    color: 0x4a4a50, alpha: 0.95,
  });
  // Yellow safety strip along the platform edge
  g.rect(inner.x + 1, inner.y + inner.h - 1.7, inner.w - 2, 0.35).fill({
    color: 0xf5c451, alpha: 0.95,
  });
  // Tactile bumps on the safety strip
  for (let i = 0; i < 24; i++) {
    g.circle(inner.x + 1.5 + i * (inner.w - 3) / 24, inner.y + inner.h - 1.5, 0.1).fill({
      color: 0xc89a4a, alpha: 0.85,
    });
  }

  // Train car taking up the right half — sleek modern subway car
  const trainX = inner.x + inner.w * 0.5;
  const trainY = inner.y + 2;
  const trainW = inner.w * 0.5 - 1.5;
  const trainH = inner.h - 5;
  // Body
  g.rect(trainX, trainY, trainW, trainH).fill({ color: 0x6aa8d8, alpha: 0.97 });
  g.rect(trainX, trainY, trainW, 0.5).fill({ color: 0x9de6e8, alpha: 0.85 });
  // Below-body shadow + skirt
  g.rect(trainX, trainY + trainH, trainW, 0.3).fill({ color: 0x000000, alpha: 0.5 });
  g.rect(trainX, trainY + trainH - 0.4, trainW, 0.4).fill({ color: 0x2a4a6a, alpha: 0.95 });
  // Stripe along the side
  g.rect(trainX, trainY + trainH * 0.55, trainW, 0.3).fill({ color: 0xd02030, alpha: 0.95 });
  // Windows (alternating with door panels)
  const winCount = Math.max(3, Math.floor(trainW / 4));
  for (let i = 0; i < winCount; i++) {
    const wx = trainX + 0.5 + i * (trainW / winCount);
    const ww = trainW / winCount - 0.5;
    // Window body (cyan glass)
    g.rect(wx, trainY + 0.8, ww, trainH * 0.45).fill({ color: 0xb6e0e8, alpha: 0.85 });
    g.rect(wx, trainY + 0.8, ww, 0.18).fill({ color: 0xfff5e0, alpha: 0.7 });
    // Tiny passenger silhouettes inside
    if (lit > 0.4 && i % 2 === 0) {
      g.circle(wx + ww * 0.3, trainY + 1.5, 0.25).fill({ color: 0x2a1a10, alpha: 0.85 });
      g.circle(wx + ww * 0.7, trainY + 1.5, 0.22).fill({ color: 0x4a2a18, alpha: 0.85 });
    }
  }
  // Door split lines (vertical)
  for (let i = 1; i < winCount; i++) {
    const dx = trainX + i * (trainW / winCount);
    g.rect(dx - 0.1, trainY + 0.2, 0.2, trainH - 0.4).fill({ color: 0x2a4a6a, alpha: 0.85 });
  }
  // Front of train (rounded nose hint at the right)
  g.rect(trainX + trainW - 0.4, trainY + 0.4, 0.5, trainH - 0.8).fill({
    color: 0x4a8aaa, alpha: 0.97,
  });
  // Headlight
  if (lit > 0.4) {
    g.circle(trainX + trainW - 0.2, trainY + trainH * 0.3, 0.45).fill({
      color: 0xfff5e0, alpha: 0.97,
    });
    g.circle(trainX + trainW - 0.2, trainY + trainH * 0.3, 1.2).fill({
      color: 0xfff5e0, alpha: 0.25,
    });
  }

  // Big subway "M" sign hanging from above on the platform side
  const mX = inner.x + 3;
  const mY = inner.y + 1.4;
  // Hanger
  g.rect(mX + 1.4, inner.y + 0.5, 0.2, 1).fill({ color: 0x4a4a50, alpha: 0.95 });
  // Sign panel (dark blue with white M)
  g.rect(mX, mY, 3, 2).fill({ color: 0x14205a, alpha: 0.97 });
  g.rect(mX, mY, 3, 0.3).fill({ color: 0x2a4a8a, alpha: 0.85 });
  // Stylized "M" — two diagonal strokes via thin rotated rects approximated
  g.rect(mX + 0.3, mY + 0.3, 0.5, 1.4).fill({ color: 0xfff5e0, alpha: 0.97 });
  g.rect(mX + 2.2, mY + 0.3, 0.5, 1.4).fill({ color: 0xfff5e0, alpha: 0.97 });
  g.rect(mX + 0.7, mY + 0.3, 0.5, 0.6).fill({ color: 0xfff5e0, alpha: 0.97 });
  g.rect(mX + 1.8, mY + 0.3, 0.5, 0.6).fill({ color: 0xfff5e0, alpha: 0.97 });
  g.rect(mX + 1.15, mY + 0.6, 0.7, 0.5).fill({ color: 0xfff5e0, alpha: 0.97 });

  // Bench on the platform (left side)
  const bnX = inner.x + 1.5;
  const bnY = inner.y + inner.h - 3.5;
  g.rect(bnX, bnY, 4, 0.4).fill({ color: 0x6a4a30, alpha: 0.97 });
  g.rect(bnX, bnY, 4, 0.12).fill({ color: 0x8a6a40, alpha: 0.85 });
  g.rect(bnX, bnY + 0.4, 0.3, 1.4).fill({ color: 0x2a2a30, alpha: 0.97 });
  g.rect(bnX + 3.7, bnY + 0.4, 0.3, 1.4).fill({ color: 0x2a2a30, alpha: 0.97 });
  // Backrest
  g.rect(bnX, bnY - 1.4, 4, 0.3).fill({ color: 0x6a4a30, alpha: 0.97 });
  g.rect(bnX, bnY - 1, 4, 0.3).fill({ color: 0x6a4a30, alpha: 0.97 });

  // Departures board (mid-platform, hanging)
  const dbX = inner.x + inner.w * 0.32;
  const dbY = inner.y + 0.7;
  g.rect(dbX, dbY, 5, 1.4).fill({ color: 0x1a1a20, alpha: 0.97 });
  g.rect(dbX, dbY, 5, 0.25).fill({ color: 0x2a2a30, alpha: 0.95 });
  // 2 departure rows in amber LED color
  for (let r = 0; r < 2; r++) {
    g.rect(dbX + 0.3, dbY + 0.5 + r * 0.4, 3, 0.25).fill({ color: 0xff9050, alpha: 0.95 });
    // Arrival time on right side
    g.rect(dbX + 4, dbY + 0.5 + r * 0.4, 0.7, 0.25).fill({ color: 0xff9050, alpha: 0.95 });
  }

  // Pillar (column) on the platform — adds depth
  const pcX = inner.x + 8;
  if (pcX + 1 < trainX) {
    g.rect(pcX, inner.y + 0.5, 1, inner.h - 2.5).fill({ color: 0x4a4a50, alpha: 0.97 });
    g.rect(pcX, inner.y + 0.5, 1, 0.4).fill({ color: 0x6a6a72, alpha: 0.85 });
    g.rect(pcX, inner.y + inner.h - 2.5, 1, 0.4).fill({ color: 0x6a6a72, alpha: 0.85 });
  }
  void winColor;
  void seed;
}

/**
 * Cathedral — vaulted ceiling, tall stained glass with rosette, altar, pew rows,
 * chandelier, candle stands. The 5-star objective room — feels grand.
 */
function drawCathedralInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const lit = computeLitFraction(ctx, 0.55, 0.95);

  // Stone wall back-drop (soft warm-gray)
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, inner.h - 2.5).fill({
    color: 0x2a2620, alpha: 0.92,
  });
  // Stone block hints (offset bricks)
  for (let r = 0; r < 8; r++) {
    g.rect(inner.x + 1, inner.y + 1 + r * 1.3, inner.w - 2, 0.1).fill({
      color: 0x1a1612, alpha: 0.7,
    });
  }
  // Wooden parquet floor (aisle runner red)
  g.rect(inner.x + 1, inner.y + inner.h - 2, inner.w - 2, 1.8).fill({
    color: 0x3a2218, alpha: 0.95,
  });
  // Aisle runner (red carpet down the middle)
  const aisleW = inner.w * 0.18;
  const aisleX = inner.x + (inner.w - aisleW) / 2;
  g.rect(aisleX, inner.y + inner.h - 2, aisleW, 1.8).fill({ color: 0x6a1020, alpha: 0.97 });
  g.rect(aisleX, inner.y + inner.h - 2, aisleW, 0.15).fill({ color: 0xc89a4a, alpha: 0.85 });

  // Tall stained-glass windows along the upper walls — distinctive arched tops
  const winCount = Math.max(3, Math.floor((inner.w - 4) / 6));
  const winSpacing = (inner.w - 4) / winCount;
  const sgY = inner.y + 2;
  const sgH = inner.h * 0.5;
  for (let w = 0; w < winCount; w++) {
    const wx = inner.x + 2 + w * winSpacing + 0.3;
    const ww = winSpacing - 0.6;
    // Stone arched frame
    g.rect(wx - 0.4, sgY, ww + 0.8, sgH).fill({ color: 0x4a3a22, alpha: 0.97 });
    // Arched top — drawn as a ring of small descending rect-rows
    for (let a = 0; a < 5; a++) {
      const t = a / 5;
      const inset = (1 - Math.cos(t * Math.PI / 2)) * (ww * 0.4);
      g.rect(wx + inset, sgY - a * 0.4, ww - inset * 2, 0.4).fill({
        color: 0x4a3a22, alpha: 0.97,
      });
    }
    // Stained-glass body — multi-color geometric panels
    const glassY = sgY + 0.5;
    const glassH = sgH - 1;
    const glassColors = [0xd02030, 0x2050a8, 0xc89a4a, 0x4aa86a, 0x9a4ac8, 0xff9050];
    const segs = 4;
    for (let s = 0; s < segs; s++) {
      const sy = glassY + s * (glassH / segs);
      const sh = glassH / segs - 0.15;
      // Horizontal mullion above each row
      g.rect(wx, sy + sh, ww, 0.18).fill({ color: 0x1a1208, alpha: 0.95 });
      // Three vertical slices per row
      for (let v = 0; v < 3; v++) {
        const vx = wx + v * (ww / 3);
        const vw = ww / 3 - 0.1;
        const c = glassColors[((s * 3 + v + (seed >>> (w & 31))) >>> 0) % glassColors.length]!;
        g.rect(vx, sy, vw, sh).fill({
          color: c, alpha: lit > 0.4 ? 0.95 : 0.5,
        });
        // Inner highlight (light through glass)
        g.rect(vx, sy, vw, sh * 0.3).fill({
          color: lighten(c, 0.4), alpha: 0.6,
        });
        // Vertical mullion
        g.rect(vx + vw, sy, 0.18, sh).fill({ color: 0x1a1208, alpha: 0.95 });
      }
    }
    // Soft glow halo from windows when lit
    if (lit > 0.4) {
      g.rect(wx - 1, sgY + sgH * 0.3, ww + 2, sgH * 0.5).fill({
        color: 0xffd07a, alpha: 0.12,
      });
    }
  }

  // Big rose window centered above the altar (round stained glass)
  const roseX = inner.x + inner.w / 2;
  const roseY = inner.y + 1.6;
  const roseR = 2;
  // Outer stone ring
  g.circle(roseX, roseY, roseR + 0.3).fill({ color: 0x4a3a22, alpha: 0.97 });
  // Inner glass disc
  g.circle(roseX, roseY, roseR).fill({ color: 0xc89a4a, alpha: 0.95 });
  // Petals (8 colored wedges approximated as small rectangles around)
  const petalColors = [0xd02030, 0x2050a8, 0x4aa86a, 0x9a4ac8];
  for (let p = 0; p < 8; p++) {
    const ang = (p * Math.PI) / 4;
    const px = roseX + Math.cos(ang) * roseR * 0.6;
    const py = roseY + Math.sin(ang) * roseR * 0.6;
    g.circle(px, py, 0.55).fill({ color: petalColors[p % petalColors.length]!, alpha: 0.95 });
  }
  // Center of rose
  g.circle(roseX, roseY, 0.6).fill({ color: 0xfff5e0, alpha: 0.97 });

  // Altar in the back-center, with cross above
  const altarW = aisleW * 1.6;
  const altarX = aisleX + (aisleW - altarW) / 2;
  const altarY = inner.y + inner.h - 4;
  // Altar body (white marble)
  g.rect(altarX, altarY, altarW, 2.5).fill({ color: 0xe8e0d8, alpha: 0.97 });
  g.rect(altarX, altarY, altarW, 0.4).fill({ color: 0xfff5e0, alpha: 0.85 });
  // Altar cloth (red with gold trim)
  g.rect(altarX, altarY + 0.5, altarW, 1).fill({ color: 0x6a1020, alpha: 0.97 });
  g.rect(altarX, altarY + 1.4, altarW, 0.18).fill({ color: 0xc89a4a, alpha: 0.95 });
  // Tall cross above the altar
  const crX = altarX + altarW / 2;
  const crY = altarY - 4;
  g.rect(crX - 0.3, crY, 0.6, 4).fill({ color: 0xc89a4a, alpha: 0.97 });
  g.rect(crX - 1.5, crY + 1, 3, 0.6).fill({ color: 0xc89a4a, alpha: 0.97 });
  g.rect(crX - 0.3, crY, 0.6, 0.3).fill({ color: 0xfff5e0, alpha: 0.85 });
  g.rect(crX - 1.5, crY + 1, 3, 0.18).fill({ color: 0xfff5e0, alpha: 0.85 });
  // Candles flanking the altar
  for (let c = 0; c < 2; c++) {
    const cdX = altarX + (c === 0 ? -1 : altarW + 0.5);
    const cdY = altarY + 0.3;
    g.rect(cdX, cdY, 0.5, 2).fill({ color: 0xfff5e0, alpha: 0.97 });
    g.rect(cdX + 0.15, cdY - 0.4, 0.2, 0.5).fill({ color: 0xff9050, alpha: 0.97 });
    if (lit > 0.4) {
      g.circle(cdX + 0.25, cdY - 0.5, 0.6).fill({ color: 0xffd07a, alpha: 0.4 });
    }
  }

  // Pew rows on each side of the aisle
  const pewTop = altarY - 0.5;
  const pewBottom = inner.y + inner.h - 2.2;
  const rowCount = Math.max(3, Math.floor((pewBottom - pewTop) / 1.2));
  for (let r = 0; r < rowCount; r++) {
    const py = pewTop + r * (pewBottom - pewTop) / rowCount;
    // Left side pew
    g.rect(inner.x + 2, py, aisleX - inner.x - 3, 0.4).fill({
      color: 0x4a2a16, alpha: 0.97,
    });
    g.rect(inner.x + 2, py, aisleX - inner.x - 3, 0.12).fill({
      color: 0x6a3a22, alpha: 0.85,
    });
    g.rect(inner.x + 2, py + 0.4, 0.3, 0.6).fill({ color: 0x2a1a0e, alpha: 0.97 });
    g.rect(aisleX - 1.3, py + 0.4, 0.3, 0.6).fill({ color: 0x2a1a0e, alpha: 0.97 });
    // Right side pew
    g.rect(aisleX + aisleW + 1, py, inner.x + inner.w - 2 - (aisleX + aisleW + 1), 0.4).fill({
      color: 0x4a2a16, alpha: 0.97,
    });
    g.rect(aisleX + aisleW + 1, py, inner.x + inner.w - 2 - (aisleX + aisleW + 1), 0.12).fill({
      color: 0x6a3a22, alpha: 0.85,
    });
    g.rect(aisleX + aisleW + 1, py + 0.4, 0.3, 0.6).fill({ color: 0x2a1a0e, alpha: 0.97 });
    g.rect(inner.x + inner.w - 2.3, py + 0.4, 0.3, 0.6).fill({ color: 0x2a1a0e, alpha: 0.97 });
  }

  // Chandelier hanging from the center
  if (inner.h > 10) {
    const chX = inner.x + inner.w / 2;
    const chY = inner.y + inner.h - 8;
    if (chY > inner.y + 5) {
      // Chain
      g.rect(chX - 0.1, inner.y + 4, 0.2, chY - inner.y - 4).fill({
        color: 0x6a4a30, alpha: 0.95,
      });
      // Ring
      g.rect(chX - 2, chY, 4, 0.4).fill({ color: 0xc89a4a, alpha: 0.97 });
      // Candles around the ring
      for (let i = 0; i < 5; i++) {
        const cx = chX - 1.6 + i * 0.8;
        g.rect(cx, chY - 0.8, 0.25, 0.8).fill({ color: 0xfff5e0, alpha: 0.97 });
        if (lit > 0.4) {
          g.circle(cx + 0.13, chY - 0.9, 0.3).fill({ color: 0xffd07a, alpha: 0.95 });
          g.circle(cx + 0.13, chY - 0.9, 0.8).fill({ color: 0xffd07a, alpha: 0.25 });
        }
      }
    }
  }
  void winColor;
}

/**
 * EV Charger — modern charging pillar with screen + cable arc + small electric car.
 */
function drawEvChargerInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const lit = computeLitFraction(ctx, 0.5, 0.92);
  const rng = new Rng(seed);
  const carColor = rng.pick([0x4aa86a, 0x6aa8ff, 0xff7a8a, 0xc89a4a, 0xe8e0d8]);

  // Concrete floor with parking line
  g.rect(inner.x + 1, inner.y + inner.h - 1.6, inner.w - 2, 1.4).fill({
    color: 0x3a3836, alpha: 0.95,
  });
  // Yellow parking line
  g.rect(inner.x + 1.5, inner.y + inner.h - 0.6, inner.w - 3, 0.18).fill({
    color: 0xf5c451, alpha: 0.95,
  });

  // Charging pillar against the LEFT wall (signature feature)
  const pX = inner.x + 1.5;
  const pY = inner.y + 1;
  const pW = 2.4;
  const pH = inner.h - 4;
  // Pillar body (white)
  g.rect(pX, pY, pW, pH).fill({ color: 0xe8e8e0, alpha: 0.97 });
  g.rect(pX, pY, pW, 0.3).fill({ color: 0xfff5e0, alpha: 0.85 });
  // Branding strip down the side
  g.rect(pX + pW - 0.4, pY + 0.4, 0.3, pH - 0.8).fill({ color: 0x4aa86a, alpha: 0.97 });
  // Screen on the upper portion
  const scY = pY + 0.6;
  g.rect(pX + 0.3, scY, pW - 0.6, 1.6).fill({ color: 0x1a1a20, alpha: 0.97 });
  if (lit > 0.3) {
    g.rect(pX + 0.4, scY + 0.1, pW - 0.8, 1.4).fill({ color: 0x2a4a3a, alpha: 0.97 });
    // Lightning bolt icon (signature for EV charging)
    const bX = pX + pW / 2 - 0.15;
    const bY = scY + 0.3;
    g.rect(bX, bY, 0.3, 0.5).fill({ color: 0x9de6a8, alpha: 0.97 });
    g.rect(bX - 0.2, bY + 0.3, 0.5, 0.18).fill({ color: 0x9de6a8, alpha: 0.97 });
    g.rect(bX - 0.05, bY + 0.4, 0.3, 0.55).fill({ color: 0x9de6a8, alpha: 0.97 });
    // Percentage text (faux)
    g.rect(pX + 0.5, scY + 1.1, pW - 1, 0.25).fill({ color: 0x9de6a8, alpha: 0.97 });
  }
  // Connector / handle holster
  g.rect(pX + 0.4, pY + 2.6, pW - 0.8, 0.8).fill({ color: 0x1a1a20, alpha: 0.97 });
  g.rect(pX + 0.6, pY + 2.7, pW - 1.2, 0.6).fill({ color: 0x4a4a50, alpha: 0.95 });
  // Small status LEDs on pillar
  for (let l = 0; l < 3; l++) {
    g.circle(pX + 0.5 + l * 0.4, pY + 4, 0.18).fill({
      color: l === 0 ? 0x9de6a8 : l === 1 ? 0xf5c451 : 0xd02030,
      alpha: lit > 0.3 ? 0.97 : 0.4,
    });
  }

  // Charging cable curling out to the car
  // Cable: from pillar to car charging port
  const cableStartX = pX + pW;
  const cableStartY = pY + 3;
  const cableEndX = inner.x + inner.w * 0.55;
  const cableEndY = inner.y + inner.h - 3.5;
  // Cable rendered as a series of small angled rects (approximated curve)
  const segs = 6;
  for (let i = 0; i < segs; i++) {
    const t = i / segs;
    const t2 = (i + 1) / segs;
    // Curve via parabola: dip in the middle
    const dip = Math.sin(t * Math.PI) * 1.2;
    const dip2 = Math.sin(t2 * Math.PI) * 1.2;
    const cx1 = cableStartX + (cableEndX - cableStartX) * t;
    const cy1 = cableStartY + (cableEndY - cableStartY) * t + dip;
    const cx2 = cableStartX + (cableEndX - cableStartX) * t2;
    const cy2 = cableStartY + (cableEndY - cableStartY) * t2 + dip2;
    // Render as thin rect from (cx1,cy1) to (cx2,cy2)
    const dx = cx2 - cx1;
    const dy = cy2 - cy1;
    const len = Math.sqrt(dx * dx + dy * dy);
    const segLen = Math.max(0.4, len);
    g.rect(cx1, cy1 - 0.15, segLen, 0.3).fill({ color: 0x1a1a20, alpha: 0.97 });
  }

  // Compact electric car silhouette (right side)
  const carX = inner.x + inner.w * 0.4;
  const carY = inner.y + inner.h - 4;
  const carW = inner.w - (carX - inner.x) - 1.5;
  const carH = 2.4;
  if (carW > 4) {
    // Car shadow
    g.rect(carX, carY + carH, carW, 0.4).fill({ color: 0x000000, alpha: 0.5 });
    // Lower body
    g.rect(carX, carY + 1, carW, carH - 1).fill({ color: carColor, alpha: 0.97 });
    g.rect(carX, carY + 1, carW, 0.3).fill({
      color: lighten(carColor, 0.2), alpha: 0.85,
    });
    // Sloped greenhouse / cabin (smaller stack on top — coupe-ish profile)
    const ghX = carX + carW * 0.18;
    const ghW = carW * 0.65;
    const ghY = carY;
    const ghH = 1.1;
    g.rect(ghX, ghY, ghW, ghH).fill({ color: lighten(carColor, 0.05), alpha: 0.97 });
    // Windshield and rear window (glass)
    g.rect(ghX + 0.2, ghY + 0.2, ghW - 0.4, ghH - 0.5).fill({ color: 0x1a2a3a, alpha: 0.85 });
    g.rect(ghX + ghW * 0.5 - 0.1, ghY + 0.2, 0.2, ghH - 0.5).fill({
      color: 0x4a4a55, alpha: 0.85,
    });
    // Front headlight
    g.rect(carX + carW - 0.5, carY + 1.3, 0.5, 0.5).fill({ color: 0xfff5e0, alpha: 0.97 });
    if (lit > 0.4) {
      g.circle(carX + carW - 0.25, carY + 1.55, 0.6).fill({ color: 0xfff5e0, alpha: 0.4 });
    }
    // Rear light (red)
    g.rect(carX, carY + 1.3, 0.4, 0.5).fill({ color: 0xd02030, alpha: 0.97 });
    // Wheels
    g.circle(carX + carW * 0.2, carY + carH, 0.6).fill({ color: 0x1a1a20, alpha: 0.97 });
    g.circle(carX + carW * 0.2, carY + carH, 0.3).fill({ color: 0x4a4a50, alpha: 0.97 });
    g.circle(carX + carW * 0.8, carY + carH, 0.6).fill({ color: 0x1a1a20, alpha: 0.97 });
    g.circle(carX + carW * 0.8, carY + carH, 0.3).fill({ color: 0x4a4a50, alpha: 0.97 });
    // Charge port indicator (small green LED on car body where cable meets)
    if (lit > 0.3) {
      g.circle(cableEndX, cableEndY, 0.25).fill({ color: 0x9de6a8, alpha: 0.97 });
      g.circle(cableEndX, cableEndY, 0.6).fill({ color: 0x9de6a8, alpha: 0.35 });
    }
  }
  void winColor;
}

/**
 * Rooftop-Bar — open-deck terrace silhouette with neon backbar, planter rail
 * along the front edge, pendant string-lights above. The visual anchor is the
 * curved bar with a row of bottles glowing behind it.
 */
function drawRooftopBarInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const lit = computeLitFraction(ctx, 0.6, 0.95);
  // Deep wood-deck floor with plank lines
  g.rect(inner.x + 1, inner.y + inner.h - 1.6, inner.w - 2, 1.4).fill({
    color: 0x2a1a10, alpha: 0.95,
  });
  for (let p = 0; p < 6; p++) {
    g.rect(inner.x + 1 + p * (inner.w - 2) / 6, inner.y + inner.h - 0.6, 0.35, 0.2).fill({
      color: 0x4a2a16, alpha: 0.65,
    });
  }
  // Back wall — soft warm wash + horizontal slats
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, inner.h - 2.2).fill({
    color: 0x2a1a22, alpha: 0.55,
  });

  // Planter rail along the front edge (silhouette of foliage)
  const railY = inner.y + inner.h - 2.4;
  g.rect(inner.x + 1.5, railY, inner.w - 3, 0.55).fill({ color: 0x1a1208, alpha: 0.97 });
  for (let p = 0; p < 8; p++) {
    const px = inner.x + 2 + p * (inner.w - 4) / 8;
    g.circle(px, railY - 0.2, 0.55 + ((seed >> p) & 3) * 0.08).fill({
      color: p % 2 === 0 ? 0x4a8a4a : 0x6aa84a, alpha: 0.95,
    });
  }

  // Backbar — glowing bottle wall
  const bbY = inner.y + 1.2;
  const bbX = inner.x + 1.8;
  const bbW = inner.w - 3.6;
  const bbH = 3.6;
  g.rect(bbX, bbY, bbW, bbH).fill({ color: 0x1a0e16, alpha: 0.97 });
  // Three glass shelves
  for (let s = 0; s < 3; s++) {
    const sy = bbY + 0.6 + s * (bbH / 3.4);
    g.rect(bbX + 0.2, sy, bbW - 0.4, 0.18).fill({ color: 0x4a3a2a, alpha: 0.97 });
    // Bottles — varying heights and pastel-spirit hues
    const palette = [0xc8a0e8, 0xe8c84a, 0x9de6a8, 0xff8aa8, 0x7adfd0, 0xffd07a];
    const bottleCount = Math.max(6, Math.floor((bbW - 1) / 0.55));
    for (let b = 0; b < bottleCount; b++) {
      const bx = bbX + 0.5 + b * ((bbW - 1) / bottleCount);
      const bw = (bbW - 1) / bottleCount - 0.12;
      const bh = (bbH / 3.4) * (0.55 + ((seed >> (s * 4 + b)) & 7) * 0.05);
      const col = palette[((b + s * 2 + seed) >>> 0) % palette.length]!;
      g.rect(bx, sy - bh, bw, bh).fill({ color: col, alpha: 0.92 });
      // Highlight
      g.rect(bx, sy - bh, 0.12, bh).fill({ color: lighten(col, 0.4), alpha: 0.85 });
    }
  }
  // Neon BAR sign across the top of the backbar
  if (lit > 0.4) {
    const neonY = bbY + 0.3;
    g.rect(bbX + bbW * 0.2, neonY, bbW * 0.6, 0.45).fill({
      color: 0xff5a90, alpha: 0.95,
    });
    g.rect(bbX + bbW * 0.2 - 1, neonY - 0.6, bbW * 0.6 + 2, 1.6).fill({
      color: 0xff5a90, alpha: 0.18,
    });
  }

  // The bar counter — curved-front impression with brass strip
  const barY = inner.y + inner.h - 4.8;
  const barX = inner.x + 1.6;
  const barW = inner.w - 3.2;
  g.rect(barX, barY, barW, 2.5).fill({ color: 0x4a2a18, alpha: 0.97 });
  g.rect(barX, barY, barW, 0.35).fill({ color: 0x6a3a22, alpha: 0.97 });
  g.rect(barX, barY - 0.25, barW, 0.25).fill({ color: 0xc89a4a, alpha: 0.97 });
  // Front slats
  for (let s = 0; s < 4; s++) {
    g.rect(barX + (s + 0.5) * (barW / 4) - 0.08, barY + 0.6, 0.16, 1.7).fill({
      color: 0x1a1208, alpha: 0.65,
    });
  }
  // Two stools in front of the bar
  const stoolColor = 0x8a3a4a;
  const stoolCount = inner.w > 16 ? 4 : 3;
  for (let st = 0; st < stoolCount; st++) {
    const sx = barX + 1 + st * ((barW - 2) / Math.max(1, stoolCount - 1));
    g.rect(sx - 0.05, barY + 2.6, 0.12, 1).fill({ color: 0x2a2030, alpha: 0.97 });
    g.circle(sx, barY + 2.5, 0.55).fill({ color: stoolColor, alpha: 0.97 });
    g.circle(sx, barY + 2.4, 0.5).fill({ color: lighten(stoolColor, 0.2), alpha: 0.95 });
  }

  // Pendant string lights swag along the upper edge
  if (lit > 0.3) {
    for (let p = 0; p < 7; p++) {
      const lx = inner.x + 1.5 + p * (inner.w - 3) / 6;
      // Sag arc — simple parabolic dip
      const t = p / 6;
      const dip = Math.sin(t * Math.PI) * 0.7;
      const ly = inner.y + 0.6 + dip;
      g.circle(lx, ly, 0.32).fill({ color: 0xffd07a, alpha: 0.97 });
      g.circle(lx, ly, 1.1).fill({ color: 0xffd07a, alpha: 0.18 });
    }
  }
  void winColor;
}

/**
 * Yoga-Studio — quiet bamboo-floor space. A row of mats with seated silhouettes,
 * a low altar with a small candle, plants along the back wall.
 */
function drawYogaStudioInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const lit = computeLitFraction(ctx, 0.45, 0.85);
  // Bamboo floor — pale wood
  g.rect(inner.x + 1, inner.y + inner.h - 1.6, inner.w - 2, 1.4).fill({
    color: 0xc8a878, alpha: 0.95,
  });
  for (let p = 0; p < 8; p++) {
    g.rect(inner.x + 1 + p * (inner.w - 2) / 8, inner.y + inner.h - 0.5, 0.25, 0.15).fill({
      color: 0x8a7050, alpha: 0.55,
    });
  }
  // Soft sage back wall + paper-screen partition
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, inner.h - 2.2).fill({
    color: 0x4a6a5a, alpha: 0.4,
  });
  // Vertical paper-screen lines (shoji-look)
  for (let v = 0; v < 5; v++) {
    g.rect(inner.x + 2 + v * (inner.w - 4) / 4, inner.y + 1, 0.1, inner.h - 4).fill({
      color: 0x2a3a30, alpha: 0.7,
    });
  }
  for (let h = 0; h < 3; h++) {
    g.rect(inner.x + 2, inner.y + 1 + h * (inner.h - 4) / 2, inner.w - 4, 0.1).fill({
      color: 0x2a3a30, alpha: 0.7,
    });
  }

  // Row of yoga mats along the floor, alternating colors
  const matY = inner.y + inner.h - 2.2;
  const matCount = Math.max(3, Math.floor(inner.w / 4.5));
  const matPalette = [0xff8aa0, 0xc4a8e8, 0x7adfd0, 0xffd07a, 0x9de6a8];
  for (let m = 0; m < matCount; m++) {
    const mx = inner.x + 1.5 + m * (inner.w - 3) / matCount;
    const mw = (inner.w - 3) / matCount - 0.4;
    const col = matPalette[((m + seed) >>> 0) % matPalette.length]!;
    g.rect(mx, matY, mw, 0.4).fill({ color: col, alpha: 0.95 });
    // Seated silhouette (figure-of-eight: head + body)
    if (m % 2 === 0 || matCount < 5) {
      const fx = mx + mw / 2;
      const fy = matY - 1.5;
      // Body (lotus posture) — wider triangle
      g.rect(fx - 0.8, fy + 0.6, 1.6, 0.8).fill({ color: 0x2a3040, alpha: 0.95 });
      g.rect(fx - 1.1, fy + 1.2, 2.2, 0.4).fill({ color: 0x2a3040, alpha: 0.9 });
      // Head
      g.circle(fx, fy, 0.55).fill({ color: 0xd6b48c, alpha: 0.97 });
      // Hands resting on knees (small dots)
      g.circle(fx - 0.95, fy + 1.1, 0.2).fill({ color: 0xd6b48c, alpha: 0.95 });
      g.circle(fx + 0.95, fy + 1.1, 0.2).fill({ color: 0xd6b48c, alpha: 0.95 });
    }
  }

  // Altar / low table at front-center with candle
  const altX = inner.x + inner.w / 2 - 1.4;
  const altY = inner.y + inner.h - 4.2;
  g.rect(altX, altY, 2.8, 1).fill({ color: 0x4a3022, alpha: 0.97 });
  g.rect(altX, altY, 2.8, 0.2).fill({ color: 0x6a4a30, alpha: 0.95 });
  // Candle
  g.rect(altX + 1.2, altY - 0.7, 0.4, 0.7).fill({ color: 0xfff5e0, alpha: 0.97 });
  if (lit > 0.3) {
    // Flame
    g.circle(altX + 1.4, altY - 0.85, 0.25).fill({ color: 0xffd07a, alpha: 0.97 });
    g.circle(altX + 1.4, altY - 0.85, 0.7).fill({ color: 0xffd07a, alpha: 0.3 });
  }
  // Lotus mandala on altar (3 small circles)
  for (let l = 0; l < 3; l++) {
    g.circle(altX + 0.5 + l * 0.6, altY + 0.5, 0.18).fill({
      color: l === 1 ? 0xff8aa0 : 0xc4a8e8, alpha: 0.95,
    });
  }

  // Plants in corners
  for (let c = 0; c < 2; c++) {
    const px = c === 0 ? inner.x + 1.6 : inner.x + inner.w - 2.2;
    const py = inner.y + inner.h - 3;
    g.rect(px, py, 1, 0.8).fill({ color: 0x4a2a18, alpha: 0.97 });
    g.circle(px + 0.5, py - 0.3, 0.7).fill({ color: 0x4aa86a, alpha: 0.92 });
    g.circle(px + 0.1, py - 0.6, 0.5).fill({ color: 0x6ac84a, alpha: 0.92 });
    g.circle(px + 0.9, py - 0.55, 0.5).fill({ color: 0x6ac84a, alpha: 0.92 });
  }
  void winColor;
}

/**
 * Podcast-Studio — schalldicht studio with two seated silhouettes around a
 * mic, foam panels on the back wall, an "ON AIR" sign, monitor screen.
 */
function drawPodcastStudioInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const lit = computeLitFraction(ctx, 0.55, 0.92);
  // Dark studio carpet
  g.rect(inner.x + 1, inner.y + inner.h - 1.6, inner.w - 2, 1.4).fill({
    color: 0x14101a, alpha: 0.97,
  });
  // Acoustic foam panels — diagonal pattern across back wall
  const fX = inner.x + 1.2;
  const fY = inner.y + 0.8;
  const fW = inner.w - 2.4;
  const fH = inner.h - 3;
  g.rect(fX, fY, fW, fH).fill({ color: 0x2a2030, alpha: 0.95 });
  const tileW = 1.4;
  const tileH = 1.4;
  for (let py = 0; py < Math.floor(fH / tileH); py++) {
    for (let px = 0; px < Math.floor(fW / tileW); px++) {
      const tx = fX + 0.1 + px * tileW;
      const ty = fY + 0.1 + py * tileH;
      // Pyramid foam: small rotated square gives the wedge impression
      const odd = (px + py) % 2 === 0;
      g.rect(tx, ty, tileW - 0.2, tileH - 0.2).fill({
        color: odd ? 0x3a2a4a : 0x2a2030, alpha: 0.97,
      });
      // Inner shadow gives the wedge depth
      g.rect(tx + 0.3, ty + 0.3, tileW - 0.8, tileH - 0.8).fill({
        color: 0x1a1020, alpha: 0.6,
      });
    }
  }

  // ON AIR sign top-right
  if (lit > 0.3) {
    const oaX = inner.x + inner.w - 4.2;
    const oaY = inner.y + 0.8;
    g.rect(oaX, oaY, 3, 0.95).fill({ color: 0xd02030, alpha: 0.97 });
    g.rect(oaX - 0.3, oaY - 0.3, 3.6, 1.55).fill({ color: 0xd02030, alpha: 0.22 });
    // White "on air" bars
    g.rect(oaX + 0.3, oaY + 0.3, 0.6, 0.35).fill({ color: 0xfff5e0, alpha: 0.97 });
    g.rect(oaX + 1.05, oaY + 0.3, 0.5, 0.35).fill({ color: 0xfff5e0, alpha: 0.97 });
    g.rect(oaX + 1.7, oaY + 0.3, 0.5, 0.35).fill({ color: 0xfff5e0, alpha: 0.97 });
    g.rect(oaX + 2.35, oaY + 0.3, 0.4, 0.35).fill({ color: 0xfff5e0, alpha: 0.97 });
  }

  // Round table in foreground, two host silhouettes either side
  const tabX = inner.x + inner.w / 2 - 2.4;
  const tabY = inner.y + inner.h - 4.4;
  const tabW = 4.8;
  // Table top (oval)
  g.rect(tabX, tabY, tabW, 1.4).fill({ color: 0x4a3022, alpha: 0.97 });
  g.rect(tabX, tabY, tabW, 0.3).fill({ color: 0x6a4a30, alpha: 0.95 });
  // Table leg shadow
  g.rect(tabX + tabW / 2 - 0.3, tabY + 1.4, 0.6, 1.6).fill({ color: 0x1a1208, alpha: 0.95 });

  // Two condenser mics on boom arms, one each side of the table
  for (let i = 0; i < 2; i++) {
    const mxBase = i === 0 ? tabX + 0.9 : tabX + tabW - 0.9;
    // Boom (vertical + diagonal)
    g.rect(mxBase - 0.05, tabY - 0.4, 0.1, 0.5).fill({ color: 0x2a2a30, alpha: 0.97 });
    g.rect(mxBase - 0.05, tabY - 1.6, 0.1, 1.4).fill({ color: 0x2a2a30, alpha: 0.97 });
    // Mic head — shock-mount circle + capsule
    g.circle(mxBase, tabY - 1.9, 0.5).fill({ color: 0x6a6a78, alpha: 0.97 });
    g.circle(mxBase, tabY - 1.9, 0.32).fill({ color: 0x1a1a20, alpha: 0.97 });
    // Pop filter (small rectangle in front)
    g.rect(mxBase - 0.55, tabY - 2.1, 0.12, 0.6).fill({ color: 0x1a1a20, alpha: 0.85 });

    // Host silhouette behind mic
    const sx = mxBase + (i === 0 ? -1.3 : 1.3);
    const sy = tabY - 2.6;
    // Body (shoulders)
    g.rect(sx - 0.95, sy + 0.6, 1.9, 1.2).fill({ color: i === 0 ? 0x4a3a8a : 0x8a4a3a, alpha: 0.97 });
    g.rect(sx - 1.2, sy + 1.4, 2.4, 0.3).fill({ color: i === 0 ? 0x4a3a8a : 0x8a4a3a, alpha: 0.95 });
    // Head
    g.circle(sx, sy, 0.62).fill({ color: 0xd6b48c, alpha: 0.97 });
    // Headphones — band + cups
    g.rect(sx - 0.7, sy - 0.55, 1.4, 0.18).fill({ color: 0x1a1a20, alpha: 0.97 });
    g.rect(sx - 0.78, sy - 0.4, 0.2, 0.55).fill({ color: 0x1a1a20, alpha: 0.97 });
    g.rect(sx + 0.58, sy - 0.4, 0.2, 0.55).fill({ color: 0x1a1a20, alpha: 0.97 });
  }

  // Monitor screen on the table (small) — waveform glow
  const monX = tabX + tabW / 2 - 0.7;
  const monY = tabY + 0.1;
  g.rect(monX, monY, 1.4, 0.95).fill({ color: 0x0a0a14, alpha: 0.97 });
  if (lit > 0.3) {
    // Waveform pulse — small bars
    for (let bw = 0; bw < 6; bw++) {
      const wbx = monX + 0.15 + bw * 0.18;
      const wbh = 0.3 + ((seed >> bw) & 3) * 0.15;
      g.rect(wbx, monY + 0.5 - wbh / 2, 0.12, wbh).fill({
        color: 0x9de6a8, alpha: 0.95,
      });
    }
  }
  void winColor;
}

/**
 * Art-Gallery — pristine white-cube with three framed canvases on the back
 * wall, a pedestal sculpture in the middle, two visitor silhouettes, track
 * lighting overhead.
 */
function drawArtGalleryInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const lit = computeLitFraction(ctx, 0.5, 0.9);
  // Polished light-grey concrete floor
  g.rect(inner.x + 1, inner.y + inner.h - 1.6, inner.w - 2, 1.4).fill({
    color: 0xa0a0a8, alpha: 0.95,
  });
  // White-cube back wall
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, inner.h - 2.2).fill({
    color: 0xe8e6e0, alpha: 0.92,
  });

  // Track lighting bar across the top
  const trackY = inner.y + 0.7;
  g.rect(inner.x + 1.5, trackY, inner.w - 3, 0.18).fill({ color: 0x2a2a30, alpha: 0.97 });
  // Three spotlight cans
  const spots = 3;
  for (let s = 0; s < spots; s++) {
    const sx = inner.x + 2.5 + s * (inner.w - 5) / Math.max(1, spots - 1);
    g.rect(sx - 0.25, trackY + 0.18, 0.5, 0.55).fill({ color: 0x1a1a20, alpha: 0.97 });
    g.circle(sx, trackY + 0.85, 0.32).fill({ color: 0x4a4a55, alpha: 0.97 });
    if (lit > 0.4) {
      // Light cone
      g.rect(sx - 1.4, trackY + 0.85, 2.8, inner.h - 4.5).fill({
        color: 0xfff5e0, alpha: 0.18,
      });
    }
  }

  // Three framed canvases hung on the back wall
  const artworkCount = Math.min(3, Math.floor(inner.w / 5));
  const artPalette = [
    [0xff5a8a, 0x4a78c8, 0xffd07a],   // pop / abstract
    [0x2a3a4a, 0xc8a878, 0xff8a4a],   // earthy
    [0x9de6a8, 0xc4a8e8, 0x4a8a6a],   // botanical
    [0x1a1a24, 0xc89a4a, 0xffb0a8],   // chiaroscuro
  ];
  for (let a = 0; a < artworkCount; a++) {
    const ax = inner.x + 2 + a * (inner.w - 4) / Math.max(1, artworkCount);
    const aw = (inner.w - 4) / Math.max(1, artworkCount) - 0.8;
    const ah = Math.min(inner.h - 5, 4.5);
    const ay = inner.y + 1.6;
    // Frame
    g.rect(ax - 0.18, ay - 0.18, aw + 0.36, ah + 0.36).fill({ color: 0x1a1208, alpha: 0.97 });
    g.rect(ax - 0.08, ay - 0.08, aw + 0.16, ah + 0.16).fill({ color: 0x6a4a30, alpha: 0.97 });
    // Canvas — abstract composition
    const palette = artPalette[((a + seed) >>> 0) % artPalette.length]!;
    g.rect(ax, ay, aw, ah).fill({ color: palette[0]!, alpha: 0.95 });
    // Two abstract bands
    g.rect(ax, ay + ah * 0.2, aw, ah * 0.18).fill({ color: palette[1]!, alpha: 0.95 });
    g.rect(ax + aw * 0.3, ay + ah * 0.55, aw * 0.5, ah * 0.18).fill({
      color: palette[2]!, alpha: 0.92,
    });
    // Splash dot
    g.circle(ax + aw * 0.7, ay + ah * 0.35, ah * 0.12).fill({
      color: palette[2]!, alpha: 0.97,
    });
    // Wall placard underneath
    g.rect(ax + 0.2, ay + ah + 0.4, aw - 0.4, 0.5).fill({ color: 0xc8c4bc, alpha: 0.95 });
    g.rect(ax + 0.4, ay + ah + 0.55, aw * 0.4, 0.18).fill({ color: 0x4a4a4a, alpha: 0.85 });
  }

  // Central pedestal with sculpture
  const pedX = inner.x + inner.w / 2 - 0.7;
  const pedY = inner.y + inner.h - 4;
  g.rect(pedX, pedY, 1.4, 2.4).fill({ color: 0xfff8f0, alpha: 0.97 });
  g.rect(pedX, pedY, 1.4, 0.2).fill({ color: 0xc8c4bc, alpha: 0.97 });
  // Abstract bronze sculpture (twisted-form impression: stacked offset rects)
  g.rect(pedX + 0.3, pedY - 0.4, 0.8, 0.45).fill({ color: 0x8a5a30, alpha: 0.97 });
  g.rect(pedX + 0.45, pedY - 0.85, 0.5, 0.5).fill({ color: 0xc89a4a, alpha: 0.97 });
  g.rect(pedX + 0.55, pedY - 1.4, 0.3, 0.6).fill({ color: 0xa87a4a, alpha: 0.97 });
  g.circle(pedX + 0.7, pedY - 1.55, 0.25).fill({ color: 0xc89a4a, alpha: 0.97 });

  // Two visitor silhouettes — one contemplating an artwork, one walking
  const visY = inner.y + inner.h - 2.3;
  // Visitor 1 — turned toward a painting
  const v1x = inner.x + 2.6;
  g.rect(v1x - 0.55, visY + 0.4, 1.1, 1.6).fill({ color: 0x2a3040, alpha: 0.95 });
  g.circle(v1x, visY, 0.5).fill({ color: 0xd6b48c, alpha: 0.97 });
  // Visitor 2 — taking a photo
  if (inner.w > 12) {
    const v2x = inner.x + inner.w - 2.6;
    g.rect(v2x - 0.55, visY + 0.4, 1.1, 1.6).fill({ color: 0x4a2a30, alpha: 0.95 });
    g.circle(v2x, visY, 0.5).fill({ color: 0xd6b48c, alpha: 0.97 });
    // Phone in hand
    g.rect(v2x - 0.18, visY + 0.4, 0.35, 0.55).fill({ color: 0x1a1a20, alpha: 0.97 });
  }
  void winColor;
}

// ═══════════════════════════════════════════════════════════════════════════
// UNTERGRUND — bespoke Innen-Motive für die 7 Untergrund-Räume.
// Style-Anker: warmes Innenlicht, sichtbare Decken-/Rohrleitungs-Details,
// kein Tageslicht-Bezug. Jeder Raum hat einen klaren Hero-Anker, damit man
// ihn in 1-2 Sekunden erkennt.
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Tiefgarage — gelbe Stellplatz-Linien, Auto-Silhouetten, Sodium-Lampe an
 * der Decke. Per-instance Variation in der Anzahl/Farbe der Autos.
 */
function drawParkingInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const lit = computeLitFraction(ctx, 0.6, 0.95);

  // Beton-Wand + Bodenebene — wärmer als pures Grau, damit die Garage
  // dank der Sodium-Lampe sichtbar gelb-getönt wirkt.
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, inner.h - 2.5).fill({
    color: 0x3a3024, alpha: 0.95,
  });
  // Decken-Wash (heller oben durch Lampenlicht)
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, 1).fill({
    color: 0x6a4a30, alpha: 0.5,
  });
  // Bodenfläche
  g.rect(inner.x + 1, inner.y + inner.h - 2.4, inner.w - 2, 2).fill({
    color: 0x281e18, alpha: 0.97,
  });
  g.rect(inner.x + 1, inner.y + inner.h - 2.4, inner.w - 2, 0.18).fill({
    color: 0x6a564a, alpha: 0.85,
  });

  // Tragende Pillar (im 1/3-Abstand) — strukturiert die Garage
  const pillarPositions = [0.3, 0.7];
  for (const p of pillarPositions) {
    const px = inner.x + 1 + (inner.w - 2) * p - 0.45;
    g.rect(px, inner.y + 0.7, 0.9, inner.h - 3).fill({
      color: 0x4a4640, alpha: 0.92,
    });
    g.rect(px, inner.y + 0.7, 0.9, 0.3).fill({ color: 0x6a6660, alpha: 0.85 });
    // Gelbe Sicherheitsmarkierung
    g.rect(px, inner.y + inner.h - 3.5, 0.9, 0.2).fill({
      color: 0xf5c451, alpha: 0.95,
    });
  }

  // Gelbe Stellplatz-Linien auf dem Boden
  const lineY = inner.y + inner.h - 2.4;
  const slotsPerHalf = 2;
  const segCount = slotsPerHalf * 2 + 1; // dividers
  for (let i = 0; i <= segCount; i++) {
    const lx = inner.x + 1.5 + ((inner.w - 3) / segCount) * i;
    g.rect(lx, lineY + 0.3, 0.18, 1.4).fill({
      color: 0xf5c451, alpha: 0.85,
    });
  }
  // P-Markierungen an einigen Stellplätzen (gelb)
  const pSlots = [0, 2, 3];
  for (const s of pSlots) {
    const slotX = inner.x + 1.5 + ((inner.w - 3) / segCount) * (s + 0.5) - 0.3;
    g.rect(slotX, lineY + 0.7, 0.6, 0.6).fill({
      color: 0xf5c451, alpha: 0.45,
    });
    g.rect(slotX + 0.2, lineY + 0.85, 0.2, 0.3).fill({
      color: 0x1a1614, alpha: 0.85,
    });
  }

  // Auto-Silhouetten in 2-3 Stellplätzen
  const carColors = [0x6a8acc, 0xc85a5a, 0x4a4a4a, 0xc8a070, 0x7aa878];
  const carCount = 2 + (seed & 1);
  for (let c = 0; c < carCount; c++) {
    const slotIdx = ((seed >> (c * 3)) >>> 0) % segCount;
    const cx = inner.x + 1.5 + ((inner.w - 3) / segCount) * (slotIdx + 0.5);
    const carColor = carColors[((seed >> (c * 5)) >>> 0) % carColors.length]!;
    const cw = Math.min(2.6, (inner.w - 3) / segCount * 0.85);
    const ch = 1.3;
    const cy = lineY - ch + 0.4;
    // Schatten unter Auto
    g.rect(cx - cw / 2 - 0.1, cy + ch - 0.1, cw + 0.2, 0.25).fill({
      color: 0x000000, alpha: 0.45,
    });
    // Body
    g.rect(cx - cw / 2, cy + 0.3, cw, ch - 0.3).fill({
      color: carColor, alpha: 0.95,
    });
    // Roof (smaller, centered)
    g.rect(cx - cw * 0.35, cy, cw * 0.7, 0.55).fill({
      color: lighten(carColor, 0.15), alpha: 0.95,
    });
    // Window strip (dark)
    g.rect(cx - cw * 0.32, cy + 0.05, cw * 0.64, 0.4).fill({
      color: 0x1a1c24, alpha: 0.9,
    });
    // Wheels
    g.circle(cx - cw * 0.32, cy + ch + 0.05, 0.28).fill({
      color: 0x0a0a0a, alpha: 0.95,
    });
    g.circle(cx + cw * 0.32, cy + ch + 0.05, 0.28).fill({
      color: 0x0a0a0a, alpha: 0.95,
    });
    // Headlight glow (vorne, falls Auto nach links zeigt)
    if (lit > 0.3 && (seed & (1 << c))) {
      const hx = cx + cw / 2 - 0.05;
      g.circle(hx, cy + ch * 0.55, 0.18).fill({ color: 0xfff3d0, alpha: 0.92 });
      g.circle(hx, cy + ch * 0.55, 0.6).fill({ color: 0xfff3d0, alpha: 0.18 });
    }
  }

  // Sodium-Lampe an der Decke (warm orange-gelb)
  if (lit > 0.2) {
    const lampX = inner.x + inner.w / 2;
    g.rect(lampX - 1.4, inner.y + 0.7, 2.8, 0.32).fill({
      color: 0x4a4640, alpha: 0.95,
    });
    g.rect(lampX - 1.2, inner.y + 0.85, 2.4, 0.18).fill({
      color: winColor, alpha: 0.95 * lit,
    });
    g.rect(lampX - 2.4, inner.y + 1, 4.8, 1.4).fill({
      color: winColor, alpha: 0.14 * lit,
    });
  }

  // P-Schild an der Wand
  if (inner.w > 10) {
    const signX = inner.x + 1.6;
    const signY = inner.y + 1.2;
    g.rect(signX, signY, 1.4, 1.4).fill({ color: 0x1a4ba0, alpha: 0.97 });
    g.rect(signX, signY, 1.4, 0.18).fill({ color: 0x4a7ad0, alpha: 0.85 });
    // Stylisiertes "P"
    g.rect(signX + 0.4, signY + 0.3, 0.3, 0.85).fill({
      color: 0xfff8f0, alpha: 0.97,
    });
    g.rect(signX + 0.4, signY + 0.3, 0.55, 0.25).fill({
      color: 0xfff8f0, alpha: 0.97,
    });
    g.rect(signX + 0.7, signY + 0.5, 0.25, 0.25).fill({
      color: 0xfff8f0, alpha: 0.97,
    });
  }
}

/**
 * Lager-Untergrund — Regalreihen mit beschrifteten Kartons, Hubwagen-Andeutung,
 * Förderband-Hinweis. Vereint Aufbau eines Lagers mit Untergrund-Wärme.
 */
function drawStorageInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const lit = computeLitFraction(ctx, 0.55, 0.92);

  // Wand
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, inner.h - 2.5).fill({
    color: 0x251f18, alpha: 0.92,
  });
  // Boden
  g.rect(inner.x + 1, inner.y + inner.h - 2, inner.w - 2, 1.6).fill({
    color: 0x1a1410, alpha: 0.95,
  });

  // Deckenleuchte
  if (lit > 0.2) {
    const lampW = inner.w * 0.45;
    const lampX = inner.x + (inner.w - lampW) / 2;
    g.rect(lampX, inner.y + 0.7, lampW, 0.28).fill({
      color: 0x3a3630, alpha: 0.95,
    });
    g.rect(lampX + 0.2, inner.y + 0.82, lampW - 0.4, 0.16).fill({
      color: winColor, alpha: 0.95 * lit,
    });
    g.rect(lampX - 0.5, inner.y + 0.95, lampW + 1, 1.2).fill({
      color: winColor, alpha: 0.13 * lit,
    });
  }

  // Zwei kompakte Regaleinheiten — gefüllt mit Kartons
  const rackY = inner.y + 1.6;
  const rackH = inner.h - 4.2;
  const rackCount = 2;
  const rackArea = inner.w - 4;
  const rackW = rackArea / rackCount - 0.4;
  for (let r = 0; r < rackCount; r++) {
    const rx = inner.x + 2 + r * (rackW + 0.4);
    // Vertikale
    g.rect(rx, rackY, 0.32, rackH).fill({ color: 0x4a3e30, alpha: 0.95 });
    g.rect(rx + rackW - 0.32, rackY, 0.32, rackH).fill({
      color: 0x4a3e30, alpha: 0.95,
    });
    // 3 Tiers
    const tiers = 3;
    const tierH = rackH / tiers;
    for (let t = 0; t < tiers; t++) {
      const ty = rackY + t * tierH;
      g.rect(rx, ty, rackW, 0.22).fill({ color: 0x3a3024, alpha: 0.95 });
      // Kartons pro Tier
      const boxes = 2;
      for (let b = 0; b < boxes; b++) {
        const bx = rx + 0.4 + b * ((rackW - 0.8) / boxes);
        const bw = (rackW - 0.8) / boxes - 0.15;
        const bh = tierH - 0.55;
        const stagger = ((seed >> (r * 4 + t * 2 + b)) & 3) * 0.05;
        const tone = ((seed >> (b + t)) & 1) ? 0xa8825a : 0xc89a6a;
        g.rect(bx, ty + tierH - bh - stagger, bw, bh).fill({
          color: tone, alpha: 0.95,
        });
        g.rect(bx, ty + tierH - bh - stagger, bw, 0.2).fill({
          color: lighten(tone, 0.2), alpha: 0.85,
        });
        // Etikett
        g.rect(bx + bw * 0.5 - bw * 0.15, ty + tierH - bh / 2 - stagger, bw * 0.3, 0.3).fill({
          color: 0xfff5e0, alpha: 0.85,
        });
      }
    }
  }

  // Hubwagen vorne rechts (kleine Andeutung)
  if (inner.w > 8) {
    const hxBase = inner.x + inner.w - 3.4;
    const hyBase = inner.y + inner.h - 3.2;
    g.rect(hxBase, hyBase + 1.3, 2, 0.5).fill({ color: 0xb88030, alpha: 0.95 });
    g.rect(hxBase, hyBase + 1.0, 0.4, 1.6).fill({ color: 0x6a4a30, alpha: 0.95 });
    // Räder
    g.circle(hxBase + 1.5, hyBase + 1.85, 0.22).fill({ color: 0x1a1a1a, alpha: 0.97 });
    g.circle(hxBase + 0.3, hyBase + 1.85, 0.22).fill({ color: 0x1a1a1a, alpha: 0.97 });
    // Palette davor
    g.rect(hxBase - 1.8, hyBase + 1.1, 1.6, 0.65).fill({
      color: 0x8a6a4a, alpha: 0.95,
    });
  }
}

/**
 * Heizungsraum — großer Boiler + Rohrleitungen + Manometer + warmer
 * Glow rund ums Ofentor. Hero ist der zentrale Boiler-Tank.
 */
function drawBoilerRoomInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const lit = computeLitFraction(ctx, 0.65, 0.95);

  // Industriewand mit Backstein-Hint
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, inner.h - 2.5).fill({
    color: 0x261c14, alpha: 0.95,
  });
  for (let r = 0; r < 5; r++) {
    g.rect(inner.x + 1, inner.y + 1.3 + r * 1.7, inner.w - 2, 0.1).fill({
      color: 0x140d08, alpha: 0.7,
    });
  }
  // Boden mit Gully
  g.rect(inner.x + 1, inner.y + inner.h - 2, inner.w - 2, 1.6).fill({
    color: 0x1a1410, alpha: 0.95,
  });
  g.circle(inner.x + inner.w * 0.35, inner.y + inner.h - 0.8, 0.45).fill({
    color: 0x080604, alpha: 0.97,
  });

  // Hauptboiler (zylindrisch, mittig)
  const bX = inner.x + inner.w / 2 - 1.6;
  const bY = inner.y + 1.4;
  const bW = 3.2;
  const bH = inner.h - 4;
  // Tank mit vertikalem Verlauf (Metall + Schatten)
  g.rect(bX, bY, bW, bH).fill({ color: 0x4a4036, alpha: 0.97 });
  g.rect(bX, bY, 0.4, bH).fill({ color: 0x6a5e50, alpha: 0.95 });
  g.rect(bX + bW - 0.4, bY, 0.4, bH).fill({ color: 0x2a2218, alpha: 0.95 });
  // Top + Bottom band (Niet-Reihen)
  g.rect(bX, bY, bW, 0.5).fill({ color: 0x6a5a48, alpha: 0.95 });
  g.rect(bX, bY + bH - 0.5, bW, 0.5).fill({ color: 0x6a5a48, alpha: 0.95 });
  for (let i = 0; i < 6; i++) {
    g.circle(bX + 0.4 + i * (bW - 0.8) / 5, bY + 0.25, 0.12).fill({
      color: 0x1a1410, alpha: 0.97,
    });
    g.circle(bX + 0.4 + i * (bW - 0.8) / 5, bY + bH - 0.25, 0.12).fill({
      color: 0x1a1410, alpha: 0.97,
    });
  }

  // Ofentür mit Glut (großes Highlight)
  const dW = 1.4;
  const dH = 1.2;
  const dX = bX + bW / 2 - dW / 2;
  const dY = bY + bH * 0.55;
  g.rect(dX, dY, dW, dH).fill({ color: 0x1a1208, alpha: 0.97 });
  g.rect(dX, dY, dW, 0.2).fill({ color: 0x0a0804, alpha: 0.95 });
  // Glut-Inneres (sehr warm, additive-feel via mehrere Layer)
  if (lit > 0.3) {
    g.rect(dX + 0.18, dY + 0.18, dW - 0.36, dH - 0.36).fill({
      color: 0xff6020, alpha: 0.92 * lit,
    });
    g.rect(dX + 0.3, dY + 0.3, dW - 0.6, dH - 0.6).fill({
      color: 0xffc060, alpha: 0.92 * lit,
    });
    g.rect(dX + 0.45, dY + 0.45, dW - 0.9, dH - 0.9).fill({
      color: 0xfff5c0, alpha: 0.95 * lit,
    });
    // Heisses Glow um die Tür herum
    g.rect(dX - 0.6, dY - 0.4, dW + 1.2, dH + 0.8).fill({
      color: 0xff8030, alpha: 0.18 * lit,
    });
  }

  // Manometer auf dem Tank (drei runde Skalen)
  const gaugeY = bY + bH * 0.18;
  const gaugePositions = [0.25, 0.5, 0.75];
  for (const gp of gaugePositions) {
    const gx = bX + bW * gp;
    g.circle(gx, gaugeY, 0.5).fill({ color: 0xfff5e0, alpha: 0.97 });
    g.circle(gx, gaugeY, 0.5).stroke({ color: 0x1a1410, width: 0.12, alpha: 0.97 });
    // Nadel
    const angle = ((seed >> (Math.floor(gp * 8))) & 7) / 8 * Math.PI - Math.PI / 4;
    g.rect(gx, gaugeY, 0.4, 0.05).fill({ color: 0xc83030, alpha: 0.97 });
    void angle;
  }

  // Rohrleitungen — eine horizontale aus dem Boiler nach links, eine nach rechts
  g.rect(inner.x + 1.2, bY + bH * 0.3, bX - inner.x - 1.2, 0.4).fill({
    color: 0x6a5040, alpha: 0.95,
  });
  g.rect(bX + bW, bY + bH * 0.3, inner.x + inner.w - 1.2 - bX - bW, 0.4).fill({
    color: 0x6a5040, alpha: 0.95,
  });
  // Vertikale Rohre an den Seiten (oben in die Decke)
  g.rect(inner.x + 1.4, inner.y + 0.5, 0.4, bY - inner.y).fill({
    color: 0x6a5040, alpha: 0.95,
  });
  g.rect(inner.x + inner.w - 1.8, inner.y + 0.5, 0.4, bY - inner.y).fill({
    color: 0x6a5040, alpha: 0.95,
  });
  // Ventil-Rad an einer Seite
  g.circle(inner.x + 1.6, bY + bH * 0.3 + 0.2, 0.45).fill({
    color: 0xa8302a, alpha: 0.97,
  });
  for (let s = 0; s < 6; s++) {
    const a = (s / 6) * Math.PI * 2;
    g.rect(inner.x + 1.6 - 0.05, bY + bH * 0.3 + 0.2 - 0.05, 0.1, 0.55).fill({
      color: 0xa8302a, alpha: 0.97,
    });
    void a;
  }
  g.circle(inner.x + 1.6, bY + bH * 0.3 + 0.2, 0.18).fill({
    color: 0x1a1410, alpha: 0.97,
  });
}

/**
 * Werkstatt — Werkbank vorne, Werkzeug-Wand hinten, Schraubstock,
 * gelegentlicher Funkenflug. Hero ist die Werkbank + Wand.
 */
function drawWorkshopInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const lit = computeLitFraction(ctx, 0.6, 0.93);

  // Wand
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, inner.h - 2.5).fill({
    color: 0x2a241c, alpha: 0.92,
  });
  // Boden
  g.rect(inner.x + 1, inner.y + inner.h - 2, inner.w - 2, 1.6).fill({
    color: 0x1c1810, alpha: 0.95,
  });

  // Werkzeug-Pegboard an der Wand (heller heller Hintergrund)
  const pbX = inner.x + 1.8;
  const pbY = inner.y + 1.2;
  const pbW = (inner.w - 4) * 0.55;
  const pbH = inner.h - 5;
  g.rect(pbX, pbY, pbW, pbH).fill({ color: 0x6a4e30, alpha: 0.97 });
  g.rect(pbX, pbY, pbW, 0.2).fill({ color: 0x8a6a48, alpha: 0.85 });
  // Lochraster
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 8; c++) {
      g.circle(pbX + 0.5 + c * (pbW - 1) / 8, pbY + 0.5 + r * (pbH - 1) / 5, 0.07).fill({
        color: 0x2a1c10, alpha: 0.85,
      });
    }
  }
  // Werkzeuge: Hammer (großer dunkler Kopf + heller Stiel)
  const hX = pbX + pbW * 0.15;
  g.rect(hX, pbY + 1, 0.45, 0.85).fill({ color: 0x4a4a4a, alpha: 0.97 });
  g.rect(hX + 0.05, pbY + 1.85, 0.35, 1.1).fill({ color: 0xc89a6a, alpha: 0.97 });
  // Schraubenschlüssel
  const wX = pbX + pbW * 0.35;
  g.rect(wX, pbY + 0.8, 0.18, 1.8).fill({ color: 0x7a7a80, alpha: 0.97 });
  g.rect(wX - 0.1, pbY + 0.8, 0.4, 0.32).fill({ color: 0x7a7a80, alpha: 0.97 });
  g.rect(wX - 0.1, pbY + 2.5, 0.4, 0.32).fill({ color: 0x7a7a80, alpha: 0.97 });
  // Säge (vereinfacht)
  const sX = pbX + pbW * 0.6;
  g.rect(sX, pbY + 1.3, 1.2, 0.18).fill({ color: 0x9a9aa0, alpha: 0.97 });
  for (let i = 0; i < 6; i++) {
    g.rect(sX + 0.1 + i * 0.18, pbY + 1.48, 0.07, 0.18).fill({
      color: 0x9a9aa0, alpha: 0.97,
    });
  }
  g.rect(sX, pbY + 1.05, 0.32, 0.55).fill({ color: 0x6a4030, alpha: 0.97 });
  // Bohrmaschine
  const dX = pbX + pbW * 0.85;
  g.rect(dX - 0.45, pbY + 0.9, 0.9, 0.65).fill({ color: 0x3a8a4a, alpha: 0.97 });
  g.rect(dX - 0.2, pbY + 1.55, 0.35, 0.55).fill({ color: 0x2a2a30, alpha: 0.97 });
  g.rect(dX - 0.05, pbY + 2.1, 0.1, 0.7).fill({ color: 0x6a6a70, alpha: 0.97 });

  // Werkbank vorne — rechte Seite + Schraubstock
  const benchY = inner.y + inner.h - 3;
  const benchW = inner.w - pbW - 4;
  const benchX = inner.x + inner.w - 1.5 - benchW;
  g.rect(benchX, benchY, benchW, 1.1).fill({ color: 0x6a4830, alpha: 0.97 });
  g.rect(benchX, benchY, benchW, 0.2).fill({ color: 0x8a6848, alpha: 0.95 });
  g.rect(benchX, benchY + 1.1, benchW, 0.18).fill({ color: 0x2a1c10, alpha: 0.95 });
  // Beine
  g.rect(benchX + 0.2, benchY + 1.28, 0.35, 0.85).fill({ color: 0x3a2818, alpha: 0.95 });
  g.rect(benchX + benchW - 0.55, benchY + 1.28, 0.35, 0.85).fill({
    color: 0x3a2818, alpha: 0.95,
  });
  // Schraubstock auf der Bank
  const vX = benchX + benchW * 0.7;
  const vY = benchY - 0.4;
  g.rect(vX, vY, 0.5, 0.45).fill({ color: 0x4a4a50, alpha: 0.97 });
  g.rect(vX + 0.5, vY + 0.1, 0.18, 0.3).fill({ color: 0x6a6a70, alpha: 0.97 });
  g.rect(vX - 0.2, vY + 0.1, 0.18, 0.3).fill({ color: 0x6a6a70, alpha: 0.97 });
  // Werkzeug auf der Bank (Schraubenzieher liegend)
  g.rect(benchX + 0.5, benchY - 0.18, 1.4, 0.18).fill({
    color: 0xc8302a, alpha: 0.97,
  });
  g.rect(benchX + 0.5, benchY - 0.18, 0.5, 0.18).fill({
    color: 0xfff5e0, alpha: 0.97,
  });

  // Hängelampe über der Werkbank — gelb, fokussiert
  if (lit > 0.3) {
    const lpX = benchX + benchW / 2;
    const lpY = inner.y + 1.2;
    g.rect(lpX - 0.05, lpY, 0.1, 1.5).fill({ color: 0x1a1410, alpha: 0.95 });
    g.circle(lpX, lpY + 1.6, 0.55).fill({ color: 0x4a4036, alpha: 0.97 });
    g.circle(lpX, lpY + 1.7, 0.4).fill({ color: winColor, alpha: 0.95 * lit });
    g.circle(lpX, lpY + 1.7, 1.6).fill({ color: winColor, alpha: 0.18 * lit });
  }

  // Funke — selten, nur bei hoher Lit-Fraktion (impliziert Aktivität)
  if (lit > 0.7 && (seed & 1)) {
    const fX = vX + 0.25;
    const fY = vY + 0.05;
    g.circle(fX, fY, 0.18).fill({ color: 0xfff5c0, alpha: 0.95 });
    g.circle(fX, fY, 0.55).fill({ color: 0xff9040, alpha: 0.32 });
  }
}

/**
 * Wäscherei — Reihe Frontlader-Waschmaschinen, hängende Wäsche, Dampfschwaden.
 * Hero: die Maschinenfront mit drei runden Bullaugen.
 */
function drawLaundryInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const lit = computeLitFraction(ctx, 0.7, 0.95);

  // Wand (Fliesen-Look)
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, inner.h - 2.5).fill({
    color: 0x202830, alpha: 0.92,
  });
  // Fliesen-Raster
  for (let r = 0; r < 4; r++) {
    g.rect(inner.x + 1, inner.y + 1.5 + r * 1.6, inner.w - 2, 0.08).fill({
      color: 0x101820, alpha: 0.7,
    });
  }
  for (let c = 0; c < 7; c++) {
    g.rect(inner.x + 1.3 + c * (inner.w - 2.6) / 7, inner.y + 0.5, 0.08, inner.h - 2.5).fill({
      color: 0x101820, alpha: 0.7,
    });
  }
  // Boden (kachelig)
  g.rect(inner.x + 1, inner.y + inner.h - 2, inner.w - 2, 1.6).fill({
    color: 0x101820, alpha: 0.95,
  });

  // Reihe Frontlader-Waschmaschinen
  const machineCount = Math.max(2, Math.floor((inner.w - 3) / 3));
  const machineW = (inner.w - 3) / machineCount - 0.3;
  const machineH = inner.h - 4.5;
  const machineY = inner.y + inner.h - 2.4 - machineH;
  for (let m = 0; m < machineCount; m++) {
    const mx = inner.x + 1.5 + m * (machineW + 0.3);
    g.rect(mx, machineY, machineW, machineH).fill({
      color: 0xfff8f0, alpha: 0.97,
    });
    g.rect(mx, machineY, machineW, 0.25).fill({
      color: 0xc8c4bc, alpha: 0.97,
    });
    g.rect(mx, machineY + machineH - 0.18, machineW, 0.18).fill({
      color: 0x9a9690, alpha: 0.97,
    });
    // Bedienpanel oben
    g.rect(mx + 0.2, machineY + 0.45, machineW - 0.4, 0.55).fill({
      color: 0x2a2e36, alpha: 0.95,
    });
    // Indikator-LEDs (deterministisch je Maschine)
    const litMachine = ((seed >> (m * 2)) & 1) && lit > 0.4;
    g.circle(mx + machineW * 0.3, machineY + 0.72, 0.1).fill({
      color: litMachine ? 0x6af09a : 0x2a3024, alpha: 0.95,
    });
    g.circle(mx + machineW * 0.7, machineY + 0.72, 0.1).fill({
      color: 0xc8302a, alpha: 0.95,
    });
    // Großes rundes Bullauge (Hero-Detail)
    const portCX = mx + machineW / 2;
    const portCY = machineY + machineH * 0.62;
    const portR = Math.min(machineW * 0.32, machineH * 0.32);
    g.circle(portCX, portCY, portR).fill({ color: 0x5a5e66, alpha: 0.95 });
    g.circle(portCX, portCY, portR - 0.18).fill({
      color: litMachine ? 0xc8e8ff : 0x1a2028, alpha: 0.95,
    });
    // Wirbel-Andeutung (Wäsche im Bullauge)
    if (litMachine) {
      g.rect(portCX - portR * 0.5, portCY - portR * 0.2, portR, 0.2).fill({
        color: 0xffd6a0, alpha: 0.85,
      });
      g.rect(portCX - portR * 0.3, portCY + portR * 0.1, portR * 0.6, 0.2).fill({
        color: 0xffaca0, alpha: 0.7,
      });
    }
    // Reflexion
    g.circle(portCX - portR * 0.4, portCY - portR * 0.4, portR * 0.18).fill({
      color: 0xfff8f0, alpha: 0.55,
    });
  }

  // Hängende Wäscheleine über den Maschinen
  if (inner.w > 8) {
    const lineY = inner.y + 1.5;
    g.rect(inner.x + 2, lineY, inner.w - 4, 0.05).fill({
      color: 0x9a9690, alpha: 0.85,
    });
    const items = ["#ffd6a0", "#a8c8e0", "#f5c451", "#c4e0a8"];
    for (let i = 0; i < 4; i++) {
      const ix = inner.x + 2.5 + i * ((inner.w - 5) / 3);
      const itemColor = parseInt(items[i]!.slice(1), 16);
      g.rect(ix - 0.4, lineY + 0.05, 0.8, 1.1).fill({
        color: itemColor, alpha: 0.95,
      });
      g.rect(ix - 0.2, lineY, 0.4, 0.15).fill({
        color: 0x4a4640, alpha: 0.95,
      });
    }
  }

  // Deckenleuchte (kühles Leuchtstoffröhren-Licht — anders als die meisten
  // Untergrund-Räume, weil Wäschereien klassisch fluoreszent beleuchtet sind)
  if (lit > 0.2) {
    const tubeW = inner.w * 0.55;
    const tubeX = inner.x + (inner.w - tubeW) / 2;
    g.rect(tubeX, inner.y + 0.7, tubeW, 0.22).fill({
      color: 0x6a7a8a, alpha: 0.95,
    });
    g.rect(tubeX + 0.2, inner.y + 0.78, tubeW - 0.4, 0.12).fill({
      color: winColor, alpha: 0.95 * lit,
    });
    g.rect(tubeX - 0.4, inner.y + 0.85, tubeW + 0.8, 1).fill({
      color: winColor, alpha: 0.13 * lit,
    });
  }
}

/**
 * Speakeasy — backbar mit Flaschenwand, Kupfertheke, samtene Sessel,
 * goldene Schrift "OPEN" leuchtet. Hero: bottle wall + bar.
 */
function drawSpeakeasyInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const lit = computeLitFraction(ctx, 0.7, 1.0);

  // Tiefes weinrotes Backwand-Material
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, inner.h - 2.5).fill({
    color: 0x2a0e14, alpha: 0.97,
  });
  // Vertikale Wand-Paneele (Tudor/Art-Deco-Andeutung)
  for (let i = 1; i < 5; i++) {
    g.rect(inner.x + 1 + i * (inner.w - 2) / 5, inner.y + 0.6, 0.08, inner.h - 2.7).fill({
      color: 0x140608, alpha: 0.85,
    });
  }
  // Boden — dunkler Holzparkett
  g.rect(inner.x + 1, inner.y + inner.h - 2, inner.w - 2, 1.6).fill({
    color: 0x1c0e08, alpha: 0.97,
  });

  // Backbar — die Hero-Flaschenwand. Drei Regalebenen mit Flaschen.
  const bbX = inner.x + 1.5;
  const bbY = inner.y + 1.2;
  const bbW = inner.w - 3;
  const bbH = inner.h - 5;
  // Hintergrund (gespiegeltes dunkles Glas)
  g.rect(bbX, bbY, bbW, bbH).fill({ color: 0x080004, alpha: 0.97 });
  g.rect(bbX, bbY, bbW, 0.2).fill({ color: 0x4a2018, alpha: 0.85 });
  g.rect(bbX, bbY + bbH - 0.18, bbW, 0.18).fill({ color: 0x4a2018, alpha: 0.85 });

  // 3 Regalleisten mit Flaschen
  const shelves = 3;
  const bottleColors = [0x6a4030, 0x8a5a30, 0x4a3018, 0xc88040, 0xa05828, 0x3a2010];
  for (let s = 0; s < shelves; s++) {
    const shelfY = bbY + 0.4 + s * (bbH - 0.8) / shelves;
    g.rect(bbX + 0.2, shelfY + 1.1, bbW - 0.4, 0.14).fill({
      color: 0x4a3020, alpha: 0.97,
    });
    // Flaschen — viele kleine
    const bottlesPerShelf = Math.max(6, Math.floor(bbW * 1.2));
    for (let b = 0; b < bottlesPerShelf; b++) {
      const bx = bbX + 0.5 + b * (bbW - 1) / bottlesPerShelf;
      const bColor = bottleColors[((seed >> ((s * 4 + b * 2) % 28)) >>> 0) % bottleColors.length]!;
      const bH2 = 0.85 + (((seed >> b) & 3) * 0.05);
      g.rect(bx, shelfY + 1.1 - bH2, 0.28, bH2).fill({
        color: bColor, alpha: 0.97,
      });
      // Flaschen-Glanz
      g.rect(bx + 0.05, shelfY + 1.1 - bH2 + 0.2, 0.08, bH2 * 0.5).fill({
        color: lighten(bColor, 0.4), alpha: 0.6,
      });
      // Hals
      g.rect(bx + 0.08, shelfY + 1.1 - bH2 - 0.2, 0.12, 0.2).fill({
        color: bColor, alpha: 0.97,
      });
    }
    // Backlight hinter den Flaschen (warm gold) — der Magic-Touch
    if (lit > 0.4) {
      g.rect(bbX + 0.3, shelfY + 0.9, bbW - 0.6, 0.18).fill({
        color: winColor, alpha: 0.45 * lit,
      });
      g.rect(bbX, shelfY + 0.7, bbW, 0.6).fill({
        color: winColor, alpha: 0.12 * lit,
      });
    }
  }

  // Theke vor der Wand (Kupfer-Look)
  const barY = inner.y + inner.h - 3;
  const barW = inner.w - 2.5;
  const barX = inner.x + 1.25;
  g.rect(barX, barY, barW, 0.35).fill({ color: 0xc88a3a, alpha: 0.97 });
  g.rect(barX, barY, barW, 0.12).fill({ color: 0xffe098, alpha: 0.97 });
  g.rect(barX, barY + 0.35, barW, 0.6).fill({ color: 0x4a2810, alpha: 0.97 });
  // Stützen darunter
  g.rect(barX + 0.4, barY + 0.95, 0.25, 0.7).fill({ color: 0x2a1410, alpha: 0.95 });
  g.rect(barX + barW - 0.65, barY + 0.95, 0.25, 0.7).fill({
    color: 0x2a1410, alpha: 0.95,
  });

  // Drei Cocktailgläser auf der Theke (Glow!)
  const glassPositions = [0.2, 0.5, 0.8];
  for (let i = 0; i < glassPositions.length; i++) {
    const gx = barX + barW * glassPositions[i]!;
    // Stiel
    g.rect(gx - 0.04, barY - 0.6, 0.08, 0.7).fill({
      color: 0xfff5e0, alpha: 0.65,
    });
    // Schale (V-Form approximiert via zwei Trapeze)
    g.rect(gx - 0.32, barY - 0.95, 0.64, 0.18).fill({
      color: 0xfff5e0, alpha: 0.55,
    });
    g.rect(gx - 0.22, barY - 0.78, 0.44, 0.18).fill({
      color: 0xff9040, alpha: 0.85,
    });
    // Olive
    g.circle(gx + 0.1, barY - 0.78, 0.08).fill({
      color: 0x4a6020, alpha: 0.95,
    });
  }

  // OPEN-Schild — kleines Neon-Style oben rechts in Gold
  if (lit > 0.5) {
    const sX = inner.x + inner.w - 4;
    const sY = inner.y + 1.5;
    g.rect(sX - 1.6, sY, 1.4, 0.85).fill({
      color: 0x1a0408, alpha: 0.97,
    });
    g.rect(sX - 1.55, sY + 0.05, 1.3, 0.75).stroke({
      color: 0xf5c451, width: 0.12, alpha: 0.95,
    });
    // "OPEN" als 4 kleine Striche
    for (let i = 0; i < 4; i++) {
      g.rect(sX - 1.45 + i * 0.32, sY + 0.3, 0.18, 0.3).fill({
        color: 0xf5c451, alpha: 0.95 * lit,
      });
    }
    // Neonglow
    g.rect(sX - 2, sY - 0.2, 2.2, 1.3).fill({
      color: 0xf5c451, alpha: 0.18 * lit,
    });
  }

  // Pendelleuchte über der Theke (kupferfarbene Lampe)
  if (lit > 0.3) {
    const lpX = inner.x + inner.w * 0.35;
    g.rect(lpX - 0.05, inner.y + 0.6, 0.1, 1.5).fill({
      color: 0x1a0410, alpha: 0.95,
    });
    g.rect(lpX - 0.55, inner.y + 2.1, 1.1, 0.55).fill({
      color: 0xc88a3a, alpha: 0.97,
    });
    g.rect(lpX - 0.4, inner.y + 2.65, 0.8, 0.15).fill({
      color: winColor, alpha: 0.95 * lit,
    });
    g.rect(lpX - 1.4, inner.y + 2.6, 2.8, 1.5).fill({
      color: winColor, alpha: 0.20 * lit,
    });
  }
}

/**
 * Weinkeller — Wein-Regale mit Flaschen liegend (klassisch eingelegt),
 * Holzfass, Kerzenleuchter. Hero: das X-Pattern der gestapelten Flaschen.
 */
function drawWineCellarInterior(
  g: Graphics,
  inner: { x: number; y: number; w: number; h: number },
  winColor: number,
  seed: number,
  ctx?: RoomRenderContext,
) {
  const lit = computeLitFraction(ctx, 0.6, 0.92);

  // Bogengewölbe-Andeutung — dunkles warmes Rot mit Stein-Hint
  g.rect(inner.x + 1, inner.y + 0.5, inner.w - 2, inner.h - 2.5).fill({
    color: 0x261612, alpha: 0.95,
  });
  // Stein-Bögen oben (zwei kleine Halbbögen)
  for (let i = 0; i < 2; i++) {
    const arcX = inner.x + 2 + i * (inner.w - 4);
    g.rect(arcX - 1, inner.y + 0.55, 2, 0.5).fill({
      color: 0x140a08, alpha: 0.85,
    });
    g.rect(arcX - 1.6, inner.y + 1.05, 3.2, 0.18).fill({
      color: 0x3a201a, alpha: 0.85,
    });
  }
  // Boden — Steinplatten
  g.rect(inner.x + 1, inner.y + inner.h - 2, inner.w - 2, 1.6).fill({
    color: 0x1a0e08, alpha: 0.97,
  });
  for (let s = 0; s < 4; s++) {
    g.rect(inner.x + 1.5 + s * (inner.w - 3) / 4, inner.y + inner.h - 2, 0.08, 1.6).fill({
      color: 0x080404, alpha: 0.85,
    });
  }

  // Weinregal links — X-Pattern aus Holzfächern, jedes mit einer Flasche
  const rackY = inner.y + 1.4;
  const rackH = inner.h - 4.2;
  const rackW = inner.w * 0.45;
  const rackX = inner.x + 1.5;
  // Rahmen
  g.rect(rackX, rackY, rackW, rackH).fill({ color: 0x4a2818, alpha: 0.97 });
  g.rect(rackX, rackY, rackW, 0.18).fill({ color: 0x6a3818, alpha: 0.85 });
  // X-Diamant-Felder im Inneren — drei Reihen
  const rowCount = 3;
  const colCount = 4;
  const cellW = rackW / colCount;
  const cellH = rackH / rowCount;
  for (let r = 0; r < rowCount; r++) {
    for (let c = 0; c < colCount; c++) {
      const cx = rackX + c * cellW;
      const cy = rackY + r * cellH;
      g.rect(cx, cy, cellW, 0.12).fill({ color: 0x140a08, alpha: 0.85 });
      g.rect(cx, cy, 0.12, cellH).fill({ color: 0x140a08, alpha: 0.85 });
      // Diagonale Streben (X-Pattern)
      g.rect(cx + 0.1, cy + 0.1, cellW - 0.2, 0.08).fill({
        color: 0x6a3818, alpha: 0.65,
      });
      // Eingelegte Flasche (liegender Bauch + Hals)
      const bColor = ((seed >> (r * 4 + c)) & 1) ? 0x4a1018 : 0x2a0608;
      g.rect(cx + cellW * 0.2, cy + cellH * 0.4, cellW * 0.55, cellH * 0.32).fill({
        color: bColor, alpha: 0.97,
      });
      // Hals der Flasche
      g.rect(cx + cellW * 0.75, cy + cellH * 0.46, cellW * 0.18, cellH * 0.22).fill({
        color: bColor, alpha: 0.97,
      });
      // Etikett
      g.rect(cx + cellW * 0.32, cy + cellH * 0.45, cellW * 0.28, cellH * 0.22).fill({
        color: 0xfff5e0, alpha: 0.85,
      });
      g.rect(cx + cellW * 0.36, cy + cellH * 0.5, cellW * 0.2, 0.08).fill({
        color: 0x2a0608, alpha: 0.85,
      });
    }
  }

  // Holzfass rechts (klassisches Eichenfass, liegend)
  const barrelX = inner.x + inner.w * 0.66;
  const barrelY = inner.y + inner.h - 4.5;
  const barrelW = Math.min(3.6, inner.w * 0.28);
  const barrelH = 2.2;
  // Schatten
  g.rect(barrelX - 0.2, barrelY + barrelH, barrelW + 0.4, 0.3).fill({
    color: 0x000000, alpha: 0.55,
  });
  // Bauch (dunkles Eichenholz)
  g.rect(barrelX, barrelY + 0.2, barrelW, barrelH - 0.4).fill({
    color: 0x6a3a20, alpha: 0.97,
  });
  g.rect(barrelX, barrelY, barrelW, 0.3).fill({ color: 0x4a2818, alpha: 0.97 });
  g.rect(barrelX, barrelY + barrelH - 0.3, barrelW, 0.3).fill({
    color: 0x4a2818, alpha: 0.97,
  });
  // Bauch-Wölbung (heller in der Mitte)
  g.rect(barrelX, barrelY + barrelH * 0.4, barrelW, 0.3).fill({
    color: 0x8a4a30, alpha: 0.95,
  });
  // Eisenbänder
  g.rect(barrelX, barrelY + 0.3, barrelW, 0.18).fill({ color: 0x2a2018, alpha: 0.97 });
  g.rect(barrelX, barrelY + barrelH - 0.5, barrelW, 0.18).fill({
    color: 0x2a2018, alpha: 0.97,
  });
  g.rect(barrelX, barrelY + barrelH * 0.5, barrelW, 0.14).fill({
    color: 0x2a2018, alpha: 0.97,
  });
  // Front-Kreis (Fass-Stirn)
  g.circle(barrelX + barrelW * 0.15, barrelY + barrelH * 0.5, barrelH * 0.4).fill({
    color: 0x3a1a10, alpha: 0.97,
  });

  // Kerzenleuchter auf dem Fass — Hero-Lichtpunkt
  const ckX = barrelX + barrelW * 0.7;
  const ckY = barrelY - 0.2;
  g.rect(ckX - 0.25, ckY + 0.5, 0.5, 0.18).fill({ color: 0xc88a3a, alpha: 0.97 });
  g.rect(ckX - 0.06, ckY - 0.3, 0.12, 0.85).fill({ color: 0xfff8d0, alpha: 0.95 });
  // Flamme
  if (lit > 0.4) {
    g.rect(ckX - 0.05, ckY - 0.55, 0.1, 0.3).fill({
      color: 0xff9040, alpha: 0.95,
    });
    g.circle(ckX, ckY - 0.4, 0.6).fill({
      color: 0xff9040, alpha: 0.18 * lit,
    });
    g.circle(ckX, ckY - 0.4, 0.18).fill({
      color: 0xfff5c0, alpha: 0.95 * lit,
    });
  }
}
// ═══════════════════════════════════════════════════════════════════════════
// END UNTERGRUND-MOTIVE
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Stack-Density mode — render a room as a flat colored bar plus a 1px
 * top-edge highlight. Used when the camera zooms out far enough that
 * per-room interior detail becomes illegible.
 *
 * Drawn with the same world-coordinate frame as `drawRoom` so it can be a
 * 1:1 swap inside the same world container.
 */
export function drawRoomBlock(g: Graphics, room: PlacedRoom) {
  const spec = ROOM_SPECS[room.kind];
  const category = CATEGORY_OF[room.kind];
  const tint = CATEGORY_TINT[category];
  const winColor = WINDOW_COLOR[room.kind];
  const w = spec.width * CELL_PX;
  const h = spec.height * FLOOR_PX;
  const x = room.x * CELL_PX;
  const y = -(room.floor + spec.height) * FLOOR_PX;

  // Solid category-tinted body so floors read as a colored stack from afar.
  g.rect(x, y, w, h).fill({ color: tint, alpha: 0.92 });
  // Slight inner darken at the bottom so adjacent floors have a separator.
  g.rect(x, y + h - 1, w, 1).fill({ color: 0x000000, alpha: 0.42 });
  // Thin warm window-color hairline at the top — keeps the stack legible
  // against the night sky and adds a hint of the room's identity.
  g.rect(x, y, w, 1).fill({ color: winColor, alpha: 0.55 });
}
