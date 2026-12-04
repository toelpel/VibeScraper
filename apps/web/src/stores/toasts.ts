import { defineStore } from "pinia";
import { ref } from "vue";

export type ToastKind = "info" | "celebrate" | "warn";

export interface Toast {
  id: number;
  kind: ToastKind;
  title?: string;
  message: string;
  icon?: string;
  /**
   * Optional stable key used by `set()` / `clear()`. Toasts with a key are
   * sticky — they stay visible until the same key is cleared (or replaced).
   * Used for state-condition alerts ("Aufzugsstau", "Brand", "Stromausfall")
   * that should remain visible *while* the condition holds, and disappear
   * the moment it ends — instead of repeatedly spawning short-lived toasts
   * that pile up on top of each other and obscure the HUD.
   *
   * Toasts pushed via `push()` are keyless and auto-dismiss via TTL like
   * before. This keeps existing call-sites unchanged.
   */
  key?: string;
}

let nextId = 1;

/** Most auto-dismissing toasts shown at once. */
const MAX_TRANSIENT = 3;

export const useToastStore = defineStore("toasts", () => {
  const list = ref<Toast[]>([]);
  // Track TTL timers per id so we can cancel them when a key is cleared
  // before its TTL would have fired (avoids a leaked timeout).
  const timers = new Map<number, ReturnType<typeof setTimeout>>();

  function push(t: Omit<Toast, "id">, ttlMs = 4500) {
    const id = nextId++;
    const toast: Toast = { id, ...t };
    // Cap the transient stack. A burst (six move-ins after dragging out a
    // row of condos) used to pile up into a column that covered the tower.
    // The oldest keyless toasts make room; sticky keyed alerts are exempt —
    // they describe a condition that still holds.
    const next = [...list.value, toast];
    let overflow = next.filter((x) => x.key === undefined).length - MAX_TRANSIENT;
    list.value = next.filter((x) => {
      if (overflow <= 0 || x.key !== undefined) return true;
      overflow--;
      const old = timers.get(x.id);
      if (old) {
        clearTimeout(old);
        timers.delete(x.id);
      }
      return false;
    });
    const timer = setTimeout(() => {
      list.value = list.value.filter((x) => x.id !== id);
      timers.delete(id);
    }, ttlMs);
    timers.set(id, timer);
  }

  function dismiss(id: number) {
    const timer = timers.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.delete(id);
    }
    list.value = list.value.filter((x) => x.id !== id);
  }

  /**
   * Upsert a sticky toast keyed by `key`. If a toast with this key already
   * exists, its message/title/etc. is updated in place (no flicker, no
   * duplicate cards). Sticky toasts don't auto-dismiss; only `clear(key)`
   * removes them.
   */
  function set(key: string, t: Omit<Toast, "id" | "key">) {
    const existing = list.value.find((x) => x.key === key);
    if (existing) {
      // Mutate in place so transition-group doesn't see it leave + re-enter.
      Object.assign(existing, { ...t, key });
      list.value = [...list.value]; // trigger reactivity for replaced array
      return;
    }
    const id = nextId++;
    list.value = [...list.value, { id, key, ...t }];
  }

  /** Remove the sticky toast (if any) with this key. No-op otherwise. */
  function clear(key: string) {
    const target = list.value.find((x) => x.key === key);
    if (!target) return;
    list.value = list.value.filter((x) => x.key !== key);
  }

  return { list, push, dismiss, set, clear };
});
