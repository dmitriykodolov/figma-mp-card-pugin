import JSZip from "jszip";
import { LIMITS } from "../../shared/constants";
import { fail } from "../../shared/utils";
export class Archive {
  private zip = new JSZip();
  private total = 0;
  private paths = new Set<string>();
  private files = new Map<string, number>();
  add(path: string, bytes: Uint8Array) {
    if (this.paths.has(path.toLowerCase()))
      fail("EXPORT_NAME_COLLISION", "Повтор имени в архиве");
    if (this.total + bytes.length > LIMITS.archiveBytes)
      fail(
        "EXPORT_ARCHIVE_FAILED",
        "Архив превышает 256 МБ. Выберите меньше целей",
      );
    this.zip.file(path, bytes);
    this.total += bytes.length;
    this.files.set(path, bytes.length);
    this.paths.add(path.toLowerCase());
  }
  retain(paths: string[]) {
    const keep = new Set(paths);
    for (const [path, size] of this.files) {
      if (keep.has(path)) continue;
      this.zip.remove(path);
      this.total -= size;
      this.files.delete(path);
      this.paths.delete(path.toLowerCase());
    }
  }
  async build(manifest: unknown) {
    this.zip.file("manifest.json", JSON.stringify(manifest, null, 2));
    return this.zip.generateAsync({ type: "blob", compression: "STORE" });
  }
  clear() {
    this.zip = new JSZip();
    this.total = 0;
    this.paths.clear();
    this.files.clear();
  }
}
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}
