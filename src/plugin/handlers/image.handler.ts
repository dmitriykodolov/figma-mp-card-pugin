import type { Binding } from "../../core/bindings/binding.types";
import { fail } from "../../shared/utils";
import { detectFormat, utf8 } from "../../core/data/asset-format";
import { validateSvg } from "../../core/data/svg-validator";
export function imageBinding(
  node: SceneNode,
  binding: Binding,
  bytes: Uint8Array,
) {
  const format = detectFormat(bytes);
  if (binding.imageTarget === "GRAPHIC_CONTAINER") {
    if (node.type !== "FRAME")
      fail("IMAGE_TARGET_INCOMPATIBLE", "Требуется Frame");
    let graphic: SceneNode | undefined;
    try {
      if (format === "SVG") {
        const text = utf8(bytes);
        validateSvg(text);
        graphic = figma.createNodeFromSvg(text);
      } else {
        graphic = figma.createRectangle();
        graphic.resize(1, 1);
        const image = figma.createImage(bytes);
        graphic.fills = [
          { type: "IMAGE", imageHash: image.hash, scaleMode: "FILL" },
        ];
      }
      const replacement = graphic;
      return {
        async finish() {
          if (format !== "SVG") {
            const image = figma.createImage(bytes);
            const dimensions = await image.getSizeAsync();
            replacement.resize(dimensions.width, dimensions.height);
          }
          node.appendChild(replacement);
          const scale =
            binding.imageMode === "FILL"
              ? Math.max(
                  node.width / replacement.width,
                  node.height / replacement.height,
                )
              : Math.min(
                  node.width / replacement.width,
                  node.height / replacement.height,
                );
          if ("rescale" in replacement) replacement.rescale(scale);
          else fail("SVG_IMPORT_FAILED", "Нельзя масштабировать графику");
          replacement.x = (node.width - replacement.width) / 2;
          replacement.y = (node.height - replacement.height) / 2;
          for (const child of [...node.children])
            if (child.id !== replacement.id) child.remove();
        },
        cleanup() {
          if (!replacement.removed) replacement.remove();
        },
      };
    } catch (error) {
      if (graphic && !graphic.removed) graphic.remove();
      throw error;
    }
  }
  if (format === "SVG")
    fail("IMAGE_TARGET_INCOMPATIBLE", "SVG требует GRAPHIC_CONTAINER");
  if (!("fills" in node) || node.fills === figma.mixed)
    fail("UNSUPPORTED_TARGET", "Заливки недоступны");
  const fills = [...node.fills];
  const index = binding.paintIndex ?? 0;
  const old = fills[index];
  if (!old) fail("UNSUPPORTED_TARGET", "Заливка отсутствует");
  const hash = figma.createImage(bytes).hash;
  const mode = binding.imageMode || "KEEP";
  if (mode === "KEEP" && old.type === "IMAGE")
    fills[index] = { ...old, imageHash: hash };
  else if (mode === "CROP") {
    if (old.type !== "IMAGE" || !old.imageTransform)
      fail("UNSUPPORTED_TARGET", "CROP требует существующую трансформацию");
    fills[index] = { ...old, imageHash: hash, scaleMode: "CROP" };
  } else
    fills[index] = {
      type: "IMAGE",
      opacity: old.opacity,
      visible: old.visible,
      blendMode: old.blendMode,
      imageHash: hash,
      scaleMode: mode === "FIT" ? "FIT" : "FILL",
    };
  node.fills = fills;
  return undefined;
}
