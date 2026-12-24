// What the command line reads from the project: the config file, git and the history file.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  type Alias,
  aliasMap,
  compactHistory,
  environmentOf,
  type History,
  type JobKey,
  mergeHistories,
  type NewRecord,
  type NormalizeRule,
  type RunRecord,
  readHistory,
  recordOnly,
  type Settings,
} from '@flakeverdict/core';
import { InputError, UsageError } from './errors.js';

/**
 * A repository can name programs that git then runs: in the config of a copied `.git` folder, or of
 * a bare repository made up of tracked files.
 */
const SAFE = [
  'core.fsmonitor=false',
  'core.hooksPath=/dev/null',
  'safe.bareRepository=explicit',
].flatMap((setting) => ['-c', setting]);

export function git(
  args: readonly string[],
  cwd = process.cwd(),
  env: NodeJS.ProcessEnv = {},
): string | null {
  try {
    return execFileSync('git', [...SAFE, ...args], {
      cwd,
      // A lazy fetch can run the program that reaches the remote.
      // git has no use for the token of the Action.
      env: { ...process.env, 'INPUT_GITHUB-TOKEN': undefined, GIT_NO_LAZY_FETCH: '1', ...env },
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 256 * 2 ** 20,
    })
      .toString()
      .trim();
  } catch {
    return null;
  }
}

export const projectRoot = (): string => git(['rev-parse', '--show-toplevel']) ?? process.cwd();

export const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

const SHA = /^[0-9a-f]{7,64}$/i;

/** The commit that was tested: the flag, else the checkout, else the CI's variable (design 2.4). */
export function commitOf(flag: string | undefined): RunRecord['commit'] {
  if (flag !== undefined) {
    if (!SHA.test(flag)) throw new UsageError('--sha must be a commit id');
    return { sha: flag.toLowerCase(), from: 'flag' };
  }
  const head = git(['rev-parse', 'HEAD']);
  if (head) return { sha: head, from: 'checkout' };
  const variable = process.env.GITHUB_SHA;
  return variable && SHA.test(variable)
    ? { sha: variable.toLowerCase(), from: 'ci-variable' }
    : null;
}

const nulList = (output: string | null): string[] => output?.split('\0').filter(Boolean) ?? [];

/** The filter settings that the config of this repository, or of one inside it, holds. */
function filterKeys(root: string, yours: Map<string, string>): string[] {
  const settings = nulList(
    git(['config', '-z', '--show-scope', '--get-regexp', '^filter\\.'], root),
  );
  const keys: string[] = [];
  // The pairs are a scope, then a key and its value on two lines.
  for (let at = 0; at + 1 < settings.length; at += 2) {
    const [key = '', ...value] = (settings[at + 1] as string).split('\n');
    if (settings[at] === 'local' || settings[at] === 'worktree') keys.push(key);
    else yours.set(key, value.join('\n'));
  }
  for (const entry of nulList(git(['ls-files', '--stage', '-z'], root))) {
    const inner = join(root, entry.slice(entry.indexOf('\t') + 1));
    if (entry.startsWith('160000 ') && existsSync(join(inner, '.git'))) {
      keys.push(...filterKeys(inner, yours));
    }
  }
  return keys;
}

/**
 * `status` and `diff` run filters. This gives each filter setting of a repository what your own
 * config says for it, or nothing. Keys that the repository does not set are left alone: an empty
 * `process` would switch off your `clean`. The variables also reach the git that looks into a
 * submodule, and take any name.
 */
function yourFiltersOnly(): NodeJS.ProcessEnv {
  const yours = new Map<string, string>();
  const root = git(['rev-parse', '--show-toplevel']);
  const keys = root === null ? [] : [...new Set(filterKeys(root, yours))];
  const from = Number(process.env.GIT_CONFIG_COUNT) || 0;
  return Object.fromEntries([
    ['GIT_CONFIG_COUNT', String(from + keys.length)],
    ...keys.flatMap((key, at) => [
      [`GIT_CONFIG_KEY_${from + at}`, key],
      [
        `GIT_CONFIG_VALUE_${from + at}`,
        yours.get(key) ?? (key.endsWith('.required') ? 'false' : ''),
      ],
    ]),
  ]);
}

/** What differs from the commit in tracked files, or null for a clean tree. */
export function localChanges(): RunRecord['localChanges'] {
  const env = yourFiltersOnly();
  const run = (...args: string[]) => git(args, process.cwd(), env);
  const dirty = run('status', '--porcelain', '-uno');
  return dirty
    ? {
        diffHash: sha256(run('diff', '--no-ext-diff', '--no-textconv', 'HEAD') ?? dirty).slice(
          0,
          16,
        ),
      }
    : null;
}

export interface Config {
  rules: NormalizeRule[];
  aliases: Alias[];
  generation: number;
  /** Stored in each record: ids made by other rules are not the same ids (design 1.3). */
  rulesHash: string;
}

export const NO_CONFIG: Config = { rules: [], aliases: [], generation: 1, rulesHash: '' };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function keys(value: unknown, where: string, allowed: string[]): Record<string, unknown> {
  if (!isObject(value)) throw new InputError(`${where} must be an object`);
  const unknown = Object.keys(value).find((key) => !allowed.includes(key));
  if (unknown !== undefined) throw new InputError(`${where} has an unknown key, ${unknown}`);
  return value;
}

