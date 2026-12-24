import { describe, expect, test } from 'vitest';
import { type ExportOptions, exportQuarantine } from './export.js';
import type { QuarantineEntry } from './file.js';

const entry = (
  id: QuarantineEntry['id'],
  file: string | null = null,
  expiresAt = '2999-01-01',
): QuarantineEntry => ({ id, file, reason: 'r', owner: 'o', addedAt: '2026-01-01', expiresAt });
const OPTIONS: ExportOptions = { today: '2026-12-24', aliases: [], rules: [], module: 'skip_them' };

test('the plugin holds no character that a reader of the file can not see', () => {
  const one = entry(['pytest', 't', 'a\u3164\u2800\ufe0f\u{e0001}'], 't.py');
  const { content } = exportQuarantine('pytest', [one], OPTIONS);
  expect(content).toContain('"t.py::a\\u3164\\u2800\\ufe0f\\U000e0001"');
});

describe('nextest', () => {
  const made = (entries: QuarantineEntry[], options = OPTIONS) =>
    exportQuarantine('nextest', entries, options);

  test('names the binary and the whole test name, and nothing that only contains it', () => {
    const { content } = made([
      entry(['shop', 'shop', 'tests::adds_items']),
      entry(['shop::it', 'shop::it', 'a']),
    ]);
    expect(content).toBe(
      'not ((binary_id(=shop) & test(=tests::adds_items)) | (binary_id(=shop::it) & test(=a)))\n',
    );
  });

  test('escapes what would end or change a matcher', () => {
    const { content } = made([entry(['s', 's', 'a) | all() \\ /b, \n\u202e'])]);
    expect(content).toBe(
      'not ((binary_id(=s) & test(=a\\) | all(\\) \\\\ \\/b\\, \\n\\u{202e})))\n',
    );
  });

  test('matches every test when nothing is quarantined', () => {
    expect(made([entry(['s', 's', 'a'], null, '2026-12-24')]).content).toBe('all()\n');
  });

  test.each([
    ['a setup script', entry(['@setup-script:x', '@setup-script:x', 'x'])],
    ['a class that is not the binary', entry(['pytest', 'tests.x', 'a'])],
  ])('leaves out %s, and says why', (_, one) => {
    const { content, listed, leftOut } = made([one]);
    expect(content).toBe('all()\n');
    expect(listed).toEqual([]);
    expect(leftOut).toEqual([{ id: JSON.stringify(one.id), why: expect.any(String) }]);
  });

  test('follows an alias to the name that the test has now', () => {
    const { content } = made([entry(['s', 's', 'old'])], {
      ...OPTIONS,
      aliases: [{ from: ['s', 's', 'old'], to: ['s', 's', 'new'] }],
    });
    expect(content).toContain('test(=new)');
  });
});

describe('a name that the rules changed', () => {
  const left = (name: string, rules: ExportOptions['rules'] = []) =>
    exportQuarantine('nextest', [entry(['s', 's', name])], { ...OPTIONS, rules }).leftOut.length;
  const rule = (replace: string) => [{ pattern: /\d+/g, replace }];

  test('is left out, because the runner knows another name', () => {
    for (const name of ['at <tmp>', 'at <addr>', `long#${'0'.repeat(16)}`, 'a\u001fb']) {
      expect(left(name), name).toBe(1);
    }
  });

  test('includes one that a repository rule could have made', () => {
    expect(left('case <n>', rule('<n>'))).toBe(1);
    expect(left('plain', rule('<n>'))).toBe(0);
    // Nothing shows where such a rule has matched.
    expect(left('plain', rule(''))).toBe(1);
    expect(left('plain', rule('$1'))).toBe(1);
  });
});

describe('pytest', () => {
  const made = (entries: QuarantineEntry[]) => exportQuarantine('pytest', entries, OPTIONS);
  const file = 'tests/test_checkout.py';

  test('writes exact node ids from the file, the class and the name', () => {
    const { content, listed } = made([
      entry(['pytest', 'tests.test_checkout.TestCart', 'test_adds'], file),
      entry(['pytest', 'tests.test_checkout', 'test_a'], file),
    ]);
    expect(content).toContain('"tests/test_checkout.py::TestCart::test_adds",');
    expect(content).toContain('"tests/test_checkout.py::test_a",');
    expect(content).toContain('config.hook.pytest_deselected(items=left_out)');
    expect(content).toContain('python -m pytest -p skip_them');
    expect(listed).toHaveLength(2);
  });

  test('keeps a hostile name inside its string', () => {
    const name = 'test_x["""\'\\\n) or True #\u202e\u{e0001}]';
    const plain = made([entry(['pytest', 'tests.test_checkout', 'test_a'], file)]).content;
    const hostile = made([entry(['pytest', 'tests.test_checkout', name], file)]).content;
    const code = (text: string) => text.split('\n').filter((line) => !line.startsWith('    "'));
    expect(code(hostile)).toEqual(code(plain));
    expect(hostile).toContain('\\u202e\\U000e0001]');
  });

  test.each([
    ['no file', entry(['pytest', 'tests.test_checkout', 'test_a'])],
    ['a class of another module', entry(['pytest', 'tests.test_other', 'test_a'], file)],
    ['a module that only starts alike', entry(['pytest', 'tests.test_checkout2', 'test_a'], file)],
  ])('leaves out an entry with %s', (_, one) => {
    expect(made([one]).leftOut).toHaveLength(1);
    expect(made([one]).content).not.toContain('test_a"');
  });
});
