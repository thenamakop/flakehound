// The GitHub API client: where the token goes, how errors are named, and the time limit.
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, test } from 'vitest';
import { ApiError, githubApi } from './api.js';

interface Seen {
  url: string;
  authorization: string | null;
}

function client(respond: (url: string) => Response | Promise<Response>, budgetMs = 10_000) {
  const seen: Seen[] = [];
  const api = githubApi({
    url: 'https://api.test',
    token: 'secret-token',
    budgetMs,
    now: () => Date.parse('2026-12-24T12:00:00Z'),
    async fetch(input, init) {
      seen.push({
        url: String(input),
        authorization: new Headers(init?.headers).get('authorization'),
      });
      const signal = init?.signal as AbortSignal;
      signal.throwIfAborted();
      return respond(String(input));
    },
  });
  return { api, seen };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

const failure = async (promise: Promise<unknown>): Promise<ApiError> => {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
};

test('sends the token to the API', async () => {
  const { api, seen } = client(() => json({ a: 1 }));
  expect(await api.get('/repos/o/r')).toEqual({ a: 1 });
  expect(seen).toEqual([
    { url: 'https://api.test/repos/o/r', authorization: 'Bearer secret-token' },
  ]);
});

test('does not send the token to where a download is redirected', async () => {
  const { api, seen } = client((url) =>
    url.startsWith('https://api.test')
      ? new Response(null, { status: 302, headers: { location: 'https://blob.test/x?sig=abc' } })
      : new Response('bytes'),
  );
  expect((await api.download('/a/zip', 100)).toString()).toBe('bytes');
  expect(seen.map((s) => s.authorization)).toEqual(['Bearer secret-token', null]);
});

test('a redirect of another request is not followed', async () => {
  // Real servers, because only the real fetch follows a redirect.
  const reached: string[] = [];
  const listen = async (answer: RequestListener) => {
    const server = createServer(answer);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
  };
  const other = await listen((request, response) => {
    reached.push(request.url ?? '');
    response.end('{}');
  });
  const first = await listen((_request, response) => {
    response.writeHead(301, { location: `${other.url}/moved` }).end();
  });
  try {
    const api = githubApi({ url: first.url, token: 't', budgetMs: 5000, fetch, now: Date.now });
    expect((await failure(api.get('/repos/o/r'))).status).toBe(301);
    expect(reached).toEqual([]);
  } finally {
    first.server.close();
    other.server.close();
  }
});

test('a download over the limit is stopped', async () => {
  const { api } = client((url) =>
    url.startsWith('https://api.test')
      ? new Response(null, { status: 302, headers: { location: 'https://blob.test/x' } })
      : new Response('x'.repeat(101)),
  );
  expect((await failure(api.download('/a/zip', 100))).message).toContain(
    'over the size limit of 100 bytes',
  );
});

test('an error of a download does not show where it went', async () => {
  const { api } = client((url) =>
    url.startsWith('https://api.test')
      ? new Response(null, { status: 302, headers: { location: 'https://blob.test/x?sig=abc' } })
      : new Response('no', { status: 403 }),
  );
  const { message } = await failure(api.download('/a/zip', 100));
  expect(message).not.toContain('sig=abc');
});

test.each([
  ['permission', json({ message: 'Resource not accessible by integration' }, 403)],
  ['rate-limit', json({ message: 'slow' }, 403, { 'x-ratelimit-remaining': '0' })],
  ['rate-limit', json({ message: 'You have exceeded a secondary rate limit' }, 403)],
  ['rate-limit', json({ message: 'slow' }, 429)],
  ['other', json({ message: 'Not Found' }, 404)],
  ['other', new Response('<html>', { status: 502 })],
])('a %s error', async (kind, response) => {
  const { api } = client(() => response.clone());
  expect((await failure(api.get('/x'))).kind).toBe(kind);
});

test('all reads together have one time limit', async () => {
  const { api } = client(() => new Promise<Response>(() => {}), 30);
  expect((await failure(api.get('/x'))).kind).toBe('timeout');
  expect((await failure(api.get('/y'))).kind).toBe('timeout');
});

describe('the time limit counts network time only', () => {
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  // Real time, with 100 ms to spare on either side for a slow machine.
  const slow = async () => {
    await wait(200);
    return json({});
  };

  test('local work between requests does not use it up', async () => {
    const { api } = client(() => json({}), 200);
    await api.get('/x');
    await wait(300);
    await expect(api.get('/y')).resolves.toEqual({});
  });

  test('the time of requests after one another adds up', async () => {
    const { api } = client(slow, 300);
    await api.get('/x');
    expect((await failure(api.get('/y'))).kind).toBe('timeout');
  });

  test('requests at the same time count once', async () => {
    const { api } = client(slow, 300);
    await expect(Promise.all([api.get('/x'), api.get('/y')])).resolves.toHaveLength(2);
  });
});

describe('the clock of GitHub', () => {
  test('is the clock of the runner before any answer', () => {
    expect(client(() => json({})).api.githubNow()).toBe(Date.parse('2026-12-24T12:00:00Z'));
  });

  test('comes from the Date header', async () => {
    const { api } = client(() => json({}, 200, { date: 'Thu, 24 Dec 2026 12:05:00 GMT' }));
    await api.get('/x');
    expect(api.githubNow()).toBe(Date.parse('2026-12-24T12:05:00Z'));
  });
});
