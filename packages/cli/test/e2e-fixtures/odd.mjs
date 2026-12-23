// Test commands that behave badly: node odd.mjs <linger|shout> <report>
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const [what, report] = process.argv.slice(2);
if (what === 'linger') {
  mkdirSync(dirname(report), { recursive: true });
  writeFileSync(
    report,
    '<testsuites><testsuite name="s"><testcase classname="c" name="a"/></testsuite></testsuites>',
  );
  // Left behind with the folder of the run as its working folder.
  spawn(process.execPath, ['-e', 'setTimeout(() => {}, 8000)'], {
    cwd: dirname(report),
    detached: true,
    stdio: 'ignore',
  }).unref();
} else {
  // More than is kept, with the cut inside the first word after `k`.
  process.stdout.write(`k SECRET-abcdefghij-TOKEN${'y'.repeat(4090)} end`);
}
