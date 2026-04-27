import { defineStore } from "pinia";
import { ref } from "vue";
import { api, type SaveSummary } from "../lib/api.js";

export const useSavesStore = defineStore("saves", () => {
  const list = ref<SaveSummary[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);

  async function refresh() {
    loading.value = true;
    error.value = null;
    try {
      const res = await api.listSaves();
      list.value = res.saves;
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e);
    } finally {
      loading.value = false;
    }
  }

  async function remove(id: number) {
    await api.deleteSave(id);
    list.value = list.value.filter((s) => s.id !== id);
  }

  return { list, loading, error, refresh, remove };
});
