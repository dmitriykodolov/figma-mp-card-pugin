import { fail } from "../../shared/utils";
export async function loadTextFonts(node: TextNode) {
  const segments = node.getStyledTextSegments([
    "fontName",
    "fontSize",
    "fills",
    "textCase",
    "textDecoration",
    "letterSpacing",
    "lineHeight",
    "textStyleId",
    "fillStyleId",
  ]);
  if (node.fontName === figma.mixed || segments.length > 1)
    fail("UNSUPPORTED_TARGET", `Смешанные стили текста: ${node.name}`);
  try {
    await figma.loadFontAsync(node.fontName);
  } catch {
    fail("FONT_UNAVAILABLE", `Недоступен шрифт ${node.fontName.family}`);
  }
}
