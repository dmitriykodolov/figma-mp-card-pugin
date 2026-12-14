import { Inflate, deflate } from "pako";
import { fail } from "../../shared/utils";
import { LIMITS } from "../../shared/constants";
function crc32(bytes: Uint8Array) {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let i = 0; i < 8; i++)
      value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return (value ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(data.length + 12);
  new DataView(out.buffer).setUint32(0, data.length);
  out.set(
    [...type].map((c) => c.charCodeAt(0)),
    4,
  );
  out.set(data, 8);
  new DataView(out.buffer).setUint32(
    data.length + 8,
    crc32(out.subarray(4, data.length + 8)),
  );
  return out;
}
export function optimizePng(bytes: Uint8Array): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: Uint8Array[] = [];
  const idats: Uint8Array[] = [];
  let total = 0;
  let position = 8;
  let idatIndex = -1;
  let width = 0,
    height = 0;
  while (position < bytes.length) {
    if (position + 12 > bytes.length) fail("EXPORT_FAILED", "Повреждён PNG");
    const length = view.getUint32(position);
    if (position + 12 + length > bytes.length)
      fail("EXPORT_FAILED", "Повреждён PNG chunk");
    const type = String.fromCharCode(
      ...bytes.slice(position + 4, position + 8),
    );
    const data = bytes.slice(position + 8, position + 8 + length);
    if (type === "IHDR") {
      width = view.getUint32(position + 8);
      height = view.getUint32(position + 12);
      if (width * height > LIMITS.pixels)
        fail("EXPORT_OPTIMIZATION_LIMIT", "PNG превышает лимит памяти");
    }
    if (type === "IDAT") {
      if (idatIndex < 0) idatIndex = chunks.length;
      idats.push(data);
      total += data.length;
    } else chunks.push(bytes.slice(position, position + 12 + length));
    position += 12 + length;
  }
  if (idatIndex < 0 || !width || !height)
    fail("EXPORT_FAILED", "Нет PNG image data");
  const packed = new Uint8Array(total);
  let offset = 0;
  for (const data of idats) {
    packed.set(data, offset);
    offset += data.length;
  }
  const inflator = new Inflate();
  const decoded: Uint8Array[] = [];
  let decodedLength = 0;
  inflator.onData = (chunk: Uint8Array) => {
    decodedLength += chunk.length;
    if (decodedLength > LIMITS.pixels * 9)
      fail("EXPORT_OPTIMIZATION_LIMIT", "PNG превышает лимит памяти");
    decoded.push(chunk);
  };
  inflator.push(packed, true);
  if (inflator.err) fail("EXPORT_FAILED", "Повреждены PNG image data");
  const raw = new Uint8Array(decodedLength);
  let decodedOffset = 0;
  for (const chunk of decoded) {
    raw.set(chunk, decodedOffset);
    decodedOffset += chunk.length;
  }
  if (raw.length > LIMITS.pixels * 9)
    fail("EXPORT_OPTIMIZATION_LIMIT", "PNG превышает лимит памяти");
  const compressed = deflate(raw, { level: 9 });
  chunks.splice(idatIndex, 0, chunk("IDAT", compressed));
  const output = new Uint8Array(8 + chunks.reduce((n, c) => n + c.length, 0));
  output.set(bytes.subarray(0, 8));
  offset = 8;
  for (const c of chunks) {
    output.set(c, offset);
    offset += c.length;
  }
  return output.length < bytes.length ? output : bytes;
}
