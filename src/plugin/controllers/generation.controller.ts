import { buildGenerationPlan } from "../../core/generation/generation-plan";
import type { Payloads } from "../../shared/contracts/commands";
import type { Diagnostic } from "../../shared/contracts/events";
import type { GeneratedItem } from "../../core/export/export.types";
import { validateDataset } from "../../core/data/data.service";
import { resolveBinding } from "../../core/bindings/binding-resolver";
import { getTemplate, checkRevision, serialized } from "../figma/metadata";
import { indexTree, tree, descendant } from "../figma/nodes";
import { loadTextFonts } from "../figma/fonts";
import { compatible, property } from "../handlers/properties";
import { imageBinding } from "../handlers/image.handler";
import { META, LIMITS } from "../../shared/constants";
import { fail, diagnostic, normalizePath } from "../../shared/utils";
import { detectFormat, utf8 } from "../../core/data/asset-format";
import { validateSvg } from "../../core/data/svg-validator";
import {
  emit,
  startJob,
  progress,
  endJob,
  waitFor,
  checkCancel,
  yieldUI,
  type Job,
} from "../jobs";
export async function preflight(p: Payloads["PREFLIGHT"]) {
  const data = validateDataset(p.dataset);
  const plan = buildGenerationPlan(
    data.id,
    p.recordIds,
    p.templateIds,
    p.revisions,
  );
  const diagnostics: Diagnostic[] = [];
  const names = new Map<string, string>();
  const assets = new Map<string, Payloads["PREFLIGHT"]["assets"][number]>();
  for (const asset of p.assets) {
    const path = normalizePath(asset.path);
    if (assets.has(path)) fail("ASSET_INVALID", "Повторный путь ресурса");
    assets.set(path, asset);
  }
  if (
    new Set(p.recordIds).size !== p.recordIds.length ||
    new Set(p.templateIds).size !== p.templateIds.length
  )
    fail("INVALID_VALUE", "Повтор в выборе");
  for (const id of p.recordIds)
    if (!data.records.some((r) => r.id === id))
      fail("INVALID_DATASET", `Запись ${id} не найдена`);
  for (const templateId of p.templateIds) {
    const { template, root } = await getTemplate(templateId);
    names.set(template.id, template.name);
    checkRevision(template, p.revisions[templateId]);
    const index = indexTree(root);
    if (root.type === "COMPONENT")
      fail(
        "UNSUPPORTED_TARGET",
        "Для надёжного переноса ключей используйте Frame вместо Component",
      );
    for (const target of template.exportTargetKeys)
      if (!index.has(target)) fail("TARGET_MISSING", "Цель экспорта удалена");
    for (const b of template.bindings) {
      const node = index.get(b.targetKey);
      if (!node) fail("TARGET_MISSING", `Не найден ключ ${b.targetKey}`);
      if (node.id === root.id && ["POSITION_X", "POSITION_Y"].includes(b.type))
        fail(
          "UNSUPPORTED_TARGET",
          "Позиция корня задаётся областью результатов. Привяжите позицию вложенного слоя",
        );
      compatible(node, b);
      if (b.type === "TEXT" && node.type === "TEXT") await loadTextFonts(node);
      if (b.imageTarget === "GRAPHIC_CONTAINER") {
        for (const other of template.bindings) {
          const target = index.get(other.targetKey);
          if (
            other.id !== b.id &&
            target &&
            target.id !== node.id &&
            descendant(target, node)
          )
            fail("IMAGE_CONTAINER_CONFLICT", "Конфликт поддерева контейнера");
        }
        for (const child of tree(node).slice(1))
          if (
            child.getPluginData(META.template) ||
            template.exportTargetKeys.includes(child.getPluginData(META.target))
          )
            fail(
              "IMAGE_CONTAINER_CONFLICT",
              "В контейнере есть шаблон или цель экспорта",
            );
      }
      for (const record of data.records.filter((r) =>
        p.recordIds.includes(r.id),
      )) {
        try {
          const value = resolveBinding(record, b);
          if (value === undefined) {
            diagnostics.push({
              code: "FIELD_NOT_FOUND",
              severity: "warning",
              message: `${record.id}: исходное значение ${b.source} сохранится`,
              recordId: record.id,
              templateId,
              bindingId: b.id,
            });
            continue;
          }
          if (b.type === "IMAGE") {
            const path = normalizePath((value as { path: string }).path);
            const asset = assets.get(path);
            if (!asset) {
              if (b.required) fail("ASSET_MISSING", `Нет файла ${path}`);
              diagnostics.push({
                code: "ASSET_MISSING",
                severity: "warning",
                message: `Нет необязательного файла ${path}`,
                recordId: record.id,
                templateId,
                bindingId: b.id,
              });
              continue;
            }
            const declaredMime = (value as { mimeType?: string }).mimeType;
            if (declaredMime && declaredMime !== asset.mimeType)
              fail(
                "ASSET_INVALID",
                `${path}: MIME в Dataset не соответствует ресурсу`,
              );
            if (asset.format === "SVG" && b.imageTarget !== "GRAPHIC_CONTAINER")
              fail(
                "IMAGE_TARGET_INCOMPATIBLE",
                "SVG требует GRAPHIC_CONTAINER",
              );
            if (asset.format === "GIF" || asset.format === "WEBP") {
              if (asset.preparedFormat !== "PNG")
                fail("ASSET_INVALID", "GIF/WebP не подготовлен");
              diagnostics.push({
                code: "STATIC_FRAME",
                severity: "warning",
                message: `${path}: используется статический первый кадр`,
                recordId: record.id,
              });
            }
          }
        } catch (error) {
          diagnostics.push({
            ...diagnostic(error),
            severity: "error",
            recordId: record.id,
            templateId,
            bindingId: b.id,
          });
        }
      }
    }
    for (const record of data.records.filter((r) => p.recordIds.includes(r.id)))
      serialized({
        schemaVersion: 1,
        runId: "reserved-run-id",
        recordId: record.id,
        templateId,
        templateName: template.name,
        revision: template.revision,
        attributeSnapshot: record.attributes,
        exportTargetKeys: template.exportTargetKeys,
        rootNodeId: "reserved-root-id",
      });
  }
  return {
    tasks: plan.tasks.length,
    plan,
    diagnostics,
    examples: plan.tasks
      .slice(0, 5)
      .map((t) => `${t.recordId} · ${names.get(t.templateId)}`),
  };
}
async function requestAsset(
  job: Job,
  asset: Payloads["PREFLIGHT"]["assets"][number],
) {
  const pending = waitFor(job, asset.assetId, 45000);
  emit({
    type: "ASSET_REQUEST",
    jobId: job.id,
    payload: { assetId: asset.assetId },
  });
  const response = (await pending) as Payloads["ASSET_PROVIDE"];
  checkCancel(job);
  const expected = asset.preparedFormat || asset.format;
  const expectedMime = asset.preparedFormat ? "image/png" : asset.mimeType;
  if (
    response.format !== expected ||
    response.mimeType !== expectedMime ||
    response.bytes.length !== (asset.preparedByteLength || asset.byteLength) ||
    response.bytes.length > LIMITS.assetBytes ||
    detectFormat(response.bytes) !== expected
  )
    fail("ASSET_INVALID", "Ресурс не соответствует manifest");
  if (expected === "SVG") validateSvg(utf8(response.bytes));
  return response.bytes;
}
export async function begin(
  p: Payloads["GENERATION_START"],
  requestId: string,
) {
  const check = await preflight(p);
  if (check.diagnostics.some((d) => d.severity === "error"))
    fail("INVALID_DATASET", check.diagnostics.map((d) => d.message).join("\n"));
  if (check.diagnostics.length && !p.warningsConfirmed)
    fail("INVALID_VALUE", "Подтвердите предупреждения preflight");
  const job = startJob();
  emit({
    type: "JOB_STARTED",
    requestId,
    jobId: job.id,
    payload: { total: check.tasks },
  });
  void execute(job, p, check.tasks);
}
async function execute(
  job: Job,
  p: Payloads["GENERATION_START"],
  total: number,
) {
  const results: {
    recordId: string;
    templateId: string;
    rootNodeId?: string;
    error?: ReturnType<typeof diagnostic>;
  }[] = [];
  let fatal: ReturnType<typeof diagnostic> | undefined;
  let x =
    Math.max(0, ...figma.currentPage.children.map((n) => n.x + n.width)) + 160;
  let y = 0;
  const cache = new Map<string, Uint8Array>();
  try {
    for (const templateId of p.templateIds) {
      for (const recordId of p.recordIds) {
        checkCancel(job);
        let clone: SceneNode | undefined;
        const temporary: { cleanup(): void }[] = [];
        try {
          const { template, root } = await getTemplate(templateId);
          checkRevision(template, p.revisions[templateId]);
          const record = p.dataset.records.find((r) => r.id === recordId)!;
          const assets = new Map<string, Uint8Array>();
          for (const b of template.bindings.filter((b) => b.type === "IMAGE")) {
            const value = resolveBinding(record, b) as
              { path: string } | undefined;
            if (!value) continue;
            const asset = p.assets.find((a) => a.path === value.path);
            if (!asset) {
              if (b.required) fail("ASSET_MISSING", value.path);
              continue;
            }
            let bytes = cache.get(asset.assetId);
            if (!bytes) {
              bytes = await requestAsset(job, asset);
              while (
                [...cache.values()].reduce(
                  (sum, value) => sum + value.length,
                  0,
                ) +
                  bytes.length >
                  LIMITS.assetCacheBytes &&
                cache.size
              ) {
                cache.delete(cache.keys().next().value!);
              }
              cache.set(asset.assetId, bytes);
            }
            assets.set(b.id, bytes);
            if (
              [...new Set(assets.values())].reduce(
                (sum, value) => sum + value.length,
                0,
              ) > LIMITS.taskAssetBytes
            )
              fail("ASSET_INVALID", "Ресурсы одной задачи превышают 128 МБ");
          }
          checkCancel(job);
          clone = root.clone();
          figma.currentPage.appendChild(clone);
          for (const node of tree(clone)) node.setPluginData(META.template, "");
          const index = indexTree(clone);
          const order = {
            TEXT: 0,
            COLOR: 0,
            WIDTH: 1,
            HEIGHT: 1,
            IMAGE: 2,
            POSITION_X: 3,
            POSITION_Y: 3,
            VISIBILITY: 4,
            OPACITY: 4,
          };
          for (const b of [...template.bindings].sort(
            (a, b) => order[a.type] - order[b.type],
          )) {
            checkCancel(job);
            const value = resolveBinding(record, b);
            if (value === undefined) continue;
            const node = index.get(b.targetKey);
            if (!node) fail("TARGET_MISSING", "Ключ потерян при клонировании");
            if (b.type === "IMAGE") {
              const bytes = assets.get(b.id);
              if (!bytes) continue;
              const operation = imageBinding(node, b, bytes);
              if (operation) {
                temporary.push(operation);
                await operation.finish();
              }
            } else await property(node, b, value);
          }
          checkCancel(job);
          clone.x = x;
          clone.y = y;
          clone.name = `${recordId} · ${template.name}`;
          const item: GeneratedItem = {
            schemaVersion: 1,
            runId: job.id,
            recordId,
            templateId,
            revision: template.revision,
            templateName: template.name,
            attributeSnapshot: record.attributes,
            exportTargetKeys: template.exportTargetKeys,
            rootNodeId: clone.id,
          };
          clone.setPluginData(META.generated, serialized(item));
          results.push({ recordId, templateId, rootNodeId: clone.id });
          y += clone.height + 120;
          if (y > 20000) {
            x += clone.width + 160;
            y = 0;
          }
          figma.commitUndo();
        } catch (error) {
          for (const operation of temporary)
            try {
              operation.cleanup();
            } catch {
              /* clone cleanup below */
            }
          let residue: string | undefined;
          if (clone && !clone.removed)
            try {
              clone.remove();
            } catch {
              residue = clone.id;
            }
          const detail = diagnostic(error);
          if (residue)
            detail.message += ` Не удалось удалить остаточный узел ${residue}`;
          if (job.cancelled && !residue) break;
          results.push({
            recordId,
            templateId,
            rootNodeId: residue,
            error: detail,
          });
        }
        progress(job, {
          total,
          processed: results.length,
          succeeded: results.filter((r) => !r.error).length,
          failed: results.filter((r) => r.error).length,
        });
        await yieldUI();
      }
      if (job.cancelled) break;
    }
  } catch (error) {
    fatal = diagnostic(error);
  } finally {
    cache.clear();
    const succeeded = results.filter((r) => !r.error).length;
    endJob(job, {
      kind: "generation",
      status: job.cancelled
        ? "CANCELLED"
        : fatal
          ? "FAILED"
          : succeeded === total
            ? "COMPLETED"
            : succeeded
              ? "PARTIAL"
              : "FAILED",
      results,
      error: fatal,
    });
  }
}
