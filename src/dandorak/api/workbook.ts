import { BadRequestException } from '@nestjs/common';
import { inflateRawSync } from 'node:zlib';
/** Validate actual expanded bytes before ExcelJS allocates XML trees. ZIP64/encryption are unnecessary here. */
export function boundedWorkbook(buffer: Buffer): void {
  if (buffer.length > 2 * 1024 * 1024 || buffer.readUInt32LE(0) !== 0x04034b50)
    throw new BadRequestException();
  let end = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--)
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw new BadRequestException();
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16),
    expanded = 0;
  if (count > 1000 || buffer.readUInt16LE(end + 4) || buffer.readUInt16LE(end + 6))
    throw new BadRequestException();
  try {
    for (let i = 0; i < count; i++) {
      if (buffer.readUInt32LE(at) !== 0x02014b50) throw new Error();
      const flags = buffer.readUInt16LE(at + 8),
        method = buffer.readUInt16LE(at + 10),
        compressed = buffer.readUInt32LE(at + 20),
        uncompressed = buffer.readUInt32LE(at + 24),
        name = buffer.readUInt16LE(at + 28),
        extra = buffer.readUInt16LE(at + 30),
        comment = buffer.readUInt16LE(at + 32),
        local = buffer.readUInt32LE(at + 42);
      if (
        flags & 1 ||
        ![0, 8].includes(method) ||
        expanded + uncompressed > 12 * 1024 * 1024 ||
        buffer.readUInt32LE(local) !== 0x04034b50
      )
        throw new Error();
      const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
      if (start + compressed > buffer.length) throw new Error();
      const bytes = buffer.subarray(start, start + compressed);
      const data =
        method === 0
          ? bytes
          : inflateRawSync(bytes, { maxOutputLength: Math.max(1, 12 * 1024 * 1024 - expanded) });
      if (data.length !== uncompressed) throw new Error();
      expanded += data.length;
      at += 46 + name + extra + comment;
    }
  } catch {
    throw new BadRequestException();
  }
}
