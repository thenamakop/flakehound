# ADR 0015: Download artifacts through the REST API and read the zip ourselves

- Status: Accepted
- Date: 2026-12-24
- Deciders: Maulik Gupta

## Context

The Action downloads history artifacts of other workflow runs. Artifacts are input that must be read safely: only files with expected names, never written to a path taken from the zip, and with the bytes counted while unzipping ([section 9.2](../designs/detection-model.md#92-reading-files-safely)).

GitHub's library, `@actions/artifact` 6.3.1, can download from another run. It unpacks every entry of the zip to disk under the name in the zip, and has no limit on the size.

Uploading is only possible through that library, which talks to a service of the runner. There is no REST endpoint for it.

## Options considered

| Option | Pros | Cons |
| --- | --- | --- |
| Download with `@actions/artifact` | Supported, no code of our own | Writes whatever the zip holds; a small zip can fill the disk |
| Download through the REST API and read the zip with `node:zlib` | Only expected names, read into memory with a limit | About 80 lines to read the zip format |
| Add a zip library | Less code of our own | Another dependency that reads untrusted input |

## Decision

Artifacts are listed and downloaded through the REST API, and read by a small reader on `node:zlib`. The library is used for upload only. The other API calls are made with `fetch`, so the Action needs no API client library.

## Consequences

- The token is sent only to the API. The download address that the API answers with gets no token.
- Nothing from an artifact is written to disk.
- The reader handles the zip format that the library writes (stored or deflated, no ZIP64). A change to that format would show as "history unavailable", and never as wrong data.
