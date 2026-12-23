# ADR 0002: Build in strict TypeScript on Node 24 as a pnpm workspace

- Status: Accepted
- Date: 2026-12-21
- Deciders: Maulik Gupta

## Context

flakeverdict ships as a CLI on npm and as a JavaScript GitHub Action. JavaScript actions now run on Node 24 because GitHub removed Node 20 from Actions runners in September 2026. The maintainer already works in TypeScript, pnpm, Vitest, Biome and esbuild, and has published an npm CLI before.

## Options considered

| Option | Pros | Cons |
| --- | --- | --- |
| TypeScript, pnpm workspace, Vitest, Biome, esbuild | One language for core, CLI and Action; fast toolchain; familiar | Node start-up time for the CLI |
| Go single binary | Fast start-up, easy distribution | A Docker or composite Action; slower to build here; second language |
| Rust single binary | Speed | Same as Go, and more effort for a text-processing tool |

## Decision

Strict TypeScript (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) on Node 24, in a pnpm workspace with `packages/core`, `packages/cli` and `action/`. Vitest for tests, Biome for lint and format, esbuild to bundle the CLI and the Action into single files. Exact versions are chosen from current documentation in Phase 0.

## Consequences

The core stays a pure library with near-zero runtime dependencies so both bundles stay small. CLI start-up time is measured and published rather than assumed.
