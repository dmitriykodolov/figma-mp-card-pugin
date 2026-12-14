<script setup lang="ts">
import { ref, computed, onMounted, watch } from "vue";
import { useDataStore } from "./stores/data.store";
import { request, subscribe } from "./services/plugin-client";
import { parseCsv, csvDataset, type CsvPreview } from "./services/csv-parser";
import { loadAsset } from "./services/asset-loader";
import { validateDataset } from "../core/data/data.service";
import type { DataField } from "../core/data/data.types";
import type { Template } from "../core/templates/template.types";
import type { Binding } from "../core/bindings/binding.types";
import {
  defaultSettings,
  type ExportSettings,
  type ExportProfile,
} from "../core/export/export.schema";
import { exportSettingsSchema } from "../core/export/export.schema";
import type {
  ExportTarget,
  ExportFileResult,
  Run,
} from "../core/export/export.types";
import type {
  SelectionItem,
  PluginEvent,
  Diagnostic,
} from "../shared/contracts/events";
import { uid, diagnostic, fail, normalizePath } from "../shared/utils";
import { processFile, webpSupported } from "./processing/raster-pipeline";
import { LIMITS } from "../shared/constants";
import { Archive, download } from "./services/zip-export";
const store = useDataStore();
const tabs = ["Данные", "Шаблоны", "Привязки", "Генерация", "Экспорт"];
const tab = ref(0),
  working = ref(false),
  error = ref(""),
  notice = ref("");
const templates = ref<Template[]>([]),
  selection = ref<SelectionItem[]>([]),
  templateId = ref(""),
  nodes = ref<SelectionItem[]>([]);
const template = computed(() =>
  templates.value.find((t) => t.id === templateId.value),
);
const csv = ref<CsvPreview>(),
  fields = ref<DataField[]>([]),
  idColumn = ref(""),
  keepEmpty = ref(false);
const selectedRecords = ref<string[]>([]),
  selectedTemplates = ref<string[]>([]);
const newName = ref(""),
  exportKeys = ref<string[]>([]);
const bindingType = ref<Binding["type"]>("TEXT"),
  source = ref(""),
  required = ref(true),
  format = ref("{value}"),
  paintIndex = ref(0),
  imageTarget = ref<"FILL_SLOT" | "GRAPHIC_CONTAINER">("FILL_SLOT"),
  imageMode = ref<Binding["imageMode"]>("FIT"),
  replaceContents = ref(false);
const bindingTypes: Binding["type"][] = [
  "TEXT",
  "IMAGE",
  "COLOR",
  "VISIBILITY",
  "WIDTH",
  "HEIGHT",
  "POSITION_X",
  "POSITION_Y",
  "OPACITY",
];
const generationExamples = ref<string[]>([]);
const missingAssets = computed(() =>
  [
    ...new Set(
      store.dataset?.records.flatMap((r) =>
        Object.values(r.assets).map((a) => a.path),
      ) || [],
    ),
  ].filter((path) => !store.assets.some((a) => a.manifest.path === path)),
);
const diagnostics = ref<Diagnostic[]>([]),
  warningsConfirmed = ref(false),
  generationReady = ref(false),
  exportReady = ref(false);
const job = ref<{
  id: string;
  kind: "generation" | "export";
  seq: number;
  processed: number;
  total: number;
  cancelled: boolean;
}>();
const busy = computed(() => working.value || Boolean(job.value));
type RunView = Run & {
  targets: { nodeId: string; name: string; recordId: string }[];
};
const runs = ref<RunView[]>([]),
  runId = ref(""),
  targets = ref<string[]>([]),
  profiles = ref<ExportProfile[]>([]),
  profileId = ref(""),
  profileName = ref("Мой профиль");
const settings = ref<ExportSettings>(structuredClone(defaultSettings));
const raster = computed(() =>
  "processing" in settings.value ? settings.value : undefined,
);
const sizeMode = ref<"SCALE" | "WIDTH" | "HEIGHT" | "EXACT">("SCALE"),
  sizeValue = ref(1),
  exactWidth = ref(900),
  exactHeight = ref(1200),
  exactMode = ref<"FIT" | "FILL">("FIT");
const limitEnabled = ref(false),
  limitAmount = ref(500),
  limitUnit = ref(1000),
  useFallback = ref(false);
const plannedTargets = ref<ExportTarget[]>([]),
  lastResult = ref<Record<string, unknown>>(),
  archiveBlob = ref<Blob>();
const archive = new Archive();
const capabilities = ref({ webp: false });
const readyToSave = computed(() => Boolean(archiveBlob.value));
const partial = computed(() => lastResult.value?.status !== "COMPLETED");
const partialConfirmed = ref(false);
async function action(callback: () => Promise<void>) {
  error.value = "";
  notice.value = "";
  working.value = true;
  try {
    await callback();
  } catch (e) {
    const detail = diagnostic(e);
    error.value = `${detail.code} — ${detail.message}`;
  } finally {
    working.value = false;
  }
}
function invalidate() {
  generationReady.value = false;
  exportReady.value = false;
  warningsConfirmed.value = false;
}
watch(tab, () => {
  if (!busy.value)
    void request("SETTINGS_SAVE", {
      settings: { schemaVersion: 1, lastTab: tab.value },
    }).catch((e) => {
      error.value = diagnostic(e).message;
    });
});
watch(
  () => [
    store.dataset,
    store.assets,
    selectedRecords.value,
    selectedTemplates.value,
    settings.value,
    targets.value,
    useFallback.value,
  ],
  invalidate,
  { deep: true },
);
watch([sizeMode, sizeValue, exactWidth, exactHeight, exactMode], () => {
  if (raster.value)
    raster.value.size =
      sizeMode.value === "EXACT"
        ? {
            type: "EXACT",
            width: exactWidth.value,
            height: exactHeight.value,
            mode: exactMode.value,
            anchor: "CENTER",
          }
        : { type: sizeMode.value, value: sizeValue.value };
});
watch([limitEnabled, limitAmount, limitUnit], () => {
  settings.value.limit = limitEnabled.value
    ? { maxBytes: Math.round(limitAmount.value * limitUnit.value) }
    : undefined;
});
watch(imageTarget, () => {
  imageMode.value = imageTarget.value === "GRAPHIC_CONTAINER" ? "FIT" : "KEEP";
});

