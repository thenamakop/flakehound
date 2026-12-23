// Hostile and damaged reports are read safely or rejected as a whole (ticket 03).
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, test } from 'vitest';
import type { ParsedJob } from './model.js';
import { parseJUnit } from './parse.js';
import { bytes, find, parse, parseFixture, report, suite } from './testing.js';

const read = (content: string | Uint8Array): Promise<ParsedJob> =>
  parseJUnit([report('report.xml', content)]);

const oneByteAtATime = (content: Uint8Array) => ({
  name: 'report.xml',
  data: Array.from(content, (byte) => Uint8Array.of(byte)),
});

function expectRejected(job: ParsedJob, reason: RegExp): void {
  expect(job.rejected.map((e) => e.message)).toEqual([expect.stringMatching(reason)]);
  expect(job.tests).toEqual([]);
  expect(job.problems).toEqual([]);
}

describe('DOCTYPE', () => {
  const lol = (n: number) => `<!ENTITY l${n} "${`&l${n - 1};`.repeat(10)}">`;
  const bomb = `<!DOCTYPE testsuite [<!ENTITY l0 "lol">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(lol).join('')}]><testsuite><testcase name="&l9;"/></testsuite>`;

  test.each([
    ['entity expansion', bomb],
    ['an internal subset', '<!DOCTYPE testsuite [<!ELEMENT testsuite ANY>]><testsuite/>'],
    ['a bare DOCTYPE', '<?xml version="1.0"?>\n<!-- c -->\n<!DOCTYPE testsuite>\n<testsuite/>'],
  ])('%s is rejected, also when split across chunks', async (_case, xml) => {
    const reason = /^report\.xml:\d+:\d+: a DOCTYPE is not allowed$/;
    expectRejected(await read(xml), reason);
    expectRejected(await parseJUnit([oneByteAtATime(bytes(xml))]), reason);
  });

  test('an unfinished DOCTYPE is rejected', async () => {
    const xml = '<!DOCTYPE testsuite [<!ENTITY a "b">';
    expectRejected(await read(xml), /^report\.xml:\d+:\d+: ./);
  });

  test('no file and no address named in a report is opened', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'flakeverdict-'));
    const secret = join(dir, 'secret.txt');
    writeFileSync(secret, 'CANARY');
    let connections = 0;
    const server = createServer((_request, response) => response.end('<!ENTITY e "CANARY">'));
    server.on('connection', () => connections++);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const url = `http://127.0.0.1:${typeof address === 'object' ? address?.port : 0}/x.dtd`;
    try {
      const file = pathToFileURL(secret).href;
      for (const xml of [
        `<!DOCTYPE testsuite [<!ENTITY e SYSTEM "${file}">]><testsuite><testcase name="&e;"/></testsuite>`,
        `<!DOCTYPE testsuite SYSTEM "${url}"><testsuite/>`,
        `<!DOCTYPE testsuite [<!ENTITY % p SYSTEM "${url}"> %p;]><testsuite/>`,
        `<testsuite xmlns:xi="http://www.w3.org/2001/XInclude"><xi:include href="${file}" parse="text"/></testsuite>`,
        `<?xml-stylesheet href="${url}"?><testsuite xsi:noNamespaceSchemaLocation="${url}"/>`,
      ]) {
        const job = await read(xml);
        expect(JSON.stringify(job)).not.toContain('CANARY');
      }
      expect(connections).toBe(0);
    } finally {
      server.close();
      rmSync(dir, { recursive: true });
    }
  });
});

