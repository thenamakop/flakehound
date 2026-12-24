// `flakeverdict analyze`: report files, a history file or both, and what they say (design 11.4).
import { parseArgs } from 'node:util';
import { renderMarkdown, renderTerminal } from '@flakeverdict/core';
import { addToHistory } from '@flakeverdict/node';
import { COMMON, FORMATS, oneOf } from './common.js';
import { judge } from './judged.js';
import { emit, emitJson, paint } from './output.js';

export async function analyzeCommand(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      ...COMMON,
      history: { type: 'string' },
      sha: { type: 'string' },
      dialect: { type: 'string' },
      'max-tests': { type: 'string' },
      out: { type: 'string' },
    },
  });
  const format = oneOf(values.format, FORMATS, '--format') ?? 'table';
  const { config, settings, base, stored, record, complete, rejected, warnings, shown } =
    await judge(positionals, values);
  if (values.history !== undefined && record && stored?.writable && complete) {
    const { generation } = config;
    const options = { generation, settings, aliases: config.aliases };
    warnings.push(...addToHistory(values.history, base, [record], options).messages);
  }

  const found = shown();
  if (format === 'json') emitJson(found.report, values.out);
  else if (format === 'md') emit(renderMarkdown(found), values.out);
  else {
    const color = !values['no-color'] && values.out === undefined;
    emit(renderTerminal(found, { paint: paint(color) }), values.out);
  }
  return rejected || !complete ? 3 : 0;
}
