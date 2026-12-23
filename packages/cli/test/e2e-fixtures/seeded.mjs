// A test command with fixed outcomes: node seeded.mjs <report> <run number> [name=rule...]
// A rule is `pass`, `fail`, `third` (fails on every third run) or `retry` (fails, then passes).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const [report, run, ...tests] = process.argv.slice(2);
const failure = '<failure type="Error" message="expected 1 to be 2"/>';
const inside = {
  pass: '',
  fail: failure,
  third: Number(run) % 3 === 0 ? failure : '',
  retry: '<flakyFailure type="Error" message="expected 1 to be 2"/>',
};
const cases = tests.map((test) => {
  const [name, rule] = test.split('=');
  return `<testcase classname="c" name="${name}">${inside[rule]}</testcase>`;
});
mkdirSync(dirname(report), { recursive: true });
writeFileSync(report, `<testsuites><testsuite name="s">${cases.join('')}</testsuite></testsuites>`);
