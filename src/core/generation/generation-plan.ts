import type { GenerationPlan } from "./generation.types";
import { uid, fail } from "../../shared/utils";
export function buildGenerationPlan(
  datasetId: string,
  recordIds: string[],
  templateIds: string[],
  revisions: Record<string, number>,
): GenerationPlan {
  if (!recordIds.length || !templateIds.length)
    fail("INVALID_VALUE", "Выбор записей и шаблонов пуст");
  const tasks: GenerationPlan["tasks"] = [];
  for (const templateId of templateIds) {
    const revision = revisions[templateId];
    if (!Number.isInteger(revision) || revision < 1)
      fail("TEMPLATE_REVISION_CONFLICT", "Отсутствует ожидаемая ревизия");
    for (const recordId of recordIds)
      tasks.push({ recordId, templateId, revision });
  }
  return { id: uid(), datasetId, tasks };
}
