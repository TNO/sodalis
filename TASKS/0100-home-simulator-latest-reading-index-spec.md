# 0100 Spec: Incremental latest readings and grounded sensor identifiers

Status: done
Type: spec
Triage: ready-for-agent
Priority: high
Subsystem: assistant, home-simulator bridge
Depends on: 0099
Tickets: [0101](0101-bridge-latest-reading-index.md),
[0102](0102-assistant-latest-readings-from-index.md),
[0103](0103-document-latest-reading-index.md)

## Problem Statement

Candidate 3 of the first tuning cycle
([evaluation](../docs/evaluations/home-simulator-tool-use.md)) answers
`latest=true` by re-reading the replay's sensor history on every call: up to
eight 250-event pages through the bridge, inside the 4-second tool timeout.
An empty filtered lookup triggers a second, unfiltered scan to build source
feedback. Cost grows with replay length, and long replays fail with
`incomplete` instead of answering. The avatar-support replay is dominated by
temperature and humidity (2,959 events each) while the door has 76 events,
so most scanned data is irrelevant.

The replay is already consumed incrementally: `pnpm home-simulator:advance`
reads every `next_interaction_batch` page, then discards the events before
`acknowledge_batch`. Nothing Sodalis-side retains what has been observed.

The model also guesses sensor identifiers (for example a wrong URI and a
`status` property for the front door) instead of resolving them. The static
context already links each target to its sensor and observed property; a
single local `query_ontology` SELECT returns the exact `sensor_uri` and
property used in events (verified on dataset `job-5bb9a94f…`).

## Solution

1. **Latest-reading index in the bridge.** The long-lived host bridge, which
   already owns the session-bound avatar connection, keeps an in-memory index:
   the latest reading per (`sensor_uri`, `property`) and the replay cursor up
   to which it is complete. It catches up only on events newer than its
   cursor, using `query_sensor_data`'s `after_sequence` cursor bounded by the
   session clock. History is read once per bridge lifetime; afterwards only
   events newly made visible by an advance are read. The bridge serves a
   read-only snapshot at a new `GET /observations/latest` endpoint.
2. **Assistant tool uses the index.** `query_sensor_data` with `latest=true`
   and empty-lookup source feedback read one snapshot instead of scanning.
   The host-side scan code is deleted.
3. **Grounded identifiers.** Tool descriptions direct the model to obtain
   exact identifiers from the index (unfiltered `latest=true`) or from
   `query_ontology` with a documented target → sensor → property query,
   never by guessing. Empty-lookup feedback lists the complete set of observed
   sources at the conversation clock.

The Home Simulator and its MCP tools stay unchanged. The assistant keeps the
same five read-only tools (ADR 0009); the advance script stays operator-only.

## Why the bridge tails `query_sensor_data` instead of consuming batches

`next_interaction_batch`/`acknowledge_batch` move the replay clock; they are
the operator's advance mechanism and must stay unreachable from the
assistant-facing bridge. The advance script is a separate short-lived process,
so folding batches there would require a shared file plus a consistency
protocol between two processes, and a rebuild path for sessions advanced
before this change. Tailing with `after_sequence` gives the same incremental
property with a single owner, no persisted state, and automatic recovery on
bridge restart (one catch-up).

Correctness of tailing: the simulator assigns `sequence` in `received_at`
(availability) order and `query_sensor_data` returns exactly the events with
availability ≤ the session clock. Every event that becomes visible later has
a greater sequence than every event visible now, so a cursor never skips an
event. Late measurements are handled because selection uses the measurement
`timestamp`, not arrival order.

## Interface: `GET /observations/latest` (bridge)

Response 200:

```json
{
  "simulationTime": "<exact get_session simulation_time the index is complete at>",
  "readings": [{ "...event payload...": "", "sequence": 123 }],
  "truncated": false
}
```

- `readings`: one event per (`sensor_uri`, `property`) with the greatest
  measurement `timestamp` (microsecond precision, offset aware), ties broken
  by greater `sequence`; payload fields are passed through unchanged plus
  `sequence`. Sorted by `sensor_uri`, then `property`.
- At most 500 readings; `truncated: true` when more sources exist.
- 503 `{ "error": "unavailable" }` when the avatar child is down or catch-up
  fails. 503 `{ "error": "catching_up" }` when catch-up has not finished
  within 2,500 ms of the request (it keeps running in the background). Method
  other than GET: 405, as for `/clock`.
- Read-only: derived solely from `query_sensor_data` results the avatar role
  can already read at the current clock.

Index behavior (implementation, observable through the endpoint):

- On each request: read the clock with `get_session`; if the index is
  complete at that clock, answer immediately; otherwise catch up with
  `query_sensor_data {end: clock, after_sequence: cursor, limit: 1000}`,
  following `next_after_sequence` while `has_more`.
- Validate each page: `through` equals the requested clock, sequences are
  safe integers strictly increasing above the cursor, and
  `next_after_sequence` equals the last sequence when `has_more`. A malformed
  event (non-string `sensor_uri`/`target_uri`/`property`, invalid timestamp,
  missing sequence) fails the catch-up. Fold and advance the cursor per
  validated page, so progress survives a failure or an abandoned request.
- One catch-up at a time; concurrent requests share it and then re-check the
  clock.
- A clock earlier than the index clock (different session state) resets the
  index and rebuilds.
- Warm-up: start a catch-up in the background at bridge start and on each
  `/clock` request (each conversation reads `/clock` first), without delaying
  those responses or failing them on catch-up errors.

## Interface: assistant `query_sensor_data`

