import type { GameState } from "@vibescraper/shared";
import { getOrCreatePlayerId } from "./player-id.js";

const BASE = ""; // Vite dev proxies /api and /health to the backend; in prod nginx does.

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
  /** ISO timestamp from the server — the client echoes this back as `If-Match` on PUT. */
  updatedAt?: string;
  /** Strong ETag from the response header. Same provenance as `updatedAt`. */
  etag?: string;
}

export interface UpdateResult {
  id: number;
  /** New ETag returned by the server after a successful PUT. */
  etag?: string;
  updatedAt?: string;
}

export class ApiError extends Error {
  constructor(public readonly status: number, message: string, public readonly body?: unknown) {
    super(message);
    this.name = "ApiError";
  }
}

export class ConflictError extends ApiError {
  constructor(public readonly currentEtag: string | null, body?: unknown) {
    super(412, "save conflict — another tab wrote first", body);
    this.name = "ConflictError";
  }
}

interface RequestOptions extends RequestInit {
  /** When true the response is returned alongside the parsed body so callers can inspect headers. */
  withResponse?: boolean;
}

async function request<T>(path: string, init: RequestOptions & { withResponse: true }): Promise<{ data: T; response: Response }>;
async function request<T>(path: string, init?: RequestOptions): Promise<T>;
async function request<T>(path: string, init: RequestOptions = {}): Promise<T | { data: T; response: Response }> {
  const headers = new Headers(init.headers);
  headers.set("X-Player-Id", getOrCreatePlayerId());
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let body: unknown = text;
    try { body = text ? JSON.parse(text) : undefined; } catch { /* keep raw text */ }
    if (res.status === 412) {
      const currentEtag = res.headers.get("ETag");
      throw new ConflictError(currentEtag, body);
    }
    throw new ApiError(res.status, `api ${path} → ${res.status}: ${text || res.statusText}`, body);
  }
  if (res.status === 204) {
    const empty = undefined as T;
    return init.withResponse ? { data: empty, response: res } : empty;
  }
  const data = (await res.json()) as T;
  return init.withResponse ? { data, response: res } : data;
}

export const api = {
  listSaves: () => request<{ saves: SaveSummary[] }>("/api/saves"),

  getSave: async (id: number): Promise<FullSave> => {
    const { data, response } = await request<FullSave>(`/api/saves/${id}`, { withResponse: true });
    const etag = response.headers.get("ETag");
    return etag ? { ...data, etag } : data;
  },

  createSave: async (name: string, state: GameState): Promise<{ id: number; createdAt: string; etag?: string }> => {
    const { data, response } = await request<{ id: number; createdAt: string }>("/api/saves", {
      method: "POST",
      body: JSON.stringify({ name, state }),
      withResponse: true,
    });
    const etag = response.headers.get("ETag");
    return etag ? { ...data, etag } : data;
  },

  /**
   * Persist `state` to slot `id`. If `etag` is provided, the server enforces
   * `If-Match` and rejects the write with `ConflictError` when another tab
   * (or device) has written in the meantime — letting the caller decide
   * whether to overwrite, reload, or warn.
   */
  updateSave: async (
    id: number,
    state: GameState,
    options?: { name?: string; etag?: string | null },
  ): Promise<UpdateResult> => {
    const headers = new Headers();
    if (options?.etag) headers.set("If-Match", options.etag);
    const body: Record<string, unknown> = { state };
    if (options?.name) body.name = options.name;
    const { data, response } = await request<UpdateResult>(`/api/saves/${id}`, {
      method: "PUT",
      headers,
      body: JSON.stringify(body),
      withResponse: true,
    });
    const etag = response.headers.get("ETag");
    return etag ? { ...data, etag } : data;
  },

  deleteSave: (id: number) =>
    request<{ id: number }>(`/api/saves/${id}`, { method: "DELETE" }),

  /** Anonymous-account endpoints. See apps/api/src/routes/players.ts. */
  player: {
    me: () => request<{ playerId: string; hasRecoveryCode: boolean }>("/api/player/me"),
    register: () => request<{ recoveryCode: string }>("/api/player/register", { method: "POST" }),
    recover: (code: string) =>
      request<{ playerId: string }>("/api/player/recover", {
        method: "POST",
        body: JSON.stringify({ code }),
      }),
  },
};
