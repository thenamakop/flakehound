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
  /** For all reads together (design 10.4). */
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
    if (size > most) throw new ApiError(`the download is over ${most} bytes`, 'other');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export function githubApi({ url, token, budgetMs, fetch, now }: ApiOptions) {
  const deadline = AbortSignal.timeout(budgetMs);
  /** How far GitHub's clock is ahead of the runner's. */
  let ahead = 0;

  async function send(target: string, headers: Record<string, string>): Promise<Response> {
    const response = await fetch(target, { headers, redirect: 'manual', signal: deadline });
    const date = Date.parse(response.headers.get('date') ?? '');
    if (!Number.isNaN(date) && 'authorization' in headers) ahead = date - now();
    return response;
  }

  const api = (path: string) =>
    send(`${url}${path}`, {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'user-agent': 'flakehound',
      'x-github-api-version': '2022-11-28',
    });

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
    try {
      return await within(work(), deadline);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if ((error as Error).name === 'TimeoutError') {
        throw new ApiError(`GitHub took more than ${budgetMs / 1000} s`, 'timeout');
      }
      throw new ApiError('GitHub could not be reached', 'other');
    }
  }

  return {
    githubNow: (): number => now() + ahead,

    get: <T>(path: string): Promise<T> =>
      guarded(async () => {
        const response = await api(path);
        if (response.status !== 200) throw await refused(response);
        return (await response.json()) as T;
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
