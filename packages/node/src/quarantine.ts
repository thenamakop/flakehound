// The quarantine file, and for `gate` the commit that it is read from (design 9.6). A change must
// never be able to excuse its own failure, so `gate` reads git objects and not the working tree.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseQuarantine, type QuarantineEntry } from '@flakeverdict/core';
import { InputError, UsageError } from './errors.js';
import { CONFIG_PATH, type Config, git, NO_CONFIG, parseConfig } from './project.js';

export const QUARANTINE_PATH = '.flakeverdict/quarantine.json';

/** Bytes of a file of `.flakeverdict/`. */
export const LARGEST = 1_000_000;
const tooLarge = (path: string) => new InputError(`${path} is over ${LARGEST} bytes`);

export function entriesIn(content: string): QuarantineEntry[] {
  try {
    return parseQuarantine(content);
  } catch (error) {
    throw new InputError(`${QUARANTINE_PATH}: ${(error as Error).message}`);
  }
}

/** The file in the working tree. None is an empty quarantine; a damaged one is an error. */
export function readQuarantine(root: string): QuarantineEntry[] {
  const path = join(root, QUARANTINE_PATH);
  let content: string;
  try {
    if (statSync(path).size > LARGEST) throw tooLarge(QUARANTINE_PATH);
    content = readFileSync(path, 'utf8');
  } catch (error) {
    if (error instanceof InputError) throw error;
    const { code, message } = error as NodeJS.ErrnoException;
    if (code === 'ENOENT') return [];
    throw new InputError(`${QUARANTINE_PATH}: ${message}`);
  }
  return entriesIn(content);
}

/** A name such as `HEAD` could be moved by the tests to a commit of their own. */
export const today = (): string => new Date().toISOString().slice(0, 10);

const FULL_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;

/** The commit that the event of GitHub names, if it names one (design 9.6). */
function eventCommit(env: NodeJS.ProcessEnv): string | null {
  try {
    // Only the fields that are read, each still of unknown type.
    const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH ?? '', 'utf8')) as {
      repository?: { default_branch?: unknown };
      pull_request?: { base?: { sha?: unknown } };
      merge_group?: { base_sha?: unknown };
    };
    const branch = event.repository?.default_branch;
    const onDefault = typeof branch === 'string' && env.GITHUB_REF === `refs/heads/${branch}`;
    const named =
      event.pull_request?.base?.sha ??
      event.merge_group?.base_sha ??
      (onDefault ? env.GITHUB_SHA : undefined);
    return typeof named === 'string' && FULL_ID.test(named) ? named.toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * The commit to read from, or null. A push to another branch names none; the Action then asks the
 * API for the newest commit of the default branch.
 */
export function baseCommit(
  flag: string | undefined,
  note: (message: string) => void,
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  if (flag !== undefined && !FULL_ID.test(flag)) {
    throw new UsageError('--base must be a full commit id, as `git rev-parse <branch>` gives it');
  }
  const named = env.GITHUB_ACTIONS === 'true' ? eventCommit(env) : null;
  if (named === null) return flag?.toLowerCase() ?? null;
  if (flag !== undefined && flag.toLowerCase() !== named) {
    note('--base is not used: the event of this run names the base commit');
  }
  return named;
}

export interface Trusted {
  entries: QuarantineEntry[];
  config: Config;
  /** Why the files of the commit could not be read. Then nothing of them is used. */
  problem: string | null;
}

export function readTrusted(root: string, commit: string | null): Trusted {
  const empty = (problem: string | null): Trusted => ({ entries: [], config: NO_CONFIG, problem });
  if (commit === null) return empty(null);
  // As the commit holds them: no replace objects, and no fetch of what the checkout lacks.
  const at = (...args: string[]) => git(args, root, { GIT_NO_REPLACE_OBJECTS: '1' });
  const file = (path: string): string | null => {
    const listed = at('ls-tree', '--full-tree', commit, '--', path);
    if (listed === null) throw new InputError(`git could not list ${path}`);
    if (listed === '') return null;
    const size = Number(at('cat-file', '-s', `${commit}:${path}`));
    if (!(size <= LARGEST)) throw tooLarge(path);
    // `cat-file` gives the object as it is: no filter that a setting of the repository names.
    const content = at('cat-file', 'blob', `${commit}:${path}`);
    if (content === null) throw new InputError(`git could not read ${path}`);
    return content;
  };
  try {
    if (at('cat-file', '-e', `${commit}^{commit}`) === null) {
      return empty(`the checkout does not hold the commit ${commit}; set fetch-depth: 0`);
    }
    const quarantine = file(QUARANTINE_PATH);
    const config = file(CONFIG_PATH);
    return {
      entries: quarantine === null ? [] : entriesIn(quarantine),
      config: config === null ? NO_CONFIG : parseConfig(config),
      problem: null,
    };
  } catch (error) {
    return empty((error as Error).message);
  }
}
