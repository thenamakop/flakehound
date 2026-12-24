// The only functions that make outside text safe to show (design 9.3).

// Characters that hide or reorder text: format characters, line and paragraph separators, lone
// surrogates, everything Unicode says is not drawn, and the blank Braille pattern.
/** Characters that change or hide the text around them. */
export const HIDDEN = /[\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Default_Ignorable_Code_Point}\u2800]/gu;
const CONTROL = /\p{Cc}/gu;

const hex = (char: string): string => (char.codePointAt(0) as number).toString(16).toUpperCase();
const mark = (char: string): string => `<U+${hex(char).padStart(4, '0')}>`;

const NAMED: Record<string, string> = { '\n': '\\n', '\r': '\\r', '\t': '\\t' };

/** For a terminal or a CI log: one line, in which nothing is invisible and nothing is obeyed. */
export const forTerminal = (text: string): string =>
  text.replace(CONTROL, (c) => NAMED[c] ?? `\\x${hex(c).padStart(2, '0')}`).replace(HIDDEN, mark);

/** A message keeps its line breaks; each line is as safe as a name. */
export const messageLines = (text: string): string[] =>
  text.split(/\r\n|\r|\n/).map((line) => forTerminal(line.replaceAll('\t', '    ')));

/** For the HTML report: line breaks and tabs stay, everything else invisible is marked. */
export const forPage = (text: string): string =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL, (c) => (c === '\n' || c === '\t' ? c : mark(c)))
    .replace(HIDDEN, mark);

/** What to say after a message that was cut (design 9.3). */
export const cutNote = (kept: string): string =>
  kept ? '(truncated)' : '(message left out: too long to cut safely)';

const longestRun = (text: string): number =>
  (text.match(/`+/g) ?? []).reduce((most, run) => Math.max(most, run.length), 0);

/**
 * A code span, so that nothing in it is live. No numeric character codes, so that GitHub can still
 * find a secret and mask it.
 */
export function codeSpan(text: string, inTable = false): string {
  const line = text
    .replace(/\r\n|\r|\n|\t/g, ' ')
    .replace(CONTROL, mark)
    .replace(HIDDEN, mark);
  const fence = '`'.repeat(longestRun(line) + 1);
  return `${fence} ${inTable ? line.replaceAll('|', '\\|') : line} ${fence}`;
}

export function codeBlock(text: string): string {
  const lines = text
    .split(/\r\n|\r|\n/)
    .map((line) => line.replaceAll('\t', '    ').replace(CONTROL, mark).replace(HIDDEN, mark));
  const body = lines.join('\n');
  const fence = '`'.repeat(Math.max(3, longestRun(body) + 1));
  return `${fence}text\n${body}\n${fence}`;
}

/**
 * The text if it fits. If not, it is cut at a line break, or at a space if one line is too long,
 * because a secret that is cut in two is no longer masked. With neither, it is left out.
 */
export function cutText(text: string, max: number): { text: string; cut: boolean } {
  if (text.length <= max) return { text, cut: false };
  const head = text.slice(0, max + 1);
  const at = head.lastIndexOf('\n') > 0 ? head.lastIndexOf('\n') : head.lastIndexOf(' ');
  return { text: at > 0 ? text.slice(0, at) : '', cut: true };
}
