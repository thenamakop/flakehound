// `flakeverdict quarantine add`, `remove`, `list` and `export` (design 9.6). No other command writes
// the quarantine file.
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  aliasMap,
  byEntry,
  codeSpan,
  type ExportFormat,
  exportQuarantine,
  formatQuarantine,
  forTerminal,
  idOf,
  isDate,
  isExpired,
  keyOf,
  type QuarantineEntry,
  shortId,
  testName,
} from '@flakeverdict/core';
import {
  baseCommit,
  findReports,
  InputError,
  loadConfig,
  projectRoot,
  QUARANTINE_PATH,
  readQuarantine,
  readReports,
  readTrusted,
  save,
  today,
  UsageError,
} from '@flakeverdict/node';
import { COMMON, DIALECTS, FORMATS, inOwnFolder, numberOf, oneOf } from './common.js';
import { emit, emitJson, note } from './output.js';

const OPTIONS = {
  ...COMMON,
  reason: { type: 'string' },
  owner: { type: 'string' },
  expires: { type: 'string' },
  dialect: { type: 'string' },
  'max-tests': { type: 'string' },
  base: { type: 'string' },
  out: { type: 'string' },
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

const KEYWORDS = new Set(
  'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield'.split(
    ' ',
  ),
);

/** pytest loads the file with `-p`, so its name has to be a module name. */
// Python has these before -p imports, so a file of such a name is never read.
const UNLOADABLE = new Set([
  ...KEYWORDS,
  ...'abc builtins codecs encodings io ntpath os pluggy posixpath pytest site stat sys time warnings'.split(
    ' ',
  ),
]);

const shellWord = (text: string): string =>
  /^[\w./\\:-]+$/.test(text) ? text : `'${text.replaceAll("'", `'\\''`)}'`;

function moduleName(out: string): string {
  const name = basename(out);
  const module = name.slice(0, -'.py'.length);
  if (!name.endsWith('.py') || !/^[A-Za-z_]\w*$/.test(module) || UNLOADABLE.has(module)) {
    throw new UsageError(
      `--out must name a Python module that -p can load, such as quarantine_deselect.py: letters, digits and _, no digit first, no Python keyword or module that Python already has, ending in .py`,
    );
  }
  return module;
}

/** The list and the rules that decide its ids, from the base commit where one is named. */
function exported(values: Values, root: string, out: string) {
  const kept = `${forTerminal(out)} was not updated`;
  let base: string | null;
  try {
    base = baseCommit(values.base, note);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    throw new UsageError(`${error.message}; ${kept}`);
  }
  if (base === null) {
    note(
      'read from the working tree; on a pull request give --base <commit>, or the change can leave its own tests out',
    );
    const { config, error } = loadConfig(root);
    if (error) throw new InputError(`${error}; ${kept}`);
    return { entries: readQuarantine(root), config };
  }
  const { entries, config, problem } = readTrusted(root, base);
  if (problem) throw new InputError(`${problem}; ${kept}`);
  return { entries, config };
}

function exportList(values: Values): number {
  const { format, out } = values;
  if (format !== 'nextest' && format !== 'pytest') {
    throw new UsageError(
      '--format must be nextest or pytest; with any other runner, gate lets quarantined failures pass',
    );
  }
  if (out === undefined) throw new UsageError('give --out <file>');
  const module = format === 'pytest' ? moduleName(out) : '';
  const root = projectRoot();
  if (inOwnFolder(out)) {
    throw new UsageError('--out must not be in .flakeverdict');
  }
  const { entries, config } = exported(values, root, out);
  const { aliases, rules } = config;
  const made = exportQuarantine(format as ExportFormat, entries, {
    today: today(),
    aliases,
    rules,
    module,
  });
  save(resolve(out), made.content);
  const lines = [
    `${made.listed.length} quarantined ${made.listed.length === 1 ? 'test' : 'tests'} named in ${forTerminal(out)}`,
    ...made.leftOut.map(({ id, why }) => `not named, so it still runs: ${named(id)}: ${why}`),
    ...(format === 'pytest'
      ? [`run it from ${forTerminal(dirname(resolve(out)))}: python -m pytest -p ${module}`]
      : [
          `run: cargo nextest run -E "$(cat ${shellWord(forTerminal(out))})"`,
          'nextest stops at an entry for a test binary that is gone; quarantine remove <id> fixes that',
        ]),
  ];
  emit(`${lines.join('\n')}\n`, undefined);
  return 0;
}

export async function quarantineCommand(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: OPTIONS });
  const [action, id, ...rest] = positionals;
  if (action === 'add') return add(values, id, rest);
  if (action === 'remove' && rest.length === 0) return remove(id);
  if (action === 'list' && id === undefined) return list(values);
  if (action === 'export' && id === undefined) return exportList(values);
  throw new UsageError('use quarantine add <id> <reports...>, remove <id>, list, or export');
}
