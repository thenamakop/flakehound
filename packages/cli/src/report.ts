// `flakeverdict report --html`: the same as `analyze`, as one page. It only reads the history.
import { parseArgs } from 'node:util';
import { type QuarantineEntry, renderHtml } from '@flakeverdict/core';
import { InputError, readQuarantine, today, UsageError } from '@flakeverdict/node';
import { COMMON } from './common.js';
import { judge } from './judged.js';
import { emit, note } from './output.js';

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
  if (values.html === undefined) throw new UsageError('give --html <file>');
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
  emit(renderHtml(found, { messages: !values['no-messages'] }), values.html);
  return rejected || !complete || damaged ? 3 : 0;
}
