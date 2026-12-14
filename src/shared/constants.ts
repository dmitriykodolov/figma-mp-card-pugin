export const VERSION = 1 as const;
export const META = {
  template: "rcg.template",
  target: "rcg.targetKey",
  generated: "rcg.generated",
} as const;
export const LIMITS = {
  metadataBytes: 90000,
  assetTotalBytes: 256 * 1024 * 1024,
  assetCacheBytes: 64 * 1024 * 1024,
  taskAssetBytes: 128 * 1024 * 1024,
  assetBytes: 32 * 1024 * 1024,
  svgBytes: 4 * 1024 * 1024,
  svgElements: 10000,
  svgDepth: 64,
  pixels: 32000000,
  attempts: 150,
  optimizeMs: 30000,
  archiveBytes: 256 * 1024 * 1024,
};
