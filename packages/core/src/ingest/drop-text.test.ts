import { expect, test } from 'vitest';
import { toRecord } from '../history/record.js';
import { madeRecord } from '../history/testing.js';
import { parseJUnit } from './parse.js';

const XML = `<testsuites><testsuite name="s">
  <testcase classname="c" name="adds an item"><failure type="Error" message="adds an item: expected 1 to be 2"/></testcase>
  <testcase classname="c" name="retried"><flakyFailure type="Error" message="boom ${'x'.repeat(5000)}"/></testcase>
  <testcase classname="c" name="fine"/>
</testsuite></testsuites>`;

const read = (options: Parameters<typeof parseJUnit>[1]) =>
  parseJUnit([{ name: 'r.xml', data: [Buffer.from(XML)] }], { checkoutDir: '/repo', ...options });

test('dropping failure text while reading gives the same record', async () => {
  const seen: [string, string | null][] = [];
  const dropped = await read({
    onFailure: (failure, print) => seen.push([failure.message, print]),
  });
  const { key, commit, ...info } = madeRecord(0).record;
  const given = { ...info, key, commit, repositoryRules: '' };
  expect(toRecord(dropped, given, '/repo')).toEqual(toRecord(await read({}), given, '/repo'));
  // The callback saw each text once, and nothing of it stays.
  expect(seen.map(([message]) => message.slice(0, 4))).toEqual(['adds', 'boom']);
  expect(seen.every(([, print]) => print?.length === 16)).toBe(true);
  expect(JSON.stringify(dropped.tests)).not.toContain('expected 1');
  expect(JSON.stringify(dropped.tests)).not.toContain('xxxx');
});
