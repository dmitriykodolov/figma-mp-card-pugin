import { z } from "../schema";
import { datasetSchema } from "../../core/data/data.schema";
import { bindingSchema } from "../../core/bindings/binding.schema";
import {
  exportSettingsSchema,
  profileSchema,
} from "../../core/export/export.schema";
const ids = z.array(z.string()).min(1);
const manifestEntry = z.object({
  assetId: z.string(),
  path: z.string(),
  format: z.enum(["PNG", "JPEG", "GIF", "WEBP", "SVG"]),
  mimeType: z.string(),
  byteLength: z.number().int().positive(),
  preparedFormat: z.literal("PNG").optional(),
  preparedByteLength: z.number().int().positive().optional(),
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
});
export type AssetManifestEntry = z.infer<typeof manifestEntry>;
const generation = z.object({
  dataset: datasetSchema,
  recordIds: ids,
  templateIds: ids,
  revisions: z.record(z.string(), z.number().int()),
  assets: z.array(manifestEntry),
  warningsConfirmed: z.boolean(),
});
const exporting = z.object({
  runId: z.string(),
  targets: ids,
  settings: exportSettingsSchema,
  profileSnapshot: profileSchema.optional(),
  fallbackDataset: datasetSchema.optional(),
  capabilities: z.object({ webp: z.boolean() }),
});
const payloads = {
  INIT: z.object({}),
  SETTINGS_SAVE: z.object({
    settings: z.object({
      schemaVersion: z.literal(1),
      lastTab: z.number().int().min(0).max(4),
    }),
  }),
  SELECTION_GET: z.object({}),
  TEMPLATE_LIST: z.object({}),
  TEMPLATE_GET: z.object({ templateId: z.string() }),
  TEMPLATE_TARGET_KEY_SET: z.object({
    templateId: z.string(),
    expectedRevision: z.number(),
    nodeId: z.string(),
    reassign: z.boolean(),
  }),
  TEMPLATE_REGISTER: z.object({ nodeId: z.string(), name: z.string().min(1) }),
  TEMPLATE_UPDATE: z.object({
    templateId: z.string(),
    expectedRevision: z.number(),
    name: z.string().min(1),
    exportTargetKeys: z.array(z.string()),
  }),
  TEMPLATE_REMOVE: z.object({
    templateId: z.string(),
    expectedRevision: z.number(),
  }),
  BINDING_SAVE: z.object({
    templateId: z.string(),
    expectedRevision: z.number(),
    nodeId: z.string(),
    binding: bindingSchema,
    replaceContents: z.boolean().default(false),
  }),
  BINDING_REMOVE: z.object({
    templateId: z.string(),
    expectedRevision: z.number(),
    bindingId: z.string(),
  }),
  PREFLIGHT: generation,
  GENERATION_START: generation,
  GENERATION_CANCEL: z.object({ jobId: z.string() }),
  ASSET_PROVIDE: z.object({
    jobId: z.string(),
    assetId: z.string(),
    format: z.string(),
    mimeType: z.string(),
    bytes: z.instanceof(Uint8Array),
  }),
  RUN_LIST: z.object({}),
  RUN_REMOVE: z.object({ runId: z.string(), confirmed: z.boolean() }),
  EXPORT_PROFILE_LIST: z.object({}),
  EXPORT_PROFILE_SAVE: z.object({
    profile: profileSchema,
    expectedRevision: z.number().nullable(),
  }),
  EXPORT_PROFILE_REMOVE: z.object({
    profileId: z.string(),
    expectedRevision: z.number(),
  }),
  EXPORT_PREFLIGHT: exporting,
  EXPORT_START: exporting,
  EXPORT_ACK: z.object({
    jobId: z.string(),
    fileId: z.string(),
    result: z.object({
      fileId: z.string(),
      recordId: z.string(),
      templateId: z.string(),
      nodeId: z.string(),
      path: z.string(),
      status: z.enum(["SUCCESS", "FAILED", "CANCELLED"]),
      sourceBytes: z.number().optional(),
      outputBytes: z.number().optional(),
      width: z.number().optional(),
      height: z.number().optional(),
      appliedQuality: z.number().optional(),
      attempts: z.number().optional(),
      resized: z.boolean().optional(),
      errorCode: z.string().optional(),
      message: z.string().optional(),
    }),
  }),
  EXPORT_CANCEL: z.object({ jobId: z.string() }),
};
export type CommandType = keyof typeof payloads;
export type Payloads = { [K in CommandType]: z.infer<(typeof payloads)[K]> };
export type Command = {
  [K in CommandType]: {
    version: 1;
    requestId: string;
    type: K;
    payload: Payloads[K];
  };
}[CommandType];
export function parseCommand(raw: unknown): Command {
  const envelope = z
    .object({
      version: z.literal(1),
      requestId: z.string().min(1),
      type: z.enum(Object.keys(payloads) as [CommandType, ...CommandType[]]),
      payload: z.unknown(),
    })
    .parse(raw);
  return {
    ...envelope,
    payload: payloads[envelope.type].parse(envelope.payload),
  } as Command;
}
