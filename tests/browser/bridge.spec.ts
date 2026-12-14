import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("built UI completes INIT with actual sandbox responses from the top host frame", async ({
  page,
}) => {
  const replies: unknown[] = [];
  const commands: string[] = [];
  const api: {
    showUI: () => void;
    on: () => void;
    ui: {
      postMessage: (message: unknown) => void;
      onmessage?: (command: unknown) => Promise<void>;
    };
    currentPage: {
      selection: unknown[];
      children: unknown[];
      loadAsync: () => Promise<void>;
      findAll: () => unknown[];
    };
    clientStorage: { getAsync: () => Promise<undefined> };
  } = {
    showUI() {},
    on() {},
    ui: { postMessage: (message) => replies.push(message) },
    currentPage: {
      selection: [],
      children: [],
      loadAsync: async () => {},
      findAll: () => [],
    },
    clientStorage: { getAsync: async () => undefined },
  };
  const [code, html] = await Promise.all([
    readFile("dist/code.js", "utf8"),
    readFile("dist/ui.html", "utf8"),
  ]);
  const context = vm.createContext(
    { figma: api, __html__: html, setTimeout, clearTimeout, console },
    { codeGeneration: { strings: false, wasm: false } },
  );
  vm.runInContext(code, context, { timeout: 5000 });
  await page.exposeBinding(
    "pluginCommand",
    async (_source, command: { type: string }) => {
      commands.push(command.type);
      await api.ui.onmessage!(command);
      return replies.splice(0);
    },
  );
  await page.setContent('<iframe id="wrapper"></iframe>');
  await page.evaluate((html) => {
    const outer = document.querySelector<HTMLIFrameElement>("#wrapper")!;
    window.addEventListener("message", async (event) => {
      if (!event.data?.pluginMessage) return;
      const invoke = (
        window as unknown as {
          pluginCommand: (command: unknown) => Promise<unknown[]>;
        }
      ).pluginCommand;
      const messages = await invoke(event.data.pluginMessage);
      const inner = outer.contentWindow!.frames[0];
      for (const message of messages)
        inner.postMessage({ pluginMessage: message }, "*");
    });
    outer.addEventListener(
      "load",
      () => outer.contentWindow!.postMessage({ html }, "*"),
      { once: true },
    );
    outer.srcdoc =
      `<script>window.addEventListener('message',event=>{if(event.source===parent&&event.data.html){const ui=document.createElement('iframe');ui.id='plugin-ui';ui.srcdoc=event.data.html;document.body.appendChild(ui);}else if(event.data&&event.data.pluginMessage){parent.postMessage(event.data,'*');}});<` +
      `/script>`;
  }, html);
  const ui = page.frameLocator("#wrapper").frameLocator("#plugin-ui");
  await expect(ui.locator('input[accept=".csv,.json"]')).toBeEnabled({
    timeout: 10000,
  });
  expect(commands).toContain("INIT");
  expect(commands).toContain("TEMPLATE_LIST");
  expect(commands).toContain("RUN_LIST");
  expect(commands).toContain("EXPORT_PROFILE_LIST");
  await expect(ui.getByRole("alert")).toHaveCount(0);
});
