import type { DataValue } from "../data/data.types";
import { fail, normalizePath, own } from "../../shared/utils";
export function outputPath(
  pattern: string,
  values: Record<string, DataValue>,
  suffix: string,
): string {
  if (/[/\\\u0000-\u001f]/.test(suffix))
    fail("EXPORT_NAME_COLLISION", "Недопустимый суффикс");
  const name = pattern.replace(/\{([^{}]+)\}/g, (_, key: string) => {
    if (!own(values, key) || values[key] === null)
      fail("FIELD_NOT_FOUND", `Отсутствует токен ${key}`);
    return String(values[key]).replace(/[/\\:*?"<>|]/g, "_");
  });
  if (/[{}]/.test(name)) fail("INVALID_VALUE", "Некорректный шаблон имени");
  const ext = String(values.ext);
  if (!name.toLowerCase().endsWith(`.${ext}`))
    fail("INVALID_VALUE", "Имя должно заканчиваться расширением формата");
  const withSuffix = name.slice(0, -ext.length - 1) + suffix + "." + ext;
  const path = normalizePath(withSuffix);
  for (const segment of path.split("/"))
    if (
      /[<>:"|?*]/.test(segment) ||
      /[. ]$/.test(segment) ||
      /^(con|prn|aux|nul|com[1-9]|lpt[1-9])([.]|$)/i.test(segment)
    )
      fail("EXPORT_NAME_COLLISION", "Недопустимый сегмент пути");
  if (path.toLowerCase() === "manifest.json")
    fail("EXPORT_NAME_COLLISION", "Имя manifest.json зарезервировано");
  return path;
}
export function uniquePaths(paths: string[]) {
  const seen = new Set<string>();
  for (const path of paths) {
    const key = path.normalize("NFC").toLowerCase();
    if (seen.has(key)) fail("EXPORT_NAME_COLLISION", `Повтор пути ${path}`);
    seen.add(key);
  }
}
