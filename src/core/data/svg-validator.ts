import { DOMParser } from "@xmldom/xmldom";
import { fail, byteLength } from "../../shared/utils";
import { LIMITS } from "../../shared/constants";
const tags = new Set([
  "svg",
  "g",
  "defs",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "linearGradient",
  "radialGradient",
  "stop",
  "clipPath",
  "mask",
  "use",
  "title",
  "desc",
]);
const attrs = new Set([
  "id",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "width",
  "height",
  "viewBox",
  "preserveAspectRatio",
  "d",
  "points",
  "transform",
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-dasharray",
  "stroke-dashoffset",
  "opacity",
  "clip-path",
  "clip-rule",
  "mask",
  "maskUnits",
  "maskContentUnits",
  "clipPathUnits",
  "gradientUnits",
  "gradientTransform",
  "offset",
  "stop-color",
  "stop-opacity",
  "spreadMethod",
  "fx",
  "fy",
  "fr",
  "href",
  "xlink:href",
  "xmlns",
  "xmlns:xlink",
  "version",
  "color",
]);
export function validateSvg(text: string): { width: number; height: number } {
  if (byteLength(text) > LIMITS.svgBytes || /<!DOCTYPE|<!ENTITY/i.test(text))
    fail("SVG_UNSAFE", "SVG содержит DTD/ENTITY либо превышает лимит");
  let invalid = false;
  let doc: ReturnType<DOMParser["parseFromString"]>;
  try {
    doc = new DOMParser({
      onError: () => {
        invalid = true;
      },
    }).parseFromString(text, "image/svg+xml");
  } catch {
    fail("SVG_UNSAFE", "Повреждён SVG XML");
  }
  if (invalid || doc.documentElement?.localName !== "svg")
    fail("SVG_UNSAFE", "Повреждённый XML или отсутствует корень svg");
  const root = doc.documentElement;
  for (let child = doc.firstChild; child; child = child.nextSibling) {
    if (child === root) continue;
    if (child.nodeType === 3 && !child.nodeValue?.trim()) continue;
    if (child.nodeType === 8) continue;
    if (child.nodeType === 7 && child.nodeName === "xml") continue;
    fail("SVG_UNSAFE", "SVG содержит дополнительные корневые узлы");
  }
  const ids = new Map<string, string>();
  const edges = new Map<string, string[]>();
  const references = new Map<string, string[]>();
  let count = 0;
  function walk(node: typeof root, depth: number, owner: string) {
    if (++count > LIMITS.svgElements || depth > LIMITS.svgDepth)
      fail("SVG_UNSUPPORTED", "SVG превышает лимит сложности");
    if (!tags.has(node.tagName))
      fail(
        "SVG_UNSUPPORTED",
        `SVG-элемент ${node.tagName} не поддерживается. Статический текст переведите в контуры`,
      );
    const id = `node-${count}`;
    edges.set(id, []);
    references.set(id, []);
    if (owner) edges.get(owner)!.push(id);
    if (node.hasAttribute("id")) {
      const named = node.getAttribute("id")!;
      if (ids.has(named)) fail("SVG_UNSAFE", "Повторный SVG id");
      ids.set(named, id);
    }
    for (let i = 0; i < node.attributes.length; i++) {
      const a = node.attributes.item(i)!;
      if (!attrs.has(a.name))
        fail("SVG_UNSUPPORTED", `SVG-атрибут ${a.name} не поддерживается`);
      if (a.name === "xmlns" || a.name === "xmlns:xlink") {
        if (
          ![
            "http://www.w3.org/2000/svg",
            "http://www.w3.org/1999/xlink",
          ].includes(a.value)
        )
          fail("SVG_UNSAFE", "Неизвестное пространство имён");
        continue;
      }
      if (a.name === "href" || a.name === "xlink:href") {
        if (!/^#[\w.-]+$/.test(a.value))
          fail("SVG_UNSAFE", "Разрешены только внутренние ссылки");
        references.get(id)!.push(a.value.slice(1));
      }
      for (const match of a.value.matchAll(/url\(([^)]+)\)/gi)) {
        const ref = match[1].replace(/["']/g, "").trim();
        if (!/^#[\w.-]+$/.test(ref))
          fail("SVG_UNSAFE", "Внешние SVG-ресурсы запрещены");
        references.get(id)!.push(ref.slice(1));
      }
      if (
        /(?:https?:|data:|javascript:|@import|expression\s*\()/i.test(a.value)
      )
        fail("SVG_UNSAFE", "Активное содержимое SVG запрещено");
    }
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 1) walk(child as typeof root, depth + 1, id);
      else if (![3, 8].includes(child.nodeType))
        fail("SVG_UNSAFE", "Недопустимый XML-узел");
    }
  }
  walk(root, 0, "");
  const visiting = new Set<string>();
  const done = new Set<string>();
  function check(id: string) {
    if (visiting.has(id)) fail("SVG_UNSAFE", "Цикл SVG-ссылок");
    if (done.has(id)) return;
    visiting.add(id);
    if (visiting.size > LIMITS.svgDepth * 2)
      fail("SVG_UNSUPPORTED", "Слишком длинная цепочка SVG-ссылок");
    for (const child of edges.get(id) || []) check(child);
    for (const ref of references.get(id) || []) {
      const target = ids.get(ref);
      if (!target) fail("SVG_UNSAFE", `Не найдена ссылка ${ref}`);
      check(target);
    }
    visiting.delete(id);
    done.add(id);
  }
  for (const id of edges.keys()) check(id);
  const view = (root.getAttribute("viewBox") || "")
    .trim()
    .split(/[ ,]+/)
    .map(Number);
  const dimension = (key: string) => {
    const raw = root.getAttribute(key) || "";
    return /^\d+(?:\.\d+)?(?:px)?$/.test(raw)
      ? Number(raw.replace("px", ""))
      : NaN;
  };
  let width = dimension("width");
  let height = dimension("height");
  if (!(width > 0 && height > 0)) {
    if (
      view.length !== 4 ||
      !view.every(Number.isFinite) ||
      view[2] <= 0 ||
      view[3] <= 0
    )
      fail(
        "SVG_UNSUPPORTED",
        "Нужны положительные размеры или корректный viewBox",
      );
    width = view[2];
    height = view[3];
  }
  return { width, height };
}
