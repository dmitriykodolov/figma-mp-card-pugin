import { test, expect } from "@playwright/test";
import { defaultSettings } from "../../src/core/export/export.schema";
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.addEventListener("message", (e) => {
      const c = e.data?.pluginMessage;
      if (!c?.requestId || ["RESULT", "ERROR"].includes(c.type)) return;
      let payload: unknown = {};
      if (c.type === "INIT") payload = { selection: [] };
      if (c.type === "TEMPLATE_LIST")
        payload = { templates: [], diagnostics: [] };
      if (c.type === "RUN_LIST" || c.type === "EXPORT_PROFILE_LIST")
        payload = [];
      window.postMessage(
        {
          pluginMessage: {
            version: 1,
            type: "RESULT",
            requestId: c.requestId,
            payload,
          },
        },
        "*",
      );
    });
  });
  await page.goto("/");
});
test("CSV import through the form, navigation and responsive layout", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.locator('input[accept=".csv,.json"]').setInputFiles({
    name: "data.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("id,title\n0001,Hello\n0002,World"),
  });
  await page.getByRole("button", { name: "Применить импорт" }).click();
  await expect(page.getByText("Импортировано записей — 2")).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "0001", exact: true }).first(),
  ).toBeVisible();
  for (const name of ["Шаблоны", "Привязки", "Генерация", "Экспорт"])
    await page
      .getByRole("navigation")
      .getByRole("button", { name, exact: true })
      .click();
  await page.setViewportSize({ width: 400, height: 780 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(400);
  expect(errors).toEqual([]);
});
test("invalid JSON preserves the current Dataset and leaves correction available", async ({
  page,
}) => {
  const input = page.locator('input[accept=".csv,.json"]');
  await input.setInputFiles({
    name: "data.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("id,title\n0001,Hello"),
  });
  await page.getByRole("button", { name: "Применить импорт" }).click();
  await input.setInputFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from("{}"),
  });
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "Hello", exact: true }),
  ).toBeVisible();
  await expect(input).toBeEnabled();
});
test("real PNG/JPEG/WebP encoders honor geometry, byte limits, alpha and cancellation", async ({
  page,
}) => {
  const result = await page.evaluate(async (base) => {
    const pipelineUrl = "/processing/raster-pipeline.ts",
      loaderUrl = "/services/asset-loader.ts";
    const { processFile, webpSupported } = await import(pipelineUrl);
    const { canvasBytes, decodeImage, loadAsset } = await import(loaderUrl);
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 120;
    const ctx = canvas.getContext("2d")!;
    const gradient = ctx.createLinearGradient(0, 0, 160, 120);
    gradient.addColorStop(0, "rgba(255,0,0,0.2)");
    gradient.addColorStop(1, "#2764cc");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 160, 120);
    ctx.fillStyle = "white";
    ctx.font = "16px sans-serif";
    ctx.fillText("Test 0123", 10, 40);
    const source: Uint8Array = await canvasBytes(canvas, "image/png");
    const atLimit = await processFile(
      source,
      { ...structuredClone(base), limit: { maxBytes: source.length } },
      () => false,
    );
    let impossible = "",
      cancelled = "";
    try {
      await processFile(
        source,
        { ...structuredClone(base), limit: { maxBytes: 1 } },
        () => false,
      );
    } catch (e) {
      impossible = (e as { code: string }).code;
    }
    try {
      await processFile(source, structuredClone(base), () => true);
    } catch (e) {
      cancelled = (e as { code: string }).code;
    }
    const optimized = await processFile(
      source,
      {
        ...structuredClone(base),
        processing: { ...base.processing, pngOptimization: "LOSSLESS" },
      },
      () => false,
    );
    const decoded = await decodeImage(optimized.bytes, "image/png");
    const comparison = document.createElement("canvas");
    comparison.width = 160;
    comparison.height = 120;
    const cc = comparison.getContext("2d")!;
    cc.drawImage(decoded, 0, 0);
    const a = ctx.getImageData(0, 0, 160, 120).data,
      b = cc.getImageData(0, 0, 160, 120).data;
    let changed = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) changed++;
    const exact = [];
    for (const format of ["JPG", "WEBP"]) {
      const output = await processFile(
        source,
        {
          ...structuredClone(base),
          format,
          size: {
            type: "EXACT",
            width: 200,
            height: 200,
            mode: "FIT",
            anchor: "CENTER",
          },
        },
        () => false,
      );
      const img = await decodeImage(
        output.bytes,
        format === "JPG" ? "image/jpeg" : "image/webp",
      );
      const target = document.createElement("canvas");
      target.width = target.height = 200;
      const context = target.getContext("2d")!;
      context.drawImage(img, 0, 0);
      exact.push({
        format,
        width: output.width,
        height: output.height,
        corner: [...context.getImageData(0, 0, 1, 1).data],
      });
    }
    const quality = await processFile(
      source,
      { ...structuredClone(base), format: "JPG", limit: { maxBytes: 2800 } },
      () => false,
    );
    const webpBytes = await canvasBytes(canvas, "image/webp", 0.95);
    const imported = await loadAsset(
      new File([webpBytes], "alpha.webp", { type: "image/webp" }),
    );
    const alphaImage = await decodeImage(imported.bytes, "image/png");
    cc.clearRect(0, 0, 160, 120);
    cc.drawImage(alphaImage, 0, 0);
    const alpha = cc.getImageData(0, 0, 1, 1).data[3];
    return {
      atLimit: atLimit.bytes.length,
      source: source.length,
      optimized: optimized.bytes.length,
      changed,
      impossible,
      cancelled,
      exact,
      quality: {
        bytes: quality.bytes.length,
        quality: quality.appliedQuality,
        attempts: quality.attempts,
      },
      webp: await webpSupported(),
      imported: { format: imported.manifest.preparedFormat, alpha },
    };
  }, defaultSettings);
  expect(result.atLimit).toBe(result.source);
  expect(result.optimized).toBeLessThanOrEqual(result.source);
  expect(result.changed).toBe(0);
  expect(result.impossible).toBe("EXPORT_SIZE_LIMIT_EXCEEDED");
  expect(result.cancelled).toBe("JOB_CANCELLED");
  expect(result.webp).toBe(true);
  expect(result.quality.bytes).toBeLessThanOrEqual(2800);
  expect(result.quality.attempts).toBeGreaterThan(1);
  expect(result.quality.quality).toBeGreaterThanOrEqual(75);
  expect(result.exact.map((e) => [e.width, e.height])).toEqual([
    [200, 200],
    [200, 200],
  ]);
  expect(result.exact[0].corner).toEqual([255, 255, 255, 255]);
  expect(result.imported.format).toBe("PNG");
  expect(result.imported.alpha).toBeLessThan(255);
});
