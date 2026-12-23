// The rules of ADR 0014 that protect read speed and memory, which no other test would notice.
import { SaxesParser } from 'saxes';
import { afterEach, expect, test, vi } from 'vitest';
import { parse, suite } from './testing.js';

afterEach(() => {
  vi.restoreAllMocks();
});

test('the handlers are set on a subclass, and only these', async () => {
  const on = vi.spyOn(SaxesParser.prototype, 'on');
  await parse(suite('<testcase name="t"/>'));
  const [parser] = on.mock.contexts;
  expect(parser).toBeInstanceOf(SaxesParser);
  expect(Object.getPrototypeOf(parser)).not.toBe(SaxesParser.prototype);
  // One more handler made reading a 105 MB report eight times slower.
  expect(on.mock.calls.map(([name]) => name).sort()).toEqual([
    'closetag',
    'doctype',
    'error',
    'opentag',
    'xmldecl',
  ]);
});

test('text is collected only inside an element whose text is kept', async () => {
  const seen: string[] = [];
  const on = SaxesParser.prototype.on;
  vi.spyOn(SaxesParser.prototype, 'on').mockImplementation(function (
    this: SaxesParser,
    name,
    handler,
  ) {
    const listen = handler as (text: string) => void;
    const recording = (text: string) => {
      seen.push(text);
      listen(text);
    };
    const wanted = name === 'text' || name === 'cdata';
    on.call(this, name, (wanted ? recording : listen) as typeof handler);
  });
  await parse(
    suite(
      '<testcase name="t"><system-out>a log line</system-out><failure message="m">body</failure>' +
        '<system-err><![CDATA[another log]]></system-err></testcase>',
    ),
  );
  expect(seen).toEqual(['body']);
});
