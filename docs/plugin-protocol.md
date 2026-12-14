# Протокол v1

Команда имеет `{ version: 1, requestId, type, payload }`. UI передаёт envelope `{ pluginMessage: command }` через parent.postMessage. Sandbox проверяет версию, тип и Zod-схему payload. UI принимает сообщения только от parent и проверяет envelope/схему события.

Команды чтения — INIT, SELECTION_GET, TEMPLATE_LIST, TEMPLATE_GET, RUN_LIST и EXPORT_PROFILE_LIST. Запись шаблонов — TEMPLATE_REGISTER, TEMPLATE_UPDATE, TEMPLATE_REMOVE, TEMPLATE_TARGET_KEY_SET, BINDING_SAVE и BINDING_REMOVE. Запись содержит expectedRevision. TEMPLATE_REMOVE снимает регистрацию, слой сохраняется.

TEMPLATE_UPDATE принимает templateId, expectedRevision, name и полный exportTargetKeys. TEMPLATE_TARGET_KEY_SET принимает templateId, expectedRevision, nodeId и reassign. Последняя команда дополняет v1.3 явным назначением ключа для произвольных экспортных узлов.

PREFLIGHT и GENERATION_START принимают dataset, recordIds, templateIds, revisions, assets и warningsConfirmed. Asset manifest описывает исходный формат и при необходимости preparedFormat PNG/preparedByteLength. ASSET_REQUEST запрашивает assetId. ASSET_PROVIDE отвечает jobId, assetId, bytes Uint8Array, фактически переданными format и mimeType. Проверяются ожидаемый запрос, сигнатура и длина. Ожидание ограничено 45 секундами.

EXPORT_PREFLIGHT и EXPORT_START принимают runId, targets (Figma node IDs), settings, capabilities `{ webp }` и необязательный fallbackDataset. Для старых результатов без attributeSnapshot сопоставление выполняется по точному recordId. Сохранённый snapshot имеет приоритет. Итоговые пути проверяются до запуска.

EXPORT_FILE содержит target, bytes и settings. UI обрабатывает и проверяет конечный файл, добавляет его в ZIP и отправляет EXPORT_ACK с jobId, fileId и result. ACK принимается до 90 секунд. Одинаковый повтор идемпотентен, конфликтующий отклоняется. В финальном архиве остаются только файлы, признанные SUCCESS финальным отчётом sandbox.

GENERATION_CANCEL и EXPORT_CANCEL принимают jobId. RUN_REMOVE содержит runId и confirmed. EXPORT_PROFILE_SAVE содержит profile и expectedRevision (null при создании), EXPORT_PROFILE_REMOVE — profileId и expectedRevision. Успех записи профиля отправляется после успешного clientStorage.setAsync.

Каждая команда получает RESULT/ERROR либо JOB_STARTED/ERROR. Активный job завершается JOB_FINISHED. JOB_PROGRESS и JOB_FINISHED содержат монотонный seq. UI игнорирует устаревшие сообщения. Изменения конфигурации и второй job блокируются при активной операции. Чтение и отмена доступны.

SETTINGS_SAVE сохраняет версионированный объект settings с lastTab в clientStorage. INIT возвращает эти настройки. EXPORT_START также принимает profileSnapshot для включения имени, ID, ревизии и фактических настроек профиля в manifest. Полные схемы и актуальные payload находятся в src/shared/contracts/commands.ts.
