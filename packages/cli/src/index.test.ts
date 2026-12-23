import { expect, test } from 'vitest';
import pkg from '../package.json' with { type: 'json' };
import { cli } from './testing.js';

test('built bundle prints the package version', () => {
  expect(cli(['--version'])).toMatchObject({ code: 0, stdout: `${pkg.version}\n` });
});

test('--help lists every command and exit code', () => {
  const { code, stdout } = cli(['--help']);
  expect(code).toBe(0);
  for (const command of ['analyze', 'rerun', 'gate', 'quarantine', 'doctor', 'report'])
    expect(stdout).toContain(`  ${command}`);
  for (const exit of ['0', '1', '2', '3', '4', '5', '130'])
    expect(stdout).toContain(`\n  ${exit}  `);
});

test('an unknown command or option ends with 2', () => {
  expect(cli(['nonsense'])).toMatchObject({ code: 2 });
  expect(cli(['analyze', '--nonsense'])).toMatchObject({ code: 2 });
});
