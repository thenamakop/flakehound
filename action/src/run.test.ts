import { describe, expect, test } from 'vitest';
import { run } from './run.js';
import { fakeRunner } from './testing.js';

describe('before any work', () => {
  test('a wrong input fails the step and names the input', async () => {
    const runner = fakeRunner({ mode: 'gat' });
    expect(await run(runner.env, runner.deps)).toBe(2);
    expect(runner.errors).toEqual([expect.stringContaining('input mode must be')]);
  });

  test('pull_request_target stops with a warning and analyzes nothing', async () => {
    const runner = fakeRunner({ reports: '*.xml' }, { GITHUB_EVENT_NAME: 'pull_request_target' });
    expect(await run(runner.env, runner.deps)).toBe(0);
    expect(runner.warnings).toEqual([expect.stringContaining('this event is not supported')]);
    expect(runner.uploads).toEqual([]);
    expect(runner.requests).toEqual([]);
    expect(runner.summary()).toBe('');
  });

  test('pull_request_target fails a gate step', async () => {
    const runner = fakeRunner(
      { mode: 'gate', reports: '*.xml' },
      { GITHUB_EVENT_NAME: 'pull_request_target' },
    );
    expect(await run(runner.env, runner.deps)).toBe(2);
    expect(runner.warnings).toEqual([expect.stringContaining('this event is not supported')]);
  });

  test.each(['full', 'collect'])('mode %s needs reports', async (mode) => {
    const runner = fakeRunner({ mode });
    expect(await run(runner.env, runner.deps)).toBe(2);
    expect(runner.errors).toEqual([expect.stringContaining('input reports is missing')]);
  });
});
