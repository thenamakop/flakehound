import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { parse, suite } from './testing.js';

// Elements that must never add an attempt in a report without retry elements.
const child = fc.constantFrom(
  '<failure message="f"/>',
  '<error message="e"/>',
  '<skipped/>',
  '<system-out>Retry #1 passed</system-out>',
  '<properties><property name="retries" value="3"/></properties>',
);
const testcase = fc
  .record({ name: fc.constantFrom('a', 'b'), children: fc.array(child, { maxLength: 4 }) })
  .map((t) => `<testcase name="${t.name}" retries="2">${t.children.join('')}</testcase>`);

test('without a retry element the generic dialect never reports a retry', async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(testcase, { maxLength: 5 }), async (cases) => {
      const job = await parse(suite(cases.join('')));
      for (const t of job.tests) {
        if (t.kind === 'single') expect(t.attempts).toHaveLength(1);
      }
    }),
  );
});

// Values go through character references, so that XML keeps them exactly.
const escapeXml = (text: string): string =>
  text.replace(/[&<>"\t\n\r]/g, (c) => `&#${c.codePointAt(0)};`);

/** Text that reading and normalizing leave unchanged. */
const clean = fc
  .string({ unit: 'grapheme', maxLength: 12 })
  .filter(
    (s) =>
      s === s.normalize('NFC') &&
      s === s.replace(/\s+/g, ' ').trim() &&
      !/0x|tmp|temp|var/i.test(s),
  );

const seconds = fc.nat(80).map((n) => n / 8); // exact in binary
const failure = fc.record({
  tag: fc.constantFrom('failure', 'error'),
  message: clean,
  body: clean,
});
const later = fc.array(fc.record({ message: clean, time: seconds }), {
  minLength: 1,
  maxLength: 3,
});

const modelTest = fc
  .record({
    suite: clean,
    classname: clean,
    name: clean,
    time: seconds,
    result: fc.oneof(
      fc.constant({ kind: 'passed' as const }),
      fc.constant({ kind: 'skipped' as const }),
      fc.record({ kind: fc.constant('failed' as const), failure }),
      fc.record({ kind: fc.constant('rerun' as const), failure, later }),
      fc.record({ kind: fc.constant('flaky' as const), later }),
    ),
  })
  .map((t) => ({ ...t, key: JSON.stringify([t.suite, t.classname, t.name]) }));

type ModelTest = typeof modelTest extends fc.Arbitrary<infer T> ? T : never;

const element = (tag: string, message: string, time?: number, body = '') =>
  `<${tag} message="${escapeXml(message)}"${time === undefined ? '' : ` time="${time}"`}>${escapeXml(body)}</${tag}>`;

function toXml({ classname, name, time, result }: ModelTest): string {
  const main = (f: { tag: string; message: string; body: string }) =>
    element(f.tag, f.message, undefined, f.body);
  const children = {
    passed: () => '',
    skipped: () => '<skipped/>',
    failed: () => (result.kind === 'failed' ? main(result.failure) : ''),
    rerun: () =>
      result.kind === 'rerun'
        ? main(result.failure) +
          result.later.map((r) => element('rerunFailure', r.message, r.time)).join('')
        : '',
    flaky: () =>
      result.kind === 'flaky'
        ? result.later.map((r) => element('flakyFailure', r.message, r.time)).join('')
        : '',
  }[result.kind]();
  return `<testcase classname="${escapeXml(classname)}" name="${escapeXml(name)}" time="${time}">${children}</testcase>`;
}

function expected({ time, result }: ModelTest) {
  const durationMs = time * 1000;
  const main = (f: { tag: string; message: string; body: string }) => ({
    outcome: f.tag === 'error' ? 'error' : 'failed',
    durationMs,
    failure: { type: '', message: f.message, body: f.body },
  });
  const rerun = (r: { message: string; time: number }) => ({
    outcome: 'failed',
    durationMs: r.time * 1000,
    failure: { type: '', message: r.message, body: '' },
  });
  switch (result.kind) {
    case 'passed':
      return { reported: 'passed', attempts: [{ outcome: 'passed', durationMs }] };
    case 'skipped':
      return { reported: 'skipped', attempts: [{ outcome: 'skipped' }] };
    case 'failed':
      return { reported: 'failed', attempts: [main(result.failure)] };
    case 'rerun':
      return { reported: 'failed', attempts: [main(result.failure), ...result.later.map(rerun)] };
    case 'flaky':
      return {
        reported: 'passed',
        attempts: [...result.later.map(rerun), { outcome: 'passed', durationMs }],
      };
  }
}

test('a model written as JUnit XML is read back as the same model', async () => {
  const model = fc.uniqueArray(modelTest, { selector: (t) => t.key, maxLength: 6 });
  await fc.assert(
    fc.asyncProperty(model, async (tests) => {
      const suites = tests.map(
        (t) => `<testsuite name="${escapeXml(t.suite)}">${toXml(t)}</testsuite>`,
      );
      const job = await parse(`<testsuites>${suites.join('')}</testsuites>`);
      expect(job.rejected).toEqual([]);
      expect(job.warnings).toEqual([]);
      const read = job.tests.map((t) => {
        if (t.kind !== 'single') throw new Error('unexpected ambiguity');
        const { suite, classname, name } = t.id;
        return [JSON.stringify([suite, classname, name]), t] as const;
      });
      expect(
        new Map(read.map(([k, t]) => [k, { reported: t.reported, attempts: t.attempts }])),
      ).toEqual(new Map(tests.map((t) => [t.key, expected(t)])));
    }),
  );
});

test('any Unicode name survives, apart from what XML and normalization change', async () => {
  const name = fc.string({ unit: 'binary', maxLength: 40 });
  await fc.assert(
    fc.asyncProperty(name, fc.boolean(), async (raw, asReferences) => {
      const written = asReferences
        ? Array.from(raw, (c) => `&#${c.codePointAt(0)};`).join('')
        : escapeXml(raw);
      // biome-ignore lint/suspicious/noControlCharactersInRegex: the characters XML forbids
      const forbidden = /[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g;
      const read = asReferences || !forbidden.test(raw) ? written : escapeXml(raw);
      const job = await parse(suite(`<testcase name="${read}"/>`));
      expect(job.rejected).toEqual([]);
      expect(job.tests.map((t) => t.id.name)).toEqual([
        raw.replace(forbidden, '\ufffd').normalize('NFC').replace(/\s+/g, ' ').trim(),
      ]);
    }),
    { numRuns: 500 },
  );
});
