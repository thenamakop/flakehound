// A runner for the tests: its environment, and everything the step said, sent and uploaded.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import archiver from 'archiver';
import type { Deps } from './run.js';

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
      uploads.push({ name, files: Object.fromEntries(read), retentionDays });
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
