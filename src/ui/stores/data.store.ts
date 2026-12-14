import { defineStore } from "pinia";
import { ref, shallowRef } from "vue";
import type { Dataset } from "../../core/data/data.types";
import type { LoadedAsset } from "../services/asset-loader";
export const useDataStore = defineStore("data", () => {
  const dataset = ref<Dataset>();
  const assets = shallowRef<LoadedAsset[]>([]);
  return { dataset, assets };
});