watch(runId, () => {
  targets.value =
    runs.value
      .find((r) => r.runId === runId.value)
      ?.targets.map((t) => t.nodeId) || [];
  exportReady.value = false;
});
async function refresh() {
  const list = await request<{
    templates: Template[];
    diagnostics: { message: string }[];
  }>("TEMPLATE_LIST", {});
  templates.value = list.templates;
  if (!templates.value.some((t) => t.id === templateId.value))
    templateId.value = templates.value[0]?.id || "";
  if (list.diagnostics.length)
    notice.value = list.diagnostics.map((d) => d.message).join("\n");
  runs.value = await request<RunView[]>("RUN_LIST", {});
  profiles.value = await request<ExportProfile[]>("EXPORT_PROFILE_LIST", {});
  if (!runs.value.some((r) => r.runId === runId.value))
    runId.value = runs.value[0]?.runId || "";
  await loadTemplate();
}
async function loadTemplate() {
  if (!templateId.value) {
    nodes.value = [];
    return;
  }
  const result = await request<{ template: Template; nodes: SelectionItem[] }>(
    "TEMPLATE_GET",
    { templateId: templateId.value },
  );
  nodes.value = result.nodes;
  newName.value = result.template.name;
  exportKeys.value = [...result.template.exportTargetKeys];
  invalidate();
}
function fileList(event: Event) {
  return [...((event.target as HTMLInputElement).files || [])];
}
async function importData(event: Event) {
  const file = fileList(event)[0];
  if (!file) return;
  await action(async () => {
    const text = await file.text();
    if (file.name.toLowerCase().endsWith(".csv")) {
      const parsed = parseCsv(text);
      csv.value = parsed;
      fields.value = parsed.headers.map((key) => ({
        key,
        label: key,
        type: "string",
        required: false,
      }));
      idColumn.value = parsed.headers.includes("id") ? "id" : parsed.headers[0];
    } else {
      const data = validateDataset(JSON.parse(text));
      store.dataset = data;
      selectedRecords.value = data.records.map((r) => r.id);
      csv.value = undefined;
      notice.value = `Импортировано записей — ${data.records.length}`;
    }
  });
}
async function confirmCsv() {
  await action(async () => {
    const data = csvDataset(
      csv.value!,
      fields.value,
      idColumn.value,
      keepEmpty.value,
    );
    store.dataset = data;
    selectedRecords.value = data.records.map((r) => r.id);
    csv.value = undefined;
    notice.value = `Импортировано записей — ${data.records.length}`;
  });
}
async function importAssets(event: Event) {
  const files = fileList(event);
  await action(async () => {
    const next = [...store.assets];
    const warnings: string[] = [];
    for (const file of files) {
      try {
        const asset = await loadAsset(file);
        if (next.some((a) => a.manifest.path === asset.manifest.path))
          fail(
            "ASSET_INVALID",
            `Повтор пути ${asset.manifest.path}. Удалите прежний файл для замены`,
          );
        if (
          next.reduce((n, a) => n + a.bytes.length, 0) + asset.bytes.length >
          LIMITS.assetTotalBytes
        )
          fail(
            "ASSET_INVALID",
            "Общий объём ресурсов превышает 256 МБ. Импортируйте меньшую партию",
          );
        next.push(asset);
        if (asset.warning) warnings.push(asset.warning);
      } catch (e) {
        warnings.push(`${file.name} — ${diagnostic(e).message}`);
      }
    }
    store.assets = next;
    notice.value = warnings.join("\n") || `Ресурсов — ${next.length}`;
  });
}
function renameAsset(id: string, event: Event) {
  const input = event.target as HTMLInputElement;
  try {
    const path = normalizePath(input.value);
    if (
      store.assets.some(
        (a) => a.manifest.assetId !== id && a.manifest.path === path,
      )
    )
      fail("ASSET_INVALID", "Путь уже используется");
    store.assets = store.assets.map((a) =>
      a.manifest.assetId === id
        ? { ...a, manifest: { ...a.manifest, path } }
        : a,
    );
    invalidate();
  } catch (e) {
    error.value = diagnostic(e).message;
    input.value = store.assets.find(
      (a) => a.manifest.assetId === id,
    )!.manifest.path;
  }
}
async function register() {
  await action(async () => {
    if (selection.value.length !== 1)
      fail("INVALID_VALUE", "Выберите один корневой узел в Figma");
    const root = selection.value[0];
    const value = await request<Template>("TEMPLATE_REGISTER", {
      nodeId: root.id,
      name: root.name,
    });
    await refresh();
    templateId.value = value.id;
  });
}
async function saveTemplate() {
  await action(async () => {
    const t = template.value!;
    await request("TEMPLATE_UPDATE", {
      templateId: t.id,
      expectedRevision: t.revision,
      name: newName.value,
      exportTargetKeys: exportKeys.value,
    });
    await refresh();
    notice.value = "Настройки шаблона сохранены";
  });
}
async function assignKey(n: SelectionItem) {
  await action(async () => {
    if (
      n.key &&
      !window.confirm(
        "Переназначить ключ этого слоя? Привязки останутся на прежнем ключе.",
      )
    )
      return;
    await request("TEMPLATE_TARGET_KEY_SET", {
      templateId: templateId.value,
      expectedRevision: template.value!.revision,
      nodeId: n.id,
      reassign: Boolean(n.key),
    });
    await refresh();
  });
}
async function removeTemplate() {
  await action(async () => {
    const t = template.value!;
    await request("TEMPLATE_REMOVE", {
      templateId: t.id,
      expectedRevision: t.revision,
    });
    await refresh();
  });
}
async function saveBinding() {
  await action(async () => {
    const t = template.value!;
    const node = selection.value[0];
    if (!node) fail("INVALID_VALUE", "Выберите слой в Figma");
    const key = node.key || uid();
    const existing = t.bindings.find(
      (b) =>
        b.targetKey === node.key &&
        b.type === bindingType.value &&
        (!["IMAGE", "COLOR"].includes(b.type) ||
          b.paintIndex === paintIndex.value),
    );
    const binding: Binding = {
      id: existing?.id || uid(),
      targetKey: key,
      type: bindingType.value,
      source: source.value,
      required: required.value,
    };
    if (binding.type === "TEXT") binding.format = format.value;
    if (binding.type === "IMAGE") {
      binding.imageTarget = imageTarget.value;
      binding.imageMode = imageMode.value;
    }
    if (
      binding.type === "COLOR" ||
      (binding.type === "IMAGE" && imageTarget.value === "FILL_SLOT")
    )
      binding.paintIndex = paintIndex.value;
    await request("BINDING_SAVE", {
      templateId: t.id,
      expectedRevision: t.revision,
      nodeId: node.id,
      binding,
      replaceContents: replaceContents.value,
    });
    await refresh();
    notice.value = "Привязка сохранена";
  });
}
async function removeBinding(id: string) {
  await action(async () => {
    const t = template.value!;
    await request("BINDING_REMOVE", {
      templateId: t.id,
      expectedRevision: t.revision,
      bindingId: id,
    });
    await refresh();
  });
}
function generationPayload() {
  if (!store.dataset) fail("INVALID_DATASET", "Импортируйте Dataset");
  return {
    dataset: store.dataset,
    recordIds: selectedRecords.value,
    templateIds: selectedTemplates.value,
    revisions: Object.fromEntries(
      templates.value.map((t) => [t.id, t.revision]),
    ),
    assets: store.assets.map((a) => a.manifest),
    warningsConfirmed: warningsConfirmed.value,
  };
}
async function preflightGeneration() {
  await action(async () => {
    const result = await request<{
      tasks: number;
      diagnostics: Diagnostic[];
      examples: string[];
    }>("PREFLIGHT", generationPayload());
    generationExamples.value = result.examples;
    diagnostics.value = result.diagnostics;
    generationReady.value = !result.diagnostics.some(
      (d) => d.severity === "error",
    );
    notice.value = `Задач — ${result.tasks}`;
  });
}
async function startGeneration() {
  await action(async () => {
    const event = await request<PluginEvent>(
      "GENERATION_START",
      generationPayload(),
    );
    job.value = {
      id: event.jobId!,
      kind: "generation",
      seq: 0,
      processed: 0,
      total: (event.payload as { total: number }).total,
      cancelled: false,
    };
    lastResult.value = undefined;
  });
}
function exportPayload() {
  return {
    runId: runId.value,
    targets: targets.value,
    settings: exportSettingsSchema.parse(settings.value),
    profileSnapshot: {
      schemaVersion: 1 as const,
      id: profileId.value || "session",
      name: profileName.value,
      revision:
        profiles.value.find((p) => p.id === profileId.value)?.revision || 1,
      settings: exportSettingsSchema.parse(settings.value),
    },
    capabilities: capabilities.value,
    ...(useFallback.value ? { fallbackDataset: store.dataset } : {}),
  };
}
async function preflightExport() {
  await action(async () => {
    if (useFallback.value && !store.dataset)
      fail("INVALID_DATASET", "Импортируйте Dataset");
    const plan = await request<{ targets: ExportTarget[] }>(
      "EXPORT_PREFLIGHT",
      exportPayload(),
    );
    plannedTargets.value = plan.targets;
    exportReady.value = true;
  });
}
async function startExport() {
  await action(async () => {
    archive.clear();
    archiveBlob.value = undefined;
    lastResult.value = undefined;
    partialConfirmed.value = false;
    const event = await request<PluginEvent>("EXPORT_START", exportPayload());
    job.value = {
      id: event.jobId!,
      kind: "export",
      seq: 0,
      processed: 0,
      total: (event.payload as { total: number }).total,
      cancelled: false,
    };
  });
}
async function cancel() {
  if (!job.value) return;
  job.value.cancelled = true;
  await action(async () => {
    await request(
      job.value!.kind === "export" ? "EXPORT_CANCEL" : "GENERATION_CANCEL",
      { jobId: job.value!.id },
    );
  });
}
async function saveProfile(duplicate = false) {
  await action(async () => {
    const old = profiles.value.find((p) => p.id === profileId.value);
    const profile: ExportProfile = {
      schemaVersion: 1,
      id: duplicate || !old ? uid() : old.id,
      name: profileName.value,
      revision: 1,
      settings: exportSettingsSchema.parse(settings.value),
    };
    const saved = await request<ExportProfile>("EXPORT_PROFILE_SAVE", {
      profile,
      expectedRevision: duplicate || !old ? null : old.revision,
    });
    profileId.value = saved.id;
    await refresh();
    notice.value = "Профиль сохранён";
  });
}
function applyProfile() {
  const profile = profiles.value.find((p) => p.id === profileId.value);
  settings.value = structuredClone(profile?.settings || defaultSettings);
  profileName.value = profile?.name || "Мой профиль";
  if ("size" in settings.value) {
    const size = settings.value.size;
    sizeMode.value = size.type;
    if (size.type === "EXACT") {
      exactWidth.value = size.width;
      exactHeight.value = size.height;
      exactMode.value = size.mode;
    } else sizeValue.value = size.value;
  }
  limitEnabled.value = Boolean(settings.value.limit);
  limitAmount.value =
    (settings.value.limit?.maxBytes || 500000) / limitUnit.value;
}
function changeFormat(event: Event) {
  const format = (event.target as HTMLSelectElement)
    .value as ExportSettings["format"];
  const previous = settings.value;
  const common = {
    colorProfile: previous.colorProfile,
    contentsOnly: previous.contentsOnly,
    useAbsoluteBounds: previous.useAbsoluteBounds,
    naming: previous.naming,
    suffix: previous.suffix,
    limit: previous.limit,
    failurePolicy: previous.failurePolicy,
  };
  settings.value =
    format === "SVG"
      ? { ...common, format, svgOutlineText: true, svgIdAttribute: false }
      : format === "PDF"
        ? { ...common, format }
        : ({
            ...structuredClone(defaultSettings),
            ...common,
            format,
          } as ExportSettings);
  sizeMode.value = "SCALE";
  sizeValue.value = 1;
}
async function removeProfile() {
  await action(async () => {
    const p = profiles.value.find((p) => p.id === profileId.value)!;
    await request("EXPORT_PROFILE_REMOVE", {
      profileId: p.id,
      expectedRevision: p.revision,
    });
    profileId.value = "";
    await refresh();
    applyProfile();
  });
}
async function removeRun() {
  await action(async () => {
    if (
      !window.confirm("Удалить все сгенерированные макеты выбранного запуска?")
    )
      return;
    const result = await request<{ failed: string[] }>("RUN_REMOVE", {
      runId: runId.value,
      confirmed: true,
    });
    await refresh();
    if (result.failed.length)
      fail("INTERNAL_ERROR", `Не удалены узлы ${result.failed.join(", ")}`);
  });
}
async function saveArchive() {
  await action(async () => {
    if (!archiveBlob.value)
      fail("EXPORT_ARCHIVE_FAILED", "Архив не сформирован");
    download(
      archiveBlob.value,
      `refacto-${lastResult.value?.jobId || "export"}.zip`,
    );
    notice.value = "Скачивание ZIP запрошено. Проверьте сохранённый файл";
  });
}
async function eventReceived(event: PluginEvent) {
  try {
    if (event.type === "SELECTION_CHANGED") {
      selection.value = event.payload as SelectionItem[];
      return;
    }
    if (event.type === "ASSET_REQUEST") {
      const id = (event.payload as { assetId: string }).assetId;
      const asset = store.assets.find((a) => a.manifest.assetId === id);
      if (!asset) fail("ASSET_MISSING", "Ресурс удалён из UI");
      await request("ASSET_PROVIDE", {
        jobId: event.jobId!,
        assetId: id,
        bytes: new Uint8Array(asset.bytes),
        format: asset.manifest.preparedFormat || asset.manifest.format,
        mimeType: asset.manifest.preparedFormat
          ? "image/png"
          : asset.manifest.mimeType,
      });
      return;
    }
    if (!job.value || event.jobId !== job.value.id) return;
    if (event.seq !== undefined) {
      if (event.seq <= job.value.seq) return;
      job.value.seq = event.seq;
    }
    if (event.type === "JOB_PROGRESS") {
      Object.assign(job.value, event.payload);
      return;
    }
    if (event.type === "EXPORT_FILE") {
      const current = job.value;
      const {
        target,
        bytes,
        settings: s,
      } = event.payload as {
        target: ExportTarget;
        bytes: Uint8Array;
        settings: ExportSettings;
      };
      let result: ExportFileResult;
      try {
        const processed = await processFile(bytes, s, () => current.cancelled);
        if (current.cancelled) return;
        archive.add(target.path, processed.bytes);
        const { bytes: output, ...measurements } = processed;
        result = {
          ...target,
          status: "SUCCESS",
          outputBytes: output.length,
          sourceBytes: bytes.length,
          ...measurements,
        };
      } catch (e) {
        const detail = diagnostic(e);
        result = {
          ...target,
          status: "FAILED",
          errorCode: detail.code,
          message: detail.message,
        };
      }
      if (!current.cancelled)
        await request("EXPORT_ACK", {
          jobId: current.id,
          fileId: target.fileId,
          result,
        });
      return;
    }
    if (event.type === "JOB_FINISHED") {
      const kind = job.value.kind;
      lastResult.value = event.payload as Record<string, unknown>;
      job.value = undefined;
      invalidate();
      if (kind === "export") {
        try {
          const manifest = event.payload as { results: ExportFileResult[] };
          archive.retain(
            manifest.results
              .filter((r) => r.status === "SUCCESS")
              .map((r) => r.path),
          );
          archiveBlob.value = await archive.build(event.payload);
          notice.value = "Архив сформирован и готов к сохранению";
        } catch (e) {
          error.value = `EXPORT_ARCHIVE_FAILED — ${diagnostic(e).message}`;
        }
      } else await refresh();
    }
  } catch (e) {
    error.value = diagnostic(e).message;
  }
}
subscribe((event) => {
  void eventReceived(event);
});
onMounted(() => {
  void action(async () => {
    capabilities.value.webp = await webpSupported();
    const initial = await request<{
      selection: SelectionItem[];
      settings?: { lastTab: number };
    }>("INIT", {});
    selection.value = initial.selection;
    tab.value = initial.settings?.lastTab || 0;
    await refresh();
  });
});
const rows = computed(() => store.dataset?.records.slice(0, 20) || []);
const sourceFields = computed(
  () =>
    store.dataset?.fields.map(
      (f) => `${f.type === "asset" ? "assets" : "attributes"}.${f.key}`,
    ) || [],
);
</script>

