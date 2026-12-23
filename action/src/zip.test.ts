// The artifact zips. They are made here the way `@actions/artifact` makes them.
import archiver from 'archiver';
import { describe, expect, test } from 'vitest';
import { zip } from './testing.js';
import { readZip, ZipError } from './zip.js';

const all = () => true;

describe('readZip', () => {
  test('reads a zip that was written as a stream', async () => {
    const read = readZip(await zip({ 'a.ndjson': 'one\n', 'b.ndjson': 'two\n' }), all, 1000);
    expect(Object.fromEntries(read)).toEqual({ 'a.ndjson': 'one\n', 'b.ndjson': 'two\n' });
  });

  test('reads stored entries', async () => {
    const stored = archiver('zip', { store: true });
    const chunks: Buffer[] = [];
    stored.on('data', (chunk: Buffer) => chunks.push(chunk));
    stored.append('text', { name: 'a' });
    await stored.finalize();
    expect(readZip(Buffer.concat(chunks), all, 1000).get('a')).toBe('text');
  });

  test('reads only the names that are asked for', async () => {
    const bytes = await zip({ '../../escape': 'x', '/etc/passwd': 'y', good: 'z' });
    const read = readZip(bytes, (name) => name === 'good', 1000);
    expect([...read.keys()]).toEqual(['good']);
  });

  test('counts the bytes while unzipping and stops at the limit', async () => {
    const bytes = await zip({ a: 'x'.repeat(100_000) });
    expect(() => readZip(bytes, all, 1000)).toThrow(ZipError);
  });

  test('the limit covers all entries together', async () => {
    const bytes = await zip({ a: 'x'.repeat(600), b: 'y'.repeat(600) });
    expect(() => readZip(bytes, all, 1000)).toThrow('over 1000 bytes');
  });

  test('does not believe the size written in the zip', async () => {
    const bytes = await zip({ a: 'x'.repeat(100_000) });
    // The uncompressed size in the central directory, 24 bytes into its entry.
    const entry = bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    bytes.writeUInt32LE(1, entry + 24);
    expect(() => readZip(bytes, all, 1000)).toThrow(ZipError);
  });

  test.each([
    ['not a zip', Buffer.from('hello')],
    ['empty', Buffer.alloc(0)],
    ['an end record that points outside', Buffer.from(`PK\x05\x06${'\xff'.repeat(18)}`, 'latin1')],
  ])('%s is an error', (_name, bytes) => {
    expect(() => readZip(bytes, all, 1000)).toThrow(ZipError);
  });

  test('a cut zip is an error, not a crash', async () => {
    const bytes = await zip({ a: 'some text that is long enough to be cut in the middle' });
    for (let length = 0; length < bytes.length; length++) {
      expect(() => readZip(bytes.subarray(0, length), all, 1000)).toThrow(ZipError);
    }
  });
});
