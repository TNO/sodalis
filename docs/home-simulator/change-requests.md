# Home Simulator change requests

The Home Simulator and its MCP tools are owned separately from Sodalis.
Sodalis does not change them and opens no issues in their repository. This
note records what Sodalis would ask for, so the owners can pick it up when
convenient. Observations refer to Home Simulator commit `2f84f6c`.

Background: [spec 0098, revision 2026-12-09](../../TASKS/0098-home-simulator-harness-tuning-spec.md#revision-2026-12-09-rewritten-avatar-support-scenario)
and [ticket 0104](../../TASKS/0104-generate-home-simulator-dataset-on-start.md).

## CR-1: Reuse an identical dataset without a new job directory

### Motivation

Sodalis calls `generate_dataset` on every simulator-mode start, because a
scenario can be rewritten under the same name and the dataset metadata cannot
tell the revisions apart (see CR-2). Today each call:

- starts a worker and spends about 20 seconds for `avatar-support`;
- writes a new `output/datasets/job-<random>/` directory plus a job snapshot
  and log, even when the result registers under an existing dataset ID.
  Registration keeps the first path, so later directories are never used;
- fails with `Conflicting dataset ID/content` if regeneration is not
  reproducible.

### Proposed contract

- `generate_dataset` (coordinator role) determines the dataset ID from the
  validated plan before generating. If a complete dataset with that ID is
  already registered, it returns a job that is immediately `completed`, with
  `result.dataset_id` set to the existing ID and an indicator such as
  `result.reused: true`, and writes no dataset directory.
- Otherwise behaviour is unchanged.

### Acceptance examples

- Given `avatar-support` was generated once as `dataset-63277a1f9c35bd64`, a
  second `generate_dataset {scenario_id: "avatar-support"}` returns, on its
  first `get_job`, `status: "completed"` and
  `result.dataset_id: "dataset-63277a1f9c35bd64"` within a second, and
  `output/datasets/` gains no directory.
- After the scenario file changes, the same call generates and returns a
  different dataset ID; the old dataset stays registered.

## CR-2: Scenario revision in dataset metadata

### Motivation

`get_scenario` and `list_scenarios` already return a `revision` (SHA-256 of the
scenario file), and `generate_dataset` accepts `expected_revision`. Registered
datasets, however, record only `metadata.plan` (the scenario ID), so a client
cannot tell whether a registered dataset came from the current scenario
definition. This is how Sodalis replayed a stale two-person dataset after
`avatar-support` was rewritten for one resident.

### Proposed contract

Dataset metadata, as returned by `list_datasets`, `register_dataset` and a
completed job's `result`, gains `scenario_revision`: the `revision` of the
scenario the dataset was generated from.

### Acceptance examples

- Generating `avatar-support` at revision `R1` yields a dataset whose
  `metadata.scenario_revision` is `R1`, equal to the `revision` that
  `list_scenarios` returns for `avatar-support`.
- After the scenario is edited (revision `R2`), `list_datasets` still lists the
  earlier dataset with `scenario_revision: "R1"`, so a client can see that it is
  stale without regenerating.

## CR-3: Explicit appliance on/off state

### Motivation

The `stove-power` and `tv-power` sensors report only watts (`Power`, every
5 minutes): the stove reads 0 or 1500 W, the TV 1 W in standby and 80 W when
on. Nothing in the data or ontology says what counts as "on", so "is the TV
on?" depends on interpretation. Sodalis derives a generic state itself (0 W
`off`, under 5 W `standby`, 5 W or more `on`; see spec 0098) and labels it as
its own interpretation. A state from the simulator would be better grounded.

### Proposed contract

Either:

- a second property on power-plug sensors, for example `ApplianceOn`
  (boolean, emitted on change with `appliance_on`/`appliance_off` event
  types), generated from the same simulated appliance state as the wattage; or
- per-appliance thresholds in the ontology (for example `standbyBelowWatt` and
  `onFromWatt` on the target appliance), readable through `get_context` and
  `query_ontology`.

### Acceptance examples

- On 2025-02-15 at 20:15Z in `avatar-support`, the TV's latest state is on
  (80 W since 19:10 local) and the stove's is off (0 W).
- At 18:00 local the same day the stove is on (1500 W during the 17:30–18:35
  lapse).
- A TV reading of 1 W is reported as standby or off, never on.

## CR-4: Wall-clock-aligned, real-time simulation

### Motivation

Sodalis needs a simulated household whose clock follows the current local date
and time. The existing replay opens on an immutable historical dataset and
advances through acknowledged interaction batches; `open_session` has no
start-time option and the exposed tools have no wall-clock synchronization
or arbitrary clock-seek operation. Merely substituting the wall clock in
Sodalis would misrepresent historical observations and agenda entries as
current.

### Proposed contract

Provide an explicit real-time simulation mode that aligns the scenario to a
specified current instant and household timezone, advances with elapsed real
time, and makes observations, weather and agenda consistently available at
that same simulation clock. Distinguish generated synthetic dates from their
original source dates, and define daylight-saving transitions, restart and
end-of-scenario behavior. Preserve the existing deterministic replay mode.

### Acceptance examples

- On startup, the reported simulation instant corresponds to the current
  instant and its configured household timezone.
- After one minute of real time, the clock and available observations advance
  by one minute without an operator acknowledging an interaction batch.
- Sensor and agenda queries use the same clock, never return future data, and
  do not label unrelated historical records as present-day observations.
- Existing fixed-date replays remain reproducible and unchanged.

## CR-5: Fridge-door and kitchen-presence simulation

The entity catalogue and advertised situation types inspected for recording
task 0121 did not expose a fridge-door state or kitchen-wide occupancy.
Sodalis cannot infer either from unrelated sensors. Provide explicit,
timestamped fridge open/closed and kitchen occupied/unoccupied states, with
scriptable transitions and source identities, so a client can start, defer,
and cancel a delayed warning. State and replay timestamps must share the same
simulation clock. Until then Sodalis's optional recording fixture is
synthetic and separate from the simulator.
