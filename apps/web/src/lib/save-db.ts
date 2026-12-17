import { loadGameState, type GameState } from "@vibescraper/shared";

/**
 * Local save storage — every tower lives in the browser's IndexedDB.
 *
 * This replaces the former Fastify/Postgres backend. The contract is the one
 * the server used to offer, so callers did not have to change shape:
 *
 * - Every write runs through `loadGameState`, which validates the save and
 *   migrates it forward — exactly what the server did on POST/PUT.
 * - Each slot carries a revision token (`etag`). A write that names a stale
 *   revision is rejected with `ConflictError`, so two open tabs cannot
 *   silently overwrite each other's progress (the old `If-Match` check). The
 *   compare-and-write runs in one IndexedDB transaction, so it is atomic.
 *   Tokens are unique per write rather than a counter, so the blind write in
 *   `flushOnExit` still invalidates every other tab's token.
 */

export interface SaveSummary {
  id: number;
  name: string;
  stars: number;
  cash: number;
  tick: number;
  createdAt: string;
  updatedAt: string;
  /** Sim-tick when the player won (first wedding completed); null if unfinished. */
  completedAt: number | null;
}

export interface FullSave {
  id: number;
  name: string;
  state: GameState;
  updatedAt?: string;
  /** Revision of the slot — echo it back on `updateSave` to detect other tabs. */
  etag?: string;
}

export interface UpdateResult {
  id: number;
  etag?: string;
  updatedAt?: string;
}

export class SaveNotFoundError extends Error {
  override name = "SaveNotFoundError";
}

export class ConflictError extends Error {
  override name = "ConflictError";
  constructor(public readonly currentEtag: string | null) {
    super("save conflict — another tab wrote first");
  }
}

interface SaveRecord {
  id?: number;
  name: string;
  state: GameState;
  rev: string;
  createdAt: string;
  updatedAt: string;
}

const DB_NAME = "vibescraper";
const DB_VERSION = 1;
const STORE = "saves";

let dbPromise: Promise<IDBDatabase> | null = null;
/** The open database, once `dbPromise` has resolved — `flushOnExit` needs it synchronously. */
let dbHandle: IDBDatabase | null = null;
/** What `flushOnExit` needs to rebuild a slot's record without reading it first. */
const slotMeta = new Map<number, { name: string; createdAt: string }>();

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
        }
      };
      req.onsuccess = () => {
        dbHandle = req.result;
        resolve(req.result);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error ?? new Error("IndexedDB nicht verfügbar"));
      };
    });
  }
  return dbPromise;
}

function reqResult<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("transaction aborted"));
  });
}

/**
 * Validate + migrate, and strip Vue's reactive proxies: IndexedDB's structured
 * clone throws on a Proxy, and the game store hands us a reactive object.
 */
function normalize(state: unknown): GameState {
  return loadGameState(JSON.parse(JSON.stringify(state)));
}

function newRev(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function summarize(r: SaveRecord): SaveSummary {
  return {
    id: r.id!,
    name: r.name,
    stars: r.state.stars,
    cash: r.state.cash,
    tick: r.state.tick,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    completedAt: r.state.completedAt ?? null,
  };
}

export const saveDb = {
  async listSaves(): Promise<{ saves: SaveSummary[] }> {
    const db = await openDb();
    const tx = db.transaction(STORE, "readonly");
    const rows = await reqResult(tx.objectStore(STORE).getAll() as IDBRequest<SaveRecord[]>);
    const saves = rows.map(summarize).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { saves };
  },

  async getSave(id: number): Promise<FullSave> {
    const db = await openDb();
    const tx = db.transaction(STORE, "readonly");
    const row = await reqResult(tx.objectStore(STORE).get(id) as IDBRequest<SaveRecord | undefined>);
    if (!row) throw new SaveNotFoundError(`Spielstand ${id} nicht gefunden`);
    slotMeta.set(id, { name: row.name, createdAt: row.createdAt });
    return {
      id,
      name: row.name,
      state: loadGameState(row.state),
      updatedAt: row.updatedAt,
      etag: row.rev,
    };
  },

  async createSave(name: string, state: GameState): Promise<{ id: number; createdAt: string; etag?: string }> {
    const clean = normalize(state);
    const now = new Date().toISOString();
    const rev = newRev();
    const record: SaveRecord = { name, state: clean, rev, createdAt: now, updatedAt: now };
    const db = await openDb();
    const tx = db.transaction(STORE, "readwrite");
    const id = (await reqResult(tx.objectStore(STORE).add(record))) as number;
    await txDone(tx);
    slotMeta.set(id, { name, createdAt: now });
    return { id, createdAt: now, etag: rev };
  },

  /**
   * Persist `state` to slot `id`. With `etag`, the write is refused with
   * `ConflictError` when another tab has written to the slot in the meantime.
   */
  async updateSave(
    id: number,
    state: GameState,
    options?: { name?: string; etag?: string | null },
  ): Promise<UpdateResult> {
    const clean = normalize(state);
    const db = await openDb();
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const row = await reqResult(store.get(id) as IDBRequest<SaveRecord | undefined>);
    if (!row) {
      tx.abort();
      throw new SaveNotFoundError(`Spielstand ${id} nicht gefunden`);
    }
    if (options?.etag && options.etag !== row.rev) {
      tx.abort();
      throw new ConflictError(row.rev);
    }
    const next: SaveRecord = {
      ...row,
      state: clean,
      rev: newRev(),
      updatedAt: new Date().toISOString(),
      ...(options?.name ? { name: options.name } : {}),
    };
    store.put(next);
    await txDone(tx);
    slotMeta.set(id, { name: next.name, createdAt: next.createdAt });
    return { id, etag: next.rev, updatedAt: next.updatedAt };
  },

  /**
   * Last-chance write while the page is being hidden or closed. The regular
   * `updateSave` reads the slot first; that read completes in a later task,
   * which never runs once the page unloads. This queues the put within the
   * current task instead — no revision check, so it only runs for the slot
   * this tab has loaded. Returns the new revision, or null when it could not
   * write (database not open yet, slot unknown to this tab).
   */
  flushOnExit(id: number, state: GameState): string | null {
    const meta = slotMeta.get(id);
    if (!dbHandle || !meta) return null;
    const rev = newRev();
    const record: SaveRecord & { id: number } = {
      id,
      name: meta.name,
      state: normalize(state),
      rev,
      createdAt: meta.createdAt,
      updatedAt: new Date().toISOString(),
    };
    const tx = dbHandle.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(record);
    tx.commit?.();
    return rev;
  },

  async deleteSave(id: number): Promise<{ id: number }> {
    const db = await openDb();
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    await txDone(tx);
    slotMeta.delete(id);
    return { id };
  },
};
