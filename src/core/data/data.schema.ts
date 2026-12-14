import { z } from "../../shared/schema";
export const fieldKey = z
  .string()
  .min(1)
  .refine(
    (k) =>
      !/[.\u0000-\u001f]/.test(k) &&
      !["__proto__", "prototype", "constructor"].includes(k),
    "Недопустимый ключ поля",
  );
export const dataValue = z.union([
  z.string(),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);
const datasetObjectSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  fields: z.array(
    z.object({
      key: fieldKey,
      label: z.string(),
      type: z.enum(["string", "number", "boolean", "asset"]),
      required: z.boolean(),
    }),
  ),
  records: z.array(
    z.object({
      id: z.string().min(1),
      attributes: z.record(fieldKey, dataValue),
      assets: z.record(
        fieldKey,
        z.object({ path: z.string().min(1), mimeType: z.string().optional() }),
      ),
    }),
  ),
});
export const datasetSchema = z.preprocess((value, ctx) => {
  function safe(input: unknown): boolean {
    if (!input || typeof input !== "object") return true;
    for (const key of Object.keys(input)) {
      if (["__proto__", "prototype", "constructor"].includes(key)) return false;
      if (!safe((input as Record<string, unknown>)[key])) return false;
    }
    return true;
  }
  if (!safe(value)) {
    ctx.addIssue({ code: "custom", message: "Зарезервированный ключ объекта" });
    return z.NEVER;
  }
  return value;
}, datasetObjectSchema);
export type Dataset = z.infer<typeof datasetSchema>;
export type DataRecord = Dataset["records"][number];
export type DataField = Dataset["fields"][number];
export type DataValue = z.infer<typeof dataValue>;
