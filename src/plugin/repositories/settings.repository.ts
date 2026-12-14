import { z } from "../../shared/schema";
import { fail } from "../../shared/utils";
export const settingsSchema = z.object({
  schemaVersion: z.literal(1),
  lastTab: z.number().int().min(0).max(4),
});
export type Settings = z.infer<typeof settingsSchema>;
const key = "rcg.settings";
export async function readSettings(): Promise<Settings> {
  const raw = await figma.clientStorage.getAsync(key);
  if (raw === undefined) return { schemaVersion: 1, lastTab: 0 };
  const parsed = settingsSchema.safeParse(raw);
  if (!parsed.success)
    fail("UNSUPPORTED_VERSION", "Неизвестная версия пользовательских настроек");
  return parsed.data;
}
export async function saveSettings(value: Settings) {
  await readSettings();
  await figma.clientStorage.setAsync(key, value);
  return value;
}
