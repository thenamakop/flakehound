// The entry point of the Action.
import { DefaultArtifactClient } from '@actions/artifact';
import * as core from '@actions/core';
import { run } from './run.js';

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
  async upload(name, files, folder, retentionDays) {
    await new DefaultArtifactClient().uploadArtifact(name, files, folder, { retentionDays });
  },
  now: Date.now,
});
