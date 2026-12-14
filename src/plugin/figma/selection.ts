import { META } from "../../shared/constants";
export function selection() {
  return figma.currentPage.selection.map((n) => ({
    id: n.id,
    name: n.name,
    type: n.type,
    key: n.getPluginData(META.target),
  }));
}