- `latest=true` accepts `sensor_uri`, `property`, `limit`, and `end` only when
  not earlier than the conversation clock. `start`, `after_sequence`, or an
  earlier `end` return `invalid_arguments` explaining that latest readings are
  at the replay clock and past windows use history without `latest`.
- The tool reads one snapshot. If its `simulationTime` differs from the
  conversation's clock, return `incomplete` ("The replay advanced during this
  conversation; ask again for the latest readings."), never newer data.
  A truncated snapshot with no match also yields `incomplete`; matched
  results from a truncated snapshot carry `truncated: true`.
- A `catching_up` bridge reply yields `incomplete` with `retryable: true`
  ("Latest readings are still being indexed; retry the same call."). The
  shared tool runner does not cache results marked `retryable: true`, so an
  identical retry reaches the bridge again; per-workflow call and time caps
  still bound retries. Timeouts and all other results stay cached as today.
- Otherwise filter by exact `sensor_uri`/`property`, apply `limit` (default
  50), bound the result as today, and return `status` `ok`/`no_data`,
  `through` = clock, `selection: "latest_per_sensor_property"`.
- Empty filtered lookups (latest or history) attach `source_feedback` from one
  snapshot: `scope` "Sensors and properties observed up to the replay clock;
  not a declared device inventory.", `complete` (true unless snapshot
  truncated or more than 8 sources), `filter_observation`
  (`observed`/`not_observed`, or `unknown` when the snapshot is unusable or
  at another clock; then `complete: false` and `sources: []`, so sources first
  observed after the conversation clock never leak), `sources` (≤ 8 of
  `sensor_uri`, `target_uri`,
  `property`, those sharing the requested `sensor_uri` or `property` first).
  The 16,000-character combined bound stays.
- History without `latest` is unchanged.
- Descriptions: never guess `sensor_uri`/`property`; obtain them from
  `latest=true` without filters (every observed sensor/property with its
  `target_uri`), or `query_ontology`. The `query_ontology` description gives
  this template, which returns event-compatible `sensor_uri` and `property`
  values (verified against dataset `job-5bb9a94f…`: e.g. Voordeur →
  `…/apartment-v1/door`, `DoorOpen`); labels may be Dutch:

  ```sparql
  PREFIX app: <https://example.org/regiodeal/app/>
  PREFIX sosa: <http://www.w3.org/ns/sosa/>
  PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
  SELECT ?target ?label ?sensor_uri ?property WHERE {
    ?binding app:device ?sensor_uri ; app:target ?target .
    ?sensor_uri sosa:observes ?observed .
    BIND(STRAFTER(STR(?observed), STR(app:)) AS ?property)
    OPTIONAL { ?target rdfs:label ?label }
  }
  ```

## Testing Decisions

- Bridge: behavior tests at the HTTP interface with the fake stdio MCP server
  fixture (extended to serve paged sensor events and an advancing clock):
  latest-per-source selection with a delayed reading, incremental catch-up
  reads only events after the cursor across an advance, validation failure
  yields 503, and the endpoint never returns events beyond the clock.
- Bridge: a catch-up slower than 2,500 ms returns `catching_up`, and a later
  request completes from the progress already made.
- Server: extend existing fake-bridge tool tests: latest from snapshot,
  clock mismatch → `incomplete` and feedback without sources, rejected window
  arguments, truncation propagation, source feedback from one snapshot, and a
  `catching_up` reply retried by an identical call reaching the bridge again.
  Remove tests that only covered the deleted scan.
- Local, no-cloud check that the `query_ontology` template returns rows
  through the real Home Simulator (live test, self-skipping).
- Run `pnpm test`, `pnpm typecheck`, `pnpm build`. The local live test
  (self-skipping without `HOME_SIMULATOR_ROOT`, no cloud) may add one
  `/observations/latest` check.
- Measuring task success with Azure is out of scope; any run needs fresh
  explicit consent.

## Out of Scope

- Changes to the Home Simulator or its MCP contracts; upstream issues.
- Advancing from the bridge or exposing batch/ack tools to the assistant.
- Persisting the index, windowed "latest before time T", or a new assistant
  tool.
- Azure evaluation runs.

## Agent Notes

- 2026-11-25: A separately approved tuning ablation under spec 0098 supersedes
  the model-facing discovery descriptions above: sensor identifiers are again
  discovered from events, without offering the ontology template as an
  alternative in tool descriptions. The index, source feedback and runtime
  contracts are unchanged. One exploratory pass scored 8/10 with no unsupported
  absence claims; repeated confirmation is pending fresh consent. See the
  [consolidated evaluation](../docs/evaluations/home-simulator-tool-use.md#follow-up-event-first-discovery-ablation).
- 2026-11-25: Design reviewed by a GPT-6 Luna rubber-duck agent. Addressed:
  bounded `catching_up` wait plus uncached retryable result (blocker: a slow
  catch-up would hit the 4 s tool timeout, which is cached per workflow);
  ontology template now returns the event `property` local name; clock-
  mismatched feedback withholds sources; truncation propagates on matches.
  The reviewer confirmed that `seq` is assigned in availability order, so
  cursor tailing cannot skip events.
- 2026-11-25: Tickets 0101–0103 done. A truncated snapshot without a match
  reports `filter_observation: "unknown"`; the live test checks the ontology
  template. Unmeasured with Azure.
- 2026-11-25: Final code review fixed two findings test-first: the index
  could label readings folded for a newer clock with the older clock (now it
  snapshots only when nothing beyond the complete clock is folded), and an
  oversized unfiltered latest result now returns the whole readings that fit
  with `truncated: true` instead of `incomplete`. The fake MCP fixture now
  writes its state atomically, which removed a load-dependent bridge-test flake.
  `pnpm test`, `pnpm typecheck` and `pnpm build` pass.
