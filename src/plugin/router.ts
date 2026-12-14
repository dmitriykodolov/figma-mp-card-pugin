import { parseCommand } from "../shared/contracts/commands";
import { fail, diagnostic } from "../shared/utils";
import * as templates from "./controllers/template.controller";
import * as generation from "./controllers/generation.controller";
import * as exporting from "./controllers/export.controller";
import {
  listProfiles,
  saveProfile,
  removeProfile,
} from "./repositories/export-profile.repository";
import { readSettings, saveSettings } from "./repositories/settings.repository";
import { selection } from "./figma/selection";
import { runs } from "./figma/metadata";
import { scene } from "./figma/nodes";
import { emit, idle, cancelJob, deliver } from "./jobs";
let handling = false;
export async function route(raw: unknown) {
  let acquired = false;
  let requestId =
    typeof raw === "object" &&
    raw !== null &&
    "requestId" in raw &&
    typeof raw.requestId === "string"
      ? raw.requestId
      : undefined;
  try {
    if (
      typeof raw === "object" &&
      raw !== null &&
      "version" in raw &&
      raw.version !== 1
    )
      fail("UNSUPPORTED_VERSION", "Неизвестная версия протокола");
    const command = parseCommand(raw);
    requestId = command.requestId;
    if (handling) fail("JOB_BUSY", "Предыдущая команда обрабатывается");
    handling = true;
    acquired = true;
    const c = command;
    const read = [
      "INIT",
      "SELECTION_GET",
      "TEMPLATE_LIST",
      "TEMPLATE_GET",
      "RUN_LIST",
      "EXPORT_PROFILE_LIST",
      "ASSET_PROVIDE",
      "EXPORT_ACK",
      "GENERATION_CANCEL",
      "EXPORT_CANCEL",
    ];
    if (!read.includes(c.type)) idle();
    let result: unknown;
    switch (c.type) {
      case "INIT":
        result = {
          version: 1,
          selection: selection(),
          settings: await readSettings(),
          capabilities: { currentPageOnly: true },
        };
        break;
      case "SETTINGS_SAVE":
        result = await saveSettings(c.payload.settings);
        break;
      case "SELECTION_GET":
        result = selection();
        break;
      case "TEMPLATE_LIST":
        result = await templates.templates();
        break;
      case "TEMPLATE_GET":
        result = await templates.get(c.payload.templateId);
        break;
      case "TEMPLATE_TARGET_KEY_SET":
        result = await templates.assignKey(c.payload);
        break;
      case "TEMPLATE_REGISTER":
        result = await templates.register(c.payload);
        break;
      case "TEMPLATE_UPDATE":
        result = await templates.update(c.payload);
        break;
      case "TEMPLATE_REMOVE":
        result = await templates.remove(c.payload);
        break;
      case "BINDING_SAVE":
        result = await templates.saveBinding(c.payload);
        break;
      case "BINDING_REMOVE":
        result = await templates.removeBinding(c.payload);
        break;
      case "PREFLIGHT":
        result = await generation.preflight(c.payload);
        break;
      case "GENERATION_START":
        await generation.begin(c.payload, requestId);
        return;
      case "ASSET_PROVIDE":
        result = deliver(c.payload.jobId, c.payload.assetId, c.payload);
        break;
      case "GENERATION_CANCEL":
      case "EXPORT_CANCEL":
        result = cancelJob(c.payload.jobId);
        break;
      case "RUN_LIST":
        result = await exporting.listRuns();
        break;
      case "RUN_REMOVE": {
        if (!c.payload.confirmed)
          fail("INVALID_VALUE", "Требуется подтверждение удаления");
        const run = (await runs()).find((r) => r.runId === c.payload.runId);
        if (!run) fail("INVALID_VALUE", "Запуск не найден");
        const removed: string[] = [],
          failed: string[] = [];
        for (const item of run.items) {
          try {
            const node = await scene(item.rootNodeId);
            node.remove();
            removed.push(item.rootNodeId);
          } catch {
            failed.push(item.rootNodeId);
          }
        }
        result = { removed, failed };
        break;
      }
      case "EXPORT_PROFILE_LIST":
        result = await listProfiles();
        break;
      case "EXPORT_PROFILE_SAVE":
        result = await saveProfile(
          c.payload.profile,
          c.payload.expectedRevision,
        );
        break;
      case "EXPORT_PROFILE_REMOVE":
        result = await removeProfile(
          c.payload.profileId,
          c.payload.expectedRevision,
        );
        break;
      case "EXPORT_PREFLIGHT":
        result = await exporting.plan(c.payload);
        break;
      case "EXPORT_START":
        await exporting.begin(c.payload, requestId);
        return;
      case "EXPORT_ACK":
        result = deliver(
          c.payload.jobId,
          c.payload.fileId,
          c.payload.result,
          true,
        );
        break;
    }
    emit({ type: "RESULT", requestId, payload: result });
  } catch (error) {
    const detail = diagnostic(error);
    emit({
      type: "ERROR",
      requestId,
      payload: {
        ...detail,
        code:
          detail.code === "INTERNAL_ERROR" ? "INVALID_MESSAGE" : detail.code,
      },
    });
  } finally {
    if (acquired) handling = false;
  }
}
