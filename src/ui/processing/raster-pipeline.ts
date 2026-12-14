import type { ExportSettings } from "../../core/export/export.types";
import { detectFormat } from "../../core/data/asset-format";
import { decodeImage, canvasBytes } from "../services/asset-loader";
import { optimizePng } from "./png-optimizer";
import { fail } from "../../shared/utils";
import { LIMITS } from "../../shared/constants";
export interface Processed {
  bytes: Uint8Array;
  width?: number;
  height?: number;
  appliedQuality?: number;
  attempts: number;
  resized: boolean;
}
export async function processFile(
  source: Uint8Array,
  settings: ExportSettings,
  cancelled: () => boolean,
): Promise<Processed> {
  const s = settings;
  let attempts = 0;
  const start = performance.now();
  const budget = (checkAttempts = true) => {
    if (cancelled()) fail("JOB_CANCELLED", "Экспорт отменён");
    if (
      (checkAttempts && attempts >= LIMITS.attempts) ||
      performance.now() - start > LIMITS.optimizeMs
    )
      fail("EXPORT_OPTIMIZATION_LIMIT", "Исчерпан бюджет оптимизации");
  };
  budget(false);
  if (s.format === "SVG" || s.format === "PDF") {
    const head = new TextDecoder().decode(source.slice(0, 500));
    if (s.format === "PDF" ? !head.startsWith("%PDF-") : !head.includes("<svg"))
      fail("EXPORT_FAILED", "Неверный формат экспорта");
    if (s.limit && source.length > s.limit.maxBytes)
      fail("EXPORT_SIZE_LIMIT_EXCEEDED", "Файл превышает лимит");
    return { bytes: source, attempts: 0, resized: false };
  }
  const image = await decodeImage(source, "image/png");
  const originalWidth = image.naturalWidth,
    originalHeight = image.naturalHeight;
  let width = s.size.type === "EXACT" ? s.size.width : originalWidth;
  let height = s.size.type === "EXACT" ? s.size.height : originalHeight;
  const minWidth = s.processing.resize.minWidth || width,
    minHeight = s.processing.resize.minHeight || height;
  if (width * height > LIMITS.pixels)
    fail("EXPORT_OPTIMIZATION_LIMIT", "Слишком большой растр");
  if (s.processing.resize.allowed && (minWidth > width || minHeight > height))
    fail("EXPORT_INVALID_SETTINGS", "Минимальные размеры превышают исходные");
  const type = { PNG: "image/png", JPG: "image/jpeg", WEBP: "image/webp" }[
    s.format
  ];
  async function verify(
    bytes: Uint8Array,
    w: number,
    h: number,
    quality?: number,
  ): Promise<Processed> {
    if (detectFormat(bytes) !== (s.format === "JPG" ? "JPEG" : s.format))
      fail("EXPORT_UNSUPPORTED_CODEC", "Encoder вернул неверный формат");
    const decoded = await decodeImage(bytes, type);
    if (decoded.naturalWidth !== w || decoded.naturalHeight !== h)
      fail("EXPORT_FAILED", "Неверные итоговые размеры");
    if (s.limit && bytes.length > s.limit.maxBytes)
      fail("EXPORT_SIZE_LIMIT_EXCEEDED", "Файл превышает лимит");
    budget(false);
    return {
      bytes,
      width: w,
      height: h,
      appliedQuality: quality,
      attempts,
      resized: w !== originalWidth || h !== originalHeight,
    };
  }
  while (true) {
    budget();
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { colorSpace: "srgb" })!;
    if (s.format === "JPG") {
      ctx.fillStyle = s.processing.background;
      ctx.fillRect(0, 0, width, height);
    }
    const scale =
      s.size.type === "EXACT" && s.size.mode === "FILL"
        ? Math.max(width / originalWidth, height / originalHeight)
        : Math.min(width / originalWidth, height / originalHeight);
    ctx.drawImage(
      image,
      (width - originalWidth * scale) / 2,
      (height - originalHeight * scale) / 2,
      originalWidth * scale,
      originalHeight * scale,
    );
    if (s.format === "PNG") {
      attempts++;
      let bytes =
        width === originalWidth &&
        height === originalHeight &&
        s.size.type !== "EXACT"
          ? source
          : await canvasBytes(canvas, type);
      if (
        s.processing.pngOptimization === "LOSSLESS" ||
        (s.limit && bytes.length > s.limit.maxBytes)
      ) {
        budget(false);
        bytes = optimizePng(bytes);
      }
      if (!s.limit || bytes.length <= s.limit.maxBytes)
        return verify(bytes, width, height);
    } else {
      for (let q = s.processing.quality; q >= s.processing.minQuality; q--) {
        budget();
        attempts++;
        const bytes = await canvasBytes(canvas, type, q / 100);
        if (!s.limit || bytes.length <= s.limit.maxBytes)
          return verify(bytes, width, height, q);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    if (!s.processing.resize.allowed)
      fail(
        "EXPORT_SIZE_LIMIT_EXCEEDED",
        "Ни один допустимый вариант не вписывается в лимит",
      );
    const minimumScale = Math.max(
      minWidth / originalWidth,
      minHeight / originalHeight,
    );
    const nextScale = Math.max(
      minimumScale,
      Math.min(width / originalWidth, height / originalHeight) * 0.9,
    );
    const nextWidth = Math.max(minWidth, Math.round(originalWidth * nextScale));
    const nextHeight = Math.max(
      minHeight,
      Math.round(originalHeight * nextScale),
    );
    if (nextWidth === width && nextHeight === height)
      fail("EXPORT_SIZE_LIMIT_EXCEEDED", "Достигнут минимальный размер");
    width = nextWidth;
    height = nextHeight;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}
export async function webpSupported() {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    return (
      detectFormat(await canvasBytes(canvas, "image/webp", 0.95)) === "WEBP"
    );
  } catch {
    return false;
  }
}
