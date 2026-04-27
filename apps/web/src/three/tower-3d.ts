import {
  CELL_PX,
  FLOOR_PX,
  getRivals,
  roomOccupancy,
  ROOM_SPECS,
  type GameState,
  type PlacedRoom,
  type RoomKind,
  type TowerStars,
} from "@vibescraper/shared";
import { preferredActivity, roleForHomeKind } from "../pixi/tenant-routines.js";
import {
  AmbientLight,
  BackSide,
  BoxGeometry,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  EdgesGeometry,
  Float32BufferAttribute,
  Fog,
  Group,
  HemisphereLight,
  Line,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { addRoomFurniture } from "./room-3d-furniture.js";

export interface Tower3DOptions {
  host: HTMLElement;
  state: GameState;
  getClockTick: () => number;
  getStars: () => TowerStars;
  getSelectedKind: () => RoomKind | null;
  onPlace: (floor: number, x: number) => boolean;
  onDemolish: (floor: number, x: number) => boolean;
  onRoomClick: (floor: number, x: number) => void;
  /** Predicate: would placing the currently selected kind at (floor,x) collide? */
  collidesAt?: (floor: number, x: number) => boolean;
  /** Optional callback whenever the active build floor changes. */
  onActiveFloorChanged?: (floor: number) => void;
}

export interface Tower3DScene {
  refreshRooms: () => void;
  destroy: () => void;
  /** Read the currently active build floor (used by the HUD badge). */
  getActiveFloor: () => number;
  /** Set the active build floor (clamped). */
  setActiveFloor: (floor: number) => void;
}

/**
 * Conversion factors so 1 grid cell maps to ~1 world unit while still using
 * the gameplay-grid (CELL_PX/FLOOR_PX) to scale visual proportions correctly.
 */
const UNIT = 0.16; // world units per pixel (smaller = more zoomed in)
const CELL = CELL_PX * UNIT; // ≈ 5.12 with CELL_PX=32
const FLOOR = FLOOR_PX * UNIT;
const ROOM_DEPTH = CELL * 0.85;

/**
 * Per-room kind colors for the 3D body. Echoes the 2D palette but boosted
 * because lit materials desaturate by physics anyway.
 */
const ROOM_COLOR: Record<RoomKind, number> = {
  lobby: 0x3a4258,
  office: 0x4a6e9c,
  condo: 0x8c6845,
  hotel: 0xa07a52,
  restaurant: 0xa05c4a,
  shop: 0x6a90a8,
  housekeeping: 0x6a8c84,
  security: 0x4a5878,
  cinema: 0x6a3870,
  "party-hall": 0x9c4a8c,
  metro: 0x3a6a8c,
  cathedral: 0xa08c5c,
  stairs: 0x40404c,
  "elevator-shaft": 0x2a2a38,
  "rooftop-garden": 0x5a8c5a,
  coworking: 0x7a5ca8,
  "data-center": 0x3a5a7c,
  "ev-charger": 0x5a8c7a,
  warehouse: 0x6a5840,
  gym: 0x4a8c84,
  cafe: 0xa05a3a,
  library: 0x6a4a30,
  clinic: 0x4a7a8c,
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
};

export async function createTower3D(opts: Tower3DOptions): Promise<Tower3DScene> {
  const host = opts.host;
  const W = host.clientWidth || window.innerWidth;
  const H = host.clientHeight || window.innerHeight;

  // --- Renderer ---
  const renderer = new WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  // updateStyle=true so the canvas CSS dimensions match the host;
  // otherwise the canvas would inflate to (W * devicePixelRatio) CSS pixels
  // and overflow the layout.
  renderer.setSize(W, H, true);
  renderer.setClearColor(0x0b1733, 1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = 2; // PCFSoftShadowMap
  host.appendChild(renderer.domElement);
  renderer.domElement.style.display = "block";
  renderer.domElement.style.touchAction = "none";

  // --- Scene + atmosphere ---
  const scene = new Scene();
  scene.background = new Color(0x0b1733);
  scene.fog = new Fog(0x0b1733, 60, 220);

  // --- Camera ---
  const camera = new PerspectiveCamera(48, W / H, 0.1, 1000);

  // --- Controls (orbit + zoom + pan) ---
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  // Wide zoom range so the player can dive into a single room (3 units away)
  // or pull out for a full skyline shot (400 units).
  controls.minDistance = 3;
  controls.maxDistance = 400;
  controls.zoomSpeed = 1.4;
  controls.maxPolarAngle = Math.PI / 2.1; // can't dive under the ground
  controls.minPolarAngle = 0.18;

  /**
   * Frame the camera around the actual tower extents so the player sees the
   * whole building on first load. The camera is placed in FRONT of the tower
   * (positive z) — never inside its x-extent — so all floors are visible.
   */
  function frameTower() {
    const rooms = opts.state.rooms;
    let minX = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const r of rooms) {
      const spec = ROOM_SPECS[r.kind];
      const xLeft = r.x * CELL;
      const xRight = (r.x + spec.width) * CELL;
      const yTop = (r.floor + spec.height) * FLOOR;
      if (xLeft < minX) minX = xLeft;
      if (xRight > maxX) maxX = xRight;
      if (yTop > maxY) maxY = yTop;
    }
    if (!Number.isFinite(minX)) {
      minX = -CELL * 3; maxX = CELL * 3; maxY = FLOOR * 6;
    }
    const cx = (minX + maxX) / 2;
    const towerW = maxX - minX;
    const towerH = Math.max(maxY, FLOOR * 6);
    // Closer "intimate" framing so furniture and tenants are clearly readable
    // at default zoom while the whole tower still fits.
    const dist = Math.max(38, Math.max(towerW, towerH) * 1.15);
    const targetY = towerH * 0.5;
    controls.target.set(cx, targetY, 0);
    // Slight 3/4 perspective: a small horizontal offset reads as depth without
    // hiding any wing of the tower behind the iso-thickness of the front wall.
    camera.position.set(cx + dist * 0.18, targetY + dist * 0.22, dist * 0.95);
    camera.lookAt(controls.target);
    controls.update();
  }
  frameTower();

  // --- Lighting: hemisphere base + directional sun + fill ---
  const hemi = new HemisphereLight(0xb6d6ff, 0x2a1a14, 0.6);
  scene.add(hemi);

  const sun = new DirectionalLight(0xffe8c0, 1.2);
  sun.position.set(40, 60, 30);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 200;
  sun.shadow.camera.left = -60;
  sun.shadow.camera.right = 60;
  sun.shadow.camera.top = 80;
  sun.shadow.camera.bottom = -10;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  const fill = new DirectionalLight(0x6a8cb8, 0.4);
  fill.position.set(-30, 40, -20);
  scene.add(fill);

  const ambient = new AmbientLight(0x2a3858, 0.2);
  scene.add(ambient);

  // --- Skybox: gradient via custom shader on inverted sphere.
  // Top/bottom colors are mutated each frame based on day phase so the
  // atmosphere reads the same cycle as the 2D scene.
  const NIGHT_TOP = new Color(0x0b1733);
  const NIGHT_BOTTOM = new Color(0x2a1a3a);
  const DAY_TOP = new Color(0x4a90e0);
  const DAY_BOTTOM = new Color(0xc8e0f0);
  const SUNSET_TOP = new Color(0x8c5a8c);
  const SUNSET_BOTTOM = new Color(0xff9a5c);
  const skyGeo = new SphereGeometry(400, 32, 16);
  const skyMat = new ShaderMaterial({
    uniforms: {
      topColor: { value: new Color(0x0b1733) },
      bottomColor: { value: new Color(0x6a4030) },
      offset: { value: 80 },
      exponent: { value: 0.85 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 bottomColor;
      uniform float offset;
      uniform float exponent;
      varying vec3 vWorldPos;
      void main() {
        float h = normalize(vWorldPos + vec3(0.0, offset, 0.0)).y;
        float t = max(pow(max(h, 0.0), exponent), 0.0);
        gl_FragColor = vec4(mix(bottomColor, topColor, t), 1.0);
      }
    `,
    side: BackSide,
    depthWrite: false,
  });
  const sky = new Mesh(skyGeo, skyMat);
  scene.add(sky);

  // --- Ground plane: large dark slab with subtle gradient ---
  const ground = new Mesh(
    new PlaneGeometry(400, 400),
    new MeshStandardMaterial({ color: 0x12141a, roughness: 0.95, metalness: 0 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.01;
  ground.receiveShadow = true;
  scene.add(ground);

  // --- Foundation slab right under the build area ---
  const foundation = new Mesh(
    new BoxGeometry(60, 0.3, ROOM_DEPTH * 1.4),
    new MeshStandardMaterial({ color: 0x0a0d18, roughness: 0.85 }),
  );
  foundation.position.set(0, -0.15, 0);
  foundation.receiveShadow = true;
  scene.add(foundation);
  // Warm street-line accent on top of the foundation
  const street = new Mesh(
    new BoxGeometry(60, 0.05, 0.06),
    new MeshBasicMaterial({ color: 0xf5c451 }),
  );
  street.position.set(0, 0.005, ROOM_DEPTH * 0.7 + 0.03);
  scene.add(street);

  // --- Rooms group: rebuilt on refreshRooms() ---
  const roomsGroup = new Group();
  scene.add(roomsGroup);

  // --- Tenants group: tiny cubes inside the rooms that move per tick ---
  const tenantsGroup = new Group();
  scene.add(tenantsGroup);

  // --- Rivals group: simple boxes in the background skyline ---
  const rivalsGroup = new Group();
  scene.add(rivalsGroup);

  // Track interior-glow materials so we can modulate their brightness with
  // day phase — at night they become the room's only light source and read
  // as warm windows from outside.
  const interiorGlows: MeshStandardMaterial[] = [];
  // Furniture-level emissives that should subtly pulse/flicker each frame
  // (e.g. data-center LED strips). Independent from interiorGlows so the
  // wall-glow day-cycle doesn't squash these.
  const animatedEmissives: MeshStandardMaterial[] = [];

  function buildRoomMesh(room: PlacedRoom): Object3D {
    const spec = ROOM_SPECS[room.kind];
    const w = spec.width * CELL;
    const h = spec.height * FLOOR;
    const d = ROOM_DEPTH;
    const group = new Group();

    const bodyColor = ROOM_COLOR[room.kind];
    const wallMat = new MeshStandardMaterial({ color: bodyColor, roughness: 0.82 });
    const floorMat = new MeshStandardMaterial({ color: 0x2a2438, roughness: 0.9 });
    const ceilMat = new MeshStandardMaterial({ color: 0x1a1c2a, roughness: 0.9 });
    const isTransport = room.kind === "stairs" || room.kind === "elevator-shaft";

    // Diorama-style room: back + side + floor + ceiling walls. Front is left
    // open so the player can see furniture and tenants inside while orbiting.
    // For transport rooms (stairs/elevator) we keep a full closed box because
    // there's nothing inside to look at.
    if (isTransport) {
      const body = new Mesh(new BoxGeometry(w, h, d), wallMat);
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);
    } else {
      const wallThickness = 0.1;
      // Back wall
      const back = new Mesh(new BoxGeometry(w, h, wallThickness), wallMat);
      back.position.set(0, 0, -d / 2 + wallThickness / 2);
      back.castShadow = true;
      back.receiveShadow = true;
      group.add(back);
      // Left wall
      const left = new Mesh(new BoxGeometry(wallThickness, h, d), wallMat);
      left.position.set(-w / 2 + wallThickness / 2, 0, 0);
      left.castShadow = true;
      left.receiveShadow = true;
      group.add(left);
      // Right wall
      const right = new Mesh(new BoxGeometry(wallThickness, h, d), wallMat);
      right.position.set(w / 2 - wallThickness / 2, 0, 0);
      right.castShadow = true;
      right.receiveShadow = true;
      group.add(right);
      // Floor
      const floor = new Mesh(new BoxGeometry(w, wallThickness, d), floorMat);
      floor.position.set(0, -h / 2 + wallThickness / 2, 0);
      floor.receiveShadow = true;
      group.add(floor);
      // Ceiling
      const ceil = new Mesh(new BoxGeometry(w, wallThickness, d), ceilMat);
      ceil.position.set(0, h / 2 - wallThickness / 2, 0);
      ceil.castShadow = true;
      group.add(ceil);
      // Front "frame": a thin lip around the open front so the room reads as
      // an enclosed space, not an exploded one.
      const frameMat = new MeshStandardMaterial({ color: 0x0a0e18, roughness: 0.85 });
      const frameThickness = 0.08;
      // Top lip
      const topLip = new Mesh(new BoxGeometry(w, frameThickness, frameThickness), frameMat);
      topLip.position.set(0, h / 2 - frameThickness / 2, d / 2 - frameThickness / 2);
      group.add(topLip);
      // Bottom lip
      const botLip = new Mesh(new BoxGeometry(w, frameThickness, frameThickness), frameMat);
      botLip.position.set(0, -h / 2 + frameThickness / 2, d / 2 - frameThickness / 2);
      group.add(botLip);
      // Side lips
      const leftLip = new Mesh(new BoxGeometry(frameThickness, h, frameThickness), frameMat);
      leftLip.position.set(-w / 2 + frameThickness / 2, 0, d / 2 - frameThickness / 2);
      group.add(leftLip);
      const rightLip = new Mesh(new BoxGeometry(frameThickness, h, frameThickness), frameMat);
      rightLip.position.set(w / 2 - frameThickness / 2, 0, d / 2 - frameThickness / 2);
      group.add(rightLip);
      // Soft warm interior glow plane inside the back wall — "lit from within"
      const winColor = WINDOW_COLOR[room.kind];
      const glowMat = new MeshStandardMaterial({
        color: winColor,
        emissive: winColor,
        emissiveIntensity: 0.35,
        roughness: 0.6,
      });
      const glow = new Mesh(new PlaneGeometry(w - 0.4, h - 0.4), glowMat);
      glow.position.set(0, 0, -d / 2 + wallThickness + 0.005);
      group.add(glow);
      interiorGlows.push(glowMat);
    }

    // --- Furniture: small "props" inside each room kind that read instantly
    // even at distant orbit camera. Kept blocky/Townscaper-ish for cohesion.
    // Branded signs + LED animations come from room-3d-furniture; we collect
    // any "animated" emissive materials so the render loop can flicker them. ---
    if (!isTransport) {
      const furn = addRoomFurniture(group, room.kind, w, h, d, room.id);
      for (const m of furn.animatedEmissives) animatedEmissives.push(m);
    }

    // Position: center the box at its proper world location.
    const cx = (room.x + spec.width / 2) * CELL;
    const cy = (room.floor + spec.height / 2) * FLOOR;
    group.position.set(cx, cy, 0);
    group.userData = { roomId: room.id, floor: room.floor, x: room.x };
    return group;
  }

  function refreshRooms() {
    while (roomsGroup.children.length > 0) {
      const c = roomsGroup.children.pop()!;
      // dispose geometry/material to avoid GPU leak when rebuilding repeatedly
      c.traverse((o) => {
        if (o instanceof Mesh) {
          o.geometry.dispose();
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else o.material.dispose();
        }
      });
    }
    interiorGlows.length = 0;
    animatedEmissives.length = 0;
    for (const r of opts.state.rooms) {
      roomsGroup.add(buildRoomMesh(r));
    }
    rebuildTenants();
  }
  // refreshRooms() is called below, AFTER tenant infrastructure is declared.

  // --- Tenant cubes: per-room occupancy → number of "people boxes" inside ---
  interface TenantCube {
    group: Group;
    roomId: string;
    slot: number;
    role: "resident" | "worker" | "visitor";
    homeRoomId: string;
    /** Wander phase offset so tenants don't bob in lockstep. */
    phase: number;
    /** Local x within room (-w/2..+w/2), relative to room center. */
    localX: number;
    /** Local z within room (-d/2..+d/2), relative to room center. */
    localZ: number;
    /** Wander target in local coords. */
    targetX: number;
    targetZ: number;
    /** When (ms elapsed) we last picked a wander target. */
    nextWanderAt: number;
    /** Cached room world center + bounds for fast updates. */
    roomCx: number;
    roomCy: number;
    roomW: number;
    roomD: number;
    /** World-Y baseline (room floor) — bob is applied on top of this. */
    baseY: number;
    /** Color cached from current room kind. */
    color: number;
  }
  const tenantCubes: TenantCube[] = [];

  // Color palette mirrors PROFESSION_COLOR in the 2D layer so the same kind
  // reads consistently across modes.
  const TENANT_COLOR: Record<RoomKind, number> = {
    lobby: 0xffd79a,
    office: 0x7fb6f0,
    condo: 0xe89aa4,
    hotel: 0xf0c478,
    restaurant: 0xff9d6a,
    shop: 0xf0d480,
    housekeeping: 0x9ee0d4,
    security: 0x7d88c8,
    cinema: 0xe88adc,
    "party-hall": 0xff9ad6,
    metro: 0x7ad3ff,
    cathedral: 0xfff0c4,
    stairs: 0xc8c8c8,
    "elevator-shaft": 0xc8c8c8,
    "rooftop-garden": 0x9de6a8,
    coworking: 0xc4a8ff,
    warehouse: 0xc4b078,
    gym: 0x6ad8c4,
    cafe: 0xffb878,
    library: 0xc8a878,
    clinic: 0xb8e0d4,
    "data-center": 0x7aa6ff,
    "ev-charger": 0xb6e8a4,
  };

  function rebuildTenants() {
    while (tenantsGroup.children.length > 0) {
      const c = tenantsGroup.children.pop()!;
      if (c instanceof Mesh) {
        c.geometry.dispose();
        if (Array.isArray(c.material)) c.material.forEach((m) => m.dispose());
        else c.material.dispose();
      }
    }
    tenantCubes.length = 0;
    const tick = opts.getClockTick();
    const stars = opts.getStars();
    for (const r of opts.state.rooms) {
      if (r.kind === "stairs" || r.kind === "elevator-shaft") continue;
      const spec = ROOM_SPECS[r.kind];
      const occ = roomOccupancy(r, tick, stars);
      const count = Math.min(5, Math.ceil(occ.fill * 5));
      if (count === 0) continue;
      const w = spec.width * CELL;
      const h = spec.height * FLOOR;
      const d = ROOM_DEPTH;
      const cx = (r.x + spec.width / 2) * CELL;
      const cy = (r.floor + spec.height / 2) * FLOOR;
      const role = roleForHomeKind(r.kind);
      const color = TENANT_COLOR[r.kind] ?? 0xffd79a;
      for (let i = 0; i < count; i++) {
        const seed = (i * 2654435761 + r.x * 13 + r.floor * 17) >>> 0;
        const sr1 = ((seed * 0x9e3779b1) >>> 0) / 0xffffffff;
        const sr2 = ((seed * 0x85ebca6b) >>> 0) / 0xffffffff;
        const sr3 = ((seed * 0xc2b2ae35) >>> 0) / 0xffffffff;
        const tenantGroup = new Group();
        // Body sized to read at orbit distance — about a third of room height.
        const bodyMat = new MeshStandardMaterial({ color, roughness: 0.65 });
        const body = new Mesh(new BoxGeometry(0.55, 1.05, 0.55), bodyMat);
        body.position.set(0, 0.52, 0);
        body.castShadow = true;
        body.receiveShadow = true;
        tenantGroup.add(body);
        // Skin-tone palette for variety
        const SKINS = [0xf6dec0, 0xf3d4a8, 0xe8c08a, 0xd9a472, 0xc88860, 0xa46742];
        const skinIdx = Math.floor(sr3 * SKINS.length);
        const skin = SKINS[skinIdx] ?? 0xf3d4a8;
        const headMat = new MeshStandardMaterial({ color: skin, roughness: 0.8 });
        const head = new Mesh(new BoxGeometry(0.45, 0.45, 0.45), headMat);
        head.position.set(0, 1.27, 0);
        head.castShadow = true;
        tenantGroup.add(head);
        // Hair: a small dark slab on top of the head — variation in color
        const HAIRS = [0x2a1810, 0x6a4028, 0xa07252, 0xd0a878, 0x8a8a8a, 0xb84a30];
        const hairIdx = Math.floor(sr2 * HAIRS.length);
        const hair = HAIRS[hairIdx] ?? 0x2a1810;
        const hairMat = new MeshStandardMaterial({ color: hair, roughness: 0.9 });
        const hairMesh = new Mesh(new BoxGeometry(0.48, 0.16, 0.48), hairMat);
        hairMesh.position.set(0, 1.55, 0);
        tenantGroup.add(hairMesh);
        // Tiny "face" highlight: a slim emissive plane on the front of the head
        const eyeMat = new MeshBasicMaterial({ color: 0x0a0e18 });
        const eyeL = new Mesh(new BoxGeometry(0.08, 0.06, 0.04), eyeMat);
        eyeL.position.set(-0.1, 1.3, 0.23);
        tenantGroup.add(eyeL);
        const eyeR = new Mesh(new BoxGeometry(0.08, 0.06, 0.04), eyeMat);
        eyeR.position.set(0.1, 1.3, 0.23);
        tenantGroup.add(eyeR);
        // Local position inside room, biased to the front half so they're
        // clearly visible through the open diorama face.
        const lx = -w / 2 + 0.5 + sr1 * (w - 1);
        const lz = -d / 2 + 0.6 + sr2 * (d - 0.8);
        const baseY = cy - h / 2;
        tenantGroup.position.set(cx + lx, baseY, lz);
        tenantsGroup.add(tenantGroup);
        tenantCubes.push({
          group: tenantGroup,
          roomId: r.id,
          slot: i,
          role,
          homeRoomId: r.id,
          phase: sr1 * Math.PI * 2,
          localX: lx,
          localZ: lz,
          targetX: lx,
          targetZ: lz,
          nextWanderAt: 0,
          roomCx: cx,
          roomCy: cy,
          roomW: w,
          roomD: d,
          baseY,
          color,
        });
      }
    }
  }

  /**
   * Per-frame tenant motion — gentle random-walk inside their room with a
   * subtle vertical bob to feel alive. Direction-aware look-ahead of body.
   */
  function animateTenants(elapsed: number, deltaMs: number) {
    for (const t of tenantCubes) {
      if (elapsed >= t.nextWanderAt) {
        const seed = (Math.floor(elapsed * 0.001) * 1103515245 + t.slot * 12345 + t.roomId.length * 67) >>> 0;
        const sr1 = ((seed * 0x9e3779b1) >>> 0) / 0xffffffff;
        const sr2 = ((seed * 0x85ebca6b) >>> 0) / 0xffffffff;
        t.targetX = -t.roomW / 2 + 0.5 + sr1 * (t.roomW - 1);
        t.targetZ = -t.roomD / 2 + 0.6 + sr2 * (t.roomD - 0.8);
        t.nextWanderAt = elapsed + 1500 + sr1 * 2000;
      }
      const dx = t.targetX - t.localX;
      const dz = t.targetZ - t.localZ;
      const dist = Math.hypot(dx, dz);
      const speed = 0.0015;
      if (dist > 0.05) {
        const step = Math.min(dist, speed * deltaMs);
        t.localX += (dx / dist) * step;
        t.localZ += (dz / dist) * step;
      }
      const bob = Math.sin(elapsed * 0.005 + t.phase) * 0.04;
      t.group.position.set(t.roomCx + t.localX, t.baseY + bob, t.localZ);
      // Face the wander direction
      if (dist > 0.05) {
        const angle = Math.atan2(dx, dz);
        t.group.rotation.y = angle;
      }
    }
  }

  // Initial population — must run AFTER both refreshRooms and rebuildTenants
  // are defined so the function-call ordering doesn't trip the TDZ.
  refreshRooms();

  function buildRivals() {
    while (rivalsGroup.children.length > 0) {
      const c = rivalsGroup.children.pop()!;
      c.traverse((o) => {
        if (o instanceof Mesh) {
          o.geometry.dispose();
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else o.material.dispose();
        }
      });
    }
    const rivals = getRivals(opts.state.seed, opts.getClockTick(), opts.getStars());
    // Place rivals as a distant skyline ring well behind the player tower so
    // they form a backdrop rather than competing with the build area.
    const baseRadius = 220;
    rivals.forEach((rv, i) => {
      const angle = ((i + 0.5) / rivals.length) * Math.PI * 1.1 - Math.PI * 0.55;
      const radius = baseRadius + (i % 2 === 0 ? 0 : 40);
      const rx = Math.cos(angle) * radius;
      const rz = -Math.abs(Math.sin(angle) * radius) - 80;
      const rivalH = rv.floors * FLOOR * 0.95;
      const rivalW = rv.width * UNIT * 1.6;
      const body = new Mesh(
        new BoxGeometry(rivalW, rivalH, rivalW * 0.7),
        new MeshStandardMaterial({
          color: rv.body,
          emissive: rv.tint,
          emissiveIntensity: 0.22,
          roughness: 0.88,
        }),
      );
      body.position.set(rx, rivalH / 2, rz);
      body.castShadow = false;
      body.receiveShadow = false;
      rivalsGroup.add(body);
      // Rooftop accent
      const accent = new Mesh(
        new BoxGeometry(rivalW * 0.6, 1.2, rivalW * 0.5),
        new MeshBasicMaterial({ color: rv.tint }),
      );
      accent.position.set(rx, rivalH + 0.6, rz);
      rivalsGroup.add(accent);
      // Antenna for grown rivals
      if (rv.growth > 0.78) {
        const ant = new Mesh(
          new BoxGeometry(0.3, 6, 0.3),
          new MeshBasicMaterial({ color: 0xff6050 }),
        );
        ant.position.set(rx, rivalH + 4, rz);
        rivalsGroup.add(ant);
      }
    });
  }
  buildRivals();

  // --- Build-mode infrastructure ---
  // The "build plane" is an invisible horizontal disc anchored to the
  // currently active floor. All pointer-to-cell math raycasts against it,
  // so cell mapping is independent of orbit angle: rotating the camera no
  // longer skews placement.
  let activeFloor = 0;
  let displayedFloorY = activeFloor * FLOOR; // lerps toward target each frame
  let targetFloorY = activeFloor * FLOOR;
  // Baseline Y the orbit target should drift toward; updated when the active
  // floor changes so the pivot follows the build plane.
  let cameraTargetBaseY: number | null = null;

  const BUILD_PLANE_SIZE = 200;

  // Invisible raycast surface — at the active floor, lying flat (XZ plane).
  const raycaster = new Raycaster();
  const pointer = new Vector2();
  const buildPlane = new Mesh(
    new PlaneGeometry(BUILD_PLANE_SIZE, ROOM_DEPTH * 4),
    new MeshBasicMaterial({ visible: false, side: DoubleSide }),
  );
  buildPlane.rotation.x = -Math.PI / 2;
  buildPlane.position.set(0, 0, 0);
  scene.add(buildPlane);

  // Visible disc telegraphing the active floor — semi-transparent, soft gold.
  const floorDiscMat = new MeshBasicMaterial({
    color: 0xf5c451,
    transparent: true,
    opacity: 0.10,
    side: DoubleSide,
    depthWrite: false,
  });
  const floorDisc = new Mesh(
    new PlaneGeometry(BUILD_PLANE_SIZE * 0.6, ROOM_DEPTH * 2.4),
    floorDiscMat,
  );
  floorDisc.rotation.x = -Math.PI / 2;
  floorDisc.visible = false;
  scene.add(floorDisc);

  // Ribbed grid overlay on top of the disc — gives a "blueprint" feel and
  // makes cell width readable even when no ghost is shown.
  const gridLineMat = new LineBasicMaterial({
    color: 0xf5c451,
    transparent: true,
    opacity: 0.32,
  });
  const gridLines = new LineSegments(new BufferGeometry(), gridLineMat);
  gridLines.visible = false;
  scene.add(gridLines);

  // Build the cell-tick lines once, then move the LineSegments group to the
  // active floor each frame — no per-frame geometry alloc.
  {
    const verts: number[] = [];
    const halfW = 30; // cells either side of x=0
    const zFront = ROOM_DEPTH * 0.7;
    const zBack = -ROOM_DEPTH * 0.7;
    // X-axis cell ticks
    for (let i = -halfW; i <= halfW; i++) {
      const x = i * CELL;
      verts.push(x, 0, zBack, x, 0, zFront);
    }
    // Front + back rails
    verts.push(-halfW * CELL, 0, zFront, halfW * CELL, 0, zFront);
    verts.push(-halfW * CELL, 0, zBack, halfW * CELL, 0, zBack);
    const geom = new BufferGeometry();
    geom.setAttribute("position", new Float32BufferAttribute(new Float32Array(verts), 3));
    gridLines.geometry.dispose();
    gridLines.geometry = geom;
  }

  // --- Cell highlight square that follows the cursor on the build plane ---
  const cellHighlightMat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.18,
    side: DoubleSide,
    depthWrite: false,
  });
  const cellHighlight = new Mesh(new PlaneGeometry(CELL, ROOM_DEPTH), cellHighlightMat);
  cellHighlight.rotation.x = -Math.PI / 2;
  cellHighlight.visible = false;
  scene.add(cellHighlight);

  // --- Build-mode ghost preview ---
  const ghostGroup = new Group();
  scene.add(ghostGroup);
  // Re-usable ghost meshes, allocated once so per-frame updates only mutate
  // material color + transform — never alloc geometry.
  const ghostBoxMat = new MeshBasicMaterial({
    color: 0x9de6a8,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });
  const ghostBox = new Mesh(new BoxGeometry(CELL, FLOOR, ROOM_DEPTH), ghostBoxMat);
  ghostBox.visible = false;
  ghostGroup.add(ghostBox);

  const ghostEdgeMat = new LineBasicMaterial({
    color: 0x9de6a8,
    transparent: true,
    opacity: 0.95,
  });
  const ghostEdges = new LineSegments(
    new EdgesGeometry(new BoxGeometry(CELL, FLOOR, ROOM_DEPTH)),
    ghostEdgeMat,
  );
  ghostEdges.visible = false;
  ghostGroup.add(ghostEdges);

  // Vertical "drop line" from the ghost to the floor disc, as a depth cue.
  // Preallocate the position buffer so per-frame updates only mutate floats.
  const dropLineMat = new LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.5,
  });
  const dropLineGeom = new BufferGeometry();
  const dropLinePositions = new Float32Array(4 * 3); // 4 vertices × xyz
  const dropLineAttr = new Float32BufferAttribute(dropLinePositions, 3);
  dropLineAttr.setUsage(35048 /* DynamicDrawUsage */);
  dropLineGeom.setAttribute("position", dropLineAttr);
  const dropLine = new Line(dropLineGeom, dropLineMat);
  dropLine.visible = false;
  ghostGroup.add(dropLine);

  // Cache last ghost geometry size so we only rebuild when the selected
  // kind changes (different width/height/depth).
  let lastGhostW = CELL;
  let lastGhostH = FLOOR;
  let lastGhostD = ROOM_DEPTH;

  function ensureGhostSize(w: number, h: number, d: number) {
    if (w === lastGhostW && h === lastGhostH && d === lastGhostD) return;
    ghostBox.geometry.dispose();
    ghostBox.geometry = new BoxGeometry(w, h, d);
    ghostEdges.geometry.dispose();
    ghostEdges.geometry = new EdgesGeometry(new BoxGeometry(w, h, d));
    lastGhostW = w;
    lastGhostH = h;
    lastGhostD = d;
  }

  function setGhostValid(valid: boolean) {
    const c = valid ? 0x9de6a8 : 0xff6a6a;
    ghostBoxMat.color.setHex(c);
    ghostEdgeMat.color.setHex(c);
  }

  function clampFloor(f: number): number {
    return Math.max(0, Math.min(80, f));
  }

  function setActiveFloor(f: number, opts2: { silent?: boolean } = {}) {
    const next = clampFloor(Math.round(f));
    if (next === activeFloor) return;
    activeFloor = next;
    targetFloorY = activeFloor * FLOOR;
    // Re-anchor camera target Y to follow the build floor (smoothed in loop).
    cameraTargetBaseY = activeFloor * FLOOR + FLOOR * 0.5;
    if (!opts2.silent) opts.onActiveFloorChanged?.(activeFloor);
  }

  function pointerToCell(ev: PointerEvent): { floor: number; x: number } | null {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObject(buildPlane, false);
    if (hits.length === 0) return null;
    const p = hits[0]!.point;
    const cellX = Math.floor(p.x / CELL);
    return { floor: activeFloor, x: cellX };
  }

  let lastPointerEv: PointerEvent | null = null;

  function updateGhost(ev: PointerEvent | null) {
    const kind = opts.getSelectedKind();
    if (!kind || !ev) {
      ghostBox.visible = false;
      ghostEdges.visible = false;
      dropLine.visible = false;
      cellHighlight.visible = false;
      return;
    }
    const cell = pointerToCell(ev);
    if (!cell) {
      ghostBox.visible = false;
      ghostEdges.visible = false;
      dropLine.visible = false;
      cellHighlight.visible = false;
      return;
    }
    const spec = ROOM_SPECS[kind];
    const w = spec.width * CELL;
    const h = spec.height * FLOOR;
    const d = ROOM_DEPTH;
    ensureGhostSize(w, h, d);
    const cx = (cell.x + spec.width / 2) * CELL;
    const cy = (cell.floor + spec.height / 2) * FLOOR;
    ghostBox.position.set(cx, cy, 0);
    ghostEdges.position.set(cx, cy, 0);
    ghostBox.visible = true;
    ghostEdges.visible = true;

    // Validity: collision check (if host provided one) + clamp to >=0.
    const collides = opts.collidesAt ? opts.collidesAt(cell.floor, cell.x) : false;
    const valid = !collides && cell.floor >= 0;
    setGhostValid(valid);

    // Drop line from box bottom down to the build plane Y (which equals
    // cell.floor * FLOOR for the active floor — the box bottom sits exactly
    // there, so we draw a small marker forward of the room instead).
    const yBottom = cy - h / 2;
    const yPlane = displayedFloorY;
    const zMid = ROOM_DEPTH * 0.5;
    const zEnd = ROOM_DEPTH * 0.9;
    // Vertex 0: ghost bottom-front
    dropLinePositions[0] = cx; dropLinePositions[1] = yBottom; dropLinePositions[2] = zMid;
    // Vertex 1: floor plane at the same column
    dropLinePositions[3] = cx; dropLinePositions[4] = yPlane + 0.02; dropLinePositions[5] = zMid;
    // Vertex 2-3: small forward "tick" so the line reads as a marker
    dropLinePositions[6] = cx; dropLinePositions[7] = yPlane + 0.02; dropLinePositions[8] = zMid;
    dropLinePositions[9] = cx; dropLinePositions[10] = yPlane + 0.02; dropLinePositions[11] = zEnd;
    dropLineAttr.needsUpdate = true;
    dropLine.visible = true;

    // Cell highlight square on the build plane under the cursor.
    cellHighlightMat.color.setHex(valid ? 0x9de6a8 : 0xff6a6a);
    cellHighlight.position.set(cx, displayedFloorY + 0.015, 0);
    cellHighlight.scale.set(spec.width, 1, 1);
    cellHighlight.visible = true;
  }

  function onPointerMove(ev: PointerEvent) {
    lastPointerEv = ev;
    updateGhost(ev);
  }
  function onPointerDown(ev: PointerEvent) {
    if (ev.button === 2) {
      const cell = pointerToCell(ev);
      if (cell) {
        opts.onDemolish(cell.floor, cell.x);
      }
      return;
    }
    if (ev.button !== 0) return;
    const kind = opts.getSelectedKind();
    if (kind) {
      const cell = pointerToCell(ev);
      if (cell) opts.onPlace(cell.floor, cell.x);
      return;
    }
    const cell = pointerToCell(ev);
    if (cell) opts.onRoomClick(cell.floor, cell.x);
  }
  function onWheel(ev: WheelEvent) {
    // Shift+wheel = floor change (and we swallow the event so OrbitControls
    // does not also dolly the camera).
    if (ev.shiftKey) {
      ev.preventDefault();
      ev.stopPropagation();
      setActiveFloor(activeFloor + (ev.deltaY < 0 ? 1 : -1));
      if (lastPointerEv) updateGhost(lastPointerEv);
    }
  }
  function onKeyDown(ev: KeyboardEvent) {
    // Don't intercept keys while typing in form fields.
    const target = ev.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
    if (ev.key === "q" || ev.key === "Q" || ev.key === "e" || ev.key === "E") {
      const dir = (ev.key === "e" || ev.key === "E") ? 1 : -1;
      setActiveFloor(activeFloor + dir);
      if (lastPointerEv) updateGhost(lastPointerEv);
    }
  }
  renderer.domElement.addEventListener("pointermove", onPointerMove);
  renderer.domElement.addEventListener("pointerdown", onPointerDown);
  // capture=true so we beat OrbitControls' wheel handler when Shift is held.
  renderer.domElement.addEventListener("wheel", onWheel, { passive: false, capture: true });
  renderer.domElement.addEventListener("contextmenu", (e) => e.preventDefault());
  window.addEventListener("keydown", onKeyDown);

  // --- Resize ---
  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const cr = entry.contentRect;
      if (cr.width <= 0 || cr.height <= 0) continue;
      camera.aspect = cr.width / cr.height;
      camera.updateProjectionMatrix();
      renderer.setSize(cr.width, cr.height, true);
    }
  });
  observer.observe(host);

  // --- Render loop ---
  let elapsed = 0;
  let last = performance.now();
  let rivalRefreshAccum = 0;
  let raf = 0;
  const tmpTop = new Color();
  const tmpBottom = new Color();
  function loop() {
    const now = performance.now();
    const dt = now - last;
    last = now;
    elapsed += dt;
    rivalRefreshAccum += dt;
    // Cheap day-phase animation: sun arcs over the scene
    const tick = opts.getClockTick();
    const minutes = ((tick % (24 * 60)) + 24 * 60) % (24 * 60);
    const sunAngle = ((minutes - 360) / (24 * 60)) * Math.PI * 2; // 06:00 = sunrise
    sun.position.set(Math.cos(sunAngle) * 50, Math.max(8, Math.sin(sunAngle) * 60 + 10), 25);
    // Day-phase 0..1 with cosine peak at noon; same formula as 2D scene.
    const dayCos = Math.cos(((minutes - 720) / (24 * 60)) * Math.PI * 2);
    const dayPhase = Math.max(0, (dayCos + 1) / 2);
    // Sunset weight peaks at dawn/dusk (around 0.5 phase)
    const sunsetWeight = 4 * dayPhase * (1 - dayPhase);
    // Blend night → day, then mix in sunset warm tones at the edges.
    tmpTop.copy(NIGHT_TOP).lerp(DAY_TOP, dayPhase).lerp(SUNSET_TOP, sunsetWeight * 0.45);
    tmpBottom.copy(NIGHT_BOTTOM).lerp(DAY_BOTTOM, dayPhase).lerp(SUNSET_BOTTOM, sunsetWeight * 0.65);
    (skyMat.uniforms.topColor!.value as Color).copy(tmpTop);
    (skyMat.uniforms.bottomColor!.value as Color).copy(tmpBottom);
    // Sun light intensity follows phase
    sun.intensity = 0.4 + dayPhase * 1.0;
    sun.color.setRGB(1, 0.9 + sunsetWeight * 0.05 - 0.1 * (1 - dayPhase), 0.75 + dayPhase * 0.1 - sunsetWeight * 0.2);
    hemi.intensity = 0.25 + dayPhase * 0.6;
    fill.intensity = 0.2 + dayPhase * 0.4;
    // Interior glow brightens at night so rooms read as warmly lit from within
    // when external light fades. Daytime keeps a subtle ambient glow.
    const targetGlow = 0.18 + (1 - dayPhase) * 1.2;
    for (const g of interiorGlows) {
      g.emissiveIntensity = targetGlow;
    }
    // Animated emissives (data-center LEDs etc.): mild flicker driven by
    // elapsed time and material index so neighbours don't pulse in lockstep.
    if (animatedEmissives.length > 0) {
      const t = elapsed * 0.004;
      for (let i = 0; i < animatedEmissives.length; i++) {
        const m = animatedEmissives[i]!;
        const flicker = 0.7 + 0.35 * Math.sin(t + i * 0.7) + 0.1 * Math.sin(t * 2.3 + i);
        m.emissiveIntensity = Math.max(0.2, flicker);
      }
    }
    // Fog tint matches the sky bottom
    if (scene.fog instanceof Fog) {
      scene.fog.color.copy(tmpBottom).multiplyScalar(0.6);
    }
    scene.background = tmpTop;
    // Rebuild rivals occasionally so growth visibly progresses
    if (rivalRefreshAccum > 4000) {
      rivalRefreshAccum = 0;
      buildRivals();
    }
    animateTenants(elapsed, dt);

    // --- Build-floor smoothing & visibility ---
    // Lerp the displayed floor height toward the target so floor switches
    // animate instead of snapping.
    const lerpAmt = Math.min(1, dt * 0.012);
    displayedFloorY += (targetFloorY - displayedFloorY) * lerpAmt;
    buildPlane.position.y = displayedFloorY;
    floorDisc.position.y = displayedFloorY + 0.01;
    gridLines.position.y = displayedFloorY + 0.012;

    // Camera pivot follows the active floor (slow drift so the player isn't
    // jolted; OrbitControls' damping handles the smoothness).
    if (cameraTargetBaseY !== null) {
      const tgt = cameraTargetBaseY;
      controls.target.y += (tgt - controls.target.y) * lerpAmt;
    }

    // Only reveal floor-disc + grid when the player is actively in build mode.
    const buildActive = !!opts.getSelectedKind();
    floorDisc.visible = buildActive;
    gridLines.visible = buildActive;
    if (!buildActive) {
      ghostBox.visible = false;
      ghostEdges.visible = false;
      dropLine.visible = false;
      cellHighlight.visible = false;
    } else if (lastPointerEv) {
      // Re-evaluate the ghost so its color reflects collision changes after
      // recent placements / demolitions, and so it tracks the floor lerp.
      updateGhost(lastPointerEv);
    }

    controls.update();
    renderer.render(scene, camera);
    raf = requestAnimationFrame(loop);
  }
  raf = requestAnimationFrame(loop);

  return {
    refreshRooms,
    getActiveFloor: () => activeFloor,
    setActiveFloor,
    destroy: () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("wheel", onWheel, { capture: true } as EventListenerOptions);
      window.removeEventListener("keydown", onKeyDown);
      controls.dispose();
      // Dispose of all room meshes
      scene.traverse((obj) => {
        if (obj instanceof Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
