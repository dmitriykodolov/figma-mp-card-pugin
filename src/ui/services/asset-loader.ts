import type { AssetManifestEntry } from "../../shared/contracts/commands";
import { detectFormat } from "../../core/data/asset-format";
import { validateSvg } from "../../core/data/svg-validator";
import { LIMITS } from "../../shared/constants";
import { fail, normalizePath, uid, AppError } from "../../shared/utils";
export interface LoadedAsset {
  manifest: AssetManifestEntry;
  bytes: Uint8Array;
  warning?: string;
}
export async function decodeImage(
  bytes: Uint8Array,
  mime: string,
): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(
    new Blob([new Uint8Array(bytes)], { type: mime }),
  );
  try {
    return await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () =>
        reject(
          new AppError("ASSET_DECODE_FAILED", "Изображение не декодируется"),
        );
      image.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
export function canvasBytes(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      async (blob) => {
        if (!blob || blob.type !== type) {
          reject(
            new AppError(
              "EXPORT_UNSUPPORTED_CODEC",
              `Кодек ${type} недоступен`,
            ),
          );
          return;
        }
        resolve(new Uint8Array(await blob.arrayBuffer()));
      },
      type,
      quality,
    ),
  );
}
export async function loadAsset(file: File): Promise<LoadedAsset> {
  if (file.size > LIMITS.assetBytes)
    fail("ASSET_INVALID", "Ресурс превышает 32 МБ");
  let bytes: Uint8Array = new Uint8Array(await file.arrayBuffer());
  const format = detectFormat(bytes);
  const path = normalizePath(file.webkitRelativePath || file.name);
  const mimeType = {
    PNG: "image/png",
    JPEG: "image/jpeg",
    GIF: "image/gif",
    WEBP: "image/webp",
    SVG: "image/svg+xml",
  }[format];
  const ext = path.split(".").pop()?.toLowerCase();
  if (
    !{
      PNG: ["png"],
      JPEG: ["jpg", "jpeg"],
      GIF: ["gif"],
      WEBP: ["webp"],
      SVG: ["svg"],
    }[format].includes(ext || "") ||
    (file.type && file.type !== mimeType)
  )
    fail(
      "ASSET_INVALID",
      `${path}: расширение/MIME не соответствует содержимому`,
    );
  const manifest: AssetManifestEntry = {
    assetId: uid(),
    path,
    format,
    mimeType,
    byteLength: bytes.length,
  };
  if (format === "SVG") {
    Object.assign(
      manifest,
      validateSvg(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
    );
    return { manifest, bytes };
  }
  const image = await decodeImage(bytes, mimeType);
  manifest.width = image.naturalWidth;
  manifest.height = image.naturalHeight;
  if (
    !manifest.width ||
    !manifest.height ||
    manifest.width * manifest.height > LIMITS.pixels ||
    manifest.width > 4096 ||
    manifest.height > 4096
  )
    fail("ASSET_INVALID", "Растр превышает поддерживаемые 4096 px на сторону");
  if (format === "GIF" || format === "WEBP") {
    // ImageDecoder is required to guarantee frame zero for animation.
    const Decoder = (
      window as unknown as {
        ImageDecoder?: new (options: { data: Uint8Array; type: string }) => {
          decode(options: { frameIndex: number }): Promise<{
            image: CanvasImageSource & {
              displayWidth: number;
              displayHeight: number;
              close(): void;
            };
          }>;
          close(): void;
        };
      }
    ).ImageDecoder;
    if (!Decoder)
      fail(
        "ASSET_DECODE_FAILED",
        "ImageDecoder недоступен для гарантированного первого кадра GIF/WebP",
      );
    const decoder = new Decoder({ data: bytes, type: mimeType });
    try {
      const frame = await decoder.decode({ frameIndex: 0 });
      try {
        const canvas = document.createElement("canvas");
        canvas.width = frame.image.displayWidth;
        canvas.height = frame.image.displayHeight;
        canvas.getContext("2d")!.drawImage(frame.image, 0, 0);
        bytes = await canvasBytes(canvas, "image/png");
      } finally {
        frame.image.close();
      }
    } finally {
      decoder.close();
    }
    manifest.preparedFormat = "PNG";
    manifest.preparedByteLength = bytes.length;
    if (bytes.length > LIMITS.assetBytes)
      fail("ASSET_INVALID", "Подготовленный PNG превышает лимит");
    return {
      manifest,
      bytes,
      warning: `${path}: используется статический первый кадр`,
    };
  }
  return { manifest, bytes };
}
