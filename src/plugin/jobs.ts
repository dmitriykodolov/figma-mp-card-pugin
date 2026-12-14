import { uid, fail, diagnostic } from "../shared/utils";
import type { PluginEvent } from "../shared/contracts/events";
export type Job = { id: string; cancelled: boolean; seq: number };
let active: Job | undefined;
export const emit = (event: Omit<PluginEvent, "version">) =>
  figma.ui.postMessage({ version: 1, ...event });
export function idle() {
  if (active) fail("JOB_BUSY", "Операция уже выполняется");
}
export function startJob() {
  idle();
  active = { id: uid(), cancelled: false, seq: 0 };
  return active;
}
export function cancelJob(id: string) {
  if (active?.id !== id) fail("INVALID_MESSAGE", "Операция не найдена");
  active.cancelled = true;
  for (const pending of waits.values())
    pending.reject(new Error("JOB_CANCELLED"));
  waits.clear();
  return {};
}
export function checkCancel(job: Job) {
  if (job.cancelled) fail("JOB_CANCELLED", "Операция отменена");
}
export function endJob(job: Job, payload: unknown) {
  emit({ type: "JOB_FINISHED", jobId: job.id, seq: ++job.seq, payload });
  if (active === job) active = undefined;
}
export function progress(job: Job, payload: unknown) {
  emit({ type: "JOB_PROGRESS", jobId: job.id, seq: ++job.seq, payload });
}
const waits = new Map<
  string,
  {
    jobId: string;
    resolve: (value: unknown) => void;
    reject: (reason: Error) => void;
  }
>();
const acknowledgements = new Map<string, string>();
export function waitFor(
  job: Job,
  key: string,
  timeout: number,
): Promise<unknown> {
  checkCancel(job);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      waits.delete(key);
      reject(new Error("Время ожидания UI истекло"));
    }, timeout);
    waits.set(key, {
      jobId: job.id,
      resolve: (value) => {
        clearTimeout(timer);
        waits.delete(key);
        resolve(value);
      },
      reject: (error) => {
        clearTimeout(timer);
        waits.delete(key);
        reject(error);
      },
    });
  });
}
export function deliver(
  jobId: string,
  key: string,
  value: unknown,
  ack = false,
) {
  if (ack) {
    const previous = acknowledgements.get(`${jobId}:${key}`);
    if (previous !== undefined) {
      if (previous !== JSON.stringify(value))
        fail("INVALID_MESSAGE", "Конфликт повторного ACK");
      return {};
    }
  }
  const pending = waits.get(key);
  if (!pending || pending.jobId !== jobId)
    fail("INVALID_MESSAGE", "Неожиданный или поздний ответ");
  if (ack) {
    if (acknowledgements.size > 5000) acknowledgements.clear();
    acknowledgements.set(`${jobId}:${key}`, JSON.stringify(value));
  }
  pending.resolve(value);
  return {};
}
export async function yieldUI() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}
export { diagnostic };

export function cancelActive() {
  if (active) cancelJob(active.id);
}
