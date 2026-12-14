import type { CommandType, Payloads } from "../../shared/contracts/commands";
import { eventSchema, type PluginEvent } from "../../shared/contracts/events";
import { uid, AppError } from "../../shared/utils";
const pending = new Map<
  string,
  {
    resolve: (value: unknown) => void;
    reject: (reason: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }
>();
const listeners = new Set<(event: PluginEvent) => void>();
export function subscribe(callback: (event: PluginEvent) => void) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}
window.addEventListener("message", (event) => {
  if (
    (event.source !== window.parent && event.source !== window.top) ||
    !event.data ||
    !Object.prototype.hasOwnProperty.call(event.data, "pluginMessage")
  )
    return;
  const parsed = eventSchema.safeParse(event.data.pluginMessage);
  if (!parsed.success) {
    const raw = event.data.pluginMessage;
    const item =
      raw && typeof raw.requestId === "string"
        ? pending.get(raw.requestId)
        : undefined;
    if (item) {
      clearTimeout(item.timer);
      pending.delete(raw.requestId);
      item.reject(
        new AppError(
          "INVALID_MESSAGE",
          "Ответ sandbox не соответствует протоколу. Обновите code.js и ui.html из одной сборки",
        ),
      );
    }
    return;
  }
  const message = parsed.data;
  const item = message.requestId ? pending.get(message.requestId) : undefined;
  if (item && ["RESULT", "ERROR", "JOB_STARTED"].includes(message.type)) {
    clearTimeout(item.timer);
    pending.delete(message.requestId!);
    if (message.type === "ERROR") {
      const p = message.payload as { code: string; message: string };
      item.reject(new AppError(p.code, p.message));
    } else
      item.resolve(message.type === "JOB_STARTED" ? message : message.payload);
  }
  for (const callback of listeners) callback(message);
});
export function request<T = unknown, K extends CommandType = CommandType>(
  type: K,
  payload: Payloads[K],
): Promise<T> {
  const requestId = uid();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(requestId);
      reject(
        new AppError(
          "TIMEOUT",
          `Нет ответа sandbox на команду ${type} за 60 секунд (requestId ${requestId})`,
        ),
      );
    }, 60000);
    pending.set(requestId, {
      resolve: (value) => resolve(value as T),
      reject,
      timer,
    });
    try {
      window.parent.postMessage(
        { pluginMessage: { version: 1, requestId, type, payload } },
        "*",
      );
    } catch (error) {
      clearTimeout(timer);
      pending.delete(requestId);
      reject(
        new AppError(
          "INVALID_MESSAGE",
          `Не удалось отправить ${type}: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
    }
  });
}