<template>
  <div class="app">
    <header>
      <div>
        <h1>Refacto</h1>
        <p>Генератор макетов</p>
      </div>
      <button
        :disabled="busy"
        title="Обновить шаблоны и результаты"
        @click="action(refresh)"
      >
        Обновить
      </button>
    </header>
    <nav aria-label="Разделы">
      <button
        v-for="(name, index) in tabs"
        :key="name"
        :class="{ active: tab === index }"
        @click="tab = index"
      >
        {{ name }}
      </button>
    </nav>
    <div v-if="error" class="message error" role="alert">
      {{ error
      }}<button aria-label="Закрыть ошибку" @click="error = ''">×</button>
    </div>
    <div v-if="notice" class="message notice" role="status">{{ notice }}</div>
    <div v-if="job" class="job">
      <div class="row">
        <strong>{{
          job.kind === "generation" ? "Генерация" : "Экспорт"
        }}</strong><span>{{ job.processed }} / {{ job.total }}</span
        ><button :disabled="job.cancelled" @click="cancel">
          {{ job.cancelled ? "Отмена…" : "Отменить" }}
        </button>
      </div>
      <progress :value="job.processed" :max="job.total"></progress>
    </div>
    <main>
      <section v-if="tab === 0">
        <h2>Данные и ресурсы</h2>
        <p class="muted">
          Импортируйте CSV или Dataset JSON, затем добавьте файлы, указанные в
          ресурсных полях.
        </p>
        <fieldset :disabled="busy">
          <div class="row">
            <label class="file-button"
              >Открыть CSV / JSON<input
                type="file"
                accept=".csv,.json"
                @change="importData" /></label
            ><span v-if="store.dataset" class="muted"
              >{{ store.dataset.name }} ·
              {{ store.dataset.records.length }} записей</span
            >
          </div>
          <div v-if="csv" class="panel">
            <h3>Настройка CSV</h3>
            <label
              >Столбец идентификатора<select v-model="idColumn">
                <option v-for="h in csv.headers" :key="h">{{ h }}</option>
              </select></label
            >
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Поле</th>
                    <th>Тип</th>
                    <th>Обязательное</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="f in fields" :key="f.key">
                    <td>{{ f.key }}</td>
                    <td>
                      <select v-model="f.type">
                        <option value="string">Текст</option>
                        <option value="number">Число</option>
                        <option value="boolean">Boolean</option>
                        <option value="asset">Ресурс</option>
                      </select>
                    </td>
                    <td>
                      <input
                        v-model="f.required"
                        type="checkbox"
                        :aria-label="`Обязательное ${f.key}`"
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <label class="check"
              ><input v-model="keepEmpty" type="checkbox" />Сохранять пустые
              строки в текстовых полях</label
            >
            <p class="muted">
              {{ csv.rows.length }} строк. Boolean принимает true / false.
            </p>
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th v-for="h in csv.headers" :key="h">{{ h }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(r, i) in csv.rows.slice(0, 5)" :key="i">
                    <td v-for="(v, j) in r" :key="j">{{ v }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <button class="primary" @click="confirmCsv">
              Применить импорт
            </button>
          </div>
          <template v-if="store.dataset"
            ><div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>ID</th>
                    <th v-for="f in store.dataset.fields" :key="f.key">
                      {{ f.label }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="r in rows" :key="r.id">
                    <td>{{ r.id }}</td>
                    <td v-for="f in store.dataset.fields" :key="f.key">
                      {{
                        f.type === "asset"
                          ? r.assets[f.key]?.path
                          : r.attributes[f.key]
                      }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-if="store.dataset.records.length > 20" class="muted">
              Показаны первые 20 записей.
            </p></template
          >
          <h3>Локальные ресурсы</h3>
          <div class="row">
            <label class="file-button"
              >Выбрать файлы<input
                type="file"
                multiple
                accept=".png,.jpg,.jpeg,.gif,.webp,.svg"
                @change="importAssets" /></label
            ><label class="file-button"
              >Выбрать папку<input
                type="file"
                multiple
                webkitdirectory
                @change="importAssets" /></label
            ><button v-if="store.assets.length" @click="store.assets = []">
              Очистить
            </button>
          </div>
          <p class="muted">
            PNG, JPEG, GIF, WebP и SVG. Для папки путь включает её имя.
          </p>
          <ul class="items">
            <li v-for="a in store.assets" :key="a.manifest.assetId">
              <input
                :value="a.manifest.path"
                :aria-label="`Путь ресурса ${a.manifest.path}`"
                @change="renameAsset(a.manifest.assetId, $event)"
              /><small
                >{{ a.manifest.format }} ·
                {{ a.manifest.byteLength.toLocaleString("ru") }} Б</small
              ><button
                aria-label="Удалить ресурс"
                @click="store.assets = store.assets.filter((v) => v !== a)"
              >
                ×
              </button>
            </li>
          </ul>
          <ul v-if="missingAssets.length" class="diagnostics">
            <li v-for="path in missingAssets" :key="path" class="warning">
              Файл ещё не загружен — {{ path }}
            </li>
          </ul>
        </fieldset>
      </section>
      <section v-if="tab === 1">
        <h2>Шаблоны</h2>
        <p class="muted">
          Выделите существующий Section, Frame или Group в Figma и
          зарегистрируйте его.
        </p>
        <fieldset :disabled="busy">
          <button
            class="primary"
            :disabled="selection.length !== 1"
            @click="register"
          >
            Зарегистрировать выделенное
          </button>
          <p class="selection">
            {{
              selection.map((s) => s.name).join(", ") || "Нет выделения в Figma"
            }}
          </p>
          <template v-if="templates.length"
            ><label
              >Шаблон<select
                v-model="templateId"
                @change="action(loadTemplate)"
              >
                <option v-for="t in templates" :key="t.id" :value="t.id">
                  {{ t.name }} · ревизия {{ t.revision }}
                </option>
              </select></label
            ><label>Имя<input v-model="newName" /></label>
            <h3>Экспортные цели</h3>
            <p class="muted">
              Привязанные слои появляются здесь после сохранения. Для Frame по
              умолчанию выбран корень, для Section — непосредственные фреймы.
            </p>
            <div class="choices">
              <label
                v-for="n in nodes.filter((n) => n.key)"
                :key="n.id"
                class="check"
                ><input v-model="exportKeys" type="checkbox" :value="n.key" />{{
                  n.name
                }}<small>{{ n.type }}</small></label
              >
            </div>
            <details>
              <summary>Ключи слоёв</summary>
              <ul class="items">
                <li v-for="n in nodes" :key="n.id">
                  <span
                    >{{ n.name
                    }}<small>{{ n.key || "Ключ не назначен" }}</small></span
                  ><button @click="assignKey(n)">
                    {{ n.key ? "Переназначить" : "Назначить ключ" }}
                  </button>
                </li>
              </ul>
            </details>
            <div class="row">
              <button class="primary" @click="saveTemplate">
                Сохранить настройки</button
              ><button @click="removeTemplate">Снять регистрацию</button>
            </div></template
          >
          <p v-else class="empty">Зарегистрированных шаблонов пока нет.</p>
        </fieldset>
      </section>
      <section v-if="tab === 2">
        <h2>Привязки</h2>
        <fieldset :disabled="busy">
          <label
            >Шаблон<select v-model="templateId" @change="action(loadTemplate)">
              <option v-for="t in templates" :key="t.id" :value="t.id">
                {{ t.name }}
              </option>
            </select></label
          >
          <p class="selection">
            {{ selection[0]?.name || "Выделите целевой слой в Figma"
            }}<small v-if="selection[0]">{{ selection[0].type }}</small>
          </p>
          <div class="grid">
            <label
              >Свойство<select v-model="bindingType">
                <option v-for="b in bindingTypes" :key="b">{{ b }}</option>
              </select></label
            ><label
              >Источник<input
                v-model="source"
                list="sources"
                placeholder="attributes.title" /><datalist id="sources">
                <option
                  v-for="f in sourceFields"
                  :key="f"
                  :value="f"
                ></option></datalist
            ></label>
          </div>
          <label class="check"
            ><input v-model="required" type="checkbox" />Обязательное
            значение</label
          ><label v-if="bindingType === 'TEXT'"
            >Формат текста<input
              v-model="format"
              placeholder="{value}" /></label
          ><template v-if="bindingType === 'IMAGE'"
            ><label
              >Размещение<select v-model="imageTarget">
                <option value="FILL_SLOT">Заливка слоя</option>
                <option value="GRAPHIC_CONTAINER">
                  Графический Frame-контейнер
                </option>
              </select></label
            ><label
              >Режим<select v-model="imageMode">
                <option v-if="imageTarget === 'FILL_SLOT'" value="KEEP">
                  KEEP
                </option>
                <option value="FIT">FIT</option>
                <option value="FILL">FILL</option>
                <option v-if="imageTarget === 'FILL_SLOT'" value="CROP">
                  CROP
                </option>
              </select></label
            ><label
              v-if="imageTarget === 'GRAPHIC_CONTAINER'"
              class="check warning"
              ><input v-model="replaceContents" type="checkbox" />Всё содержимое
              выбранного Frame заменяемое. При генерации его копия получит новую
              графику.</label
            ></template
          ><label
            v-if="
              bindingType === 'COLOR' ||
              (bindingType === 'IMAGE' && imageTarget === 'FILL_SLOT')
            "
            >Индекс заливки, начиная с 0<input
              v-model.number="paintIndex"
              type="number"
              min="0"
              step="1" /></label
          ><button
            class="primary"
            :disabled="!template || !selection[0] || !source"
            @click="saveBinding"
          >
            Сохранить привязку
          </button>
          <ul class="items">
            <li v-for="b in template?.bindings" :key="b.id">
              <div>
                <strong>{{
                  nodes.find((n) => n.key === b.targetKey)?.name || b.targetKey
                }}</strong><small>{{ b.type }} ← {{ b.source }}</small>
              </div>
              <button @click="removeBinding(b.id)">Удалить</button>
            </li>
          </ul>
        </fieldset>
      </section>
      <section v-if="tab === 3">
        <h2>Генерация</h2>
        <fieldset :disabled="busy">
          <div class="grid">
            <div>
              <h3>Записи</h3>
              <button
                v-if="store.dataset"
                @click="
                  selectedRecords = store.dataset.records.map((r) => r.id)
                "
              >
                Выбрать все
              </button>
              <div class="choices">
                <label
                  v-for="r in store.dataset?.records"
                  :key="r.id"
                  class="check"
                  ><input
                    v-model="selectedRecords"
                    type="checkbox"
                    :value="r.id"
                  />{{ r.id }}</label
                >
              </div>
            </div>
            <div>
              <h3>Шаблоны</h3>
              <div class="choices">
                <label v-for="t in templates" :key="t.id" class="check"
                  ><input
                    v-model="selectedTemplates"
                    type="checkbox"
                    :value="t.id"
                  />{{ t.name }}</label
                >
              </div>
            </div>
          </div>
          <p>
            {{ selectedRecords.length }} × {{ selectedTemplates.length }} =
            {{ selectedRecords.length * selectedTemplates.length }} задач
          </p>
          <button
            :disabled="!selectedRecords.length || !selectedTemplates.length"
            @click="preflightGeneration"
          >
            Проверить перед запуском
          </button>
          <ul v-if="generationReady" class="paths">
            <li v-for="name in generationExamples" :key="name">{{ name }}</li>
          </ul>
          <ul class="diagnostics">
            <li v-for="(d, i) in diagnostics" :key="i" :class="d.severity">
              {{ d.message }}
            </li>
          </ul>
          <label
            v-if="diagnostics.some((d) => d.severity === 'warning')"
            class="check"
            ><input v-model="warningsConfirmed" type="checkbox" />Подтверждаю
            предупреждения</label
          ><button
            class="primary"
            :disabled="
              !generationReady ||
              (diagnostics.some((d) => d.severity === 'warning') &&
                !warningsConfirmed)
            "
            @click="startGeneration"
          >
            Создать макеты
          </button>
        </fieldset>
      </section>
      <section v-if="tab === 4">
        <h2>Экспорт</h2>
        <fieldset :disabled="busy">
          <label
            >Запуск генерации<select v-model="runId">
              <option v-for="r in runs" :key="r.runId" :value="r.runId">
                {{ r.runId }} · {{ r.items.length }} макетов
              </option>
            </select></label
          >
          <div class="choices">
            <label
              v-for="t in runs.find((r) => r.runId === runId)?.targets"
              :key="t.nodeId"
              class="check"
              ><input v-model="targets" type="checkbox" :value="t.nodeId" />{{
                t.recordId
              }}
              · {{ t.name }}</label
            >
          </div>
          <button v-if="runId" class="danger" @click="removeRun">
            Удалить макеты запуска…
          </button>
          <div class="panel">
            <h3>Профиль экспорта</h3>
            <label
              >Сохранённый профиль<select
                v-model="profileId"
                @change="applyProfile"
              >
                <option value="">PNG 1x</option>
                <option v-for="p in profiles" :key="p.id" :value="p.id">
                  {{ p.name }}
                </option>
              </select></label
            >
            <div class="grid">
              <label>Имя профиля<input v-model="profileName" /></label
              ><label
                >Формат<select :value="settings.format" @change="changeFormat">
                  <option>PNG</option>
                  <option>JPG</option>
                  <option :disabled="!capabilities.webp">WEBP</option>
                  <option>SVG</option>
                  <option>PDF</option>
                </select></label
              >
            </div>
            <template v-if="raster"
              ><div class="grid">
                <label
                  >Размер<select v-model="sizeMode">
                    <option>SCALE</option>
                    <option>WIDTH</option>
                    <option>HEIGHT</option>
                    <option>EXACT</option>
                  </select></label
                ><label v-if="sizeMode !== 'EXACT'"
                  >{{ sizeMode === "SCALE" ? "Масштаб" : "Пиксели"
                  }}<input
                    v-model.number="sizeValue"
                    type="number"
                    min="0.01"
                    step="any"
                /></label>
              </div>
              <div v-if="sizeMode === 'EXACT'" class="grid">
                <label
                  >Ширина<input
                    v-model.number="exactWidth"
                    type="number"
                    min="1" /></label
                ><label
                  >Высота<input
                    v-model.number="exactHeight"
                    type="number"
                    min="1" /></label
                ><label
                  >Размещение<select v-model="exactMode">
                    <option>FIT</option>
                    <option>FILL</option>
                  </select></label
                >
              </div>
              <div v-if="settings.format !== 'PNG'" class="grid">
                <label
                  >Качество<input
                    v-model.number="raster.processing.quality"
                    type="number"
                    min="1"
                    max="100" /></label
                ><label
                  >Минимальное качество<input
                    v-model.number="raster.processing.minQuality"
                    type="number"
                    min="1"
                    max="100"
                /></label>
              </div>
              <label v-if="settings.format === 'JPG'"
                >Цвет фона<input
                  v-model="raster.processing.background"
                  type="color" /></label
              ><label v-if="settings.format === 'PNG'"
                >Оптимизация PNG<select
                  v-model="raster.processing.pngOptimization"
                >
                  <option value="NONE">При превышении лимита</option>
                  <option value="LOSSLESS">Lossless</option>
                </select></label
              ><label class="check"
                ><input
                  v-model="raster.processing.resize.allowed"
                  type="checkbox"
                />Разрешить уменьшение для соблюдения лимита</label
              >
              <div v-if="raster.processing.resize.allowed" class="grid">
                <label
                  >Минимальная ширина<input
                    v-model.number="raster.processing.resize.minWidth"
                    type="number"
                    min="1" /></label
                ><label
                  >Минимальная высота<input
                    v-model.number="raster.processing.resize.minHeight"
                    type="number"
                    min="1"
                /></label></div></template
            ><template v-if="settings.format === 'SVG'"
              ><label class="check"
                ><input
                  v-model="settings.svgOutlineText"
                  type="checkbox"
                />Перевести текст в контуры</label
              ><label class="check"
                ><input
                  v-model="settings.svgIdAttribute"
                  type="checkbox"
                />Сохранить ID SVG</label
              ></template
            ><label
              >Цветовой профиль<select v-model="settings.colorProfile">
                <option value="SRGB">sRGB</option>
                <option value="DOCUMENT">Документа</option>
                <option value="DISPLAY_P3_V4">Display P3</option>
              </select></label
            ><label class="check"
              ><input v-model="settings.contentsOnly" type="checkbox" />Только
              содержимое узла</label
            ><label class="check"
              ><input
                v-model="settings.useAbsoluteBounds"
                type="checkbox"
              />Полные границы узла</label
            ><label class="check"
              ><input v-model="limitEnabled" type="checkbox" />Ограничить размер
              файла</label
            >
            <div v-if="limitEnabled" class="grid">
              <label
                >Лимит<input
                  v-model.number="limitAmount"
                  type="number"
                  min="0.001"
                  step="any" /></label
              ><label
                >Единицы<select v-model="limitUnit">
                  <option :value="1000">КБ</option>
                  <option :value="1000000">МБ</option>
                </select></label
              >
              <p class="muted">
                {{ Math.round(limitAmount * limitUnit) }} байт
              </p>
            </div>
            <label
              >Правило имени<input
                v-model="settings.naming"
                placeholder="{record.id}/{frame.name}.{ext}"
            /></label>
            <p class="muted">
              {record.id}, {template.name}, {frame.name}, {index}, {ext},
              {attributes.ключ}
            </p>
            <label>Суффикс<input v-model="settings.suffix" /></label
            ><label
              >При ошибке<select v-model="settings.failurePolicy">
                <option value="CONTINUE">Продолжить</option>
                <option value="STOP">Остановить</option>
              </select></label
            ><label class="check"
              ><input v-model="useFallback" type="checkbox" />Использовать
              импортированный Dataset для результатов без snapshot</label
            >
            <div class="row">
              <button @click="saveProfile(false)">Сохранить профиль</button
              ><button :disabled="!profileId" @click="saveProfile(true)">
                Дублировать</button
              ><button :disabled="!profileId" @click="removeProfile">
                Удалить профиль
              </button>
            </div>
          </div>
          <div class="row">
            <button :disabled="!targets.length" @click="preflightExport">
              Проверить экспорт</button
            ><button
              class="primary"
              :disabled="!exportReady"
              @click="startExport"
            >
              Экспортировать
            </button>
          </div>
          <ul v-if="exportReady" class="paths">
            <li v-for="t in plannedTargets" :key="t.fileId">
              {{ t.path
              }}<small v-if="t.estimatedWidth"
                >≈ {{ t.estimatedWidth }} × {{ t.estimatedHeight }} px</small
              >
            </li>
          </ul>
        </fieldset>
        <div v-if="readyToSave" class="panel">
          <label v-if="partial" class="check warning"
            ><input v-model="partialConfirmed" type="checkbox" />Сохранить
            частичный ZIP с отчётом об ошибках</label
          ><button
            class="primary"
            :disabled="partial && !partialConfirmed"
            @click="saveArchive"
          >
            Сохранить {{ partial ? "частичный " : "" }}ZIP</button
          ><small>{{ archiveBlob?.size.toLocaleString("ru") }} байт</small>
        </div>
      </section>
      <section v-if="lastResult" class="panel">
        <h3>Результат операции</h3>
        <p>{{ lastResult.status }}</p>
        <details>
          <summary>Отчёт</summary>
          <pre>{{ JSON.stringify(lastResult, null, 2) }}</pre>
        </details>
      </section>
    </main>
    <footer>
      <span>{{
        busy ? "Операция выполняется" : "Локальная обработка"
      }}</span><span>Refacto · 0.1</span>
    </footer>
  </div>
</template>
