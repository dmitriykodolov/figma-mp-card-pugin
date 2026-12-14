export type { ExportSettings, ExportProfile } from "./export.schema";
import type { DataValue } from "../data/data.types";
export interface GeneratedItem {
  schemaVersion: 1;
  runId: string;
  recordId: string;
  templateId: string;
  revision: number;
  templateName: string;
  attributeSnapshot?: Record<string, DataValue>;
  exportTargetKeys: string[];
  rootNodeId: string;
}
export interface ExportFileResult {
  fileId: string;
  recordId: string;
  templateId: string;
  nodeId: string;
  path: string;
  status: "SUCCESS" | "FAILED" | "CANCELLED";
  sourceBytes?: number;
  outputBytes?: number;
  width?: number;
  height?: number;
  appliedQuality?: number;
  attempts?: number;
  resized?: boolean;
  errorCode?: string;
  message?: string;
}
export interface Run {
  runId: string;
  items: GeneratedItem[];
}
export interface ExportTarget {
  estimatedWidth?: number;
  estimatedHeight?: number;
  fileId: string;
  nodeId: string;
  path: string;
  recordId: string;
  templateId: string;
}
