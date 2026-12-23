// Reads named files out of the zip of an artifact (design 9.2). Nothing is written to a path from
// the zip, and the bytes are counted while unzipping, because a zip can lie about its sizes.
import { inflateRawSync } from 'node:zlib';

export class ZipError extends Error {
  override name = 'ZipError';
}

const ENTRY = 0x02014b50;
const LOCAL = 0x04034b50;

/** The wanted files, by name. All of them together hold at most `most` bytes. */
export function readZip(
  zip: Buffer,
  wanted: (name: string) => boolean,
  most: number,
): Map<string, string> {
  try {
    return entries(zip, wanted, most);
  } catch (error) {
    if (error instanceof ZipError) throw error;
    const { code } = error as NodeJS.ErrnoException;
    if (code === 'ERR_BUFFER_TOO_LARGE') throw new ZipError(`the files are over ${most} bytes`);
    // A read past the end, or bytes that are not deflate data.
    throw new ZipError('the zip is damaged');
  }
}

function entries(
  zip: Buffer,
  wanted: (name: string) => boolean,
  most: number,
): Map<string, string> {
  // The end record is the last 22 bytes and a comment of at most 65,535.
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end > zip.length - 22 || end < zip.length - 22 - 0xffff) {
    throw new ZipError('the zip is damaged');
  }
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const found = new Map<string, string>();
  let left = most;
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(at) !== ENTRY) throw new ZipError('the zip is damaged');
    const method = zip.readUInt16LE(at + 10);
    const packed = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const skip = zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    at += 46 + nameLength + skip;
    if (!wanted(name)) continue;
    if (zip.readUInt32LE(local) !== LOCAL) throw new ZipError('the zip is damaged');
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    if (start + packed > zip.length) throw new ZipError('the zip is damaged');
    const data = zip.subarray(start, start + packed);
    if (method !== 0 && method !== 8) throw new ZipError('the zip is packed in an unknown way');
    // One byte more than is left, so that a file of exactly that size is read.
    const content = method === 0 ? data : inflateRawSync(data, { maxOutputLength: left + 1 });
    left -= content.length;
    if (left < 0) throw new ZipError(`the files are over ${most} bytes`);
    found.set(name, content.toString('utf8'));
  }
  return found;
}
