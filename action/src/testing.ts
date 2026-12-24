// A runner for the tests: its environment, and everything the step said, sent and uploaded.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import archiver from 'archiver';
import type { Deps } from './run.js';
import type { Run } from './trust.js';

/** A zip, written as a stream as `@actions/artifact` writes it. */
export async function zip(files: Record<string, string>): Promise<Buffer> {
  const archive = archiver('zip', { zlib: { level: 6 } });
  const chunks: Buffer[] = [];
  archive.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise((resolve, reject) => archive.on('end', resolve).on('error', reject));
  for (const [name, content] of Object.entries(files)) archive.append(content, { name });
  await archive.finalize();
  await done;
  return Buffer.concat(chunks);
}

export interface Upload {
  name: string;
  /** By file name. */
  files: Record<string, string>;
  retentionDays: number;
}

export function fakeRunner(inputs: Record<string, string> = {}, variables: NodeJS.ProcessEnv = {}) {
  const env: NodeJS.ProcessEnv = {
    GITHUB_EVENT_NAME: 'push',
    ...variables,
    ...Object.fromEntries(
      Object.entries(inputs).map(([name, value]) => [`INPUT_${name.toUpperCase()}`, value]),
    ),
  };
  const errors: string[] = [];
  const warnings: string[] = [];
  const infos: string[] = [];
  const requests: string[] = [];
  const uploads: Upload[] = [];
  const outputs: Record<string, string> = {};
  let summary = '';
  const deps: Deps = {
    io: {
      info: (message) => void infos.push(message),
      warn: (message) => void warnings.push(message),
      error: (message) => void errors.push(message),
      output: (name, value) => {
        outputs[name] = value;
      },
      async summary(markdown) {
        summary += markdown;
      },
    },
    async fetch(input) {
      requests.push(String(input));
      return new Response('{"message":"Not Found"}', { status: 404 });
    },
    async upload(name, files, _folder, retentionDays) {
      const read = files.map((file) => [basename(file), readFileSync(file, 'utf8')]);
      return uploads.push({ name, files: Object.fromEntries(read), retentionDays });
    },
    now: () => Date.parse('2026-12-24T12:00:00Z'),
  };
  return {
    env,
    deps,
    errors,
    warnings,
    infos,
    requests,
    uploads,
    outputs,
    summary: () => summary,
  };
}

export interface FakeArtifact {
  name: string;
  files: Record<string, string>;
  createdAt?: string;
  expired?: boolean;
}

export interface FakeRun extends Partial<Run> {
  id: number;
  artifacts?: FakeArtifact[];
}

export interface FakeComment {
  id: number;
  body: string;
  /** Written by the account of the token. */
  own: boolean;
}

