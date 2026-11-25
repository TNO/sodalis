# 0103 Document the latest-reading index

Status: ready
Triage: ready-for-agent
Priority: medium
Subsystem: documentation
Spec: [0100](0100-home-simulator-latest-reading-index-spec.md)
Depends on: 0101, 0102

## Scope

Update directly related documentation for spec 0100:

- `docs/development-stack.md` bridge section: the new endpoint, warm-up and
  that history is read once per bridge lifetime.
- `apps/server/README.md` Home Simulator tools section: `latest=true`
  semantics, rejected window arguments, identifier discovery.
- `GLOSSARY.md` simulated-home section: **Latest-reading index**.
- `docs/evaluations/home-simulator-tool-use.md`: a short follow-up note that
  the measured candidate-3 scan is superseded by the index, the native
  latest-per-source upstream request is no longer needed, and the change is
  unmeasured with Azure. Do not alter measured results.
- `TASKS/README.md`: index 0100–0103.

## Acceptance Criteria

- Documentation matches implemented behavior; no measured result changes.

## Agent Notes
