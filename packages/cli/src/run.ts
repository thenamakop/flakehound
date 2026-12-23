// Running the user's own command, and ending it with everything it started.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { UsageError } from '@flakeverdict/node';

const windows = process.platform === 'win32';

/** What the user's own command gets: the environment as flakeverdict was started with. */
const userEnvironment = { ...process.env };
// Windows looks in the working folder before PATH, so a `git.exe` that a repository holds would
// run in place of git. This turns that off for the programs that flakeverdict itself starts.
process.env.NoDefaultCurrentDirectoryInExePath = '1';

/** A word as the shell reads it back. */
function quoted(word: string): string {
  if (windows) {
    if (/^[\w\-./\\=:,@+]+$/.test(word)) return word;
    // cmd has no way to write these inside quotes that every program reads back.
    if (/["\r\n]|%.*%/.test(word)) {
      throw new UsageError('give the command as one quoted text, as your shell would take it');
    }
    // A backslash before the closing quote would take the quote with it.
    return `"${word.replace(/\\+$/, '$&$&')}"`;
  }
  return /^[\w\-./=:,@%+]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;
}

/** The words after `--` as one shell command. A single word is taken as it is written. */
export const commandLine = (words: readonly string[]): string =>
  words.length === 1 ? (words[0] as string) : words.map(quoted).join(' ');

/**
 * Ends the tree when the user stops flakeverdict, until `off` is called. A second signal does not
 * wait for anything.
 */
export function onStop(kill: () => void): { stopped: () => boolean; off: () => void } {
  let stopped = false;
  const stop = () => {
    if (stopped) process.exit(130);
    stopped = true;
    kill();
  };
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const;
  for (const signal of signals) process.on(signal, stop);
  return {
    stopped: () => stopped,
    off: () => {
      for (const signal of signals) process.off(signal, stop);
    },
  };
}

export interface Running {
  /** Ends the whole process tree. Safe to call more than once. */
  kill: () => void;
  done: Promise<Finished>;
}

export interface Finished {
  /** Null when a signal ended it. */
  code: number | null;
  /** Why it could not be started. */
  error: string | null;
  /** The end of what it wrote, when it was captured. */
  output: string;
}

export interface RunOptions {
  /** A shell's name or path. The default is cmd on Windows and /bin/sh elsewhere. */
  shell?: string | undefined;
  /** Added to the environment. */
  env?: NodeJS.ProcessEnv;
  /** `keep` holds the end of the output to show if something is wrong. */
  output: 'keep' | 'inherit';
}

const KEPT = 4096;

export function killTree(pid: number): void {
  if (windows) {
    // `/T` follows parent ids, so it must run while the shell is still there.
    spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore' });
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL'); // the process group
  } catch {
    // Every process of the group has already ended.
  }
}

export function run(command: string, options: RunOptions): Running {
  const keep = options.output === 'keep';
  const child = spawn(command, {
    shell: options.shell ?? true,
    env: { ...userEnvironment, ...options.env },
    stdio: keep ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    // A group of its own, so that the whole tree can be signalled. On Windows this would give
    // the child a console of its own, and taskkill does the work instead.
    detached: !windows,
    windowsHide: true,
  });
  let output = '';
  let cut = false;
  const collect = (chunk: Buffer) => {
    output += chunk.toString();
    if (output.length <= KEPT) return;
    output = output.slice(-KEPT);
    cut = true;
  };
  // Half a secret is no longer masked, so what was cut into is dropped (design 9.3).
  const kept = (): string => {
    if (!cut) return output;
    const at = output.search(/[\n ]/);
    return at < 0 ? '' : output.slice(at + 1);
  };
  child.stdout?.on('data', collect);
  child.stderr?.on('data', collect);
  let ended = false;
  const done = new Promise<Finished>((resolve) => {
    child.on('error', (error) => {
      ended = true;
      resolve({ code: null, error: error.message, output: kept() });
    });
    child.on('exit', (code) => {
      ended = true;
      // A process the command left behind can hold the pipes open for good.
      const finish = () => resolve({ code, error: null, output: kept() });
      const wait = setTimeout(() => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        finish();
      }, 1000);
      child.on('close', () => {
        clearTimeout(wait);
        finish();
      });
    });
  });
  return {
    kill: () => {
      // After the exit, the id can belong to another process.
      if (!ended && child.pid !== undefined) killTree(child.pid);
    },
    done,
  };
}

const CMD_BUILTINS = ['call', 'cd', 'echo', 'set', 'start', 'if', 'for', 'type', 'copy', 'exit'];

/**
 * Whether a command that failed was never started. Unix shells say so with 126 or 127; cmd and
 * PowerShell end with 1 like any failure, so on Windows the first word is looked up.
 */
export function couldNotStart(command: string, { code, error }: Finished): boolean {
  if (error !== null || code === 126 || code === 127 || code === 9009) return true;
  if (!windows || code === 0) return false;
  const [, quoted, bare] = /^\s*(?:"([^"]+)"|([^\s&|<>()]+))/.exec(command) ?? [];
  const word = quoted ?? bare;
  if (word === undefined || CMD_BUILTINS.includes(word.toLowerCase()) || existsSync(word)) {
    return false;
  }
  // The command was looked up as the user's shell does it, the working folder included.
  return spawnSync('where', [word], { stdio: 'ignore', env: userEnvironment }).status !== 0;
}
