import { META } from "../../shared/constants";
import { fail } from "../../shared/utils";
export function tree(root: SceneNode): SceneNode[] {
  const result = [root];
  if ("children" in root)
    for (const child of root.children) result.push(...tree(child));
  return result;
}
export function indexTree(root: SceneNode): Map<string, SceneNode> {
  const map = new Map<string, SceneNode>();
  for (const node of tree(root)) {
    const key = node.getPluginData(META.target);
    if (!key) continue;
    if (map.has(key))
      fail("TARGET_DUPLICATE", `Повтор ключа ${key} (${node.name})`);
    map.set(key, node);
  }
  return map;
}
export async function scene(id: string): Promise<SceneNode> {
  const node = await figma.getNodeByIdAsync(id);
  if (
    !node ||
    node.type === "DOCUMENT" ||
    node.type === "PAGE" ||
    !figma.currentPage.findOne((n) => n.id === node.id)
  )
    fail("TARGET_MISSING", "Узел отсутствует на текущей странице");
  return node;
}
export function descendant(node: BaseNode, root: BaseNode): boolean {
  for (let n: BaseNode | null = node; n; n = n.parent)
    if (n.id === root.id) return true;
  return false;
}
export function inInstance(node: SceneNode): boolean {
  for (
    let n: BaseNode | null = node.parent;
    n && n.type !== "PAGE";
    n = n.parent
  )
    if (n.type === "INSTANCE") return true;
  return node.type === "INSTANCE";
}
