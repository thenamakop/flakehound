import { SettingsError } from '@flakeverdict/core';
import { fallback, InputError, UsageError } from '@flakeverdict/node';
import { analyzeCommand } from './analyze.js';
import { doctorCommand } from './doctor.js';
import { gateCommand } from './gate.js';
import { HELP } from './help.js';
import { note, print } from './output.js';
import { quarantineCommand } from './quarantine.js';
import { rerunCommand } from './rerun.js';

const VERSION = '0.0.0';

/** `report --html` comes later (design 12.2). */
function reportCommand(): number {
  throw new UsageError('report --html is available in a later version');
}

const COMMANDS: Record<string, (args: string[]) => number | Promise<number>> = {
  analyze: analyzeCommand,
  rerun: rerunCommand,
  gate: gateCommand,
  quarantine: quarantineCommand,
  doctor: doctorCommand,
  report: reportCommand,
};

export async function main(args: readonly string[]): Promise<number> {
  const [name, ...rest] = args;
  if (name === '--version') {
    print(`${VERSION}\n`);
    return 0;
  }
  if (name === undefined || args.includes('--help') || name === 'help') {
    // After `--` come the words of the user's own command, which may include `--help`.
    const end = args.indexOf('--');
    if (name === undefined || end === -1 || args.indexOf('--help') < end) {
      print(HELP);
      return 0;
    }
  }
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  try {
    if (!command) throw new UsageError(`no command named ${name}`);
    return await command(rest);
  } catch (error) {
    return failed(error);
  }
}

/** The exit code of an error. Never Node's own 1, which means "a policy failed" here. */
function failed(error: unknown): number {
  const { code, message } = error as NodeJS.ErrnoException;
  if (fallback.code !== null) {
    note(`flakeverdict failed: ${message}. Quarantine was not applied`);
    return fallback.code;
  }
  if (error instanceof UsageError || code?.startsWith('ERR_PARSE_ARGS_')) {
    note(`${message} (see flakeverdict --help)`);
    return 2;
  }
  if (error instanceof InputError || error instanceof SettingsError) {
    note(message);
    return 3;
  }
  note(`flakeverdict itself failed: ${message}`);
  return 5;
}

const crashed = (error: unknown): void => process.exit(failed(error));
process.on('uncaughtException', crashed);
process.on('unhandledRejection', crashed);
// Output piped into a program that stopped reading is not a failure, and the command goes on: it
// may still be running the tests, and only its end says what the exit code is.
const unread = (error: NodeJS.ErrnoException): void => {
  if (error.code !== 'EPIPE') crashed(error);
};
process.stdout.on('error', unread);
process.stderr.on('error', unread);

process.exitCode = await main(process.argv.slice(2));
