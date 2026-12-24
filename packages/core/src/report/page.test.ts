import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { PAGE_SCRIPT } from './page.generated.js';
import { type Choice, type PageTest, pick, strip, stripRoom } from './page.js';

test('page.generated.ts is what pnpm generate:page makes from page.ts', async () => {
  const script = new URL('../../scripts/page.mjs', import.meta.url).href;
  const { generate, GENERATED } = (await import(script)) as {
    generate: () => string;
    GENERATED: string;
  };
  expect(readFileSync(GENERATED, 'utf8'), 'stale: run pnpm generate:page').toBe(generate());
});

test('the script can stand in an HTML script element and writes no HTML', () => {
  for (const text of ['</script', '<!--', '\r']) expect(PAGE_SCRIPT).not.toContain(text);
  expect(PAGE_SCRIPT).not.toMatch(/^(import|export) /m);
  expect(PAGE_SCRIPT).not.toMatch(
    /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|Function\(/,
  );
});

describe('the strip', () => {
  // Runs, window width, then what is drawn: runs, pixels for each, pixels in all.
  test.each([
    [1, 1440, 1, 12, 12],
    [20, 1440, 20, 12, 240],
    [200, 1440, 200, 3, 600],
    [1, 390, 1, 12, 12],
    [20, 390, 20, 12, 240],
    [200, 390, 122, 3, 366],
  ])('%i runs at %i px', (runs, viewport, shown, pitch, width) => {
    const found = strip('p'.repeat(runs), stripRoom(viewport));
    expect([found.shown, found.pitch, found.width]).toEqual([shown, pitch, width]);
  });

  test('one path for each kind of mark, however many runs', () => {
    const { paths } = strip('pfbx.'.repeat(40), 600);
    expect(paths.map((p) => p.kind)).toEqual(['p', 'f', 'b', 'x']);
  });

  test('a mark is never under 2 px, and a pass is not the shape of a failure', () => {
    const d = (timeline: string) => strip(timeline, 600).paths[0]?.d;
    expect(strip('f'.repeat(200), 600).paths[0]?.d).toMatch(/^M0 2h2v16/);
    expect(d('p')).toBe('M0 14h8v4h-8z');
    expect(d('f')).toBe('M0 2h8v16h-8z');
  });

  test('the newest runs are the ones that stay', () => {
    const { paths } = strip(`f${'p'.repeat(200)}`, 600);
    expect(paths.map((p) => p.kind)).toEqual(['p']);
  });
});

describe('pick', () => {
  const made = (name: string, status: string, failures: number): PageTest => ({
    name,
    status,
    failures,
    passes: 1,
    detail: '',
    timeline: '',
  });
  const tests = [made('b', 'flaky', 1), made('A', 'broken', 3), made('c', 'suspect', 2)];
  const all: Choice = {
    text: '',
    statuses: new Set(['broken', 'flaky', 'suspect']),
    sort: 'rank',
    descending: false,
  };
  const names = (choice: Partial<Choice>) => pick(tests, { ...all, ...choice }).map((t) => t.name);

  test('rows that sort as equal keep the order of the report, whichever way', () => {
    const tied = tests.map((t) => ({ ...t, failures: 1 }));
    const by = (descending: boolean) =>
      pick(tied, { ...all, sort: 'failures', descending }).map((t) => t.name);
    expect(by(true)).toEqual(by(false));
  });

  test('the order of the report unless another is asked for', () => {
    expect(names({})).toEqual(['b', 'A', 'c']);
    expect(names({ sort: 'status' })).toEqual(['A', 'b', 'c']);
    expect(names({ sort: 'failures', descending: true })).toEqual(['A', 'c', 'b']);
    expect(names({ sort: 'name' })).toEqual(['A', 'b', 'c']);
  });

  test('filters by name, whatever the case, and by status', () => {
    expect(names({ text: ' a ' })).toEqual(['A']);
    expect(names({ statuses: new Set(['flaky']) })).toEqual(['b']);
  });
});