function list(value: unknown, where: string): unknown[] {
  if (!Array.isArray(value)) throw new InputError(`${where} must be a list`);
  return value;
}

const isId = (value: unknown): value is Alias['from'] =>
  Array.isArray(value) && value.length === 3 && value.every((part) => typeof part === 'string');

export function parseConfig(text: string): Config {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new InputError(`not JSON: ${(error as Error).message}`);
  }
  const top = keys(value, 'the file', ['identity', 'history']);
  const identity = keys(top.identity ?? {}, 'identity', ['normalize', 'aliases']);
  const history = keys(top.history ?? {}, 'history', ['generation']);

  const sources = list(identity.normalize ?? [], 'identity.normalize').map((entry, i) => {
    const where = `identity.normalize[${i}]`;
    const { pattern, replace } = keys(entry, where, ['pattern', 'replace']);
    if (typeof pattern !== 'string' || typeof replace !== 'string') {
      throw new InputError(`${where} needs a pattern and a replace, both texts`);
    }
    return { pattern, replace };
  });
  const rules = sources.map(({ pattern, replace }, i) => {
    try {
      return { pattern: new RegExp(pattern, 'g'), replace };
    } catch (error) {
      throw new InputError(`identity.normalize[${i}]: ${(error as Error).message}`);
    }
  });
  const aliases = list(identity.aliases ?? [], 'identity.aliases').map((entry, i) => {
    const { from, to } = keys(entry, `identity.aliases[${i}]`, ['from', 'to']);
    if (!isId(from) || !isId(to)) {
      throw new InputError(`identity.aliases[${i}] needs from and to, each [suite, class, name]`);
    }
    return { from, to };
  });
  try {
    aliasMap(aliases); // a loop, or two targets for one name
  } catch (error) {
    throw new InputError((error as Error).message);
  }
  const generation = history.generation ?? 1;
  if (!(typeof generation === 'number' && Number.isInteger(generation) && generation >= 1)) {
    throw new InputError('history.generation must be a whole number of 1 or more');
  }
  const rulesHash = sources.length === 0 ? '' : sha256(JSON.stringify(sources)).slice(0, 16);
  return { rules, aliases, generation, rulesHash };
}

export const CONFIG_PATH = '.flakeverdict/config.json';

/** A missing file is no error. A bad one is, and then nothing of it is used (design 11.4). */
export function loadConfig(root: string): { config: Config; error: string | null } {
  let text: string;
  try {
    text = readFileSync(join(root, CONFIG_PATH), 'utf8');
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    return { config: NO_CONFIG, error: code === 'ENOENT' ? null : `${CONFIG_PATH}: ${message}` };
  }
  try {
    return { config: parseConfig(text), error: null };
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    return { config: NO_CONFIG, error: `${CONFIG_PATH}: ${error.message}` };
  }
}

export const platform = {
  os: { win32: 'Windows', linux: 'Linux', darwin: 'macOS' }[process.platform as string] ?? 'other',
  arch: { x64: 'X64', arm64: 'ARM64' }[process.arch as string] ?? process.arch,
};

export const localJobKey = (): JobKey => ({
  workflow: null,
  job: null,
  environment: environmentOf(undefined, platform).environment,
});

export const emptyHistory = (jobKey: JobKey, generation: number): History => ({
  kind: 'full',
  generation,
  jobKey,
  cutoff: null,
  oldRuns: 0,
  old: new Map(),
  lists: new Map(),
  records: [],
});

/** Four times `history-max-size` (design 9.2). */
const LARGEST_HISTORY = 60_000_000;

export interface Stored {
  history: History | null;
  /** Why the file that is there can not be used. */
  problem: string | null;
  /** False when saving would destroy something that this call could not read. */
  writable: boolean;
}

export function loadHistory(path: string, generation: number): Stored {
  const unusable = (problem: string): Stored => ({ history: null, problem, writable: false });
  let content: string;
  try {
    const { size } = statSync(path);
    if (size > LARGEST_HISTORY) return unusable(`${path} is over ${LARGEST_HISTORY} bytes`);
    content = readFileSync(path, 'utf8');
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    if (code === 'ENOENT') return { history: null, problem: null, writable: true };
    return unusable(`${path}: ${message}`);
  }
  const read = readHistory(content, { generation });
  if ('history' in read) return { history: read.history, problem: null, writable: true };
  // A raised generation asks for a fresh start (design 8.3).
  const older = readHistory(content);
  if ('history' in older && older.history.generation < generation) {
    return { history: null, problem: read.skipped, writable: true };
  }
  return unusable(`${path}: ${read.skipped}`);
}

/** Written beside the file and renamed, so that a stopped call leaves the old one whole. */
export function save(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  writeFileSync(temporary, content);
  renameSync(temporary, path);
}

/** Adds records to the history file. What could not be done is said, and is no failure. */
export function addToHistory(
  path: string,
  history: History,
  records: readonly NewRecord[],
  options: { generation: number; settings: Settings; aliases: readonly Alias[] },
): { messages: string[]; saved: boolean } {
  const { generation, settings, aliases } = options;
  const merged = mergeHistories([history, ...records.map((r) => recordOnly(r, generation))]);
  const { content, messages } = compactHistory(merged, { settings, aliases });
  if (content === null) return { messages, saved: false };
  try {
    save(path, content);
    return { messages, saved: true };
  } catch (error) {
    return {
      messages: [...messages, `history was not saved: ${(error as Error).message}`],
      saved: false,
    };
  }
}
