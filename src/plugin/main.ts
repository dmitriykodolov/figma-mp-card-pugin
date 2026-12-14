import { route } from "./router";
import { emit, cancelActive } from "./jobs";
import { selection } from "./figma/selection";
figma.ui.onmessage = route;
figma.showUI(__html__, { width: 640, height: 780, themeColors: true });
figma.on("selectionchange", () =>
  emit({ type: "SELECTION_CHANGED", payload: selection() }),
);
figma.on("currentpagechange", () => {
  cancelActive();
  emit({ type: "SELECTION_CHANGED", payload: selection() });
});
