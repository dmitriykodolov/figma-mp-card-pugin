import type { Binding } from "./binding.types";
import type { DataRecord } from "../data/data.types";
import { fail, own } from "../../shared/utils";
export function resolveBinding(record: DataRecord, binding: Binding) {
  const [scope, key] = binding.source.split(".");
  const source = scope === "assets" ? record.assets : record.attributes;
  if (!own(source, key) || source[key] === null) {
    if (binding.required)
      fail("FIELD_NOT_FOUND", `${record.id}: отсутствует ${binding.source}`);
    return undefined;
  }
  const value = source[key];
  validateValue(binding, value);
  return value;
}
export function validateValue(b: Binding, v: unknown) {
  switch (b.type) {
    case "TEXT":
      if (!["string", "number", "boolean"].includes(typeof v))
        fail("INVALID_VALUE", "TEXT требует скалярное значение");
      if (b.format && /[{}]/.test(b.format.split("{value}").join("")))
        fail("INVALID_VALUE", "Поддерживается только {value}");
      break;
    case "IMAGE":
      if (!v || typeof v !== "object" || !("path" in v))
        fail("INVALID_VALUE", "IMAGE требует ресурс");
      break;
    case "COLOR":
      if (typeof v !== "string" || !/^#[\da-f]{6}([\da-f]{2})?$/i.test(v))
        fail("INVALID_VALUE", "Цвет должен быть #RRGGBB или #RRGGBBAA");
      break;
    case "VISIBILITY":
      if (typeof v !== "boolean")
        fail("INVALID_VALUE", "VISIBILITY требует boolean");
      break;
    default:
      if (typeof v !== "number" || !Number.isFinite(v))
        fail("INVALID_VALUE", `${b.type} требует конечное число`);
      if ((b.type === "WIDTH" || b.type === "HEIGHT") && Number(v) <= 0)
        fail("INVALID_VALUE", "Размер должен быть положительным");
      if (b.type === "OPACITY" && (Number(v) < 0 || Number(v) > 1))
        fail("INVALID_VALUE", "Opacity должен быть от 0 до 1");
  }
}
