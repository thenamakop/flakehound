// Which runs may feed the shared history (design 8.3, ADR 0010). Every fact comes from GitHub,
// never from the file that a run uploaded.
import type { Api, ApiError } from './api.js';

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
  /** The start of the latest attempt. */
  run_started_at?: string;
  head_repository: { full_name: string } | null;
}

export const TRUSTED_EVENTS = ['push', 'schedule', 'workflow_dispatch'] as const;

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

/** Is a commit on the branch? A check that failed gives no answer, which is not the same as no. */
export type OnBranch = { on: 'yes' | 'no' } | { on: 'unknown'; why: string };

/**
 * Condition 5: is the commit on the default branch now? The newest 100 commits take one request for
 * a whole search. An older one takes a compare call each, and the caller says how many there may be.
 */
export function defaultBranchCommits(api: Api, { repository, defaultBranch }: Repository) {
  // The full ref. With a bare name a tag of the same name could be meant (design 8.3).
  const branch = encodeURIComponent(`refs/heads/${defaultBranch ?? ''}`);
  let newest: Promise<Set<string>> | undefined;
  const compared = new Map<string, Promise<OnBranch>>();

  /** Yes when the commit is an ancestor of the branch. */
  const ancestor = (sha: string): Promise<OnBranch> =>
    // The second page, because the first one lists every changed file.
    api
      .get<{ status?: string }>(
        `/repos/${repository}/compare/${encodeURIComponent(sha)}...${branch}?per_page=1&page=2`,
      )
      .then(
        ({ status }): OnBranch => {
          if (status === 'ahead' || status === 'identical') return { on: 'yes' };
          if (status === 'behind' || status === 'diverged') return { on: 'no' };
          return { on: 'unknown', why: 'GitHub gave no status' };
        },
        (error: ApiError): OnBranch =>
          // GitHub has no such commit, so it is not on the branch.
          error.status === 404 ? { on: 'no' } : { on: 'unknown', why: error.message },
      );

  return {
    /** Among the newest 100 commits of the branch. */
    async recent(sha: string): Promise<boolean> {
      newest ??= api
        .get<{ sha: string }[]>(`/repos/${repository}/commits?sha=${branch}&per_page=100`)
        .then((commits) => new Set(commits.map((commit) => commit.sha)));
      return (await newest).has(sha);
    },
    /** null where `most` compare calls were made and none of them was for this commit. */
    compare(sha: string, most: number): Promise<OnBranch> | null {
      const known = compared.get(sha);
      if (known) return known;
      if (compared.size >= most) return null;
      const answer = ancestor(sha);
      compared.set(sha, answer);
      return answer;
    },
  };
}
