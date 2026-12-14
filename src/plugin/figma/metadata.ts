import { META, LIMITS } from "../../shared/constants";
import { byteLength, fail } from "../../shared/utils";
import { templateSchema } from "../../core/templates/template.schema";
import type { Template } from "../../core/templates/template.types";
import type { GeneratedItem, Run } from "../../core/export/export.types";
import { z } from "../../shared/schema";
import { dataValue } from "../../core/data/data.schema";
const generatedSchema = z.object({
  schemaVersion: z.literal(1),
  runId: z.string(),
  recordId: z.string(),
  templateId: z.string(),
  revision: z.number(),
  templateName: z.string(),
  attributeSnapshot: z.record(z.string(), dataValue).optional(),
  exportTargetKeys: z.array(z.string()),
  rootNodeId: z.string(),
});
export function serialized(value: unknown): string {
  const text = JSON.stringify(value);
  if (byteLength(text) > LIMITS.metadataBytes)
    fail("INVALID_VALUE", "Метаданные превышают 90 КБ");
  return text;
}
export function readTemplate(node: SceneNode): Template {
  const raw = node.getPluginData(META.template);
  if (!raw) fail("TEMPLATE_NOT_FOUND", "Шаблон не зарегистрирован");
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    fail("INVALID_VALUE", "Повреждены метаданные шаблона");
  }
  const parsed = templateSchema.safeParse(data);
  if (!parsed.success)
    fail(
      "UNSUPPORTED_VERSION",
      "Неизвестная версия или повреждённая конфигурация шаблона",
    );
  return parsed.data;
}
export function saveTemplate(root: SceneNode, value: Template) {
  root.setPluginData(META.template, serialized(value));
}
export async function templates() {
  await figma.currentPage.loadAsync();
  const values: Template[] = [];
  const diagnostics: { code: string; message: string }[] = [];
  for (const node of figma.currentPage.findAll((n) =>
    Boolean(n.getPluginData(META.template)),
  )) {
    try {
      const value = readTemplate(node);
      if (value.nodeId !== node.id || values.some((t) => t.id === value.id))
        fail(
          "TARGET_DUPLICATE",
          `Копия шаблона ${node.name} требует отдельной регистрации`,
        );
      values.push(value);
    } catch (e) {
      diagnostics.push({
        code: "TEMPLATE_NOT_FOUND",
        message: e instanceof Error ? e.message : "Повреждённый шаблон",
      });
    }
  }
  return { templates: values, diagnostics };
}
export async function getTemplate(id: string) {
  const list = await templates();
  const value = list.templates.find((t) => t.id === id);
  if (!value) fail("TEMPLATE_NOT_FOUND", "Шаблон не найден");
  const node = await figma.getNodeByIdAsync(value.nodeId);
  if (!node || node.type === "DOCUMENT" || node.type === "PAGE")
    fail("TEMPLATE_NOT_FOUND", "Корень отсутствует");
  return { template: value, root: node };
}
export function checkRevision(template: Template, expected: number) {
  if (template.revision !== expected)
    fail("TEMPLATE_REVISION_CONFLICT", "Шаблон изменился. Обновите список");
}
export async function runs(): Promise<Run[]> {
  await figma.currentPage.loadAsync();
  const groups = new Map<string, GeneratedItem[]>();
  for (const n of figma.currentPage.findAll((n) =>
    Boolean(n.getPluginData(META.generated)),
  )) {
    try {
      const parsed = generatedSchema.safeParse(
        JSON.parse(n.getPluginData(META.generated)),
      );
      if (!parsed.success || parsed.data.rootNodeId !== n.id) continue;
      const item = parsed.data;
      const list = groups.get(item.runId) || [];
      list.push(item);
      groups.set(item.runId, list);
    } catch {
      continue;
    }
  }
  return [...groups].map(([runId, items]) => ({ runId, items }));
}
