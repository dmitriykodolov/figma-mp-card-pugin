export function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
export function own(object: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}
export function fail(code: string, message: string): never {
  throw new AppError(code, message);
}
export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export function diagnostic(error: unknown): { code: string; message: string } {
  return error instanceof AppError
    ? { code: error.code, message: error.message }
    : {
        code: "INTERNAL_ERROR",
        message: error instanceof Error ? error.message : "Неизвестная ошибка",
      };
}
export function byteLength(text: string): number {
  return unescape(encodeURIComponent(text)).length;
}
export function normalizePath(path: string): string {
  const clean = path.replace(/\\/g, "/").normalize("NFC");
  if (
    !clean ||
    clean.startsWith("/") ||
    /^[a-z]:/i.test(clean) ||
    /[\u0000-\u001f]/.test(clean) ||
    clean.split("/").some((s) => !s || s === "." || s === "..") ||
    /^[a-z]+:/i.test(clean)
  )
    fail("INVALID_VALUE", "Небезопасный относительный путь");
  return clean;
}
