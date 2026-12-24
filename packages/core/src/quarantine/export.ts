// The exclusion list that a runner reads before the tests (design 9.6). A wrong line would silently
// skip a healthy test, so an entry is named exactly or left out with the reason; nothing is guessed.
import { type Alias, aliasMap } from '../history/merge.js';
import { type NormalizeRule, SUITE_SEPARATOR } from '../ingest/normalize.js';
import { HIDDEN } from '../report/escape.js';
import { byEntry, idOf, isExpired, type QuarantineEntry } from './file.js';

export type ExportFormat = 'nextest' | 'pytest';

export interface ExportOptions {
  today: string;
  aliases: readonly Alias[];
  rules: readonly NormalizeRule[];
  /** For pytest, the module name of the file that is written. */
  module: string;
}

export interface Exported {
  content: string;
  /** Ids that the content names. */
  listed: string[];
  leftOut: { id: string; why: string }[];
}

type Parts = QuarantineEntry['id'];

const CHANGED = 'the name rules changed this name, so the runner knows another one';

/** Why the id may not be what the runner calls the test, or null. */
function changed(parts: Parts, rules: ExportOptions['rules']): string | null {
  const marked = (part: string) =>
    part.includes('<tmp>') ||
    part.includes('<addr>') ||
    part.includes(SUITE_SEPARATOR) ||
    /#[0-9a-f]{16}$/.test(part);
  if (parts.some(marked)) return CHANGED;
  // An empty or computed replacement leaves no sign of where it was made.
  const could = ({ replace }: NormalizeRule) =>
    replace === '' || replace.includes('$') || parts.some((part) => part.includes(replace));
  return rules.some(could) ? `an identity.normalize rule may have made it: ${CHANGED}` : null;
}

const hex = (char: string): string => (char.codePointAt(0) as number).toString(16);
const SHORT_ESCAPES: Record<string, string> = { '\n': '\\n', '\r': '\\r', '\t': '\\t' };

/** A value of an `=` matcher: the escapes that nextest knows, and no other. */
const matcher = (text: string): string =>
  text
    .replace(/[\\/),]/g, '\\$&')
    .replace(HIDDEN, (char) => SHORT_ESCAPES[char] ?? `\\u{${hex(char)}}`)
    .replace(/[\t\n\r\u007f-\u009f]/g, (char) => SHORT_ESCAPES[char] ?? `\\u{${hex(char)}}`);

/** A Python string, with nothing in it that a reader of the file can't see. */
const python = (text: string): string =>
  JSON.stringify(text).replace(/[\u007f-\u009f]|\p{Cf}|\p{Zl}|\p{Zp}/gu, (char) => {
    const code = char.codePointAt(0) as number;
    return code > 0xffff ? `\\U${hex(char).padStart(8, '0')}` : `\\u${hex(char).padStart(4, '0')}`;
  });

type Named = { term: string } | { why: string };

function nextest([suite, classname, name]: Parts): Named {
  if (suite.startsWith('@setup-script:')) return { why: 'a setup script is not a test' };
  if (classname !== suite || suite === '' || name === '') {
    return { why: 'not a test as cargo-nextest reports one' };
  }
  return { term: `(binary_id(=${matcher(suite)}) & test(=${matcher(name)}))` };
}

/** A node id: the file, the classes that `classname` has after the file's module, the name. */
function pytest([, classname, name]: Parts, file: string | null): Named {
  if (file === null) {
    return { why: 'the report named no file; write it with junit_family=xunit1' };
  }
  const path = file.replaceAll('\\', '/');
  const module = path.replace(/\.py$/, '').replaceAll('/', '.');
  if (!path.endsWith('.py') || !(classname === module || classname.startsWith(`${module}.`))) {
    return { why: 'its class name does not start with the module of its file' };
  }
  const classes = classname.slice(module.length + 1);
  return { term: [path, ...(classes ? classes.split('.') : []), name].join('::') };
}

const plugin = (ids: readonly string[], module: string): string =>
  `# Written by \`flakeverdict quarantine export\`. It leaves out exactly these tests.
# Run it from the folder that holds this file: python -m pytest -p ${module}
QUARANTINED = set([
${ids.map((id) => `    ${python(id)},\n`).join('')}])


def pytest_collection_modifyitems(config, items):
    kept, left_out = [], []
    for item in items:
        (left_out if item.nodeid in QUARANTINED else kept).append(item)
    if left_out:
        config.hook.pytest_deselected(items=left_out)
        items[:] = kept
`;

export function exportQuarantine(
  format: ExportFormat,
  entries: readonly QuarantineEntry[],
  { today, aliases, rules, module }: ExportOptions,
): Exported {
  const current = aliasMap(aliases);
  const listed: string[] = [];
  const leftOut: Exported['leftOut'] = [];
  const terms = new Set<string>();
  for (const entry of [...entries].sort(byEntry)) {
    if (isExpired(entry, today)) continue;
    const id = current(idOf(entry));
    const parts = JSON.parse(id) as Parts;
    const why = changed(parts, rules);
    const named = why ? { why } : format === 'nextest' ? nextest(parts) : pytest(parts, entry.file);
    if ('why' in named) leftOut.push({ id, why: named.why });
    else {
      listed.push(id);
      terms.add(named.term);
    }
  }
  if (format === 'pytest') return { content: plugin([...terms], module), listed, leftOut };
  const content = terms.size === 0 ? 'all()\n' : `not (${[...terms].join(' | ')})\n`;
  return { content, listed, leftOut };
}
