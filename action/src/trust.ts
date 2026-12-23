// Which runs may feed the shared history (design 8.3, ADR 0010). Every fact comes from GitHub,
// never from the file that a run uploaded.
import type { Api } from './api.js';

/** The fields of a workflow run that are read. */
export interface Run {
  id: number;
  event: string;
  head_branch: string | null;
  head_sha: string;
  path: string;
  status: string;
  conclusion: string | null;
  created_at: string;
  head_repository: { full_name: string } | null;
}

export const TRUSTED_EVENTS = ['push', 'schedule', 'workflow_dispatch'] as const;

/** A search asks about this many commits that are not among the newest 100. */
const COMPARES = 5;

export interface Repository {
  /** `owner/name`. */
  repository: string;
  defaultBranch: string | null;
  /** The path of the workflow file. */
  workflow: string | null;
}

/** Conditions 1 to 4. The fifth needs the commits of the branch. */
export function trustedRun(run: Run, context: Repository): boolean {
  const { repository, defaultBranch, workflow } = context;
  return (
    (TRUSTED_EVENTS as readonly string[]).includes(run.event) &&
    defaultBranch !== null &&
    run.head_branch === defaultBranch &&
    run.head_repository?.full_name.toLowerCase() === repository.toLowerCase() &&
    workflow !== null &&
    (run.path === workflow || run.path.startsWith(`${workflow}@`))
  );
}

/** Condition 5: is the commit on the default branch now? */
export function defaultBranchCommits(api: Api, { repository, defaultBranch }: Repository) {
  const branch = encodeURIComponent(defaultBranch ?? '');
  let newest: Promise<Set<string>> | undefined;
  const compared = new Map<string, Promise<boolean>>();

  /** True when the commit is an ancestor of the branch. A failed check is not trust. */
  const ancestor = (sha: string): Promise<boolean> =>
    // The second page, because the first one lists every changed file.
    api
      .get<{ status: string }>(
        `/repos/${repository}/compare/${encodeURIComponent(sha)}...${branch}?per_page=1&page=2`,
      )
      .then(
        ({ status }) => status === 'ahead' || status === 'identical',
        () => false,
      );

  return async (sha: string): Promise<boolean> => {
    newest ??= api
      .get<{ sha: string }[]>(`/repos/${repository}/commits?sha=${branch}&per_page=100`)
      .then((commits) => new Set(commits.map((commit) => commit.sha)));
    if ((await newest).has(sha)) return true;
    const known = compared.get(sha);
    if (known) return known;
    if (compared.size === COMPARES) return false;
    const result = ancestor(sha);
    compared.set(sha, result);
    return result;
  };
}
