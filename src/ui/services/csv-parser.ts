import Papa from "papaparse";
import type { DataField, Dataset, DataValue } from "../../core/data/data.types";
import { validateDataset } from "../../core/data/data.service";
import { fieldKey } from "../../core/data/data.schema";
import { fail, uid } from "../../shared/utils";
export interface CsvPreview {
  headers: string[];
  rows: string[][];
}
export function parseCsv(text: string): CsvPreview {
  const parsed = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), {
    skipEmptyLines: "greedy",
  });
  if (parsed.errors.length)
    fail(
      "INVALID_DATASET",
      parsed.errors
        .map((e) => `Строка ${(e.row ?? 0) + 1}: ${e.message}`)
        .join("\n"),
    );
  const [headers, ...rows] = parsed.data;
  if (!headers?.length || new Set(headers).size !== headers.length)
    fail("INVALID_DATASET", "Пустые или повторные заголовки");
  for (const h of headers) fieldKey.parse(h);
  for (let i = 0; i < rows.length; i++)
    if (rows[i].length !== headers.length)
      fail(
        "INVALID_DATASET",
        `Строка ${i + 2}: число полей отличается от заголовка`,
      );
  return { headers, rows };
}
export function csvDataset(
  preview: CsvPreview,
  fields: DataField[],
  idKey: string,
  keepEmpty = false,
): Dataset {
  const idIndex = preview.headers.indexOf(idKey);
  if (idIndex < 0) fail("INVALID_DATASET", "Выберите столбец ID");
  const records = preview.rows.map((row, index) => {
    const attributes: Record<string, DataValue> = Object.create(null);
    const assets: Dataset["records"][number]["assets"] = Object.create(null);
    for (let i = 0; i < fields.length; i++) {
      const f = fields[i],
        raw = row[i];
      if (f.type === "asset") {
        if (raw !== "") assets[f.key] = { path: raw };
        continue;
      }
      let value: DataValue = raw;
      if (raw === "" && !(keepEmpty && f.type === "string")) value = null;
      else if (f.type === "number") {
        if (
          !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw) ||
          !Number.isFinite(Number(raw))
        )
          fail(
            "INVALID_DATASET",
            `Строка ${index + 2}, ${f.key}: неверное число`,
          );
        value = Number(raw);
      } else if (f.type === "boolean") {
        if (!["true", "false"].includes(raw))
          fail(
            "INVALID_DATASET",
            `Строка ${index + 2}, ${f.key}: ожидается true/false`,
          );
        value = raw === "true";
      }
      attributes[f.key] = value;
    }
    return { id: row[idIndex], attributes, assets };
  });
  return validateDataset({ id: uid(), name: "CSV", fields, records });
}
