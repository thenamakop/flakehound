// `flakehound quarantine add`, `remove` and `list` (design 9.6). No other command writes the file.
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  aliasMap,
  byEntry,
  codeSpan,
  formatQuarantine,
  forTerminal,
  idOf,
  isDate,
  isExpired,
  keyOf,
  type QuarantineEntry,
  shortId,
  testName,
} from '@flakehound/core';
import { COMMON, DIALECTS, FORMATS, numberOf, oneOf } from './common.js';
import { InputError, UsageError } from './errors.js';
import { emit, emitJson, note } from './output.js';
import { loadConfig, projectRoot, save } from './project.js';
import { findReports, readReports } from './reports.js';
import { QUARANTINE_PATH, readQuarantine, today } from './trusted.js';

const OPTIONS = {
  ...COMMON,
  reason: { type: 'string' },
  owner: { type: 'string' },
  expires: { type: 'string' },
  dialect: { type: 'string' },
  'max-tests': { type: 'string' },
} as const;

type Values = ReturnType<typeof parseArgs<{ options: typeof OPTIONS }>>['values'];

const store = (root: string, entries: readonly QuarantineEntry[]): void =>
  save(join(root, QUARANTINE_PATH), formatQuarantine(entries));

/** The name of an entry, safe to print. */
const named = (id: string): string => {
  const { name, short } = testName(id);
  return `${forTerminal(name)} (${short})`;
};

async function add(values: Values, id: string | undefined, reports: string[]): Promise<number> {
  if (id === undefined || reports.length === 0) {
    throw new UsageError('give the id of a test and report files that hold it');
  }
  const need = (flag: 'reason' | 'owner' | 'expires'): string => {
    const value = values[flag]?.trim();
    if (!value) throw new UsageError(`--${flag} is needed`);
    return value;
  };
  const reason = need('reason');
  const owner = need('owner');
  const expiresAt = need('expires');
  if (!isDate(expiresAt) || expiresAt <= today()) {
    throw new UsageError('--expires must be a date after today, as YYYY-MM-DD');
  }
  const dialect = oneOf(values.dialect, DIALECTS, '--dialect');
  const maxTests = numberOf(values['max-tests'], '--max-tests', { whole: true });

  const root = projectRoot();
  const entries = readQuarantine(root);
  const { config, error } = loadConfig(root);
  // With other name rules the ids would be other ids.
  if (error) throw new InputError(error);
  const files = findReports(reports);
  if (files.length === 0) throw new InputError(`no report matches ${reports.join(' ')}`);
  const { rules } = config;
  const { job } = await readReports(files, { dialect, maxTests, checkoutDir: root, rules });
  const [rejected] = job.rejected;
  if (rejected) throw new InputError(rejected.message);

  const current = aliasMap(config.aliases);
  const found = job.tests.filter((test) => shortId(current(keyOf(test.id))) === id);
  const [test] = found;
  if (!test) throw new UsageError(`no test with the id ${id} is in these reports`);
  if (found.length > 1 || test.kind === 'ambiguous') {
    throw new UsageError(`more than one test has the id ${id}, so an entry would not apply`);
  }
  const key = current(keyOf(test.id));
  const { file } = test;
  const old = entries.find((entry) => current(idOf(entry)) === key && entry.file === file);
  if (old) {
    throw new UsageError(
      `${named(key)} is already quarantined until ${old.expiresAt}; remove it first to change it`,
    );
  }
  const parts = JSON.parse(key) as QuarantineEntry['id'];
  store(root, [...entries, { id: parts, file, reason, owner, addedAt: today(), expiresAt }]);
  if (file === null && job.reports.some((report) => report.dialect === 'jest')) {
    note('the report names no file, so gate will not apply this; set addFileAttribute: "true"');
  }
  emit(
    `quarantined: ${named(key)} until ${expiresAt}\ngate counts it once ${QUARANTINE_PATH} is on the base branch\n`,
    undefined,
  );
  return 0;
}

function remove(id: string | undefined): number {
  if (id === undefined) throw new UsageError('give the id of the test to remove');
  const root = projectRoot();
  const entries = readQuarantine(root);
  const { config, error } = loadConfig(root);
  if (error) note(error);
  const current = aliasMap(config.aliases);
  const gone = (entry: QuarantineEntry) =>
    shortId(current(idOf(entry))) === id || shortId(idOf(entry)) === id;
  const removed = entries.filter(gone).sort(byEntry);
  if (removed.length === 0) throw new UsageError(`there is no entry with the id ${id}`);
  store(
    root,
    entries.filter((entry) => !gone(entry)),
  );
  // One id can have an entry for each file that holds the test.
  const lines = removed.map((entry) => {
    const from = entry.file === null ? '' : ` in ${forTerminal(entry.file)}`;
    return `removed: ${named(idOf(entry))}${from}\n`;
  });
  emit(lines.join(''), undefined);
  return 0;
}

function list(values: Values): number {
  const format = oneOf(values.format, FORMATS, '--format') ?? 'table';
  const now = today();
  const entries = readQuarantine(projectRoot())
    .map((entry) => ({ ...entry, short: shortId(idOf(entry)), expired: isExpired(entry, now) }))
    .sort(byEntry);
  if (format === 'json') {
    emitJson({ entries }, undefined);
    return 0;
  }
  if (entries.length === 0) {
    emit('nothing is quarantined\n', undefined);
    return 0;
  }
  const lines = entries.map((entry) => {
    const { owner, reason, file, addedAt, expiresAt, expired } = entry;
    const { name, short } = testName(idOf(entry));
    const until = expired ? `expired on ${expiresAt}` : `until ${expiresAt}`;
    if (format === 'md') {
      const from = file === null ? '' : ` in ${codeSpan(file)}`;
      return `- ${codeSpan(name)} (${short})${from}: ${until}, owner ${codeSpan(owner)}, ${codeSpan(reason)}`;
    }
    const from = file === null ? '' : `  file ${forTerminal(file)}\n`;
    return `${forTerminal(name)} (${short})\n  ${until}, owner ${forTerminal(owner)}, added ${addedAt}\n${from}  reason: ${forTerminal(reason)}`;
  });
  emit(`${lines.join('\n')}\n`, undefined);
  return 0;
}

export async function quarantineCommand(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: OPTIONS });
  const [action, id, ...rest] = positionals;
  if (action === 'add') return add(values, id, rest);
  if (action === 'remove' && rest.length === 0) return remove(id);
  if (action === 'list' && id === undefined) return list(values);
  throw new UsageError('use quarantine add <id> <reports...>, remove <id>, or list');
}
