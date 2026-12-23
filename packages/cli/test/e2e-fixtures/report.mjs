// A test command for `gate`: node report.mjs <report|none> <exit code> [name=outcome[@file]]...
// Outcomes: pass, fail, retry (fails, then passes).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const [report, code, ...tests] = process.argv.slice(2);
const inside = {
  pass: '',
  fail: '<failure message="boom"/>',
  retry: '<flakyFailure message="boom"/>',
};
if (report !== 'none') {
  const cases = tests.map((test) => {
    const [, name, outcome, file] = /^([^=]+)=(\w+)(?:@(.+))?$/.exec(test);
    const from = file ? ` file="${file}"` : '';
    return `<testcase classname="c" name="${name}"${from}>${inside[outcome]}</testcase>`;
  });
  mkdirSync(dirname(report), { recursive: true });
  const suite = `<testsuite name="s">${cases.join('')}</testsuite>`;
  writeFileSync(report, `<testsuites>${suite}</testsuites>`);
}
process.exit(Number(code));
