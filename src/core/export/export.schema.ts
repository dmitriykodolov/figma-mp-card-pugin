import { z } from "../../shared/schema";
const positive = z.number().finite().positive();
const common = {
  colorProfile: z.enum(["DOCUMENT", "SRGB", "DISPLAY_P3_V4"]),
  contentsOnly: z.boolean(),
  useAbsoluteBounds: z.boolean(),
  naming: z.string().min(1),
  suffix: z.string(),
  limit: z
    .object({
      maxBytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    })
    .optional(),
  failurePolicy: z.enum(["CONTINUE", "STOP"]),
};
const size = z.discriminatedUnion("type", [
  z.object({ type: z.enum(["SCALE", "WIDTH", "HEIGHT"]), value: positive }),
  z.object({
    type: z.literal("EXACT"),
    width: positive.int(),
    height: positive.int(),
    mode: z.enum(["FIT", "FILL"]),
    anchor: z.literal("CENTER"),
  }),
]);
const processing = z.object({
  quality: z.number().int().min(1).max(100).default(95),
  minQuality: z.number().int().min(1).max(100).default(75),
  resize: z.object({
    allowed: z.boolean(),
    minWidth: positive.int().optional(),
    minHeight: positive.int().optional(),
  }),
  background: z
    .string()
    .regex(/^#[\da-f]{6}$/i)
    .default("#ffffff"),
  pngOptimization: z.enum(["NONE", "LOSSLESS"]),
});
export const exportSettingsSchema = z
  .discriminatedUnion("format", [
    z.object({
      ...common,
      format: z.enum(["PNG", "JPG", "WEBP"]),
      size,
      processing,
    }),
    z.object({
      ...common,
      format: z.literal("SVG"),
      svgOutlineText: z.boolean(),
      svgIdAttribute: z.boolean(),
    }),
    z.object({ ...common, format: z.literal("PDF") }),
  ])
  .superRefine((s, ctx) => {
    if ("processing" in s) {
      const p = s.processing;
      if (p.minQuality > p.quality)
        ctx.addIssue({
          code: "custom",
          message: "Минимальное качество выше выбранного",
        });
      if (p.resize.allowed && (!p.resize.minWidth || !p.resize.minHeight))
        ctx.addIssue({
          code: "custom",
          message: "Задайте обе минимальные стороны",
        });
      if (p.resize.allowed && s.size.type === "EXACT")
        ctx.addIssue({
          code: "custom",
          message: "EXACT несовместим с уменьшением",
        });
      if (
        s.colorProfile !== "SRGB" &&
        (s.format !== "PNG" ||
          s.size.type === "EXACT" ||
          Boolean(s.limit) ||
          p.pngOptimization === "LOSSLESS")
      )
        ctx.addIssue({
          code: "custom",
          message: "Для постобработки выберите sRGB",
        });
    }
  });
export type ExportSettings = z.infer<typeof exportSettingsSchema>;
export const profileSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().min(1),
  name: z.string().min(1),
  revision: z.number().int().positive(),
  settings: exportSettingsSchema,
});
export type ExportProfile = z.infer<typeof profileSchema>;
export const defaultSettings: Extract<
  ExportSettings,
  { format: "PNG" | "JPG" | "WEBP" }
> = {
  format: "PNG",
  size: { type: "SCALE", value: 1 },
  colorProfile: "SRGB",
  contentsOnly: true,
  useAbsoluteBounds: false,
  naming: "{record.id}/{template.name}/{frame.name}.{ext}",
  suffix: "",
  failurePolicy: "CONTINUE",
  processing: {
    quality: 95,
    minQuality: 75,
    resize: { allowed: false },
    background: "#ffffff",
    pngOptimization: "NONE",
  },
};
