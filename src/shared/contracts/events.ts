import { z } from "../schema";
export const eventSchema = z.object({
  version: z.literal(1),
  type: z.enum([
    "RESULT",
    "ERROR",
    "SELECTION_CHANGED",
    "JOB_STARTED",
    "JOB_PROGRESS",
    "JOB_FINISHED",
    "ASSET_REQUEST",
    "EXPORT_FILE",
  ]),
  requestId: z.string().optional(),
  jobId: z.string().optional(),
  seq: z.number().optional(),
  payload: z.unknown(),
});
export type PluginEvent = z.infer<typeof eventSchema>;
export interface Diagnostic {
  code: string;
  severity: "error" | "warning";
  message: string;
  recordId?: string;
  templateId?: string;
  bindingId?: string;
  nodeId?: string;
  field?: string;
}
export interface SelectionItem {
  id: string;
  name: string;
  type: string;
  key: string;
}
