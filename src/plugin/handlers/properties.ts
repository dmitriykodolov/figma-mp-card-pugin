import type { Binding } from "../../core/bindings/binding.types";
import { fail } from "../../shared/utils";
import { inInstance } from "../figma/nodes";
import { loadTextFonts } from "../figma/fonts";
export function compatible(node: SceneNode, b: Binding) {
  if (
    inInstance(node) &&
    (b.imageTarget === "GRAPHIC_CONTAINER" ||
      ["WIDTH", "HEIGHT", "POSITION_X", "POSITION_Y"].includes(b.type))
  )
    fail(
      "UNSUPPORTED_TARGET",
      `${node.name}: привязки внутри instance требуют отдельного Frame`,
    );
  if (b.type === "TEXT" && node.type !== "TEXT")
    fail("UNSUPPORTED_TARGET", "TEXT требует текстовый слой");
  if (
    ["IMAGE", "COLOR"].includes(b.type) &&
    b.imageTarget !== "GRAPHIC_CONTAINER"
  ) {
    if (
      !("fills" in node) ||
      node.fills === figma.mixed ||
      !node.fills[b.paintIndex ?? 0]
    )
      fail("UNSUPPORTED_TARGET", "Выберите существующую заливку");
    if (b.type === "COLOR" && node.fills[b.paintIndex ?? 0].type !== "SOLID")
      fail("UNSUPPORTED_TARGET", "COLOR требует solid fill");
    if (b.type === "IMAGE" && b.imageMode === "CROP") {
      const paint = node.fills[b.paintIndex ?? 0];
      if (paint.type !== "IMAGE" || !paint.imageTransform)
        fail("UNSUPPORTED_TARGET", "CROP требует imageTransform");
    }
  }
  if (b.type === "IMAGE" && b.imageTarget === "GRAPHIC_CONTAINER") {
    if (
      node.type !== "FRAME" ||
      node.layoutMode !== "NONE" ||
      node.layoutSizingHorizontal !== "FIXED" ||
      node.layoutSizingVertical !== "FIXED"
    )
      fail(
        "IMAGE_TARGET_INCOMPATIBLE",
        "Нужен Frame фиксированного размера без auto layout",
      );
    if (!["FIT", "FILL"].includes(b.imageMode || "FIT"))
      fail("IMAGE_TARGET_INCOMPATIBLE", "Контейнер поддерживает FIT/FILL");
    if (b.imageMode === "FILL" && !node.clipsContent)
      fail("IMAGE_TARGET_INCOMPATIBLE", "Включите Clip content для FILL");
  }
  if (["WIDTH", "HEIGHT"].includes(b.type)) {
    if (
      !("resize" in node) ||
      node.type === "GROUP" ||
      node.type === "SECTION" ||
      ("layoutMode" in node && node.layoutMode !== "NONE") ||
      ("layoutSizingHorizontal" in node &&
        (node.layoutSizingHorizontal !== "FIXED" ||
          node.layoutSizingVertical !== "FIXED"))
    )
      fail(
        "UNSUPPORTED_TARGET",
        "Привязка размера требует свободный узел с фиксированными размерами",
      );
  }
  if (
    ["POSITION_X", "POSITION_Y"].includes(b.type) &&
    node.parent &&
    "layoutMode" in node.parent &&
    node.parent.layoutMode !== "NONE" &&
    (!("layoutPositioning" in node) || node.layoutPositioning !== "ABSOLUTE")
  )
    fail("UNSUPPORTED_TARGET", "Позиция управляется auto layout");
}
export async function property(node: SceneNode, b: Binding, value: unknown) {
  compatible(node, b);
  switch (b.type) {
    case "TEXT":
      if (node.type === "TEXT") {
        await loadTextFonts(node);
        node.characters = (b.format ?? "{value}")
          .split("{value}")
          .join(String(value));
      }
      break;
    case "COLOR":
      if ("fills" in node && node.fills !== figma.mixed) {
        const text = String(value).slice(1);
        const fills = [...node.fills];
        const i = b.paintIndex ?? 0;
        fills[i] = {
          ...fills[i],
          type: "SOLID",
          color: {
            r: parseInt(text.slice(0, 2), 16) / 255,
            g: parseInt(text.slice(2, 4), 16) / 255,
            b: parseInt(text.slice(4, 6), 16) / 255,
          },
          opacity: text.length === 8 ? parseInt(text.slice(6), 16) / 255 : 1,
        } as SolidPaint;
        node.fills = fills;
      }
      break;
    case "WIDTH":
      if ("resize" in node) node.resize(Number(value), node.height);
      break;
    case "HEIGHT":
      if ("resize" in node) node.resize(node.width, Number(value));
      break;
    case "POSITION_X":
      node.x = Number(value);
      break;
    case "POSITION_Y":
      node.y = Number(value);
      break;
    case "VISIBILITY":
      node.visible = Boolean(value);
      break;
    case "OPACITY":
      if ("opacity" in node) node.opacity = Number(value);
      else fail("UNSUPPORTED_TARGET", "Opacity недоступен");
      break;
  }
}
