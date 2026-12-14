import { fail } from "../../shared/utils";
export type AssetFormat = "PNG" | "JPEG" | "GIF" | "WEBP" | "SVG";
export function detectFormat(bytes: Uint8Array): AssetFormat {
  const ascii = (start: number, length: number) =>
    String.fromCharCode(...bytes.slice(start, start + length));
  if (
    bytes.length >= 24 &&
    ascii(1, 3) === "PNG" &&
    bytes[0] === 137 &&
    bytes[4] === 13 &&
    bytes[5] === 10 &&
    bytes[6] === 26 &&
    bytes[7] === 10
  )
    return "PNG";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "JPEG";
  if (["GIF87a", "GIF89a"].includes(ascii(0, 6))) return "GIF";
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") return "WEBP";
  const head = ascii(0, 500)
    .replace(/^\xef\xbb\xbf/, "")
    .trim();
  if (head.startsWith("<")) return "SVG";
  return fail(
    "ASSET_FORMAT_UNSUPPORTED",
    "Поддерживаются PNG, JPEG, GIF, WebP и SVG",
  );
}
export function utf8(bytes: Uint8Array): string {
  let result = "";
  for (let i = 0; i < bytes.length;) {
    const a = bytes[i++];
    if (a < 128) {
      result += String.fromCharCode(a);
      continue;
    }
    let count = 0;
    let point = 0;
    if (a >= 194 && a <= 223) {
      count = 1;
      point = a & 31;
    } else if (a >= 224 && a <= 239) {
      count = 2;
      point = a & 15;
    } else if (a >= 240 && a <= 244) {
      count = 3;
      point = a & 7;
    } else fail("ASSET_INVALID", "Некорректный UTF-8");
    const total = count;
    while (count--) {
      const b = bytes[i++];
      if (b === undefined || (b & 192) !== 128)
        fail("ASSET_INVALID", "Некорректный UTF-8");
      point = (point << 6) | (b & 63);
    }
    if (
      point > 0x10ffff ||
      (point >= 0xd800 && point <= 0xdfff) ||
      (total === 1 && point < 128) ||
      (total === 2 && point < 2048) ||
      (total === 3 && point < 65536)
    )
      fail("ASSET_INVALID", "Некорректный UTF-8");
    result += String.fromCodePoint(point);
  }
  return result;
}
