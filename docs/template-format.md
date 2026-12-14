# Шаблоны и метаданные

Корень Section, Frame, Group либо Component регистрируется по явной команде. Пересекающиеся зарегистрированные корни запрещены. Генерация Component пока блокируется до проверки createInstance/detach на реальной Figma.

Plugin Data `rcg.template` содержит schemaVersion 1, id, name, nodeId, revision, bindings и exportTargetKeys. На целевом узле `rcg.targetKey` содержит стабильный ключ, уникальный внутри дерева шаблона. Клонирование переносит ключи в копию, её Figma node ID меняются. Имя слоя и его порядок не влияют на разрешение привязок.

TEMPLATE_TARGET_KEY_SET назначает ключ по явному действию пользователя. reassign требуется для переназначения существующего ключа. Привязки остаются на старом ключе. Конфликт дублированного ключа блокирует preflight до исправления.

Изменение имени, экспортных целей, ключа или привязок увеличивает revision. Команды записи содержат expectedRevision. При конфликте текущая конфигурация сохраняется.

На сгенерированном корне `rcg.generated` содержит schemaVersion, runId, recordId, templateId, revision, templateName, attributeSnapshot, exportTargetKeys и rootNodeId. Результат с несовпадающим rootNodeId пропускается при поиске запусков, что исключает случайное удаление вручную скопированных результатов. С копий удаляется регистрация шаблона.

Каждая JSON-запись метаданных ограничена 90 КБ. Неизвестная версия не перезаписывается. Лимит приложения оставляет запас относительно документированного лимита Figma 100 КБ на pluginId + key + value. Перенос ключей требует проверки в Desktop. [Документация setPluginData](https://developers.figma.com/docs/plugins/api/properties/nodes-setplugindata/).
