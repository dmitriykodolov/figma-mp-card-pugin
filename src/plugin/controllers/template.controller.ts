import { uid, fail } from "../../shared/utils";
import { META } from "../../shared/constants";
import {
  getTemplate,
  checkRevision,
  saveTemplate,
  templates,
} from "../figma/metadata";
import { scene, tree, indexTree, descendant } from "../figma/nodes";
import { compatible } from "../handlers/properties";
import type { Payloads } from "../../shared/contracts/commands";
export { templates };
function key(node: SceneNode) {
  const existing = node.getPluginData(META.target);
  if (existing) return existing;
  const value = uid();
  node.setPluginData(META.target, value);
  return value;
}
export async function register(p: Payloads["TEMPLATE_REGISTER"]) {
  const root = await scene(p.nodeId);
  if (!["SECTION", "FRAME", "GROUP", "COMPONENT"].includes(root.type))
    fail("UNSUPPORTED_TARGET", "Выберите Section, Frame, Group или Component");
  if (root.getPluginData(META.generated))
    fail("UNSUPPORTED_TARGET", "Результат не может стать шаблоном");
  for (const t of (await templates()).templates) {
    const other = await scene(t.nodeId);
    if (descendant(root, other) || descendant(other, root))
      fail("BINDING_CONFLICT", "Пересекающиеся корни шаблонов");
  }
  indexTree(root);
  const targets =
    root.type === "SECTION"
      ? root.children.filter((n) => n.type === "FRAME")
      : root.type === "FRAME"
        ? [root]
        : [];
  const value = {
    id: uid(),
    name: p.name,
    nodeId: root.id,
    schemaVersion: 1 as const,
    revision: 1,
    bindings: [],
    exportTargetKeys: targets.map(key),
  };
  saveTemplate(root, value);
  return value;
}
export async function get(id: string) {
  const { template, root } = await getTemplate(id);
  const nodes = tree(root).map((n) => ({
    id: n.id,
    name: n.name,
    type: n.type,
    key: n.getPluginData(META.target),
  }));
  return { template, nodes };
}
export async function update(p: Payloads["TEMPLATE_UPDATE"]) {
  const { template, root } = await getTemplate(p.templateId);
  checkRevision(template, p.expectedRevision);
  const index = indexTree(root);
  if (new Set(p.exportTargetKeys).size !== p.exportTargetKeys.length)
    fail("TARGET_DUPLICATE", "Повтор экспортной цели");
  for (const key of p.exportTargetKeys) {
    if (!index.has(key)) fail("TARGET_MISSING", "Экспортная цель отсутствует");
    for (const b of template.bindings.filter(
      (b) => b.imageTarget === "GRAPHIC_CONTAINER",
    )) {
      const container = index.get(b.targetKey);
      if (
        container &&
        index.get(key)!.id !== container.id &&
        descendant(index.get(key)!, container)
      )
        fail(
          "IMAGE_CONTAINER_CONFLICT",
          "Цель экспорта внутри заменяемой графики",
        );
    }
  }
  const next = {
    ...template,
    name: p.name,
    exportTargetKeys: p.exportTargetKeys,
    revision: template.revision + 1,
  };
  saveTemplate(root, next);
  return next;
}
export async function remove(p: Payloads["TEMPLATE_REMOVE"]) {
  const { template, root } = await getTemplate(p.templateId);
  checkRevision(template, p.expectedRevision);
  root.setPluginData(META.template, "");
  return {};
}
export async function saveBinding(p: Payloads["BINDING_SAVE"]) {
  const { template, root } = await getTemplate(p.templateId);
  checkRevision(template, p.expectedRevision);
  const node = await scene(p.nodeId);
  if (!descendant(node, root)) fail("TARGET_MISSING", "Слой вне шаблона");
  const b = {
    ...p.binding,
    targetKey: node.getPluginData(META.target) || uid(),
  };
  if (b.type === "IMAGE" && !b.imageTarget)
    fail("INVALID_VALUE", "Выберите способ размещения IMAGE");
  if (
    b.type === "IMAGE" &&
    b.imageTarget === "FILL_SLOT" &&
    b.paintIndex === undefined
  )
    fail("INVALID_VALUE", "Укажите индекс заливки");
  if (node.id === root.id && ["POSITION_X", "POSITION_Y"].includes(b.type))
    fail(
      "UNSUPPORTED_TARGET",
      "Позиция корня задаётся областью результатов. Привяжите позицию вложенного слоя",
    );
  compatible(node, b);
  const index = indexTree(root);
  const other = template.bindings.filter((v) => v.id !== b.id);
  for (const old of other) {
    const target = index.get(old.targetKey);
    const same = old.targetKey === b.targetKey;
    if (
      same &&
      ((old.type === b.type &&
        (!["IMAGE", "COLOR"].includes(b.type) ||
          old.paintIndex === b.paintIndex)) ||
        (["IMAGE", "COLOR"].includes(b.type) &&
          ["IMAGE", "COLOR"].includes(old.type) &&
          old.paintIndex === b.paintIndex))
    )
      fail("BINDING_CONFLICT", "Свойство уже связано");
    if (
      target &&
      ((b.imageTarget === "GRAPHIC_CONTAINER" &&
        target.id !== node.id &&
        descendant(target, node)) ||
        (old.imageTarget === "GRAPHIC_CONTAINER" &&
          node.id !== target.id &&
          descendant(node, target)))
    )
      fail("IMAGE_CONTAINER_CONFLICT", "Привязка внутри заменяемого поддерева");
  }
  if (b.imageTarget === "GRAPHIC_CONTAINER") {
    if (!p.replaceContents)
      fail(
        "IMAGE_CONTAINER_CONFLICT",
        "Подтвердите замену содержимого контейнера",
      );
    for (const child of tree(node).slice(1))
      if (
        child.getPluginData(META.template) ||
        template.exportTargetKeys.includes(child.getPluginData(META.target))
      )
        fail(
          "IMAGE_CONTAINER_CONFLICT",
          "Внутри находятся шаблоны или экспортные цели",
        );
  }
  const next = {
    ...template,
    bindings: [...other, b],
    revision: template.revision + 1,
  };
  const previous = node.getPluginData(META.target);
  try {
    node.setPluginData(META.target, b.targetKey);
    saveTemplate(root, next);
  } catch (e) {
    node.setPluginData(META.target, previous);
    throw e;
  }
  return next;
}
export async function removeBinding(p: Payloads["BINDING_REMOVE"]) {
  const { template, root } = await getTemplate(p.templateId);
  checkRevision(template, p.expectedRevision);
  const next = {
    ...template,
    bindings: template.bindings.filter((b) => b.id !== p.bindingId),
    revision: template.revision + 1,
  };
  saveTemplate(root, next);
  return next;
}

export async function assignKey(p: Payloads["TEMPLATE_TARGET_KEY_SET"]) {
  const { template, root } = await getTemplate(p.templateId);
  checkRevision(template, p.expectedRevision);
  const node = await scene(p.nodeId);
  if (!descendant(node, root)) fail("TARGET_MISSING", "Узел вне шаблона");
  const previous = node.getPluginData(META.target);
  if (previous && !p.reassign) fail("TARGET_DUPLICATE", "Узел уже имеет ключ");
  const next = { ...template, revision: template.revision + 1 };
  try {
    node.setPluginData(META.target, uid());
    saveTemplate(root, next);
  } catch (e) {
    node.setPluginData(META.target, previous);
    throw e;
  }
  return next;
}
