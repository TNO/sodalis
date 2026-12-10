# 0104 Generate the Home Simulator dataset on every start

Status: done
Triage: ready-for-agent
Priority: high
Subsystem: home-simulator session, docs
Spec: [0098](0098-home-simulator-harness-tuning-spec.md#revision-2026-12-09-rewritten-avatar-support-scenario)
Depends on: none

## Scope

Replace name-based dataset reuse in `scripts/home-simulator/session.ts` with
generation on every simulator-mode start, as decided in the spec revision.
Sodalis keeps no dataset state. Record the needed upstream Home Simulator
changes as a change-request-style note inside Sodalis.

## Acceptance Criteria

- The session script always calls `generate_dataset` for the configured
  scenario, waits for the job, and opens the replay session on the returned
  dataset ID; registered datasets with the same `metadata.plan` are never
  selected by name. Generation failure still leaves the previous handoff
  untouched and fails the start.
- Behavior tests at the session script's public interface (fake coordinator)
  cover: a stale same-name dataset is not used, and the generated ID is the
  one written to the handoff.
- `docs/development-stack.md` (Home Simulator replay data, live check) and
  any other docs describing reuse are updated, including the per-start
  generation cost.
- A change-request note in Sodalis (for example under
  `docs/home-simulator/`, linked from the development-stack guide) records
  motivation, proposed contract and acceptance examples for: reusing an
  identical dataset without writing a new job directory, the scenario revision
  in dataset metadata, and an explicit appliance on/off state. No upstream
  issue is opened.
- `pnpm test`, `pnpm typecheck`, `pnpm build` pass.

## Agent Notes

- 2026-12-09: `createReplaySession` now always calls `generate_dataset` for
  the configured scenario and opens the session on the job's dataset ID;
  `list_datasets` is no longer consulted. Session tests (fake coordinator)
  cover a stale same-name dataset being ignored, generation on every start,
  the returned ID reaching the handoff and session, and failed generations
  leaving the handoff untouched. `docs/development-stack.md` and the live
  test describe the ~20 s per-start cost and job-directory growth;
  [docs/home-simulator/change-requests.md](../docs/home-simulator/change-requests.md)
  records CR-1 (identical-dataset reuse without new job directories), CR-2
  (`scenario_revision` in dataset metadata) and CR-3 (appliance on/off state).
  No upstream issue was opened and no cloud call or live run was made.
