// The values that are tried for each setting, and when one of them is proposed. Both were fixed
// before any of them was measured.

export const TRIED = {
  suspectStreaks: [2, 4, 5],
  brokenAfter: [2, 4, 5],
  failureRate: [0.01, 0.05, 0.1],
  confidence: [0.8, 0.9, 0.99],
  massMinFailures: [3, 10, 20, 150],
  massShare: [0.05, 0.1, 0.3],
  recurringRuns: [2, 4, 5],
};

/** Outages are the same in every seed, so the benchmark can't decide these. Their defaults stay. */
export const UNDECIDABLE = ['massMinFailures', 'massShare', 'recurringRuns'];

/**
 * Whether a value may be proposed. `byDefault` and `byValue` map each view to one
 * `{ precision, recall }` for each seed, in the same order. `newlyAccused` lists the categories
 * that are accused with the value and not with the default.
 *
 * Better means strictly better in every seed. The value passes if precision or recall is better
 * in at least one view, neither is worse in any seed of any view, and no category is newly
 * accused. A share that is not defined is never better or worse.
 */
export function passes(byDefault, byValue, newlyAccused) {
  let better = false;
  for (const [view, seeds] of Object.entries(byDefault)) {
    for (const measure of ['precision', 'recall']) {
      const pairs = seeds.map((seed, i) => [seed[measure], byValue[view][i][measure]]);
      const known = pairs.filter(([was, is]) => was !== null && is !== null);
      if (known.some(([was, is]) => is < was)) return false;
      better ||= known.length === pairs.length && known.every(([was, is]) => is > was);
    }
  }
  return better && newlyAccused.length === 0;
}
