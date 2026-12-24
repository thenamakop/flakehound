// `flakeverdict report --html`: the same as `analyze`, as one page. It only reads the history.
import { statSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { type QuarantineEntry, renderHtml } from '@flakeverdict/core';
import { findReports, InputError, readQuarantine, today, UsageError } from '@flakeverdict/node';
import { COMMON, inOwnFolder } from './common.js';
import { judge } from './judged.js';
import { emit, note } from './output.js';

/** The same file by any spelling of its path. */
function sameFile(a: string, b: string): boolean {
  const one = statSync(a, { throwIfNoEntry: false });
  const other = statSync(b, { throwIfNoEntry: false });
  return !!one && !!other && one.dev === other.dev && one.ino === other.ino;
}

export async function reportCommand(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      ...COMMON,
      html: { type: 'string' },
      history: { type: 'string' },
      sha: { type: 'string' },
      dialect: { type: 'string' },
      'max-tests': { type: 'string' },
      'no-messages': { type: 'boolean', default: false },
    },
  });
  const { html } = values;
  if (html === undefined) throw new UsageError('give --html <file>');
  if (inOwnFolder(html)) throw new UsageError('--html must not be in .flakeverdict');
  const inputs = [...findReports(positionals), ...(values.history ? [values.history] : [])];
  if (inputs.some((input) => sameFile(input, html))) {
    throw new UsageError('--html names a file that the report is made from');
  }
  const { root, complete, rejected, warnings, shown } = await judge(positionals, values);
  let entries: QuarantineEntry[] = [];
  let damaged = false;
  try {
    entries = readQuarantine(root);
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    damaged = true;
    note(error.message);
    warnings.push(error.message);
  }
  const found = {
    ...shown(),
    ...(entries.length > 0 ? { quarantine: { entries, today: today() } } : {}),
  };
  emit(renderHtml(found, { messages: !values['no-messages'] }), html);
  return rejected || !complete || damaged ? 3 : 0;
}
