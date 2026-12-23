// What the runner says about this job: its variables and the event that started the workflow.
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import type { Repository } from './trust.js';

export interface Context extends Repository {
  apiUrl: string;
  graphqlUrl: string;
  serverUrl: string;
  runId: string;
  runAttempt: number;
  job: string | null;
  ref: string;
  sha: string | null;
  event: string;
  platform: { os: string; arch: string };
  runnerImage: string | null;
  temp: string;
  /** Of a pull request event. */
  pull: { number: number; headSha: string; fromFork: boolean } | null;
}

/** Only the fields that are read, each still of unknown type. */
interface Event {
  repository?: { default_branch?: unknown };
  pull_request?: {
    number?: unknown;
    head?: { sha?: unknown; repo?: { full_name?: unknown } | null };
  };
}

function eventOf(path: string | undefined): Event {
  try {
    const event: unknown = JSON.parse(readFileSync(path ?? '', 'utf8'));
    return typeof event === 'object' && event !== null ? (event as Event) : {};
  } catch {
    return {};
  }
}

const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);

export function readContext(env: NodeJS.ProcessEnv): Context {
  const event = eventOf(env.GITHUB_EVENT_PATH);
  const repository = env.GITHUB_REPOSITORY ?? '';
  const pull = event.pull_request;
  const headRepository = text(pull?.head?.repo?.full_name);
  // `owner/name/.github/workflows/ci.yml@refs/heads/x`
  const workflow = env.GITHUB_WORKFLOW_REF?.split('@')[0]?.split('/').slice(2).join('/');
  return {
    repository,
    defaultBranch: text(event.repository?.default_branch),
    workflow: workflow || null,
    apiUrl: env.GITHUB_API_URL ?? 'https://api.github.com',
    graphqlUrl: env.GITHUB_GRAPHQL_URL ?? 'https://api.github.com/graphql',
    serverUrl: env.GITHUB_SERVER_URL ?? 'https://github.com',
    runId: env.GITHUB_RUN_ID ?? '',
    runAttempt: Number(env.GITHUB_RUN_ATTEMPT) || 1,
    job: env.GITHUB_JOB ?? null,
    ref: env.GITHUB_REF ?? '',
    sha: env.GITHUB_SHA?.toLowerCase() ?? null,
    event: env.GITHUB_EVENT_NAME ?? '',
    platform: { os: env.RUNNER_OS ?? 'other', arch: env.RUNNER_ARCH ?? 'other' },
    runnerImage: env.ImageVersion ?? null,
    temp: env.RUNNER_TEMP ?? tmpdir(),
    pull:
      typeof pull?.number === 'number'
        ? {
            number: pull.number,
            headSha: text(pull.head?.sha) ?? '',
            // A head repository that is gone was not this one.
            fromFork: headRepository?.toLowerCase() !== repository.toLowerCase(),
          }
        : null,
  };
}