// The test above sees connections and leaked text; that no file is read follows from this one.
test('neither the reader nor its parser imports anything that could open a file or an address', () => {
  const outside = (file: string | URL, pattern: RegExp): string[] =>
    Array.from(readFileSync(file, 'utf8').matchAll(pattern), (m) => m[1] ?? '').filter(
      (name) => !name.startsWith('.'),
    );
  const reader = readdirSync(new URL('.', import.meta.url))
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== 'testing.ts')
    .flatMap((f) =>
      outside(new URL(f, import.meta.url), /(?:from |import\(|require\()['"]([^'"]+)/g),
    );
  expect([...new Set(reader)].sort()).toEqual(['node:crypto', 'saxes']);
  const saxes = outside(createRequire(import.meta.url).resolve('saxes'), /require\("([^"]+)/g);
  expect(saxes.sort()).toEqual([
    'xmlchars/xml/1.0/ed5',
    'xmlchars/xml/1.1/ed2',
    'xmlchars/xmlns/1.0/ed3',
  ]);
});

describe('malformed XML is rejected with line and column, never repaired', () => {
  const inLog = (text: string) =>
    suite(`<testcase name="t"><system-out>${text}</system-out></testcase>`);

  test.each([
    ['an empty file', ''],
    ['only spaces', ' \n '],
    ['a truncated file', '<testsuite><testcase name="a"/><testcase name="b"'],
    ['an unclosed root', '<testsuite><testcase name="a"/>'],
    ['a wrong close tag', '<testsuite></testsuites>'],
    ['two roots', '<testsuite/><testsuite/>'],
    ['text after the root', '<testsuite/>x'],
    ['< in an attribute', '<testsuite name="<"/>'],
    ['a duplicate attribute', '<testsuite name="a" name="b"/>'],
    ['an attribute without quotes', '<testsuite name=a/>'],
    ['a space after <', '< testsuite/>'],
    [']]> in text', inLog(']]>')],
    ['an unknown entity', inLog('&nbsp;')],
    ['an entity in the wrong case', inLog('&AMP;')],
    ['a name that every object has', inLog('&constructor;')],
    ['a bare &', inLog('a & b')],
    ['a reference beyond Unicode', inLog('&#x110000;')],
  ])('%s', async (_case, xml) => {
    const job = await read(xml);
    expectRejected(job, /^report\.xml:\d+:\d+: ./);
    expect(job.rejected[0]).toMatchObject({ report: 'report.xml', line: expect.any(Number) });
  });

  test('the position points at the problem', async () => {
    const job = await read('<testsuite>\n  </testsuites>');
    expect(job.rejected[0]?.message).toBe('report.xml:2:15: unexpected close tag.');
  });

  test('the other reports of the job are still used', async () => {
    const job = await parseJUnit([
      report('bad.xml', '<testsuite>'),
      report('good.xml', suite('<testcase name="t"/>')),
    ]);
    expect(job.rejected.map((e) => e.report)).toEqual(['bad.xml']);
    expect(job.reports.map((r) => r.report)).toEqual(['good.xml']);
    expect(job.tests).toHaveLength(1);
  });
});

describe('characters that XML forbids are replaced and counted', () => {
  test('raw and as references, also where the text is not kept', async () => {
    const job = await read(
      suite(
        '<testcase name="a\u001b&#x1B;&#27;&#xD800;&#xFFFF;"><system-out>\u0000&#0;\uffff</system-out></testcase>',
      ),
    );
    expect(job.tests[0]?.id.name).toBe('a�����');
    expect(job.warnings).toEqual([
      { report: 'report.xml', message: '8 illegal characters were replaced with �' },
    ]);
  });

  test('tab, line breaks and other references are left alone', async () => {
    const job = await read(suite('<testcase name="a&#9;&#10;&#13;&#x20AC;&#x1F642;&amp;"/>'));
    expect(job.tests[0]?.id.name).toBe('a €\u{1f642}&');
    expect(job.warnings).toEqual([]);
  });

  test('a replaced character keeps the line and column of a later error', async () => {
    const error = async (text: string) =>
      (await read(`<testsuite>\n  ${text}</testsuites>`)).rejected[0]?.message;
    expect(await error('\u0000&#1;x')).toBe(await error('a&#9;x'));
  });

  test('two names that become equal are ambiguous', async () => {
    const job = await read(suite('<testcase name="a\u0001"/><testcase name="a&#2;"/>'));
    expect(job.tests).toMatchObject([{ kind: 'ambiguous', id: { name: 'a�' } }]);
  });
});

describe('encodings', () => {
  const xml = (encoding?: string) =>
    `<?xml version="1.0"${encoding ? ` encoding="${encoding}"` : ''}?><testsuite name="s"><testcase name="café \u{1f642}"/></testsuite>`;
  const utf8 = (text: string, bom = false) =>
    Uint8Array.from([...(bom ? [0xef, 0xbb, 0xbf] : []), ...bytes(text)]);
  const utf16 = (text: string, endian: 'le' | 'be') => {
    const buffer = Buffer.from(`\ufeff${text}`, 'utf16le');
    if (endian === 'be') buffer.swap16();
    return Uint8Array.from(buffer);
  };

  test.each([
    ['UTF-8', utf8(xml('UTF-8'))],
    ['UTF-8 without a declaration', utf8(xml())],
    ['UTF-8 with a byte order mark', utf8(xml('utf-8'), true)],
    ['UTF-16 LE', utf16(xml('UTF-16'), 'le')],
    ['UTF-16 BE', utf16(xml('UTF-16'), 'be')],
    ['UTF-16 without a declared encoding', utf16(xml(), 'le')],
    ['UTF-16 LE declared as such', utf16(xml('UTF-16LE'), 'le')],
  ])('%s is read, also one byte at a time', async (_case, content) => {
    for (const source of [report('report.xml', content), oneByteAtATime(content)]) {
      const job = await parseJUnit([source]);
      expect(job.rejected).toEqual([]);
      expect(find(job, 'café \u{1f642}').kind).toBe('single');
      expect(job.warnings).toEqual([]);
    }
  });

  test.each([
    [
      'another declared encoding',
      utf8(xml('ISO-8859-1')),
      'is UTF-8, but its XML declaration says ISO-8859-1',
    ],
    [
      'UTF-8 declared as UTF-16',
      utf8(xml('UTF-16'), true),
      'is UTF-8, but its XML declaration says UTF-16',
    ],
    [
      'UTF-16 declared as another',
      utf16(xml('windows-1252'), 'le'),
      'is UTF-16, but its XML declaration says windows-1252',
    ],
    [
      'the wrong byte order declared',
      utf16(xml('UTF-16BE'), 'le'),
      'is UTF-16, but its XML declaration says UTF-16BE',
    ],
    [
      'UTF-16 without a byte order mark',
      utf16(xml(), 'le').subarray(2),
      'is neither UTF-8 nor UTF-16 with a byte order mark',
    ],
    [
      'UTF-32',
      Uint8Array.of(0xff, 0xfe, 0, 0, 0x3c, 0, 0, 0),
      'is neither UTF-8 nor UTF-16 with a byte order mark',
    ],
    [
      'bytes that are not UTF-8',
      Uint8Array.of(...bytes('<testsuite name="'), 0xc3, 0x28, 0x22, 0x2f, 0x3e),
      'has bytes that are not valid UTF-8',
    ],
    [
      'UTF-8 that stops inside a character',
      utf8('<testsuite/>é').subarray(0, -1),
      'has bytes that are not valid UTF-8',
    ],
    [
      'half a UTF-16 character',
      utf16(xml(), 'le').subarray(0, -1),
      'has bytes that are not valid UTF-16',
    ],
    [
      'a lone UTF-16 surrogate',
      utf16('<testsuite name="\ud800"/>', 'le'),
      'has bytes that are not valid UTF-16',
    ],
  ])('%s is rejected', async (_case, content, message) => {
    expectRejected(await read(content), new RegExp(`^report\\.xml ${message}$`));
  });

  test('UTF-16 that says UTF-8 is accepted with a note', async () => {
    const job = await read(utf16(xml('UTF-8'), 'le'));
    expect(job.tests).toHaveLength(1);
    expect(job.warnings).toEqual([
      {
        report: 'report.xml',
        message: 'is UTF-16, but its XML declaration says UTF-8; read as UTF-16',
      },
    ]);
  });
});

test('a report that Windows PowerShell 5.1 redirected with `>` is read with a note', async () => {
  const job = await parseFixture('encoding/powershell-5.1.xml');
  expect(job.rejected).toEqual([]);
  expect(job.tests.map((t) => t.id.name)).toEqual(['adds', 'removes']);
  expect(job.warnings).toEqual([
    {
      report: 'encoding/powershell-5.1.xml',
      message: 'is UTF-16, but its XML declaration says UTF-8; read as UTF-16',
    },
  ]);
});

describe('a report cut short is never read in part', () => {
  const whole = `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites><testsuite name="é"><testcase name="a"><failure message="&lt;m>"><![CDATA[b]]></failure></testcase><!-- c --><testcase name="\u{1f642}"/></testsuite></testsuites>\n`;

  test.each([
    ['UTF-8', bytes(whole)],
    [
      'UTF-16',
      Uint8Array.from(Buffer.from(`\ufeff${whole.replace('UTF-8', 'UTF-16')}`, 'utf16le')),
    ],
  ])('%s cut at every position', async (_case, content) => {
    const complete = await read(content);
    expect(complete.tests).toHaveLength(2);
    for (let end = 0; end < content.length; end++) {
      const job = await read(content.subarray(0, end));
      if (job.rejected.length === 0) expect(job.tests).toEqual(complete.tests);
      else expect(job.tests).toEqual([]);
    }
  });
});

test('a parse of a damaged report does not affect the next one', async () => {
  expectRejected(await parse('<testsuite>&bad;</testsuite>'), /undefined entity/);
  expect((await parse(suite('<testcase name="t"/>'))).rejected).toEqual([]);
});