export interface Repo {
  /** The default branch, the newest commit first. */
  commits?: string[];
  runs?: FakeRun[];
  job?: { started_at: string } | undefined;
  /** The comments of pull request 7. Writing changes them. */
  comments?: FakeComment[];
  /** The files of the repository, by commit and then path. */
  files?: Record<string, Record<string, string>>;
  /** The `Date` header of every answer. Without one, GitHub's clock is not known. */
  date?: string | undefined;
  /** An answer of its own for the paths that match. */
  fail?: (path: string, method?: string) => Response | 'hang' | null;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

export const HEAD = 'ffac537e6cbbf934b08745a378932722df287a53';

/** The parts of GitHub that the Action reads, for `owner/name` `o/r`. */
export function fakeGitHub(repo: Repo) {
  const { commits = [HEAD], runs = [], job, fail, comments = [], files = {}, date } = repo;
  const requests: string[] = [];
  const zips: FakeArtifact[] = [];
  /** As on GitHub, an artifact keeps its id from one listing to the next. */
  const idOf = (artifact: FakeArtifact) => {
    const at = zips.indexOf(artifact);
    return at < 0 ? zips.push(artifact) - 1 : at;
  };
  const whole = (run: FakeRun): Run => ({
    event: 'push',
    head_branch: 'master',
    head_sha: HEAD,
    path: '.github/workflows/ci.yml',
    status: 'completed',
    conclusion: 'success',
    created_at: new Date(Date.UTC(2026, 11, 1) + run.id * 60_000).toISOString(),
    head_repository: { full_name: 'o/r' },
    ...run,
  });

  async function answer(url: URL, init?: RequestInit): Promise<Response> {
    const sent = init?.body ? JSON.parse(String(init.body)) : {};
    if (url.pathname === '/graphql') {
      // Two to a page, so that reading more than one page is tested.
      const at = Number(sent.variables.after ?? 0);
      const nodes = comments.slice(at, at + 2).map((c) => ({
        fullDatabaseId: String(c.id),
        body: c.body,
        viewerDidAuthor: c.own,
      }));
      const pageInfo = { hasNextPage: at + 2 < comments.length, endCursor: String(at + 2) };
      return json({ data: { repository: { pullRequest: { comments: { nodes, pageInfo } } } } });
    }
    if (url.host === 'blob.test') {
      const artifact = zips[Number(url.pathname.slice(1))] as FakeArtifact;
      return new Response(new Uint8Array(await zip(artifact.files)));
    }
    const path = url.pathname.replace('/repos/o/r/', '');
    if (path === 'issues/7/comments' && init?.method === 'POST') {
      comments.push({ id: 100 + comments.length, body: sent.body, own: true });
      return json({}, 201);
    }
    const edited = /^issues\/comments\/(\d+)$/.exec(path);
    if (edited && init?.method === 'PATCH') {
      const comment = comments.find((c) => c.id === Number(edited[1]));
      if (comment) comment.body = sent.body;
      return json({}, comment ? 200 : 404);
    }
    const own = /^actions\/runs\/(\d+)\/artifacts$/.exec(path);
    if (own) {
      const found = runs.find((run) => run.id === Number(own[1]))?.artifacts ?? [];
      // A page of them, as GitHub gives them.
      const size = Number(url.searchParams.get('per_page') ?? 30);
      const from = (Number(url.searchParams.get('page') ?? 1) - 1) * size;
      return json({
        total_count: found.length,
        artifacts: found.slice(from, from + size).map((artifact) => ({
          id: idOf(artifact),
          name: artifact.name,
          expired: artifact.expired ?? false,
          created_at: artifact.createdAt ?? '2026-12-23T00:00:00Z',
        })),
      });
    }
    if (path === 'actions/workflows/ci.yml/runs') {
      const event = url.searchParams.get('event');
      return json({ workflow_runs: runs.map(whole).filter((run) => run.event === event) });
    }
    const download = /^actions\/artifacts\/(\d+)\/zip$/.exec(path);
    if (download) {
      return new Response(null, {
        status: 302,
        headers: { location: `https://blob.test/${download[1]}` },
      });
    }
    if (path === 'commits') return json(commits.slice(0, 100).map((sha) => ({ sha })));
    // The newest commit of a branch, and one commit by its id.
    if (/^commits\/[^/]+$/.test(path)) return json({ sha: commits[0] });
    const commit = /^git\/commits\/(\w+)$/.exec(path)?.[1];
    if (commit && commits.includes(commit)) return json({ sha: commit });
    const file = /^contents\/(.+)$/.exec(path)?.[1];
    const content = file ? files[url.searchParams.get('ref') ?? '']?.[file] : undefined;
    if (content !== undefined) {
      const encoded = Buffer.from(content).toString('base64');
      const size = Buffer.byteLength(content);
      return json({ type: 'file', encoding: 'base64', size, content: encoded });
    }
    const compared = /^compare\/(\w+)\.\.\./.exec(path)?.[1];
    if (compared) return json({ status: commits.includes(compared) ? 'ahead' : 'diverged' });
    if (path.startsWith('actions/jobs/') && job) return json(job);
    return json({ message: 'Not Found' }, 404);
  }

  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    requests.push(url.pathname.replace('/repos/o/r/', '') + url.search);
    const own = fail?.(url.pathname, init?.method);
    if (own === 'hang') return new Promise<Response>(() => {});
    const response = own ?? (await answer(url, init));
    if (date) response.headers.set('date', new Date(date).toUTCString());
    return response;
  }) as typeof fetch;

  return { fetch: fetcher, requests };
}
