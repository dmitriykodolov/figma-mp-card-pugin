# Техническое задание: Refacto Card Generator

**Версия:** 1.3 · MVP (универсальный импорт графики и расширенный экспорт P0)  
**Платформа:** Figma Design, локальный development plugin  
**Репозиторий:** `refacto-card-generator`  
**Статус:** проект спецификации для реализации

## 1. Цель и границы

Разработать универсальный Figma-плагин для пакетной генерации редактируемых макетов из структурированных данных и локальных ресурсов. Первичный сценарий — карточки товаров РЕ:ФАКТО, но ядро не содержит товарной семантики.

Вход: один или несколько шаблонов Figma, CSV/JSON, произвольный набор локальных растровых и SVG-ресурсов. Выход: независимые копии макетов в Figma и ZIP с экспортированными файлами. Количество записей, полей, изображений, шаблонов и карточек не фиксируется. Размеры макетов берутся из шаблонов; параметры выходных файлов задаются профилем экспорта. Сервер, БД, внешние API, авторизация, лицензирование, AI, художественное редактирование фотографий и язык выражений вне MVP. Техническая постобработка экспортируемых изображений входит в P0.

Первый прикладной пример — [Section 1](https://www.figma.com/design/120Jhz6kpo7zVJJ6y7fUft/BDH.site?node-id=510-398), узел `510:398`: десять основных фреймов, семь миниатюр; девять фреймов 900×1200, один 880×1168. Размеры не нормализуются автоматически. Детальные привязки девяти фреймов не подтверждены предыдущим осмотром; настраиваются пользователем. Три фотографии — пример набора, не ограничение. Исходный документ не меняется автоматически при генерации.

## 2. Стек и сборка

TypeScript strict, Vue 3, Pinia, Vite + vite-plugin-singlefile для UI, esbuild для sandbox, Figma Plugin API, Zod, Papa Parse, JSZip, Vitest, ESLint, Prettier. Использовать зафиксированный lockfile и совместимые версии зависимостей. Не импортировать DOM/Node API в sandbox; не импортировать Figma API в UI или core. Не использовать eval, удалённый код, сетевые запросы.

`manifest.json`: получить реальный ID через Figma Development, `api: "1.0.0"`, `editorType: ["figma"]`, `main: "dist/code.js"`, `ui: "dist/ui.html"`, `documentAccess: "dynamic-page"`, `networkAccess: {"allowedDomains":["none"]}`. Проверить манифест при локальном импорте. Загружать узлы через async API, работать с текущей страницей в MVP.

Команды npm: `dev` (watch обеих сборок), `build`, `typecheck`, `lint`, `test`, `test:watch`. Сборка формирует самодостаточные `dist/code.js` и `dist/ui.html` без внешних CDN. CI: npm ci → typecheck → lint → test → build. README содержит инструкцию импорта манифеста в Figma Desktop.

## 3. Структура репозитория

Использовать существующий каркас; новые файлы добавлять только при необходимости.

```text
src/
  core/
    data/          # data.types, data.schema, data.service
    templates/     # template.types, template.schema, template.service
    bindings/      # binding.types, binding.schema, binding.service, binding-resolver
    validation/    # validation.types, validation.service
    generation/    # generation.types, generation.service, generation-plan
    export/        # export.types, export.service, export.schema, export-plan, naming, limit-policy
  plugin/
    main.ts
    router.ts
    figma/         # nodes, selection, cloning, fonts, images, svg, asset-containers, metadata, export
    handlers/      # text, image, raster-image, svg-image, color, visibility, size, position, opacity
    controllers/   # selection, template, binding, generation, export
    repositories/  # export-profile.repository.ts (clientStorage)
  ui/
    main.ts
    App.vue
    index.html
    views/         # DataView, TemplatesView, BindingsView, GenerationView, ExportView
    components/    # common, data, templates, bindings, generation, export
    stores/        # data, template, selection, generation
    services/      # plugin-client, file-import, csv-parser, json-parser, asset-loader, asset-format-detector, svg-validator, zip-export
    processing/    # raster-pipeline, image-encoder, png-optimizer, image-verifier
    styles/        # tokens.css, global.css
  shared/
    contracts/     # commands.ts, events.ts, errors.ts
    constants.ts
    utils.ts
 tests/            # unit, integration, mocks, fixtures
 examples/         # refacto, generic
 docs/             # architecture, data-format, template-format, binding-types, plugin-protocol, development
 scripts/build.mjs
 manifest.json
 package.json
 tsconfig.json
 tsconfig.plugin.json
 tsconfig.ui.json
 vite.config.ts
 vitest.config.ts
 eslint.config.js
 README.md
```

## 4. Архитектура

Core — чистые типы, валидация, разрешение данных и построение плана; не обращается к Figma, DOM, Vue. Plugin runtime — контроллеры, оркестрация мутаций, адаптеры Figma и обработчики свойств. UI runtime — импорт, состояние, предпросмотр, управление командами и архивирование. Shared — сериализуемые контракты, без зависимостей от runtime.

```plantuml
@startuml
skinparam componentStyle rectangle
actor User
package "UI runtime (iframe)" {
  [Vue views] as Views
  [Pinia stores] as Stores
  [CSV / JSON importer] as Importer
  [Asset loader] as Loader
  [Asset format detector / SVG validator] as Detector
  [ZIP exporter] as ZIP
  [Raster pipeline] as Raster
  [File verifier] as Verify
  [Plugin client] as Client
}
package "Plugin runtime (sandbox)" {
  [Command router] as Router
  [Controllers] as Ctrl
  [Generation executor] as Exec
  [Handler registry] as Reg
  [IMAGE dispatcher] as ImageHandler
  [Raster fill handler] as RasterHandler
  [SVG container handler] as SvgHandler
  [Figma adapters] as Adapter
  [Export profile repository] as Profiles
}
package "Pure core" {
  [Data & template schemas] as Schemas
  [Binding resolver] as Resolver
  [Validator] as Valid
  [Generation planner] as Planner
  [Export planner] as EP
}
[Shared message contracts] as Contracts
cloud "Figma Plugin API" as API
folder "Local files" as Files
User --> Views
Views --> Stores
Stores --> Importer
Stores --> Loader
Stores --> Client
Stores --> ZIP
Stores --> Raster
Raster --> Verify
Verify --> ZIP
Importer --> Files
Loader --> Files
Loader --> Detector
ZIP --> Files
Client <--> Router : postMessage
Client ..> Contracts
Router ..> Contracts
Router --> Ctrl
Ctrl --> Exec
Ctrl --> Valid
Ctrl --> Planner
Ctrl --> EP
Ctrl --> Profiles
Profiles --> API : clientStorage
Exec --> Resolver
Exec --> Reg
Reg --> Adapter
Reg --> ImageHandler
ImageHandler --> RasterHandler
ImageHandler --> SvgHandler
RasterHandler --> Adapter
SvgHandler --> Adapter
Ctrl --> Adapter
Adapter --> API
Valid --> Schemas
Planner --> Schemas
@enduml
```

## 5. Модель данных

```ts
type DataValue = string | number | boolean | null;
type FieldType = 'string' | 'number' | 'boolean' | 'asset';
type AssetFormat = 'PNG' | 'JPEG' | 'GIF' | 'WEBP' | 'SVG';
interface AssetReference { path: string; mimeType?: string }
interface AssetManifestEntry {
  assetId: string;
  path: string;
  format: AssetFormat; // detected, not inferred solely from extension
  mimeType: string;
  byteLength: number;
  preparedFormat?: 'PNG'; // GIF/WebP conversion
  preparedByteLength?: number;
  width?: number;
  height?: number;
}
interface DataField { key: string; label: string; type: FieldType; required: boolean }
interface DataRecord {
  id: string;
  attributes: Record<string, DataValue>;
  assets: Record<string, AssetReference>;
}
interface Dataset { id: string; name: string; fields: DataField[]; records: DataRecord[] }
type BindingType = 'TEXT' | 'IMAGE' | 'COLOR' | 'VISIBILITY' | 'WIDTH' |
  'HEIGHT' | 'POSITION_X' | 'POSITION_Y' | 'OPACITY';
interface Binding {
  id: string;
  targetKey: string;
  type: BindingType;
  source: string; // attributes.<key> or assets.<key>
  required: boolean;
  format?: string;
  imageMode?: 'KEEP' | 'FILL' | 'FIT' | 'CROP';
  imageTarget?: 'FILL_SLOT' | 'GRAPHIC_CONTAINER'; // required for new IMAGE bindings
  // Existing bindings without imageTarget resolve to FILL_SLOT.
  // GRAPHIC_CONTAINER supports both raster and SVG; FIT/FILL only.
  paintIndex?: number;
}
interface Template {
  id: string;
  name: string;
  nodeId: string;
  schemaVersion: 1;
  revision: number;
  bindings: Binding[];
  exportTargetKeys: string[]; // stable keys of selected export nodes
}
interface GenerationPlan {
  id: string;
  datasetId: string;
  tasks: { recordId: string; templateId: string; revision: number }[];
}
```

`targetKey` — стабильный локальный ключ слоя, а не ID исходного Figma node. Это уточнение ранее согласованного `targetNodeId`: ID меняется при клонировании. Хранить ключ на узле в Plugin Data; оригинальный ID можно использовать только для поиска/показа в UI. Ключ уникален внутри шаблона. При дублировании слоя внутри исходника обнаруживать конфликт и предлагать явно переназначить ключ; не угадывать целевой слой.

```plantuml
@startuml
class Dataset { id\nname }
class DataField { key\ntype\nrequired }
class DataRecord { id\nattributes }
class AssetReference { path\nmimeType }
class Template { id\nnodeId\nrevision\nschemaVersion }
class Binding { id\ntargetKey\ntype\nsource\nrequired\nimageTarget\nimageMode }
class AssetManifestEntry { assetId\nformat\nmimeType\nbyteLength }
AssetReference ..> AssetManifestEntry : resolves via asset index
class GenerationPlan { id\ndatasetId }
class GenerationTask { recordId\ntemplateId\nrevision }
class GeneratedItem { runId\nrecordId\ntemplateId\nrootNodeId\nattributeSnapshot }
class ExportProfile { id\nrevision\nname }
class ExportSettings { format\nnaming\ncolorProfile }
class FileSizeLimit { maxBytes }
class ExportFileResult { fileId\nstatus\noutputBytes }
ExportProfile "1" *-- "1" ExportSettings
ExportSettings "1" *-- "0..1" FileSizeLimit
ExportFileResult --> GeneratedItem
Dataset "1" *-- "0..*" DataField
Dataset "1" *-- "0..*" DataRecord
DataRecord "1" *-- "0..*" AssetReference
Template "1" *-- "0..*" Binding
GenerationPlan "1" *-- "0..*" GenerationTask
GenerationTask --> DataRecord
GenerationTask --> Template
GenerationTask ..> GeneratedItem : creates
@enduml
```

## 6. Импорт данных и ресурсов

### 6.1 CSV

Первая строка — заголовки. Пользователь выбирает столбец идентификатора, определяет тип каждого столбца (текст по умолчанию) и отмечает ресурсные столбцы. Типы не определять без подтверждения, чтобы сохранять ведущие нули. Поддержать UTF-8/BOM, разделители запятая, точка с запятой и табуляция, кавычки и переносы внутри полей. Показать предпросмотр и ошибки с номером строки. Дубликаты заголовков, пустые/повторяющиеся ID, невалидные числа и boolean блокируют импорт. Пустое значение — null, кроме явно выбранной политики пустой строки. Ключи полей уникальны, без точек и управляющих символов; зарезервировать `__proto__`, `prototype`, `constructor`. Не использовать динамический доступ к прототипу.

```csv
id,model,diameter,main,interior,blueprint
PP-SRC-D10-11100,MODU,10,white/main.png,white/interior.png,modu/blueprint.svg
PP-SRC-D10-11101,MODU,10,lavender/main.png,lavender/interior.png,modu/blueprint.svg
```

### 6.2 JSON

Поддержать объект Dataset согласно схеме; импорт невалидной версии не заменяет текущий набор. Пример отдельной записи внутри `records`:

```json
{
  "id": "PP-SRC-D10-11100",
  "attributes": {"model":"MODU", "diameter":10, "color":"Белый"},
  "assets": {"main":{"path":"white/main.png"}, "blueprint":{"path":"modu/blueprint.svg"}}
}
```

### 6.3 Ресурсы

UI принимает файлы или директорию (если доступно в среде Figma), с запасным вариантом множественного выбора файлов и ручного сопоставления. Индекс по нормализованному относительному пути; сравнение регистрозависимое, коллизии явно показывать. Не использовать абсолютные пути, URL, `..` или автоматическое угадывание по basename при неоднозначности. Ресурсы могут повторно использоваться несколькими записями и привязками. P0: PNG, JPEG, GIF (статический результат), WebP (локальное декодирование и конвертация в PNG) и SVG (векторный импорт). Проверять фактический формат, байты и размеры; расширение и MIME из Dataset — подсказки, а не источник истины. Ограничения Figma на размер изображений учитывать и сообщать понятную ошибку, не обрезать и не уменьшать молча. Не хранить исходные байты в Plugin Data. Передавать Uint8Array через сообщения партиями, кэшировать по идентификатору ресурса на время запуска.

#### 6.3.1 Форматы и подготовка ресурсов (P0)

| Формат | Подготовка в UI | Применение в Figma |
|---|---|---|
| PNG/JPEG | Проверка сигнатуры и декодируемости | `figma.createImage(bytes)` |
| GIF | Проверка формата; для предсказуемого статического результата декодировать первый кадр в PNG | `figma.createImage(pngBytes)` |
| WebP | Декодирование локально в UI, преобразование в PNG с сохранением альфа | `figma.createImage(pngBytes)` |
| SVG | UTF-8 XML, проверка структуры и безопасного подмножества | `figma.createNodeFromSvg(svgText)`; без растрирования |

SVG — полноценный входной ресурс, не отдельный пользовательский тип привязки. Один ключ `assets.<key>` может ссылаться на растровое изображение в одной записи и SVG в другой при использовании GRAPHIC_CONTAINER. Не выводить формат только из имени файла. Проверить несовпадение заявленного MIME/расширения и фактического формата; неоднозначный либо повреждённый ресурс отклонить. Неподдерживаемый декодер WebP/GIF — явная ошибка, а не подмена формата. Анимированный GIF/WebP: предупредить о статическом первом кадре; если его нельзя гарантированно получить, отклонить. Не выполнять скрытую загрузку внешних ресурсов.

#### 6.3.2 Безопасный SVG

В UI разобрать XML локально (без вставки в живой DOM, без выполнения разметки), проверить корневой `svg`, конечные положительные размеры или корректный viewBox, корректность UTF-8, ограничить байты, глубину, число элементов и сложность; технические лимиты конфигурируемы и документируются, не являются фиксированным числом контента на запись. Запретить DTD/ENTITY, script, foreignObject, обработчики событий, внешние URL и ссылки, CSS с внешними ресурсами, анимацию и неподдерживаемые активные конструкции. Разрешить безопасные внутренние ссылки на идентификаторы (например градиенты), если они поддерживаются импортом Figma; проверить циклы ссылок. Не разрешать embedded raster image в P0 для SVG-ресурса с требованием векторной редактируемости. Неподдерживаемый SVG отклонить с диагностикой, не растрировать и не удалять существенные элементы молча. Использовать проверенный локальный валидатор и повторно проверять границы и формат на стороне sandbox; не полагаться только на расширение или регулярное выражение для XML. Проверить совместимость конкретных SVG-конструкций с Figma (включая текст, градиенты, clipPath, mask, stroke); обещать редактируемость поддерживаемых векторных узлов, а не полную эквивалентность произвольного SVG. Для точных схем рекомендовать перевод статических надписей в контуры; динамические надписи сохранять отдельными TextNode шаблона.

```plantuml
@startuml
actor User
participant UI
participant Importer
participant "Asset index" as Assets
participant "Core validator" as V
User -> UI : Select CSV/JSON
UI -> Importer : parse(file)
Importer --> UI : rows + fields + diagnostics
User -> UI : Confirm field mapping
UI -> V : validate dataset
alt invalid
  V --> UI : errors with row/field
else valid
  V --> UI : Dataset
  User -> UI : Select local assets
  UI -> Assets : index files
  Assets --> UI : available / conflicts
  UI -> V : check references
  V --> UI : missing assets + status
end
@enduml
```

## 7. Шаблоны и привязки

### 7.1 Template Editor

Регистрация выделенного корневого узла: Section, Frame, Group или Component. Для Component генерировать редактируемую независимую копию через создание instance и detach, только если корректно разрешаются все ключи и визуальный результат; иначе блокировать с рекомендацией использовать Frame. Вложенные instance могут ограничивать изменения свойств; проверять конкретный тип привязки, не отсоединять их молча. Не допускать пересекающихся выбранных корней. Хранить конфигурацию на корне, ключи на слоях. Сканировать только выбранный шаблон, не весь файл. При удалении, перемещении или дублировании слоя показывать диагностику. Изменения конфигурации увеличивают revision. При запуске повторно проверять фактическое состояние дерева.

### 7.2 Binding Manager

Выделить слой в Figma → выбрать свойство → выбрать поле Dataset либо ввести его ключ → настроить обязательность и формат → сохранить. Один источник может обслуживать много слоёв. Один целевой слой и одно свойство имеют максимум одну привязку. Для IMAGE в режиме FILL_SLOT и COLOR индекс заливки входит в идентичность свойства; конфликтующие изменения одной заливки запрещены. Для GRAPHIC_CONTAINER разрешена одна IMAGE-привязка на контейнер; её конфликт с привязками внутри заменяемого поддерева запрещён. Прочие привязки контейнера (например позиция и видимость) сохраняются. Выделение синхронизировать через `selectionchange`. Сохранять метаданные только по явной команде пользователя. Удаление привязки не удаляет сам слой.

| Тип | Вход | Правила |
|---|---|---|
| TEXT | string/number/boolean | Только TextNode; формат `{value}`; загрузить все нужные шрифты; MVP поддерживает однородное форматирование изменяемого текста, смешанные стили блокировать с объяснением |
| IMAGE | asset (растровый или SVG) | FILL_SLOT: только растр, заменить выбранную заливку, сохранить остальные; KEEP/FILL/FIT/CROP по правилам ниже. GRAPHIC_CONTAINER: растр или SVG, заменить содержимое специального фрейма; FIT/FILL, вектор не растрировать |
| COLOR | string | #RRGGBB или #RRGGBBAA, выбранная solid fill; alpha применяется к заливке, не opacity узла |
| VISIBILITY | boolean | visible |
| WIDTH / HEIGHT | number | конечное положительное значение; resize с сохранением второй оси; учитывать auto layout и запретить неподдерживаемые комбинации |
| POSITION_X / POSITION_Y | number | локальная координата; запретить управляемые auto layout позиции, если узел не absolute |
| OPACITY | number | диапазон 0..1 |

Значения 0, false и пустая строка не считаются отсутствующими. Null или отсутствующий ключ: обязательная привязка блокирует задачу, необязательная оставляет исходное значение и выдаёт предупреждение. Некорректное присутствующее значение — ошибка независимо от required. Формат поддерживает только литералы и `{value}`, без вычислений; применять к TEXT. Не менять размеры и обрезку изображений автоматически вне настроенного режима.

```plantuml
@startuml
actor Designer
participant Figma
participant UI
participant Router
participant "Binding controller" as C
participant "Metadata adapter" as M
Designer -> Figma : select layer
Figma -> C : selectionchange
C -> UI : SELECTION_CHANGED
Designer -> UI : choose field and property
UI -> Router : BINDING_SAVE
Router -> C : validate command
C -> M : read template + target
M --> C : node capabilities + config
alt incompatible / duplicate
 C --> UI : ERROR
else valid
 C -> M : save stable key and binding\n increment revision
 M --> C : saved
 C --> UI : RESULT + updated template
end
@enduml
```

### 7.3 Универсальная IMAGE-привязка (P0)

Единый пользовательский тип IMAGE, два способа размещения. Выбор зависит от целевого слоя и задачи, а не от количества или категории ресурсов.

- **FILL_SLOT**: обратная совместимость с v1.1. Цель — редактируемая заливка узла, `paintIndex` обязателен. `KEEP` сохраняет совместимые параметры старой заливки; `FILL`/`FIT` — явные режимы; `CROP` требует существующей корректной трансформации. SVG здесь запрещён: показать инструкцию выбрать графический контейнер, не растрировать SVG молча.
- **GRAPHIC_CONTAINER**: обычный Frame фиксированного размера, выделенный пользователем как слот графики. В настройке шаблона пользователь явно назначает существующее содержимое слота заменяемым (показывать предпросмотр/предупреждение). Внутри не должно быть независимых привязок, защищённых статических элементов, экспортных целей либо вложенных зарегистрированных шаблонов. Контейнер может иметь собственный фон, эффекты, размеры и привязки к геометрии; эти свойства не удаляются. Не превращать автоматически произвольный слой/instance в контейнер. Для старого прямоугольника пользователь создаёт Frame-слот и назначает привязку повторно. `paintIndex`, KEEP и CROP в этом режиме не применяются. По умолчанию FIT.

Для GRAPHIC_CONTAINER генерировать на копии: подготовить новый графический дочерний узел; для SVG вызвать `figma.createNodeFromSvg(svgText)`, для растрового ресурса создать Rectangle с IMAGE fill. Вложить в контейнер и масштабировать пропорционально: FIT — `min(slotWidth / graphicWidth, slotHeight / graphicHeight)`, FILL — `max(...)`. Центрировать по обеим осям; для FILL обеспечить обрезку по границам (явно настроенный `clipsContent`), для FIT сохранить фон и поля. Для SVG масштабировать импортированную иерархию пропорционально (например `rescale`, если доступен для узла), а не только менять размер внешнего фрейма. Проверять конечные границы и визуальное поведение. Не растягивать. Удалять только заранее определённое заменяемое содержимое копии; при ошибке очистить временный импортированный узел, затем применить обычную политику удаления незавершённой задачи. Не изменять исходник и не оставлять временные SVG на странице. Контейнер сохраняет стабильный `targetKey`, позицию, собственный размер и порядок среди соседей; внутренние ID импортированной графики не являются ключами шаблона.

В P0 поддерживать фиксированный свободный контейнер; для контейнера с auto layout, hug sizing, вложенным instance или неподдерживаемыми ограничениями — preflight ошибка с рекомендацией настроить обычный Frame. Родительский auto layout допустим только при сохранении фиксированных размеров слота и контролируемом поведении. Если контейнер имеет WIDTH/HEIGHT-привязки, геометрию применять до окончательного расчёта размещения графики; после завершения всех мутаций проверить границы. Не изменять родительский layout скрыто.

В UI: при выборе IMAGE показать допустимые режимы цели, источник, поддерживаемые форматы и FIT/FILL либо настройки заливки. В таблице ресурсов отображать распознанный формат и ошибки. Для mixed raster/SVG Dataset preflight проверяет совместимость каждой записи с конкретной привязкой. Необязательный отсутствующий ресурс сохраняет исходное содержимое; повреждённый присутствующий ресурс — ошибка. Импортированные векторы должны оставаться доступными для ручного редактирования в Figma; редактирование отдельных path, точек Безье и автоматическая модификация надписей внутри SVG не входят в MVP. Изменяемый текст — отдельный TEXT binding.

```plantuml
@startuml
actor Designer
participant UI
participant "Asset validator" as V
participant "Generation controller" as C
participant "IMAGE dispatcher" as H
participant "Figma API" as F
Designer -> UI : Import assets + configure IMAGE
UI -> V : detect format + validate content
V --> UI : manifest / diagnostics
UI -> C : PREFLIGHT(dataset, manifest, bindings)
C --> UI : compatible targets / errors
Designer -> UI : Generate
UI -> C : GENERATION_START
C -> F : clone template + resolve targetKey
C -> UI : ASSET_REQUEST
UI --> C : ASSET_PROVIDE (validated bytes)
C -> H : apply IMAGE to clone
alt SVG + GRAPHIC_CONTAINER
 H -> F : createNodeFromSvg(svgText)
 H -> F : attach + proportional scale / position
else raster + GRAPHIC_CONTAINER
 H -> F : createImage(bytes) + createRectangle
 H -> F : attach + proportional scale / position
else raster + FILL_SLOT
 H -> F : createImage(bytes) + replace selected fill
else unsupported combination or invalid resource
 H --> C : diagnostic
end
alt success
 C -> F : verify + tag result
else failure
 C -> F : cleanup temporary nodes and incomplete clone
end
C --> UI : JOB_PROGRESS + diagnostics
@enduml
```

## 8. Валидация и планирование

До любых мутаций выполнить preflight: валидировать Dataset и уникальность ID, доступность корней, revision и ключи, существование полей, типы и диапазоны значений, наличие ресурсов, допустимость операций (включая формат ресурса и imageTarget для каждой записи, SVG-структуру и ограничения контейнера), доступность шрифтов, экспортные цели. Сформировать диагностику с recordId/templateId/bindingId/field при наличии. Ошибки блокируют запуск; предупреждения требуют явного подтверждения. Пользователь выбирает подмножества записей и шаблонов. План по умолчанию — декартово произведение выбранных записей и шаблонов. Пустой выбор запрещён. UI показывает число задач и пример выходных имён. Фреймы для экспорта выбираются отдельно от количества задач. При изменении данных или шаблона предыдущий план недействителен; запуск повторяет preflight.

## 9. Generation Engine

Один активный job на runtime. Состояния IDLE, VALIDATING, READY, RUNNING, CANCELLING, COMPLETED, PARTIAL, FAILED, CANCELLED. UI показывает прогресс по задачам, предупреждения и журнал ошибок. Выполнять задачи последовательно или ограниченными партиями, отдавая управление между задачами; MVP без параллельных мутаций документа.

Для каждого record/template: проверить корень и конфигурацию; создать копию; построить индекс ключей внутри копии и сверить с планом; загрузить нужные шрифты и ресурсы; применить привязки детерминированно (текст/обычные заливки, геометрия, размещение GRAPHIC_CONTAINER с учётом итогового размера, позиция, видимость/opacity); проверить результат; разместить в выходной области текущей страницы вне исходной секции; записать метаданные `runId`, `recordId`, `templateId`, `revision`, роль generated. Корни шаблонов не изменяются. Копии могут наследовать служебные данные: очистить статус template и его конфигурацию только в копиях, оставив необходимое для диагностики и экспорта. Не регистрировать generated-корни как шаблоны автоматически.

Ошибка одной задачи: удалить только незавершённую копию этой задачи, сохранить ранее успешные, продолжать остальные. Отмена: остановиться на безопасной границе, удалить незавершённую копию, сохранить завершённые; показать итог. Если удаление не удалось — явно показать ID остаточного узла. Повторный запуск по умолчанию создаёт новую группу результатов; не перезаписывает существующие. Предусмотреть явное удаление результатов выбранного запуска с подтверждением, проверяя принадлежность по метаданным. Нельзя удалять исходники. Восстановление после закрытия Figma не обещается; обнаруживать ранее созданные результаты по метаданным. Не обещать транзакционность или атомарный rollback Figma API.

```plantuml
@startuml
actor User
participant UI
participant Router
participant "Generation controller" as C
participant Validator as V
participant Planner as P
participant "Figma adapter" as F
participant "Handler registry" as H
User -> UI : Generate selected records/templates
UI -> Router : GENERATION_START
Router -> C : start(request)
C -> V : preflight + recheck revisions
alt validation errors
 V --> C : errors
 C --> UI : ERROR
else valid
 C -> P : build plan
 P --> C : tasks
 C --> UI : JOB_STARTED
 loop each task until cancelled
  C -> F : clone root and index target keys
  C -> F : load fonts and resources
  C -> H : apply bindings to clone
  H -> F : mutate clone only
  alt task succeeds
   C -> F : place + tag result
  else task fails
   C -> F : remove incomplete clone
  end
  C --> UI : JOB_PROGRESS + diagnostics
 end
 C --> UI : JOB_FINISHED + result manifest
end
@enduml
```

```plantuml
@startuml
[*] --> IDLE
IDLE --> VALIDATING
VALIDATING --> READY : no errors
VALIDATING --> FAILED : errors
READY --> RUNNING : start confirmed
READY --> IDLE : data changed
RUNNING --> CANCELLING : cancel requested
CANCELLING --> CANCELLED : safe boundary
RUNNING --> COMPLETED : all tasks succeeded
RUNNING --> PARTIAL : some tasks failed
RUNNING --> FAILED : fatal or no successful tasks
COMPLETED --> IDLE : reset
PARTIAL --> IDLE : reset
FAILED --> IDLE : reset
CANCELLED --> IDLE : reset
@enduml
```

```plantuml
@startuml
start
:Validate data, templates, resources;
if (Errors?) then (yes)
 :Show diagnostics;
 stop
else (no)
 :Build generation plan;
endif
while (More tasks and not cancelled?) is (yes)
 :Clone template;
 :Resolve stable keys in clone;
 :Apply property handlers;
 if (Successful?) then (yes)
  :Place and tag generated root;
 else (no)
  :Remove incomplete clone;
  :Record task error;
 endif
 :Report progress;
endwhile (no)
:Show completed / partial / cancelled summary;
stop
@enduml
```

## 10. Export Manager (P0)

### 10.1 Область и выбор целей

Экспорт не зависит от числа карточек, записей, ресурсов, размеров и предметной области. Пользователь выбирает запуск генерации, записи и экспортируемые узлы. Для Section по умолчанию выбираются непосредственные фреймы, для Frame — сам корень; миниатюры можно исключить. Выбор сохраняется в конфигурации шаблона через стабильные ключи. Исходные и сгенерированные макеты не мутируются. Один файл на выбранный узел; многостраничный PDF вне MVP. Один профиль на job; повторный запуск с другим профилем позволяет получить дополнительные форматы.

### 10.2 Профили и настройки

Профиль — именованная версионированная конфигурация пользователя, не связанная с конкретным товаром, площадкой или шаблоном. CRUD, дублирование, применение, сохранение после перезапуска, предпросмотр; при запуске фиксируется неизменяемый snapshot. Встроенный стартовый профиль PNG 1x без лимита; пользователь сам задаёт ограничения площадки. Лимит включается явно, но поддержка лимита обязательна для MVP. Никаких зашитых норм маркетплейсов.

```ts
type ExportFormat = 'PNG' | 'JPG' | 'WEBP' | 'SVG' | 'PDF';
type ColorProfile = 'DOCUMENT' | 'SRGB' | 'DISPLAY_P3_V4';
type RasterSize =
  | { type: 'SCALE' | 'WIDTH' | 'HEIGHT'; value: number }
  | { type: 'EXACT'; width: number; height: number;
      mode: 'FIT' | 'FILL'; anchor: 'CENTER' };
interface FileSizeLimit {
  maxBytes: number; // positive safe integer; measured on final encoded file
}
interface ResizePolicy {
  allowed: boolean;
  minWidth?: number;
  minHeight?: number;
}
interface RasterProcessing {
  quality?: number; // integer 1..100, JPG/WebP only
  minQuality?: number;
  resize: ResizePolicy;
  background?: string; // #RRGGBB; required for JPG if alpha may occur
  pngOptimization: 'LOSSLESS' | 'NONE';
}
interface ExportCommon {
  colorProfile: ColorProfile;
  contentsOnly: boolean;
  useAbsoluteBounds: boolean;
  naming: string;
  suffix: string;
  limit?: FileSizeLimit;
  failurePolicy: 'CONTINUE' | 'STOP';
}
type ExportSettings = ExportCommon & (
  | { format: 'PNG' | 'JPG' | 'WEBP'; size: RasterSize; processing: RasterProcessing }
  | { format: 'SVG'; svgOutlineText: boolean; svgIdAttribute: boolean }
  | { format: 'PDF' }
);
interface ExportProfile {
  schemaVersion: 1;
  id: string;
  name: string;
  revision: number;
  settings: ExportSettings;
}
```

UI принимает КБ/МБ (1 КБ = 1000 байт, 1 МБ = 1000000 байт), показывает точное число байт и хранит `maxBytes`. Качество 1–100, default 95, минимум default 75 (если качество ниже, пользователь должен согласовать минимум). Уменьшение разрешения по умолчанию выключено. Если разрешено, обе минимальные стороны обязательны и положительны; не увеличивать изображение при оптимизации. EXACT задаёт точный выходной размер: FIT вписывает с полями, FILL заполняет с центральной обрезкой (Crop); без растяжения. EXACT несовместим с разрешением уменьшать размер: явно отклонять конфигурацию. При FIT прозрачный фон допустим для PNG/WebP, JPG требует заданный непрозрачный фон (по умолчанию белый). Для остальных растровых режимов сохранять исходные пропорции, округлять размеры до целых пикселей. Проверять фактические размеры после кодирования. Не обещать точный размер при SCALE/HEIGHT/WIDTH без учёта границ и округления Figma.

| Параметр | Нативно в Figma | Дополнительная обработка |
|---|---|---|
| PNG/JPG/SVG/PDF | Да | При необходимости |
| WebP | Нет | Локальный encoder в UI |
| SCALE/WIDTH/HEIGHT | Для PNG/JPG | WebP через PNG |
| EXACT, FIT/FILL | Нет | Canvas/локальный encoder |
| colorProfile, contentsOnly, useAbsoluteBounds | Да | Проверка итогового профиля |
| suffix | Именование | Применять явно в planner: exportAsync возвращает байты |
| svgOutlineText, svgIdAttribute | SVG | Нет |
| quality/minQuality | Нет для статических JPG/WebP | Локальный encoder |
| maxBytes | Нет | Проверка фактических байт |
| PNG lossless optimization | Нет как настройка | Локальный lossless optimizer |

Источник нативных параметров: [Figma Plugin API — ExportSettings](https://developers.figma.com/docs/plugins/api/ExportSettings/). Использовать типы установленной версии `@figma/plugin-typings`. Не передавать неподдерживаемые параметры в exportAsync. REST JSON, видео и многостраничный PDF вне MVP. Для SVG/PDF лимит проверяется строго, автоматическая оптимизация этих форматов вне MVP. Для PNG сначала измерить конечный файл после требуемых преобразований геометрии и фона. Если файл укладывается в лимит (byteLength ≤ maxBytes), оптимизация для соблюдения лимита не требуется. Если лимит превышен, выполнить lossless-оптимизацию и повторно измерить файл. pngOptimization: NONE допустим при включённом лимите и означает отсутствие добровольной оптимизации, пока файл укладывается в лимит. При превышении лимита lossless-оптимизация обязательна независимо от NONE. LOSSLESS разрешает оптимизацию и без превышения лимита. Уменьшение палитры с потерями не выполнять молча.

### 10.3 Raster Pipeline и контроль веса (P0)

Обработка в UI iframe, без сети, без изменения документа. Для перекодирования исходник получать как PNG, чтобы исключить повторное lossy-сжатие. Если обработка не требуется, сохранять нативные байты. Использовать Canvas API для геометрии, локальный encoder для JPEG/WebP и lossless PNG; выбор библиотек проверить на совместимость с sandbox/iframe/CSP, фиксировать версии и не загружать WASM из сети. Проверять MIME, сигнатуру и декодируемость итогового файла; fallback браузера на PNG при запросе WebP не считать успехом. Для постобработки P0 гарантировать sRGB через проверенный pipeline; если DOCUMENT/P3 не удаётся сохранить или проверить, блокировать несовместимую комбинацию до начала, не конвертировать молча. Нативный экспорт остальных профилей поддерживается в пределах возможностей Figma. Диагностика должна объяснить, что требуется выбрать sRGB.

Алгоритм: вычислить целевой размер; получить исходные байты; декодировать при необходимости; применить геометрию и фон; закодировать с заданным качеством. Если задан лимит, измерить `byteLength` конечного файла, не размер ZIP. Для JPG/WebP подобрать качество в диапазоне [minQuality, quality], используя ограниченный поиск с кэшированием результатов; бинарный поиск допустим как эвристика, размер не обязан монотонно зависеть от quality, каждый кандидат проверяется; сохранять лучший фактически проверенный вариант, не обещать математически глобальный максимум. Если нужно гарантировать выбор максимального целочисленного качества на текущем размере, перебрать оставшиеся более высокие значения. Для PNG сначала измерить кандидат. Если он укладывается в лимит, оптимизация по причине лимита не требуется. Если он превышает лимит, выполнить lossless-оптимизацию независимо от pngOptimization: NONE и измерить итог. При LOSSLESS оптимизация допустима и для кандидата в пределах лимита либо без лимита. Качество JPG к PNG не применять. На каждом разрешённом уменьшенном размере повторять ту же проверку и при необходимости lossless-оптимизацию. При отсутствии подходящего кандидата и разрешённом resize уменьшать обе стороны пропорционально (например, шаг 0.9), не пересекать минимальные размеры; последнюю допустимую границу проверить явно. Каждый вариант кодировать из исходного декодированного изображения, не из предыдущего сжатого файла. Приоритет — исходное разрешение, затем качество; не уменьшать размеры, пока на данном размере существует допустимое качество.

Ограничить число попыток, время и объём памяти; проверять отмену между попытками. Если исчерпан бюджет, возвращать `EXPORT_OPTIMIZATION_LIMIT`, а не заявлять доказанную невозможность. Если допустимых вариантов по выбранной стратегии не найдено — `EXPORT_SIZE_LIMIT_EXCEEDED`. Никакой автоматической смены формата, превышения лимита, уменьшения ниже минимума или снижения качества ниже порога. Итоговый файл добавляется в архив исключительно после повторной проверки фактических байт, размера, формата и ограничений. При отсутствии лимита те же проверки применяются без проверки веса. При невозможности выполнения — ошибка элемента, CONTINUE или STOP; файл с нарушением никогда не входит в успешный ZIP. Частичный архив только по явному подтверждению.

```plantuml
@startuml
start
:Validate profile and capabilities;
:Render source from Figma;
:Apply output geometry and background;
repeat
 :Encode and optimize at current dimensions;
 :Verify actual bytes, format and dimensions;
 if (Valid and within limit?) then (yes)
  :Accept file and report measurements;
  stop
 endif
 if (Cancelled or attempt budget exhausted?) then (yes)
  :Report cancellation or budget error;
  stop
 endif
 if (Smaller dimensions explicitly allowed and feasible?) then (yes)
  :Reduce dimensions within configured minima;
 else (no)
  :Report size limit error;
  stop
 endif
repeat while (More permitted dimensions?) is (yes)
:Report size limit error;
stop
@enduml
```

### 10.4 Именование и метаданные

Токены `{record.id}`, `{template.name}`, `{frame.name}`, `{index}`, `{ext}`, `{attributes.<key>}`. По умолчанию `{record.id}/{template.name}/{frame.name}.{ext}`. `index` — стабильный индекс выбранного узла в порядке плана, начиная с 1. `ext` — png/jpg/webp/svg/pdf. Суффикс вставлять перед расширением один раз. Подстановки только по разрешённым ключам и собственным свойствам объекта; неизвестное или null значение — ошибка preflight. Значения токенов не создают каталоги: разделители заменяются безопасным символом; только литеральный `/` в шаблоне создаёт каталоги. Запрещены абсолютные пути, `..`, пустые сегменты, управляющие символы, зарезервированные имена, коллизии после нормализации, включая регистронезависимые и `manifest.json`. Проверять все пути до начала. Не перезаписывать файлы. Поддержать плоский каталог и группировку по произвольным атрибутам. Для повторного экспорта без исходного Dataset сохранять snapshot скалярных атрибутов записи и имён шаблонов в метаданных результата (без байтов ресурсов); проверять лимиты Plugin Data при preflight генерации, не терять данные молча. Старые результаты без snapshot доступны с базовыми токенами; для отсутствующих атрибутов явно запросить повторный импорт сопоставленного Dataset либо изменение правила имени.

#### Повторный импорт Dataset для старых результатов

EXPORT_PREFLIGHT и EXPORT_START принимают необязательный fallbackDataset типа Dataset, прошедший общую валидацию схемы, полей и уникальности ID. Он используется для результатов без attributeSnapshot. Сопоставление выполняется только по точному регистрозависимому равенству GeneratedItem.recordId и DataRecord.id. Порядок строк, имя Dataset и индекс результата не используются. Пользователь выбирает импортированный Dataset как источник для старых результатов. UI показывает сопоставленные и отсутствующие ID до запуска экспорта.

Для результата с attributeSnapshot источником атрибутов служит сохранённый snapshot. Для результата без него атрибуты берутся из сопоставленной записи выбранного fallbackDataset. Если правило имени требует атрибут, отсутствие записи, собственного ключа или значение null блокирует preflight с диагностикой recordId и field. Значения 0, false и пустая строка проходят разрешение токенов, затем проверяется безопасность итогового пути. Без токенов attributes повторный импорт не требуется. Метаданные результата при этом не изменяются.

При EXPORT_START повторно валидировать переданный fallbackDataset, сопоставление и все конечные пути, затем фиксировать использованные скалярные атрибуты в неизменяемом плане job. Изменение импортированных данных инвалидирует preflight. Во время job переимпорт запрещён. Использовать зафиксированные значения для всех файлов и записать источник атрибутов (snapshot или fallbackDataset), ID Dataset при его использовании и использованные значения в manifest экспорта.

### 10.5 Контракт результата и архив

```ts
interface ExportFileResult {
  fileId: string;
  recordId: string;
  templateId: string;
  nodeId: string;
  path: string;
  status: 'SUCCESS' | 'FAILED' | 'CANCELLED';
  sourceBytes?: number;
  outputBytes?: number;
  width?: number;
  height?: number;
  appliedQuality?: number;
  attempts?: number;
  resized?: boolean;
  errorCode?: string;
}
```

manifest.json содержит версию схемы, snapshot профиля, jobId, статус и список результатов; при отмене учесть не начатые цели. Для SVG/PDF размер пикселей и качество не применяются. UI показывает до/после, размер, качество, число успешных и отклонённых, причину ошибки. ZIP формируется локально через JSZip; ограничить память и обрабатывать по одному файлу, крупные наборы разбивать на части с явным согласованием. Данные не отправляются по сети. Успешный архив содержит только проверенные файлы; при частичной ошибке пользователь явно сохраняет частичный ZIP, manifest отмечает неполноту. Ошибка упаковки/скачивания не считается успешной доставкой. Сохранение инициируется явным действием пользователя.

### 10.6 Sequence: экспорт и оптимизация

```plantuml
@startuml
actor User
participant UI
participant "Export controller" as C
participant "Export planner" as P
participant "Figma adapter" as F
participant "Raster pipeline" as R
participant "File verifier" as V
participant JSZip as Z
User -> UI : Select run, targets, profile
UI -> C : EXPORT_PREFLIGHT(settings, capabilities)
C -> P : Validate settings, paths, targets
P --> C : Plan / diagnostics
C --> UI : RESULT
alt plan valid
 User -> UI : Start
 UI -> C : EXPORT_START(profile snapshot)
 C -> P : Revalidate and freeze plan
 C --> UI : JOB_STARTED
 loop each target, until cancelled or STOP
  C -> F : exportAsync(native settings)
  F --> C : bytes or error
  alt rendered
   C --> UI : EXPORT_FILE(source bytes, fileId)
   UI -> R : Process locally if needed
   R -> V : Check final bytes, format, dimensions, limits
   V --> R : Verified / rejected
   R --> UI : File result
   alt verified
    UI -> Z : Add verified file
   else failed
    UI -> UI : Record diagnostic, discard candidate
   end
   UI -> C : EXPORT_ACK(fileId, final status, measurements)
  else render failed
   C --> UI : Diagnostic
  end
  C --> UI : JOB_PROGRESS(final outcomes)
 end
 C --> UI : JOB_FINISHED
 UI -> Z : Add manifest and build archive
 Z --> UI : Blob or error
 User -> UI : Save full or explicitly partial ZIP
else invalid
 UI -> UI : Show diagnostics
end
@enduml
```

### 10.7 Sequence: управление профилями

```plantuml
@startuml
actor User
participant UI
participant "Export controller" as C
participant "Profile repository" as R
participant "Figma clientStorage" as S
User -> UI : Open Export Manager
UI -> C : EXPORT_PROFILE_LIST
C -> R : load and validate
R -> S : getAsync
S --> R : stored profiles
R --> C : profiles or diagnostic
C --> UI : RESULT
User -> UI : Create / edit / duplicate / delete
UI -> C : EXPORT_PROFILE_SAVE or REMOVE
C -> R : validate schema and expectedRevision
alt valid
 R -> S : setAsync(updated list)
 S --> R : success
 R --> C : committed state
 C --> UI : RESULT
else conflict or invalid
 C --> UI : ERROR
end
@enduml
```

## 11. Протокол взаимодействия UI и sandbox

Использовать discriminated unions TypeScript и Zod для входящих сообщений. UI отправляет `parent.postMessage({pluginMessage: message}, '*')`; sandbox принимает `figma.ui.onmessage`, отправляет `figma.ui.postMessage`. UI обрабатывает только ожидаемый envelope, проверяет источник сообщения и схему. Не передавать Figma Node, функции или ссылки на DOM. Контракт версионируется; неизвестный тип и версия возвращают структурированную ошибку. Корреляция команд по requestId, длительных операций по jobId. Прогресс содержит монотонный seq; устаревшие сообщения игнорируются. Байтовые массивы валидировать отдельно, не преобразовывать в JSON/base64 без необходимости.

```ts
interface Command<T extends string, P> {
  version: 1;
  requestId: string;
  type: T;
  payload: P;
}
interface Diagnostic {
  code: string;
  severity: 'error' | 'warning';
  message: string;
  recordId?: string;
  templateId?: string;
  bindingId?: string;
  nodeId?: string;
  field?: string;
}
interface JobProgress {
  jobId: string;
  seq: number;
  total: number;
  processed: number;
  succeeded: number;
  failed: number;
}
```

| Команда | Payload (основные поля) | Ответ |
|---|---|---|
| INIT | — | RESULT: version, capabilities, settings, selection |
| SELECTION_GET | — | RESULT: nodes, capabilities |
| TEMPLATE_REGISTER | nodeId, name | RESULT: template |
| TEMPLATE_LIST | — | RESULT: templates, diagnostics на текущей странице |
| TEMPLATE_GET | templateId | RESULT: template, diagnostics |
| TEMPLATE_UPDATE | templateId, expectedRevision, name, exportTargetKeys | RESULT: updated template |
| TEMPLATE_REMOVE | templateId, expectedRevision | RESULT; удалить только регистрацию |
| BINDING_SAVE | templateId, expectedRevision, nodeId, binding | RESULT: updated template |
| BINDING_REMOVE | templateId, expectedRevision, bindingId | RESULT: updated template |
| PREFLIGHT | dataset, selected IDs, asset manifest | RESULT: plan, diagnostics |
| GENERATION_START | dataset, selected IDs, expected revisions, warning confirmation, asset manifest | JOB_STARTED / ERROR |
| ASSET_PROVIDE | jobId, assetId, bytes, format (detected), mimeType | RESULT |
| GENERATION_CANCEL | jobId | RESULT: cancellation requested |
| RUN_LIST | — | RESULT: runs on current page |
| RUN_REMOVE | runId, confirmed | RESULT: removed / failed IDs |
| EXPORT_PROFILE_LIST | — | RESULT: profiles |
| EXPORT_PROFILE_SAVE | profile, expectedRevision (null for create) | RESULT: committed profile |
| EXPORT_PROFILE_REMOVE | profileId, expectedRevision | RESULT |
| EXPORT_PREFLIGHT | runId, targets, settings, capabilities, fallbackDataset? | RESULT: plan, diagnostics |
| EXPORT_START | runId, targets, profile snapshot, capabilities, fallbackDataset? | JOB_STARTED / ERROR |
| EXPORT_ACK | jobId, fileId, final result and measurements | RESULT |
| EXPORT_CANCEL | jobId | RESULT |
| SETTINGS_SAVE | settings | RESULT |

TEMPLATE_LIST перечисляет зарегистрированные шаблоны текущей страницы и диагностирует повреждённые метаданные, неизвестные версии и неоднозначные идентификаторы. TEMPLATE_UPDATE сохраняет имя и полный список стабильных ключей экспортных целей по явной команде пользователя. Проверять expectedRevision, уникальность ключей, принадлежность целей шаблону и отсутствие целей внутри заменяемого поддерева GRAPHIC_CONTAINER. Пустой список целей допустим для генерации, экспорт без выбранных целей запрещён. Успешное изменение увеличивает revision и инвалидирует прежние планы. При конфликте ревизии или ошибке валидации конфигурация не изменяется. TEMPLATE_GET и TEMPLATE_LIST возвращают exportTargetKeys как часть конфигурации шаблона. При активном job TEMPLATE_UPDATE запрещена на общих основаниях.

События: RESULT, ERROR, SELECTION_CHANGED, JOB_STARTED, JOB_PROGRESS, JOB_FINISHED, ASSET_REQUEST, EXPORT_FILE. Каждая команда имеет один терминальный ответ RESULT/ERROR либо JOB_STARTED/ERROR; длительный job завершается отдельным JOB_FINISHED. Для ASSET_REQUEST и EXPORT_ACK предусмотреть таймаут и отмену, чтобы job не зависал при закрытии UI. EXPORT_ACK подтверждает конечный результат обработки и добавления файла в ZIP, а не только получение исходных байтов. Повторный ACK с тем же fileId идемпотентен; конфликтующий ACK отклоняется. Таймаут учитывает ограниченный бюджет оптимизации, при отмене UI освобождает буферы и не добавляет поздние результаты. JOB_PROGRESS и JOB_FINISHED считают только конечные исходы, включая ошибки UI, а не число нативных рендеров. При активном job блокировать изменение конфигурации и второй запуск; чтение и отмена доступны. Контроллеры повторно валидируют команды независимо от UI.

Для ASSET_PROVIDE сверять assetId, формат и размер с manifest и ожидаемым запросом; для WebP/GIF manifest различает исходный формат и подготовленный PNG (поля preparedFormat, preparedByteLength), для SVG передавать проверенные UTF-8 байты и декодировать локально в sandbox. Не принимать произвольную строку SVG вне ожидаемого ресурса.

Коды ошибок: ASSET_FORMAT_UNSUPPORTED, ASSET_DECODE_FAILED, SVG_UNSAFE, SVG_UNSUPPORTED, SVG_IMPORT_FAILED, IMAGE_TARGET_INCOMPATIBLE, IMAGE_CONTAINER_CONFLICT, INVALID_MESSAGE, UNSUPPORTED_VERSION, INVALID_DATASET, DUPLICATE_RECORD_ID, FIELD_NOT_FOUND, ASSET_MISSING, ASSET_INVALID, TEMPLATE_NOT_FOUND, TEMPLATE_REVISION_CONFLICT, TARGET_MISSING, TARGET_DUPLICATE, BINDING_CONFLICT, UNSUPPORTED_TARGET, INVALID_VALUE, FONT_UNAVAILABLE, JOB_BUSY, JOB_CANCELLED, EXPORT_NAME_COLLISION, EXPORT_FAILED, EXPORT_SIZE_LIMIT_EXCEEDED, EXPORT_OPTIMIZATION_LIMIT, EXPORT_UNSUPPORTED_CODEC, EXPORT_COLOR_PROFILE_UNSUPPORTED, EXPORT_INVALID_SETTINGS, EXPORT_PROFILE_REVISION_CONFLICT, EXPORT_ARCHIVE_FAILED, INTERNAL_ERROR. Не передавать пользователю необработанные stack trace; технические детали доступны в диагностике без содержимого фотографий.

## 12. Хранение и жизненный цикл

Plugin Data на корне: `rcg.template` (версионированный JSON конфигурации), на целевом слое `rcg.targetKey`, на результате `rcg.generated`. Имена ключей являются внутренним контрактом. При чтении валидировать JSON и версию; неизвестная версия не перезаписывается. Проверять ограничения размера Plugin Data до сохранения; если конфигурация превышает лимит, сообщить ошибку, а не терять данные. Регистрация шаблона не зависит от имени слоя. Перенос или копирование корней выявляет неоднозначные идентификаторы; пользователь регистрирует копию отдельно. `clientStorage` — настройки пользователя и версионированные профили экспорта (`rcg.exportProfiles`), не источник истины конфигурации документа. Сохранение профиля подтверждается только после успешной записи; конфликт ревизии или неизвестная версия не перезаписываются. Snapshot атрибутов для именования хранится в метаданных сгенерированного результата согласно §10.4. Dataset и исходные ресурсы хранятся в UI на время сессии. При закрытии плагина повторный импорт допустим. Не хранить большие файлы в clientStorage. Результаты остаются в документе и доступны для экспорта в новой сессии по метаданным текущей страницы.

## 13. UI/UX

Пять вкладок: Данные, Шаблоны, Привязки, Генерация, Экспорт. Использовать светлую/тёмную тему Figma, компактные формы, доступные подписи полей, клавиатурную навигацию и понятные состояния загрузки. Русский интерфейс по умолчанию; тексты ошибок централизованы.

| Вкладка | Обязательное поведение |
|---|---|
| Данные | CSV/JSON, таблица предпросмотра, настройка типов, импорт файлов, распознанные PNG/JPEG/GIF/WebP/SVG, статус ресурсов и ошибки |
| Шаблоны | регистрация выделенного узла, просмотр дерева/списка, имя, ревизия, экспортные цели |
| Привязки | актуальное выделение, совместимые свойства, выбор источника, формат, required, IMAGE target/mode, совместимость SVG/растра, список и удаление |
| Генерация | выбор записей и шаблонов, preflight, диагностика, подтверждение предупреждений, прогресс, отмена, итог |
| Экспорт | выбор запуска и фреймов, CRUD профилей, формат, SCALE/WIDTH/HEIGHT/EXACT, профиль цвета, границы, качество и минимум, лимит КБ/МБ, resize и минимальные размеры, именование, предпросмотр путей и размеров, прогресс и итоговые измерения, сохранение полного/частичного ZIP |

Первый запуск: пустое состояние объясняет, как импортировать данные и зарегистрировать существующий макет. Шаблон можно настроить до импорта через ручное указание ключей. Не требовать обязательного заполнения полей, которые не используются шаблоном, кроме полей, явно обязательных в Dataset. Не использовать товарные названия в универсальных UI-компонентах. Не блокировать исправление данных из-за ошибки предыдущей операции.

## 14. Тестирование

Unit: чистые функции core, типы и диапазоны, CSV с кавычками/BOM/ведущими нулями, дубликаты, разрешение ключей, false/0/null, шаблон формата, конфликт привязок, построение плана, нормализация путей, коллизии, протокол. Integration: mock Figma API с разными ID при clone, ключи и метаданные, font loading, замена fills без потери прочих заливок, обработка ошибки и cleanup, отмена, экспорт и ACK. UI: проверка импортов, выбора полей и состояний, блокировка двойного запуска, отображение диагностик. Mock не заменяет проверку реального Figma API.

Дополнительные unit/integration тесты экспорта: валидация дискриминированных настроек, перевод единиц в байты, коллизии атрибутов, границы качества и resize, немонотонный encoder, отмена и бюджет попыток, неподдерживаемый WebP, цветовой профиль, PNG lossless, строгая проверка итоговых байт и ACK. Проверить реальные энкодеры на эталонных изображениях (альфа, фотография, текст, градиент), не только mock.

Дополнительные тесты графических ресурсов: сигнатуры/MIME, повреждённые SVG, XML-ограничения, внешние ссылки, циклы, корректный viewBox, смешанный набор форматов, конфликт поддерева, FIT/FILL, порядок привязок геометрии, сохранение targetKey и соседних слоёв, очистка временных узлов при ошибке и отмене. Реальные тесты импорта SVG и декодеров обязательны.

### Ручная приёмка в Figma Desktop

| ID | Сценарий | Ожидаемый результат |
|---|---|---|
| A01 | Импорт 1 записи без изображений и текстового шаблона | Один корректный результат |
| A02 | Импорт 3 записей с разным числом ресурсов | Используются только требуемые привязками ресурсы |
| A03 | Один источник связан с несколькими текстовыми слоями | Все значения обновлены в копии |
| A04 | Шаблон из 10 фреймов и миниатюр | Копируется целиком, экспортируются только выбранные узлы |
| A05 | Отсутствует обязательный файл | Ошибка preflight, исходник и документ не изменены |
| A06 | Отсутствует необязательный файл | Предупреждение, исходная заливка сохранена |
| A07 | Значения 0, false, пустая строка | Корректная обработка по типу и правилам свойства |
| A08 | Слой удалён или ключ продублирован | Диагностика, нет подстановки в случайный слой |
| A09 | Переименование/перестановка слоя без удаления | Привязка остаётся рабочей |
| A10 | Сбой посреди задачи | Незавершённая копия удалена, предыдущие результаты сохранены |
| A11 | Отмена между задачами | Нет новых задач после безопасной границы |
| A12 | Повторный запуск | Исходники и ранее созданные макеты не перезаписаны |
| A13 | Закрытие и открытие плагина | Привязки восстановлены, старые результаты доступны на текущей странице |
| A14 | Экспорт двух записей в PNG и ZIP | Имена и количество соответствуют выбранным фреймам |
| A15 | Коллизия имён или небезопасный путь | Ошибка до экспорта |
| A16 | Недоступный шрифт / смешанный текстовый стиль | Понятная ошибка, без молчаливой смены оформления |
| A17 | Другой дизайн без товаров и с другим размером | Работает без изменения исходного кода |
| A18 | Двойной запуск команды | Один job, второй получает JOB_BUSY |
| A19 | Ошибка отдельного экспорта | Частичный архив только с явным обозначением |
| A20 | Компонент, instance и auto layout | Поддерживаемые операции корректны, остальные явно запрещены |
| A21 | Создать, изменить, дублировать и удалить профиль; перезапустить плагин | Профили сохраняются, ревизии проверяются |
| A22 | Экспорт SCALE, WIDTH, HEIGHT и EXACT FIT/FILL | Размеры соответствуют правилам и фактическим границам; нет растяжения |
| A23 | JPG/WebP превышает лимит при исходном качестве | Подбирается допустимое качество; итоговые байты ≤ лимита |
| A24 | Невозможный лимит, resize выключен | Ошибка; файл отсутствует в ZIP |
| A25 | Resize включён, качество уже на минимуме | Пропорциональное уменьшение в разрешённых границах или ошибка |
| A26 | EXACT с разрешённым resize | Конфликт обнаружен до экспорта |
| A27 | PNG с альфа и лимитом, включая NONE | При byteLength ≤ maxBytes оптимизация не обязательна; при превышении выполняется lossless-оптимизация, прозрачность сохранена; при невозможности соблюсти лимит и разрешённые размеры ошибка |
| A28 | JPG с прозрачным исходником | Применяется заданный фон, результат без альфа |
| A29 | WebP encoder недоступен или возвращает PNG | Ошибка capability/формата, неверный файл не сохраняется |
| A30 | SVG/PDF превышает лимит | Ошибка без молчаливой конвертации |
| A31 | DOCUMENT/P3 с неподдерживаемой постобработкой | Диагностика до запуска, нет скрытой конвертации |
| A32 | Именование через атрибуты после перезапуска | Использован snapshot; отсутствующее поле вызывает диагностику |
| A33 | Две записи дают одинаковый нормализованный путь | Ошибка до экспорта |
| A34 | Отмена во время оптимизации / повторный ACK | Нет поздних файлов, дублирования и неверного прогресса |
| A35 | Частичный экспорт с превышением веса | ZIP только с валидными файлами, manifest содержит ошибки |
| A36 | Файл ровно на лимите и на один байт больше | Первый проходит, второй не считается успехом |
| A37 | Исчерпан бюджет оптимизации | Явная ошибка бюджета, нет бесконечного цикла |
| A38 | Экспорт завершён, ZIP не удалось сформировать/сохранить | Нет ложного сообщения об успешной доставке |
| A39 | SVG-схема импортирована через IMAGE в Frame | Редактируемые векторные слои, без растрирования; исходник неизменён |
| A40 | Один источник IMAGE: PNG в одной записи, SVG в другой | GRAPHIC_CONTAINER корректно обрабатывает оба формата |
| A41 | SVG выбран для FILL_SLOT | Preflight отклоняет, предлагает контейнер |
| A42 | SVG с viewBox и разными пропорциями, FIT/FILL | Пропорции сохранены, FIT с полями, FILL с обрезкой |
| A43 | SVG повреждён, содержит script, DTD либо внешнюю ссылку | Ошибка до мутации; без сетевых обращений |
| A44 | WebP с прозрачностью, GIF | Подготовленный PNG сохраняет альфа; GIF статический с предупреждением |
| A45 | Необязательный SVG отсутствует | Предупреждение, исходное содержимое слота сохранено |
| A46 | Контейнер содержит независимую привязку или экспортную цель | Ошибка конфликта до генерации |
| A47 | Сбой createNodeFromSvg/отмена после импорта | Нет временных узлов и незавершённой копии; предыдущие результаты сохранены |
| A48 | SVG в контейнере с WIDTH/HEIGHT | Размещение по итоговым размерам, без растяжения |
| A49 | SVG + динамические текстовые подписи в соседних TextNode | Вектор и текст обновлены независимо; подписи редактируемы |
| A50 | Экспорт смешанного результата в JPG/WebP с лимитом | Итоговый файл проходит тот же контроль формата, геометрии, качества и веса |
| A51 | TEMPLATE_LIST и TEMPLATE_UPDATE после перезапуска | Список, имя и экспортные цели восстановлены; изменение увеличивает revision, конфликт отклонён |
| A52 | Старый результат без snapshot и повторно импортированный Dataset | Атрибуты выбранного Dataset сопоставлены по точному recordId; отсутствующая запись/поле или null блокирует экспорт; snapshot имеет приоритет |
| A53 | PNG с NONE и лимитом, файл на лимите и выше него | На лимите файл проходит без обязательной оптимизации; выше лимита выполняется lossless-оптимизация и повторная проверка; нарушающий лимит файл исключён |

Нагрузочный сценарий: 100 записей × 10 экспортируемых фреймов с реалистичными изображениями. Измерить время, память, отзывчивость UI, частичные ошибки и размер архива. Не устанавливать необоснованный SLA до замеров; приложение не должно молча терять результаты. Большие наборы обрабатывать порциями. Зафиксировать измерения и практические ограничения в README.

## 15. План реализации

1. Foundation: заполнить конфигурации, собрать минимальный UI и sandbox, типизированный протокол, тест сборки и импорт в Figma.
2. Data Manager: Dataset, CSV/JSON, ресурсы, предпросмотр и диагностика.
3. Template/Binding Editor: регистрация, стабильные ключи, ревизии, capabilities, сохранение, TEXT/IMAGE (FILL_SLOT и GRAPHIC_CONTAINER, PNG/JPEG/GIF/WebP/SVG).
4. Generation: preflight, planner, clone/index, выполнение, прогресс, отмена и очистка; остальные типы привязок с ограничениями.
5. Export P0: профили и preflight, правила имени, нативный exportAsync, Raster Pipeline (JPG/WebP/PNG), строгий лимит байт, верификация, отчёт, ACK, ZIP и частичные ошибки. Проверить энкодеры и цветовые профили в реальном iframe до завершения этапа.
6. Hardening: негативные тесты, нагрузочный прогон, ручная приёмка на РЕ:ФАКТО и независимом шаблоне, документация.

Каждый этап завершается проходящими тестами и рабочей сборкой. Не добавлять функциональность вне MVP без отдельного согласования.

## 16. Definition of Done

- Все согласованные сценарии A01–A53 пройдены либо обнаруженное ограничение явно согласовано и документировано.
- `npm ci`, typecheck, lint, test, build проходят; lockfile в репозитории.
- Плагин импортируется в Figma Desktop и работает без сети.
- Шаблоны не содержат жёстких ограничений по количеству контента; нет предметной логики РЕ:ФАКТО в core.
- Существующие исходники не перезаписываются; результат редактируемый, SVG импортируется как векторная графика без скрытого растрирования; один IMAGE-тип поддерживает растр и SVG в графическом контейнере.
- Ошибки, отмена и повторная генерация не приводят к скрытой потере данных.
- Каждый успешно экспортированный файл соответствует выбранному формату, геометрии, минимальному качеству и лимиту байт (если включён); профили переживают перезапуск.
- README, docs/data-format.md, template-format.md, binding-types.md, plugin-protocol.md, development.md и примеры актуальны.

## 17. Решения, требующие проверки при реализации

Поддержка выбора директории и скачивания ZIP в iframe Figma, конкретные ограничения Plugin Data и изображений, перенос ключей при clone/detach, доступность редактирования вложенных instance, сохранение crop-трансформации и поведение auto layout необходимо проверить интеграционными тестами в актуальной Figma. ТЗ фиксирует ожидаемое поведение и безопасные fallback, но не заявляет, что эти сценарии уже реализованы или проверены. Дополнительно проверить createNodeFromSvg, пропорциональное масштабирование векторного дерева, поддерживаемое подмножество SVG, статическое декодирование GIF/WebP, очистку временных узлов и совместимость графических контейнеров. Ссылки API: [createNodeFromSvg](https://developers.figma.com/docs/plugins/api/figma/#createnodefromsvg), [createImage](https://developers.figma.com/docs/plugins/api/figma/#createimage). Дополнительно проверить WebP encoder, lossless PNG optimizer, Canvas/ICC, точные размеры и сохранение ZIP в iframe; реализация и ручная приёмка обязательны, неподдерживаемые комбинации не имитировать. PlantUML-диаграммы представлены исходным кодом, не отрендерены и не проверены компилятором в рамках подготовки документа.
