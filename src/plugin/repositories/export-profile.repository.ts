import { z } from "../../shared/schema";
import {
  profileSchema,
  type ExportProfile,
} from "../../core/export/export.schema";
import { fail } from "../../shared/utils";
const schema = z.object({
  schemaVersion: z.literal(1),
  profiles: z.array(profileSchema),
});
const key = "rcg.exportProfiles";
export async function listProfiles(): Promise<ExportProfile[]> {
  const raw = await figma.clientStorage.getAsync(key);
  if (raw === undefined) return [];
  const result = schema.safeParse(raw);
  if (!result.success)
    fail(
      "UNSUPPORTED_VERSION",
      "Профили повреждены или имеют неизвестную версию",
    );
  return result.data.profiles;
}
export async function saveProfile(
  profile: ExportProfile,
  expected: number | null,
) {
  const list = await listProfiles();
  const old = list.find((v) => v.id === profile.id);
  if ((old && old.revision !== expected) || (!old && expected !== null))
    fail("EXPORT_PROFILE_REVISION_CONFLICT", "Профиль изменился");
  const next = { ...profile, revision: (old?.revision || 0) + 1 };
  await figma.clientStorage.setAsync(key, {
    schemaVersion: 1,
    profiles: [...list.filter((v) => v.id !== profile.id), next],
  });
  return next;
}
export async function removeProfile(id: string, expected: number) {
  const list = await listProfiles();
  if (list.find((v) => v.id === id)?.revision !== expected)
    fail("EXPORT_PROFILE_REVISION_CONFLICT", "Профиль изменился");
  await figma.clientStorage.setAsync(key, {
    schemaVersion: 1,
    profiles: list.filter((v) => v.id !== id),
  });
  return {};
}
