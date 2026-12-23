// Every temp folder of a test run goes into one folder, which is removed when the run ends, also
// after a failed test. The workers, and the programs that they start, inherit these variables.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const NAMES = ['TMPDIR', 'TEMP', 'TMP'] as const;

export default function setup(): () => void {
  const root = mkdtempSync(join(tmpdir(), 'flakeverdict-tests-'));
  const before = NAMES.map((name) => process.env[name]);
  for (const name of NAMES) process.env[name] = root;
  return () => {
    NAMES.forEach((name, i) => {
      const value = before[i];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    });
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  };
}
