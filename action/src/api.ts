// The few calls of the GitHub API that the Action makes. The token goes to the API only, and no
// redirect is followed with it (design 9.5).

export class ApiError extends Error {
  override name = 'ApiError';
  constructor(
    message: string,
    readonly kind: 'permission' | 'rate-limit' | 'timeout' | 'other',
    readonly status: number | null = null,
  ) {
    super(message);
  }
}

export interface ApiOptions {
  url: string;
  token: string;
  /** Of network time, for all requests together (design 10.4). */
  budgetMs: number;
  fetch: typeof fetch;
  now: () => number;
}

/** A request is given up when the signal says so, even if what answers it takes no notice. */
function within<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) stop();
    signal.addEventListener('abort', stop, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

async function bytes(response: Response, most: number): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > most)
      throw new ApiError(`the download is over the size limit of ${most} bytes`, 'other');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** A time limit that runs only while a request is open: local work does not use it up. */
function networkClock(budgetMs: number) {
  const over = new AbortController();
  let left = budgetMs;
  let open = 0;
  let since = 0;
  let timer: NodeJS.Timeout | undefined;
  const stop = () => over.abort(new DOMException('the time limit is over', 'TimeoutError'));
  return {
    signal: over.signal,
    start(): void {
      if (open++ > 0) return;
      since = performance.now();
      if (left <= 0) stop();
      else timer = setTimeout(stop, left);
    },
    end(): void {
      if (--open > 0) return;
      clearTimeout(timer);
      left -= performance.now() - since;
    },
  };
}

export function githubApi({ url, token, budgetMs, fetch, now }: ApiOptions) {
  const clock = networkClock(budgetMs);
  const deadline = clock.signal;
  /** How far GitHub's clock is ahead of the runner's. Null before an answer said so. */
  let ahead: number | null = null;

  async function send(
    target: string,
    headers: Record<string, string>,
    write?: { method: 'POST' | 'PATCH'; body: unknown },
  ): Promise<Response> {
    const response = await fetch(target, {
      headers,
      redirect: 'manual',
      signal: deadline,
      ...(write ? { method: write.method, body: JSON.stringify(write.body) } : {}),
    });
    const date = Date.parse(response.headers.get('date') ?? '');
    if (!Number.isNaN(date) && 'authorization' in headers) ahead = date - now();
    return response;
  }

  const api = (target: string, write?: { method: 'POST' | 'PATCH'; body: unknown }) =>
    send(
      target.startsWith('/') ? `${url}${target}` : target,
      {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'user-agent': 'flakeverdict',
        'x-github-api-version': '2022-11-28',
      },
      write,
    );

  async function refused(response: Response): Promise<ApiError> {
    const { status } = response;
    let said = '';
    try {
      said = String(((await response.json()) as { message?: unknown }).message ?? '');
    } catch {
      // An answer that is not JSON says nothing that helps.
    }
    const limited =
      status === 429 ||
      (status === 403 &&
        (response.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(said)));
    const kind = limited ? 'rate-limit' : status === 403 ? 'permission' : 'other';
    return new ApiError(`GitHub answered ${status} ${said.slice(0, 200)}`.trim(), kind, status);
  }

  /** Every failure leaves here as an `ApiError`, with no address and no token in it. */
  async function guarded<T>(work: () => Promise<T>): Promise<T> {
    clock.start();
    try {
      return await within(work(), deadline);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if ((error as Error).name === 'TimeoutError') {
        throw new ApiError(`GitHub took more than ${budgetMs / 1000} s`, 'timeout');
      }
      throw new ApiError('GitHub could not be reached', 'other');
    } finally {
      clock.end();
    }
  }

  return {
    githubNow: (): number => now() + (ahead ?? 0),
    ahead: (): number | null => ahead,

    get: <T>(path: string): Promise<T> =>
      guarded(async () => {
        const response = await api(path);
        if (response.status !== 200) throw await refused(response);
        return (await response.json()) as T;
      }),

    /** Changes something. */
    write: (method: 'POST' | 'PATCH', path: string, body: unknown): Promise<void> =>
      guarded(async () => {
        const response = await api(path, { method, body });
        if (!response.ok) throw await refused(response);
      }),

    /** A query of the GraphQL API, which answers 200 with errors. */
    query: <T>(address: string, query: string, variables: Record<string, unknown>): Promise<T> =>
      guarded(async () => {
        const response = await api(address, { method: 'POST', body: { query, variables } });
        if (response.status !== 200) throw await refused(response);
        const { data, errors } = (await response.json()) as {
          data?: T;
          errors?: { type?: string; message?: string }[];
        };
        const error = errors?.[0];
        if (error || !data) {
          const said = String(error?.message ?? 'no data').slice(0, 200);
          const denied = error?.type === 'FORBIDDEN' || /not accessible/i.test(said);
          throw new ApiError(`GitHub answered: ${said}`, denied ? 'permission' : 'other');
        }
        return data;
      }),

    /** A file that the API answers with the address of. At most `most` bytes. */
    download: (path: string, most: number): Promise<Buffer> =>
      guarded(async () => {
        const first = await api(path);
        const location = first.headers.get('location');
        if (first.status !== 302 || !location) throw await refused(first);
        // Another host: no token.
        const file = await send(location, {});
        if (file.status !== 200) {
          throw new ApiError(`the download answered ${file.status}`, 'other', file.status);
        }
        return bytes(file, most);
      }),
  };
}

export type Api = ReturnType<typeof githubApi>;
