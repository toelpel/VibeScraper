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
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("X-Player-Id", getOrCreatePlayerId());
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`api ${path} → ${res.status}: ${body || res.statusText}`);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  listSaves: () => request<{ saves: SaveSummary[] }>("/api/saves"),
  getSave: (id: number) => request<FullSave>(`/api/saves/${id}`),
  createSave: (name: string, state: GameState) =>
    request<{ id: number; createdAt: string }>("/api/saves", {
      method: "POST",
      body: JSON.stringify({ name, state }),
    }),
  updateSave: (id: number, state: GameState, name?: string) =>
    request<{ id: number }>(`/api/saves/${id}`, {
      method: "PUT",
      body: JSON.stringify({ state, ...(name ? { name } : {}) }),
    }),
  deleteSave: (id: number) =>
    request<{ id: number }>(`/api/saves/${id}`, { method: "DELETE" }),
};
