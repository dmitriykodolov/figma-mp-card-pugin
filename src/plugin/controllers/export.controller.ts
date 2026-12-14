import type { Payloads } from "../../shared/contracts/commands";
import type {
  ExportTarget,
  ExportFileResult,
} from "../../core/export/export.types";
import { validateDataset } from "../../core/data/data.service";
import { outputPath, uniquePaths } from "../../core/export/naming";
import { runs } from "../figma/metadata";
import { scene, indexTree } from "../figma/nodes";
import { uid, fail, diagnostic } from "../../shared/utils";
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
export async function plan(p: Payloads["EXPORT_PREFLIGHT"]) {
  if (
    p.profileSnapshot &&
    JSON.stringify(p.profileSnapshot.settings) !== JSON.stringify(p.settings)
  )
    fail(
      "EXPORT_INVALID_SETTINGS",
      "Snapshot профиля не соответствует настройкам",
    );
  const run = (await runs()).find((r) => r.runId === p.runId);
  if (!run) fail("INVALID_VALUE", "Запуск не найден");
  if (p.settings.format === "WEBP" && !p.capabilities.webp)
    fail("EXPORT_UNSUPPORTED_CODEC", "WebP encoder недоступен");
  const fallback = p.fallbackDataset
    ? validateDataset(p.fallbackDataset)
    : undefined;
  const targets: ExportTarget[] = [];
  const sources: { recordId: string; source: string; attributes: unknown }[] =
    [];
  const selected = new Set(p.targets);
  for (const item of run.items) {
    const root = await scene(item.rootNodeId);
    const index = indexTree(root);
    const attributes =
      item.attributeSnapshot ??
      fallback?.records.find((r) => r.id === item.recordId)?.attributes;
    sources.push({
      recordId: item.recordId,
      source: item.attributeSnapshot
        ? "snapshot"
        : attributes
          ? "fallbackDataset"
          : "none",
      attributes: Object.fromEntries(
        [...p.settings.naming.matchAll(/\{attributes\.([^}]+)\}/g)].map((m) => [
          m[1],
          attributes?.[m[1]],
        ]),
      ),
    });
    for (const key of item.exportTargetKeys) {
      const node = index.get(key);
      if (!node) fail("TARGET_MISSING", `Не найдена цель ${key}`);
      if (!selected.has(node.id)) continue;
      selected.delete(node.id);
      const values: Record<string, string | number | boolean | null> = {
        "record.id": item.recordId,
        "template.name": item.templateName,
        "frame.name": node.name,
        index: targets.length + 1,
        ext: p.settings.format.toLowerCase(),
      };
      for (const [key, value] of Object.entries(attributes || {}))
        values[`attributes.${key}`] = value;
      let dimensions: { estimatedWidth?: number; estimatedHeight?: number } =
        {};
      if ("size" in p.settings) {
        const size = p.settings.size;
        const bounds =
          (p.settings.useAbsoluteBounds
            ? node.absoluteBoundingBox
            : "absoluteRenderBounds" in node
              ? node.absoluteRenderBounds
              : node.absoluteBoundingBox) || node.absoluteBoundingBox;
        const w = bounds?.width || node.width,
          h = bounds?.height || node.height;
        if (size.type === "EXACT")
          dimensions = {
            estimatedWidth: size.width,
            estimatedHeight: size.height,
          };
        else {
          const scale =
            size.type === "SCALE"
              ? size.value
              : size.type === "WIDTH"
                ? size.value / w
                : size.value / h;
          dimensions = {
            estimatedWidth: Math.round(w * scale),
            estimatedHeight: Math.round(h * scale),
          };
        }
      }
      targets.push({
        ...dimensions,
        fileId: uid(),
        nodeId: node.id,
        recordId: item.recordId,
        templateId: item.templateId,
        path: outputPath(p.settings.naming, values, p.settings.suffix),
      });
    }
  }
  if (new Set(p.targets).size !== p.targets.length)
    fail("EXPORT_NAME_COLLISION", "Цель выбрана повторно");
  if (selected.size)
    fail("TARGET_MISSING", "Выбранные цели не принадлежат запуску");
  if (!targets.length) fail("INVALID_VALUE", "Выберите экспортные цели");
  uniquePaths(targets.map((t) => t.path));
  return {
    targets,
    attributeSources: sources,
    fallbackDatasetId: fallback?.id,
  };
}
export async function listRuns() {
  const list = await runs();
  return await Promise.all(
    list.map(async (run) => {
      const targets: { nodeId: string; name: string; recordId: string }[] = [];
      for (const item of run.items) {
        const root = await scene(item.rootNodeId);
        const index = indexTree(root);
        for (const key of item.exportTargetKeys) {
          const node = index.get(key);
          if (node)
            targets.push({
              nodeId: node.id,
              name: node.name,
              recordId: item.recordId,
            });
        }
      }
      return { ...run, targets };
    }),
  );
}
export async function begin(p: Payloads["EXPORT_START"], requestId: string) {
  const frozen = await plan(p);
  const job = startJob();
  emit({
    type: "JOB_STARTED",
    requestId,
    jobId: job.id,
    payload: { total: frozen.targets.length },
  });
  void execute(job, p, frozen);
}
async function execute(
  job: Job,
  p: Payloads["EXPORT_START"],
  frozen: Awaited<ReturnType<typeof plan>>,
) {
  const results: ExportFileResult[] = [];
  try {
    for (const target of frozen.targets) {
      if (job.cancelled) break;
      let result: ExportFileResult;
      try {
        checkCancel(job);
        const node = await scene(target.nodeId);
        if (!("exportAsync" in node))
          fail("UNSUPPORTED_TARGET", "Узел не экспортируется");
        const s = p.settings;
        const common = {
          colorProfile: s.colorProfile,
          contentsOnly: s.contentsOnly,
          useAbsoluteBounds: s.useAbsoluteBounds,
        };
        let native: ExportSettings;
        if (s.format === "SVG")
          native = {
            ...common,
            format: "SVG",
            svgOutlineText: s.svgOutlineText,
            svgIdAttribute: s.svgIdAttribute,
          };
        else if (s.format === "PDF") native = { ...common, format: "PDF" };
        else
          native = {
            ...common,
            format: "PNG",
            constraint:
              s.size.type === "EXACT"
                ? {
                    type: "SCALE",
                    value: Math.max(
                      s.size.width / node.width,
                      s.size.height / node.height,
                    ),
                  }
                : s.size,
          };
        const bytes = await node.exportAsync(native);
        checkCancel(job);
        const pending = waitFor(job, target.fileId, 90000);
        emit({
          type: "EXPORT_FILE",
          jobId: job.id,
          payload: { target, bytes, settings: s },
        });
        result = (await pending) as ExportFileResult;
        for (const field of [
          "fileId",
          "recordId",
          "templateId",
          "nodeId",
          "path",
        ] as const)
          if (result[field] !== target[field])
            fail("INVALID_MESSAGE", "ACK не соответствует цели");
        if (result.status === "SUCCESS") {
          if (
            !result.outputBytes ||
            !Number.isSafeInteger(result.outputBytes) ||
            (s.limit && result.outputBytes > s.limit.maxBytes)
          )
            fail("EXPORT_FAILED", "ACK содержит недопустимый размер файла");
          if (
            "processing" in s &&
            (!result.width ||
              !result.height ||
              (s.size.type === "EXACT" &&
                (result.width !== s.size.width ||
                  result.height !== s.size.height)))
          )
            fail("EXPORT_FAILED", "ACK содержит недопустимую геометрию");
        }
        if ("processing" in s && result.status === "SUCCESS") {
          if (
            !Number.isInteger(result.width) ||
            !Number.isInteger(result.height)
          )
            fail("EXPORT_FAILED", "ACK содержит дробные размеры");
          if (
            s.format !== "PNG" &&
            (!Number.isInteger(result.appliedQuality) ||
              result.appliedQuality! < s.processing.minQuality ||
              result.appliedQuality! > s.processing.quality)
          )
            fail("EXPORT_FAILED", "ACK содержит недопустимое качество");
          if (s.size.type !== "EXACT" && result.resized) {
            if (
              !s.processing.resize.allowed ||
              result.width! < (s.processing.resize.minWidth || 1) ||
              result.height! < (s.processing.resize.minHeight || 1)
            )
              fail("EXPORT_FAILED", "ACK нарушает ограничения уменьшения");
          }
        }
        result.sourceBytes = bytes.length;
      } catch (error) {
        result = {
          ...target,
          status: job.cancelled ? "CANCELLED" : "FAILED",
          ...diagnostic(error),
          errorCode: diagnostic(error).code,
        };
      }
      results.push(result);
      progress(job, {
        total: frozen.targets.length,
        processed: results.length,
        succeeded: results.filter((r) => r.status === "SUCCESS").length,
        failed: results.filter((r) => r.status === "FAILED").length,
      });
      if (result.status === "FAILED" && p.settings.failurePolicy === "STOP")
        break;
      await yieldUI();
    }
  } finally {
    for (const target of frozen.targets)
      if (!results.some((r) => r.fileId === target.fileId))
        results.push({
          ...target,
          status: "CANCELLED",
          errorCode: job.cancelled ? "JOB_CANCELLED" : "EXPORT_FAILED",
          message: "Цель не обработана",
        });
    const succeeded = results.filter((r) => r.status === "SUCCESS").length;
    endJob(job, {
      kind: "export",
      schemaVersion: 1,
      jobId: job.id,
      profileSnapshot: p.profileSnapshot || {
        schemaVersion: 1,
        id: "session",
        name: "Экспорт",
        revision: 1,
        settings: p.settings,
      },
      attributeSources: frozen.attributeSources,
      fallbackDatasetId: frozen.fallbackDatasetId,
      status: job.cancelled
        ? "CANCELLED"
        : succeeded === results.length
          ? "COMPLETED"
          : succeeded
            ? "PARTIAL"
            : "FAILED",
      results,
    });
  }
}
