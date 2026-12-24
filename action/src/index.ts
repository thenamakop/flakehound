// The entry point of the Action.
import { DefaultArtifactClient } from '@actions/artifact';
import * as core from '@actions/core';
import { codeAfterError, run } from './run.js';

// An error that nothing caught would end with 1, which `gate` may not choose for a passed test run.
const failed = (error: unknown) => {
  core.warning(`flakeverdict failed: ${(error as Error)?.message ?? error}`);
  process.exit(codeAfterError(process.env));
};
process.on('uncaughtException', failed);
process.on('unhandledRejection', failed);

process.exitCode = await run(process.env, {
  io: {
    info: core.info,
    warn: core.warning,
    error: core.error,
    output: core.setOutput,
    async summary(markdown) {
      await core.summary.addRaw(markdown).write();
    },
  },
  fetch,
  async upload(name, files, folder, retentionDays, raw = false) {
    const options = { retentionDays, ...(raw ? { skipArchive: true } : {}) };
    const sent = await new DefaultArtifactClient().uploadArtifact(name, files, folder, options);
    return sent.id;
  },
  now: Date.now,
});
