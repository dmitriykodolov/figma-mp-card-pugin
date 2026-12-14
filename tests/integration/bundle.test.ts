import { it, expect } from "vitest";
import { build } from "esbuild";
import vm from "node:vm";
it("boots the actual sandbox bundle and validates INIT without DOM, Node API or eval", async () => {
  const built = await build({
    entryPoints: ["src/plugin/main.ts"],
    bundle: true,
    write: false,
    target: "es2017",
    platform: "neutral",
    mainFields: ["module", "main"],
    format: "iife",
    minify: true,
    legalComments: "none",
  });
  // Figma's import-expression check also examines comments and strings.
  expect(built.outputFiles[0].text).not.toMatch(
    /\bimport\s*(?:\(|\/[/*]|<!--|-->)/,
  );
  let dynamicAttempts = 0;
  const messages: { type: string }[] = [];
  const api: {
    showUI: () => void;
    on: () => void;
    currentPage: { selection: unknown[] };
    ui: {
      postMessage: (message: { type: string }) => void;
      onmessage?: (command: unknown) => Promise<void>;
    };
  } = {
    showUI() {},
    on() {},
    currentPage: { selection: [] },
    ui: { postMessage: (e) => messages.push(e) },
  };
  Object.assign(api, { clientStorage: { getAsync: async () => undefined } });
  const context = vm.createContext(
    {
      figma: api,
      __html__: "<main/>",
      setTimeout,
      clearTimeout,
      console,
      Function: function () {
        dynamicAttempts++;
        throw Error("Dynamic code is prohibited");
      },
    },
    { codeGeneration: { strings: false, wasm: false } },
  );
  vm.runInContext(built.outputFiles[0].text, context, { timeout: 5000 });
  await api.ui.onmessage!({
    version: 1,
    requestId: "smoke",
    type: "INIT",
    payload: {},
  });
  expect(messages[0].type).toBe("RESULT");
  expect(dynamicAttempts).toBe(0);
});
