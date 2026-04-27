import { defineStore } from "pinia";
import { ref } from "vue";

export type ToastKind = "info" | "celebrate" | "warn";

export interface Toast {
  id: number;
  kind: ToastKind;
  title?: string;
  message: string;
  icon?: string;
}

let nextId = 1;

export const useToastStore = defineStore("toasts", () => {
  const list = ref<Toast[]>([]);

  function push(t: Omit<Toast, "id">, ttlMs = 4500) {
    const id = nextId++;
    const toast: Toast = { id, ...t };
    list.value = [...list.value, toast];
    setTimeout(() => {
      list.value = list.value.filter((x) => x.id !== id);
    }, ttlMs);
  }

  function dismiss(id: number) {
    list.value = list.value.filter((x) => x.id !== id);
  }

  return { list, push, dismiss };
});
