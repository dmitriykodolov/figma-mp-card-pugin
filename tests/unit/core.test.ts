import { describe, it, expect } from "vitest";
import { validateDataset } from "../../src/core/data/data.service";
import { resolveBinding } from "../../src/core/bindings/binding-resolver";
import { parseCsv, csvDataset } from "../../src/ui/services/csv-parser";
import { outputPath, uniquePaths } from "../../src/core/export/naming";
import {
  defaultSettings,
  exportSettingsSchema,
} from "../../src/core/export/export.schema";
import { parseCommand } from "../../src/shared/contracts/commands";
import { validateSvg } from "../../src/core/data/svg-validator";
import { utf8 } from "../../src/core/data/asset-format";
import { data } from "../fixtures/data";
import type { Binding } from "../../src/core/bindings/binding.types";
const b: Binding = {
  id: "b",
  targetKey: "key",
  type: "TEXT",
  source: "attributes.title",
  required: true,
};
describe("Dataset and binding boundaries", () => {
  it("preserves leading zero IDs and false/zero/empty values", () => {
    expect(validateDataset(data).records[0].id).toBe("0001");
    for (const key of ["count", "enabled", "empty"])
      expect(
        resolveBinding(data.records[0], { ...b, source: `attributes.${key}` }),
      ).toBe(data.records[0].attributes[key]);
  });
  it("rejects duplicate IDs", () =>
    expect(() =>
      validateDataset({ ...data, records: [data.records[0], data.records[0]] }),
    ).toThrow("ID"));
  it("rejects forbidden object keys", () =>
    expect(() =>
      validateDataset(
        JSON.parse(
          '{"id":"d","name":"D","fields":[],"records":[{"id":"r","attributes":{"__proto__":"bad"},"assets":{}}]}',
        ),
      ),
    ).toThrow());
  it("skips optional missing values but rejects invalid present values", () => {
    expect(
      resolveBinding(data.records[1], {
        ...b,
        source: "attributes.missing",
        required: false,
      }),
    ).toBeUndefined();
    expect(() =>
      resolveBinding(data.records[0], {
        ...b,
        type: "OPACITY",
        source: "attributes.title",
        required: false,
      }),
    ).toThrow();
  });
  it("rejects expressions in text format", () =>
    expect(() =>
      resolveBinding(data.records[0], { ...b, format: "{value + 1}" }),
    ).toThrow());
});
describe("CSV imports", () => {
  it("supports BOM, quotes, semicolon, multiline and preserves zeros", () => {
    const preview = parseCsv('\ufeffid;title\n001;"A; B\nC"');
    expect(preview.rows[0]).toEqual(["001", "A; B\nC"]);
    expect(
      csvDataset(
        preview,
        preview.headers.map((key) => ({
          key,
          label: key,
          type: "string",
          required: false,
        })),
        "id",
      ).records[0].id,
    ).toBe("001");
  });
  it("rejects duplicate headers before accepting data", () =>
    expect(() => parseCsv("id,id\na,b")).toThrow());
  it("reports incorrect numeric cells", () => {
    const preview = parseCsv("id,n\n001,12px");
    expect(() =>
      csvDataset(
        preview,
        [
          { key: "id", label: "id", type: "string", required: true },
          { key: "n", label: "n", type: "number", required: false },
        ],
        "id",
      ),
    ).toThrow("Строка 2");
  });
});
describe("export rules", () => {
  it("accepts PNG NONE and decimal byte limits", () => {
    expect(
      exportSettingsSchema.parse({
        ...defaultSettings,
        limit: { maxBytes: 500000 },
      }).limit?.maxBytes,
    ).toBe(500000);
  });
  it("rejects EXACT with resize", () => {
    expect(
      exportSettingsSchema.safeParse({
        ...defaultSettings,
        size: {
          type: "EXACT",
          width: 100,
          height: 100,
          mode: "FIT",
          anchor: "CENTER",
        },
        processing: {
          ...defaultSettings.processing,
          resize: { allowed: true, minWidth: 20, minHeight: 20 },
        },
      }).success,
    ).toBe(false);
  });
  it("rejects postprocessing P3", () =>
    expect(
      exportSettingsSchema.safeParse({
        ...defaultSettings,
        format: "WEBP",
        colorProfile: "DISPLAY_P3_V4",
      }).success,
    ).toBe(false));
  it("sanitizes token separators without creating directories", () =>
    expect(
      outputPath(
        "{record.id}/{frame.name}.{ext}",
        { "record.id": "a/b", "frame.name": "Hello", ext: "png" },
        "_v2",
      ),
    ).toBe("a_b/Hello_v2.png"));
  it.each([
    "../{frame.name}.{ext}",
    "/{frame.name}.{ext}",
    "CON/{frame.name}.{ext}",
    "a//{frame.name}.{ext}",
  ])("rejects unsafe path %s", (pattern) =>
    expect(() =>
      outputPath(pattern, { "frame.name": "x", ext: "png" }, ""),
    ).toThrow(),
  );
  it("detects collisions ignoring case and Unicode normalization", () =>
    expect(() => uniquePaths(["A/é.png", "a/e\u0301.png"])).toThrow());
  it("rejects missing and null tokens", () =>
    expect(() =>
      outputPath(
        "{attributes.x}.{ext}",
        { ext: "png", "attributes.x": null },
        "",
      ),
    ).toThrow());
});
describe("SVG input", () => {
  it("accepts paths, viewBox and internal gradients", () =>
    expect(
      validateSvg(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 200"><defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs><path d="M0 0 L1 1" fill="url(#g)"/></svg>',
      ),
    ).toEqual({ width: 100, height: 200 }));
  it.each([
    "<script/>",
    "<foreignObject/>",
    '<image href="data:image/png;base64,abc"/>',
    '<path onclick="x()"/>',
    '<use href="https://example.com/a.svg"/>',
    '<path fill="url(#missing)"/>',
    '<g id="a"><use href="#a"/></g>',
    '<defs><g id="a"><use href="#b"/></g><g id="b"><use href="#a"/></g></defs>',
  ])("rejects unsafe/unsupported SVG %s", (body) =>
    expect(() =>
      validateSvg(`<svg viewBox="0 0 10 10">${body}</svg>`),
    ).toThrow(),
  );
  it("rejects DTD and multiple roots", () => {
    expect(() =>
      validateSvg('<!DOCTYPE svg><svg viewBox="0 0 1 1"/>'),
    ).toThrow();
    expect(() => validateSvg('<svg viewBox="0 0 1 1"/><svg/>')).toThrow();
  });
  it("rejects malformed UTF8", () =>
    expect(() => utf8(new Uint8Array([0xe0, 0x80, 0x80]))).toThrow());
});
describe("command validation", () => {
  it("rejects unknown versions and malformed byte messages", () => {
    expect(() =>
      parseCommand({ version: 2, requestId: "r", type: "INIT", payload: {} }),
    ).toThrow();
    expect(() =>
      parseCommand({
        version: 1,
        requestId: "r",
        type: "ASSET_PROVIDE",
        payload: {
          jobId: "j",
          assetId: "a",
          bytes: "unsafe",
          format: "SVG",
          mimeType: "image/svg+xml",
        },
      }),
    ).toThrow();
  });
});
