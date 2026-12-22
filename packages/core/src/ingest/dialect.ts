// What differs between runners, design 3.1, 3.2 and 3.7.
import type { Dialect } from './model.js';
import { SUITE_SEPARATOR, type TestId } from './normalize.js';
import type { RawCase, Signs } from './xml.js';

const rootName = (signs: Signs, name: string) =>
  signs.rootTag === 'testsuites' && signs.rootAttributes.name === name;

const SIGNS: Record<Exclude<Dialect, 'generic'>, (signs: Signs) => boolean> = {
  vitest: (s) => rootName(s, 'vitest tests'),
  jest: (s) => rootName(s, 'jest tests'),
  pytest: (s) => rootName(s, 'pytest tests'),
  nextest: (s) => s.rootTag === 'testsuites' && s.rootAttributes.uuid !== undefined,
  go: (s) => s.goVersion,
  surefire: (s) =>
    s.rootAttributes['xsi:noNamespaceSchemaLocation']?.endsWith('surefire-test-report.xsd') ??
    false,
  playwright: (s) => rootName(s, '') && s.rootAttributes.id === '',
};

export function chooseDialect(
  signs: Signs,
  byHand?: Dialect,
): { dialect: Dialect; reason: string } {
  if (byHand) return { dialect: byHand, reason: 'set by hand' };
  const found = (Object.keys(SIGNS) as (keyof typeof SIGNS)[]).filter((d) => SIGNS[d](signs));
  const [only] = found;
  if (only && found.length === 1) return { dialect: only, reason: `signs of ${only}` };
  return {
    dialect: 'generic',
    reason: found.length === 0 ? 'no sign of a known runner' : `signs of ${found.join(' and ')}`,
  };
}

export interface Identity {
  id: TestId;
  paths: (keyof TestId)[];
  /** The source file, when the report gives one. It is not part of the id. */
  file: string | null;
}

export function identify(_dialect: Dialect, testcase: RawCase): Identity {
  const { classname, name, file, suites } = testcase;
  return {
    id: { suite: suites.map((s) => s.name).join(SUITE_SEPARATOR), classname, name },
    paths: [],
    file,
  };
}
