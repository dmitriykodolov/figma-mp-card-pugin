import { describe, it, expect, beforeEach, vi } from "vitest";
import { mockFigma, Node } from "../mocks/figma";
import { META } from "../../src/shared/constants";
import { data } from "../fixtures/data";
import * as templates from "../../src/plugin/controllers/template.controller";
import {
  preflight,
  begin,
} from "../../src/plugin/controllers/generation.controller";
import {
  saveProfile,
  listProfiles,
} from "../../src/plugin/repositories/export-profile.repository";
import { defaultSettings } from "../../src/core/export/export.schema";
import { plan } from "../../src/plugin/controllers/export.controller";
import {
  cancelActive,
  waitFor,
  startJob,
  deliver,
  endJob,
} from "../../src/plugin/jobs";
let env: ReturnType<typeof mockFigma>;
beforeEach(() => {
  cancelActive();
  env = mockFigma();
});
async function setup() {
  const root = new Node();
  root.name = "Template";
  env.page.appendChild(root);
  const text = new Node();
  text.type = "TEXT";
  text.name = "Title";
  root.appendChild(text);
  const template = await templates.register({
    nodeId: root.id,
    name: "Template",
  });
  const updated = await templates.saveBinding({
    templateId: template.id,
    expectedRevision: 1,
    nodeId: text.id,
    binding: {
      id: "binding",
      targetKey: "ignored",
      type: "TEXT",
      source: "attributes.title",
      required: true,
    },
    replaceContents: false,
  });
  return { root, text, template: updated };
}
async function finished() {
  await vi.waitFor(() =>
    expect(env.messages.some((m) => m.type === "JOB_FINISHED")).toBe(true),
  );
  return env.messages.find((m) => m.type === "JOB_FINISHED")!.payload as {
    status: string;
    results: { rootNodeId?: string }[];
  };
}
describe("document generation", () => {
  it("uses keys after clone changes IDs and leaves original text unchanged", async () => {
    const { root, text, template } = await setup();
    await begin(
      {
        dataset: data,
        recordIds: ["0001", "0002"],
        templateIds: [template.id],
        revisions: { [template.id]: template.revision },
        assets: [],
        warningsConfirmed: false,
      },
      "request",
    );
    const result = await finished();
    expect(result).toMatchObject({ status: "COMPLETED" });
    expect(text.characters).toBe("Original");
    expect(result.results).toHaveLength(2);
    const clone = env.page.children.find(
      (n) => n.id === result.results[0].rootNodeId,
    )!;
    expect(clone.id).not.toBe(root.id);
    expect(clone.children[0].id).not.toBe(text.id);
    expect(clone.children[0].characters).toBe("Первый");
    expect(clone.getPluginData(META.template)).toBe("");
    expect(clone.getPluginData(META.generated)).toContain("attributeSnapshot");
  });
  it("removes incomplete clones after a font error during execution", async () => {
    const { template, root } = await setup();
    env.api.loadFontAsync
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("font failed"));
    await begin(
      {
        dataset: data,
        recordIds: ["0001"],
        templateIds: [template.id],
        revisions: { [template.id]: template.revision },
        assets: [],
        warningsConfirmed: false,
      },
      "r",
    );
    expect((await finished()).status).toBe("FAILED");
    expect(env.page.children).toEqual([root]);
  });
  it("rejects stale revision and duplicate keys before cloning", async () => {
    const { template, text, root } = await setup();
    const duplicate = text.clone();
    const payload = {
      dataset: data,
      recordIds: ["0001"],
      templateIds: [template.id],
      revisions: { [template.id]: template.revision },
      assets: [],
      warningsConfirmed: false,
    };
    await expect(preflight(payload)).rejects.toThrow("Повтор ключа");
    duplicate.remove();
    await expect(
      preflight({ ...payload, revisions: { [template.id]: 1 } }),
    ).rejects.toThrow("изменился");
    expect(env.page.children).toEqual([root]);
  });
  it("commits template edits only at the expected revision", async () => {
    const { template } = await setup();
    const saved = await templates.update({
      templateId: template.id,
      expectedRevision: template.revision,
      name: "Renamed",
      exportTargetKeys: template.exportTargetKeys,
    });
    expect(saved.revision).toBe(template.revision + 1);
    await expect(
      templates.update({
        templateId: template.id,
        expectedRevision: template.revision,
        name: "Bad",
        exportTargetKeys: [],
      }),
    ).rejects.toThrow("изменился");
    expect((await templates.get(template.id)).template.name).toBe("Renamed");
  });
});
describe("repeat exports", () => {
  async function oldResult(snapshot?: Record<string, string>) {
    const node = new Node();
    env.page.appendChild(node);
    node.setPluginData(META.target, "root");
    node.setPluginData(
      META.generated,
      JSON.stringify({
        schemaVersion: 1,
        runId: "run",
        recordId: "0001",
        templateId: "t",
        revision: 1,
        templateName: "T",
        attributeSnapshot: snapshot,
        exportTargetKeys: ["root"],
        rootNodeId: node.id,
      }),
    );
    return {
      runId: "run",
      targets: [node.id],
      settings: { ...defaultSettings, naming: "{attributes.title}.{ext}" },
      capabilities: { webp: true },
    };
  }
  it("matches imported attributes by exact record ID", async () => {
    const payload = await oldResult();
    expect(
      (
        await plan({
          ...payload,
          fallbackDataset: {
            ...data,
            records: [data.records[1], data.records[0]],
          },
        })
      ).targets[0].path,
    ).toBe("Первый.png");
  });
  it("prefers saved snapshot over a newly imported dataset", async () => {
    const payload = await oldResult({ title: "Historical" });
    expect(
      (await plan({ ...payload, fallbackDataset: data })).targets[0].path,
    ).toBe("Historical.png");
  });
  it("blocks missing attributes without changing result metadata", async () => {
    const payload = await oldResult();
    await expect(plan(payload)).rejects.toThrow("токен");
    expect(env.page.children[0].getPluginData(META.generated)).not.toContain(
      "attributeSnapshot",
    );
  });
});
describe("profiles and acknowledgement", () => {
  it("waits for successful storage and checks revisions", async () => {
    const profile = {
      schemaVersion: 1 as const,
      id: "p",
      name: "P",
      revision: 1,
      settings: defaultSettings,
    };
    await saveProfile(profile, null);
    await expect(saveProfile(profile, null)).rejects.toThrow("изменился");
    env.api.clientStorage.setAsync.mockRejectedValueOnce(
      new Error("storage failed"),
    );
    await expect(saveProfile({ ...profile, name: "Lost" }, 1)).rejects.toThrow(
      "storage failed",
    );
    expect((await listProfiles())[0].name).toBe("P");
  });
  it("accepts identical ACKs and rejects conflicting duplicates", async () => {
    const job = startJob();
    const pending = waitFor(job, "f", 1000);
    deliver(job.id, "f", { status: "SUCCESS" }, true);
    expect(await pending).toEqual({ status: "SUCCESS" });
    expect(() =>
      deliver(job.id, "f", { status: "SUCCESS" }, true),
    ).not.toThrow();
    expect(() => deliver(job.id, "f", { status: "FAILED" }, true)).toThrow(
      "Конфликт",
    );
    endJob(job, {});
  });
});
