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

export function seedWarning(seeds, { quick, reported = REPORTED_SEEDS }) {
  const used = seeds.filter((seed) => reported.includes(seed));
  if (!quick || used.length === 0) return null;
  return `WARNING: seed ${used.join(', ')} is kept for the reported numbers. Use seeds ${SETTINGS_SEEDS.join(', ')} for quick runs and trials.`;
}
