import { datasetSchema, type Dataset } from "./data.schema";
import { fail, own, normalizePath } from "../../shared/utils";
export function validateDataset(value: unknown): Dataset {
  const parsed = datasetSchema.safeParse(value);
  if (!parsed.success)
    fail(
      "INVALID_DATASET",
      parsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("\n"),
    );
  const data = parsed.data;
  const fields = new Set<string>();
  for (const f of data.fields) {
    if (fields.has(f.key)) fail("INVALID_DATASET", `Повтор поля ${f.key}`);
    fields.add(f.key);
  }
  const ids = new Set<string>();
  for (const r of data.records) {
    if (!r.id.trim() || ids.has(r.id))
      fail("DUPLICATE_RECORD_ID", `Пустой или повторный ID ${r.id}`);
    ids.add(r.id);
    for (const f of data.fields) {
      const value = f.type === "asset" ? r.assets[f.key] : r.attributes[f.key];
      if (f.required && (value === undefined || value === null))
        fail("INVALID_DATASET", `${r.id}: обязательно поле ${f.key}`);
      if (
        value !== undefined &&
        value !== null &&
        f.type !== "asset" &&
        typeof value !== f.type
      )
        fail("INVALID_DATASET", `${r.id}: неверный тип ${f.key}`);
    }
    for (const [key, a] of Object.entries(r.assets)) {
      if (!own(r.assets, key)) continue;
      normalizePath(a.path);
    }
  }
  return data;
}
