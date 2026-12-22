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
