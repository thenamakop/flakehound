// Which executions make which history (design note, section 1).

/** These choose the settings, and are the only ones used before the full run. */
export const SETTINGS_SEEDS = [1, 2, 3, 4, 5];
/** These give the reported numbers. */
export const REPORTED_SEEDS = [201, 202, 203, 204, 205];

const range = (to) => Array.from({ length: to }, (_, i) => i + 1);
const push = (commit) => ({ commit, draw: 1, runId: `r${commit}`, attempt: 1 });

/** The records of each shape, oldest first, for a history of `records` runs. */
export function shapes(records) {
  return {
    a: range(records).map(push),
    b: range((records * 4) / 5).flatMap((commit) =>
      commit % 4 === 0
        ? [push(commit), { commit, draw: 2, runId: `n${commit}`, attempt: 1 }]
        : [push(commit)],
    ),
    c: range(records / 2).flatMap((commit) => [
      push(commit),
      { commit, draw: 2, runId: `r${commit}`, attempt: 2 },
    ]),
  };
}

/** Each commit and draw that any shape needs, once. */
export function executionsOf(records) {
  const found = new Map();
  for (const { commit, draw } of Object.values(shapes(records)).flat()) {
    found.set(`${commit} ${draw}`, { commit, draw });
  }
  return [...found.values()].sort((a, b) => a.commit - b.commit || a.draw - b.draw);
}

export const GROUPS = { settings: SETTINGS_SEEDS, reported: REPORTED_SEEDS };

/** The settings that are varied, and that the frozen file must name. */
export const VARIED = [
  'suspectStreaks',
  'brokenAfter',
  'failureRate',
  'confidence',
  'massMinFailures',
  'massShare',
  'recurringRuns',
];

/** A run that is not allowed. The message is one line, and names no seed. */
export class Refusal extends Error {}

function frozenSettings(text) {
  let found;
  try {
    found = JSON.parse(text);
  } catch {
    throw new Refusal('bench/frozen-settings.json is not JSON');
  }
  if (
    Object.keys(found ?? {})
      .sort()
      .join() !== [...VARIED].sort().join()
  ) {
    throw new Refusal(`bench/frozen-settings.json must name exactly ${VARIED.join(', ')}`);
  }
  return found;
}

/**
 * The seeds of a run and the settings to measure with. `frozen` is the committed text of
 * bench/frozen-settings.json, or null.
 */
export function seedsFor({ group, quick, sweep, seeds, frozen, groups = GROUPS }) {
  if (sweep && (quick || group !== 'settings')) {
    throw new Refusal('--sweep varies settings, and runs with --group settings only');
  }
  if (quick) {
    const asked = seeds ?? groups.settings.slice(0, 1);
    if (group !== undefined || !asked.every((seed) => groups.settings.includes(seed))) {
      throw new Refusal('--quick runs settings seeds only, and takes no --group');
    }
    return { seeds: asked, settings: {} };
  }
  if (!Object.hasOwn(groups, group ?? '')) {
    throw new Refusal('a full run needs --group settings or --group reported');
  }
  let settings = {};
  if (group === 'reported') {
    if (frozen === null) {
      throw new Refusal('--group reported needs bench/frozen-settings.json, committed');
    }
    settings = frozenSettings(frozen);
  }
  const asked = seeds ?? groups[group];
  if (!asked.every((seed) => groups[group].includes(seed))) {
    throw new Refusal(`--seeds holds one that is not of the ${group} group`);
  }
  return { seeds: asked, settings };
}
