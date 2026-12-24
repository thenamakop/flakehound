// The one comment of a workflow job on a pull request (design 9.5 and 11.6).
import { createHash } from 'node:crypto';
import { type Api, ApiError } from './api.js';
import type { Context } from './context.js';

/** Two workflows on one pull request keep two comments. The environment is not part of it. */
export const marker = ({ workflow, job }: Context): string =>
  `<!-- flakeverdict:v1 ${createHash('sha256')
    .update(JSON.stringify([workflow, job]))
    .digest('hex')
    .slice(0, 12)} -->`;

/** More comments than this are not looked through. */
const PAGES = 10;

const QUERY = `query ($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      comments(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { fullDatabaseId body viewerDidAuthor }
      }
    }
  }
}`;

interface Comment {
  fullDatabaseId: string;
  body: string;
  viewerDidAuthor: boolean;
}

interface Page {
  repository: {
    pullRequest: {
      comments: { pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: Comment[] };
    };
  };
}

/** The comment with the marker that the token's own account wrote. Anyone can write the marker. */
async function ownComment(api: Api, context: Context, mark: string): Promise<Comment | null> {
  const [owner, name] = context.repository.split('/');
  let after: string | null = null;
  for (let page = 0; page < PAGES; page++) {
    const data: Page = await api.query<Page>(context.graphqlUrl, QUERY, {
      owner,
      name,
      number: context.pull?.number,
      after,
    });
    const { nodes, pageInfo } = data.repository.pullRequest.comments;
    const found = nodes.find((c) => c.viewerDidAuthor && c.body.startsWith(mark));
    if (found) return found;
    if (!pageInfo.hasNextPage) break;
    after = pageInfo.endCursor;
  }
  return null;
}

/** The commit that the comment names, so that a failed update can say what is out of date. */
const commitLine = /^commit ([0-9a-f]{7}), /m;

/**
 * Writes the text to the comment, or a new comment when `create` is true. Returns what the summary
 * has to say when that was not possible.
 */
export async function writeComment(
  api: Api,
  context: Context,
  { text, create }: { text: string; create: boolean },
): Promise<string | null> {
  if (!context.pull) return null;
  if (context.pull.fromFork) {
    return 'no comment: a pull request from a fork gets a read-only token, so this summary is all';
  }
  const mark = marker(context);
  const body = `${mark}\n${text}`;
  const comments = `/repos/${context.repository}/issues`;
  let old: Comment | null = null;
  let looked = false;
  try {
    old = await ownComment(api, context, mark);
    looked = true;
    if (old) {
      await api.write('PATCH', `${comments}/comments/${Number(old.fullDatabaseId)}`, { body });
    } else if (create) {
      await api.write('POST', `${comments}/${context.pull.number}/comments`, { body });
    }
    return null;
  } catch (error) {
    // Whatever went wrong, the summary still has to be written.
    const denied = error instanceof ApiError && error.kind === 'permission';
    const reason = denied ? 'add pull-requests: write' : (error as Error).message;
    if (!old && looked) return `no pull request comment: ${reason}`;
    if (!old) {
      return `no pull request comment: ${reason}. It was not looked up, so an older one may be out of date`;
    }
    const commit = commitLine.exec(old.body)?.[1];
    return `**the pull request comment could not be updated; it still describes ${commit ? `commit ${commit}` : 'an earlier commit'}** (${reason})`;
  }
}
