# ADR 0001: Vendor Aster as a pinned snapshot

- **Status:** Accepted
- **Date:** 2026-10-02

## Context

Sodalis needs a functioning browser desktop foundation before it can validate
assistant integration. Aster already supplies the shell, windows, apps,
virtual storage, sandboxed web apps, settings, accessibility controls, and
browser tests. Rebuilding those systems would delay the first vertical slice.

## Decision

Vendor Aster's source snapshot under `apps/desktop/public/aster/`, initially
pinned to upstream commit
`c61c1d1db7fc8de4717becc2d0dab108512520a4`. Serve its multi-file `index.html`
under `/aster/`. Preserve its MIT license, notices, and tests. Keep
Sodalis-specific behavior in the outer desktop app and the `DesktopHost`
adapter. Run upstream tests against a temporary copy because the smoke runner
updates a tracked report file.

The host prevents retaining Aster's `src/win32/examples/pad.exe` fixture. Keep
a minimal local patch that removes the Pad demo, its source, and fixture-
dependent tests; omit the executable from the service-worker precache and
increment the cache revision to purge any stale HTML fallback at that path.
Do not attempt to bypass the host restriction.

Also normalize non-`Error` startup rejections before Aster's boot-error screen
reads their message. Bump the service-worker cache revision when applying the
patch so clients do not continue running the older failure handler.

## Local compatibility patches

- `src/shell.js` leaves a clean desktop empty instead of opening File Explorer;
  explicit startup-app preferences and restored sessions remain in effect.
- `src/visual-profiles.css` passes pointer events through unused space in the
  Windows File Explorer tab strip while keeping its tab buttons interactive,
  preserving access to the underlying window-drag handler.
- `src/apps-tools.js` exposes explicit list/create/update methods on the
  singleton Calendar window. These use its existing in-memory event list and
  save path, return only calendar fields, and reject stale edit revisions.
  Sodalis calls them only through `packages/desktop-host`; this does not
  expose Aster DOM or storage to the assistant.
  The local Calendar form and agenda also retain and display optional end
  date/time, location and participants; editing preserves existing event data.
- `src/apps-system.js` preserves and validates these optional Calendar fields
  when importing a backup, before changing stored data.
- `sw.js` cache revisions are bumped when these vendored assets change.

## Consequences

- Aster is immediately usable and independently testable.
- Upstream changes are explicit snapshot updates rather than a runtime
  dependency or uncontrolled fork.
- Updates require reviewing upstream changes and bundled third-party
  components, then rerunning the baseline.
- The Pad fixture-dependent demo and tests are removed from this snapshot.
- Aster startup failures with null/non-`Error` rejection values produce a
  visible retry screen instead of throwing a second TypeError in the failure
  handler.
- Local Aster patches must be documented and kept minimal; re-evaluate this
  compatibility patch when updating the pinned upstream snapshot.
