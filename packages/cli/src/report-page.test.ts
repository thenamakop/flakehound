// Runs the script of a report that the built command wrote, with a stand-in for the few parts of a
// browser that the page uses. A name that the page uses and the stand-in lacks fails the test.
import { copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { expect, test } from 'vitest';
import { cli, folder, write } from './testing.js';

const HISTORY = fileURLToPath(
  new URL('../test/e2e-fixtures/action-history.ndjson', import.meta.url),
);

interface Fake {
  tag: string;
  children: (Fake | string)[];
  attributes: Record<string, string>;
  textContent: string;
  value: string;
  open: boolean;
  checked: boolean;
  fire: (type: string) => void;
}

function browser(data: string) {
  const listeners: (() => void)[] = [];
  const element = (tag: string): Fake => {
    let text = '';
    const heard: [string, () => void][] = [];
    const listen = (type: string, listener: () => void) => {
      heard.push([type, listener]);
      listeners.push(listener);
    };
    const own: Record<string, unknown> = {
      tag,
      children: [],
      attributes: {},
      className: '',
      id: '',
      type: '',
      name: '',
      value: '',
      href: '',
      checked: false,
      hidden: false,
      append: (...more: (Fake | string)[]) => void (own.children as unknown[]).push(...more),
      replaceChildren: (...more: (Fake | string)[]) => {
        own.children = more;
      },
      setAttribute: (name: string, value: string) => {
        (own.attributes as Record<string, string>)[name] = value;
      },
      open: false,
      tabIndex: 0,
      focus: () => {},
      addEventListener: listen,
      fire: (type: string) => {
        for (const [heardType, listener] of heard) if (heardType === type) listener();
      },
    };
    return new Proxy(own, {
      get(target, key: string) {
        if (key === 'textContent') return text;
        if (!(key in target)) throw new Error(`the page reads ${tag}.${key}`);
        return target[key];
      },
      set(target, key: string, value) {
        if (key === 'textContent') text = String(value);
        else if (key in target) target[key] = value;
        else throw new Error(`the page sets ${tag}.${key}`);
        return true;
      },
    }) as unknown as Fake;
  };
  const main = element('main');
  const holder = element('script');
  holder.textContent = data;
  const context = {
    document: {
      documentElement: { clientWidth: 1440 },
      getElementById: (id: string) => ({ main, data: holder })[id],
      createElement: element,
      createElementNS: (_space: string, tag: string) => element(tag),
    },
    window: { addEventListener: (_type: string, fn: () => void) => void listeners.push(fn) },
  };
  return { context, main, listeners };
}

const all = (node: Fake): (Fake | string)[] => [
  node,
  ...node.children.flatMap((child) => (typeof child === 'string' ? [child] : all(child))),
];
const elements = (node: Fake) => all(node).filter((one): one is Fake => typeof one !== 'string');

function runPage(html: string) {
  const data = /<script type="application\/json" id="data">(.*)<\/script>\n/.exec(html)?.[1];
  const script = /<script>([\s\S]*)<\/script>\n<\/body>/.exec(html)?.[1];
  const { context, main, listeners } = browser(data as string);
  runInNewContext(script as string, context);
  return { main, listeners, script: script as string };
}

test('the page code of the command draws rows, strips and a hostile name as text', () => {
  const cwd = folder();
  copyFileSync(HISTORY, join(cwd, 'history.ndjson'));
  write(cwd, {
    'junit.xml':
      '<testsuite name="s"><testcase classname="c" name="&lt;img src=x onerror=alert(1)&gt;"><failure message="boom"/></testcase></testsuite>',
  });
  const done = cli(['report', 'junit.xml', '--html', 'out.html', '--history', 'history.ndjson'], {
    cwd,
  });
  expect(done.code).toBe(0);
  const { main, listeners } = runPage(readFileSync(join(cwd, 'out.html'), 'utf8'));
  const drawn = () => elements(main);
  expect(drawn().filter((e) => e.tag === 'tr').length).toBeGreaterThan(1);
  expect(drawn().filter((e) => e.tag === 'path').length).toBeGreaterThan(0);
  expect(drawn().map((e) => e.textContent)).toContainEqual(
    expect.stringContaining('<img src=x onerror=alert(1)>'),
  );
  expect(drawn().some((e) => e.tag === 'img')).toBe(false);
  // Every listener once, so that a wrong name in a handler fails too.
  for (const details of drawn().filter((e) => e.tag === 'details')) details.open = true;
  for (let i = 0; i < listeners.length; i++) listeners[i]?.();
  expect(drawn().filter((e) => e.tag === 'table').length).toBeGreaterThan(1);
});

test('each table has its own filter, and keeps what was opened and unfolded', () => {
  const cwd = folder();
  copyFileSync(HISTORY, join(cwd, 'history.ndjson'));
  const cases = Array.from(
    { length: 12 },
    (_, i) => `<testcase classname="c" name="new ${i}"><failure message="boom ${i}"/></testcase>`,
  ).join('');
  const passing = Array.from(
    { length: 90 },
    (_, i) => `<testcase classname="c" name="fine ${i}"/>`,
  ).join('');
  write(cwd, { 'junit.xml': `<testsuite name="s">${cases}${passing}</testsuite>` });
  const done = cli(['report', 'junit.xml', '--html', 'out.html', '--history', 'history.ndjson'], {
    cwd,
  });
  expect(done.code).toBe(0);
  const { main } = runPage(readFileSync(join(cwd, 'out.html'), 'utf8'));
  const tagged = (tag: string) => elements(main).filter((e) => e.tag === tag);
  const texts = () => elements(main).map((e) => e.textContent);
  const failures = () =>
    tagged('li').filter((e) => elements(e).some((c) => /new \d/.test(c.textContent)));

  // The failures: ten, then all of them.
  const button = tagged('button').find((b) => b.textContent === 'Show all 12 failures');
  const folded = failures().length;
  expect(folded).toBeLessThan(12);
  button?.fire('click');
  expect(failures().length).toBeGreaterThan(folded);

  // A box for each status that a row has, with its number, and no other.
  const labels = tagged('label').map((l) =>
    l.children.filter((c) => typeof c === 'string').join(''),
  );
  const boxes = labels.filter((l) => l !== '');
  expect(boxes.length).toBeGreaterThan(0);
  for (const box of boxes)
    expect(box).toMatch(/^ (broken|flaky|suspect|insufficient data|stable) \d+$/);

  // An opened history stays open when the filter changes.
  const open = tagged('details')[0] as Fake;
  open.open = true;
  open.fire('toggle');
  const [search] = tagged('input');
  (search as Fake).value = '';
  search?.fire('input');
  const again = tagged('details')[0] as Fake;
  expect(again === open).toBe(false);
  expect(again.open).toBe(true);
  expect(elements(again).some((e) => e.tag === 'table')).toBe(true);

  (search as Fake).value = 'no such test';
  search?.fire('input');
  expect(texts()).toContainEqual(expect.stringMatching(/^0 of \d+ tests$/));
});
