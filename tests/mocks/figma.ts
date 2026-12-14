import { vi } from "vitest";
let counter = 0;
export class Node {
  id = `node-${++counter}`;
  name = "Frame";
  type = "FRAME";
  parent: Node | null = null;
  children: Node[] = [];
  metadata: Record<string, string> = {};
  x = 0;
  y = 0;
  width = 100;
  height = 150;
  removed = false;
  layoutMode = "NONE";
  layoutSizingHorizontal = "FIXED";
  layoutSizingVertical = "FIXED";
  visible = true;
  opacity = 1;
  clipsContent = true;
  fills: unknown[] = [{ type: "SOLID", color: { r: 1, g: 1, b: 1 } }];
  fontName = { family: "Inter", style: "Regular" };
  characters = "Original";
  getPluginData(key: string) {
    return this.metadata[key] || "";
  }
  setPluginData(key: string, value: string) {
    this.metadata[key] = value;
  }
  appendChild(node: Node) {
    if (node.parent)
      node.parent.children = node.parent.children.filter((c) => c !== node);
    node.parent = this;
    this.children.push(node);
  }
  findAll(test: (node: Node) => boolean): Node[] {
    return this.children.flatMap((n) => [
      ...(test(n) ? [n] : []),
      ...n.findAll(test),
    ]);
  }
  findOne(test: (node: Node) => boolean): Node | null {
    return this.findAll(test)[0] || null;
  }
  async loadAsync() {}
  clone() {
    const n = new Node();
    Object.assign(n, {
      name: this.name,
      type: this.type,
      width: this.width,
      height: this.height,
      x: this.x,
      y: this.y,
      fontName: this.fontName,
      characters: this.characters,
      metadata: { ...this.metadata },
      fills: structuredClone(this.fills),
    });
    for (const child of [...this.children]) n.appendChild(child.clone());
    this.parent?.appendChild(n);
    return n;
  }
  remove() {
    this.removed = true;
    if (this.parent)
      this.parent.children = this.parent.children.filter((n) => n !== this);
  }
  resize(width: number, height: number) {
    this.width = width;
    this.height = height;
  }
  getStyledTextSegments() {
    return [];
  }
  exportAsync() {
    return Promise.resolve(new Uint8Array([1, 2, 3]));
  }
}
export function mockFigma() {
  const page = new Node();
  page.type = "PAGE";
  const messages: Record<string, unknown>[] = [];
  const storage = new Map<string, unknown>();
  const api = {
    currentPage: page,
    mixed: Symbol("mixed"),
    ui: {
      postMessage: vi.fn((e: Record<string, unknown>) => messages.push(e)),
    },
    getNodeByIdAsync: vi.fn(async (id: string) =>
      id === page.id ? page : page.findOne((n) => n.id === id),
    ),
    loadFontAsync: vi.fn(async () => {}),
    commitUndo: vi.fn(),
    clientStorage: {
      getAsync: vi.fn(async (key: string) => storage.get(key)),
      setAsync: vi.fn(async (key: string, value: unknown) => {
        storage.set(key, value);
      }),
    },
  };
  vi.stubGlobal("figma", api);
  return { page, api, messages };
}
