# 0111 Page all context candidates for unknown entity URIs

Status: done
Triage: ready-for-agent
Priority: high
Subsystem: assistant
Spec: [0098](0098-home-simulator-harness-tuning-spec.md#revision-2026-12-09-rewritten-avatar-support-scenario)
Depends on: 0110

## Context

The final candidate and baseline both scored 0/3 on `household-residents`
([evaluation](../docs/evaluations/home-simulator-tool-use.md#confirmation-baseline-versus-final-candidate)).
The model guessed a `get_context` `entity_uri`; its corrective candidates
covered only the first 50 entities. It then guessed ontology terms, got an
empty SELECT and claimed no residents were registered.

A local probe at the evening checkpoint found 133 context entities over three
pages (50, 50, 33). Sam is entity 115 and household `walking-v1` is entity 132.
The unfiltered listing supports `offset` paging and includes entity `types`;
the assistant adapter currently fetches only offset 0. Raising its candidate
character budget alone would not reveal later pages. The household's
`app:hasResident` property links it to Sam.

This ticket targets the earlier rejected-`get_context` path only. Vocabulary
feedback on empty `query_ontology` results is a separate, unselected
intervention; see the
[ontology feedback research](../docs/evaluations/ontology-empty-result-vocabulary-feedback.md).

## Scope

In the Pi-facing Home Simulator adapter
(`apps/server/src/assistant/harness/homeSimulator.ts`), extend the existing
0108 candidate feedback for an `entity_uri` rejected as not present:

- Page the unfiltered context listing with `limit: 50` and `next_offset`, up
  to a fixed cap of eight pages (400 entities). Use a generic, deterministic
  type-diverse selection within a 12,000-character feedback budget, including
  candidate and summary fields. Prefer low-count type groups before adding
  repeated candidates from common groups, with stable type-IRI tie-breaking.
  Do not hard-code `Person`, `Household`, `Home` or any other type; include
  untyped entities and preserve the returned type IRIs.
- Make candidate omissions and listing coverage explicit, with a copyable
  route to continue through the ordinary `get_context` offset pages.
- Keep the bridge, Home Simulator MCP, ontology behavior and successful
  `get_context` behavior unchanged.

## Acceptance Criteria

- When `get_context` rejects an `entity_uri` as not present, the adapter
  follows unfiltered listing pages until `has_more` is false or the fixed page
  cap of eight pages is reached. It validates `next_offset` to prevent loops
  or skipped pages. Page size and the existing candidate budget remain
  bounded.
- Candidates are selected deterministically across the types actually
  returned by the listing, including an untyped group. No type-name allow-list
  is used. Each URI appears at most once; candidates retain their bounded
  `uri`, `label` and `types` so the model can copy the exact URI and see why
  it may be relevant.
- When the full candidate set fits, it is returned. Otherwise the bounded
  result is type-diverse and reports total/listed candidates, per-type
  included and omitted counts, and a continuation instruction to omit
  `entity_uri` and page the ordinary listing by `offset`/`next_offset`.
- The complete feedback JSON, including candidates and omission metadata,
  stays within 12,000 characters; the budget is not increased.
  `candidates_truncated` and a separate listing-completeness field distinguish
  output omissions from an incomplete scan. Counts for multi-typed entities
  are per type membership, not additive totals.
- If the page cap is reached or a later page cannot be fetched, the response
  says the candidate scan is incomplete and does not imply that omitted
  entities are absent. A failure to fetch the first listing page preserves
  the original refusal. Other `get_context` refusals remain unchanged.
- Behavior tests through the public tool interface with the fake bridge cover:
  - a candidate on the last page being surfaced;
  - multiple unrelated type IRIs, an untyped entity and a multiply typed
    entity, with no duplicate URI and no hard-coded class names;
  - a large common type with rare types later in the listing, correct
    per-type omission counts and a result within budget;
  - invalid or repeated offsets, the page cap, and a later-page failure being
    explicit while preserving usable earlier candidates;
  - first-page failure, non-"not present" refusals, successful entity reads
    and ordinary paged listings remaining unchanged.
- A local real-replay check (without a model call) confirms that rejecting
  `entity_uri: "home"` returns candidates for Sam and `walking-v1` within the
  feedback budget.
- The `get_context` tool description and `apps/server/README.md` explain the
  typed candidate feedback, its possible truncation and the offset route.
- `pnpm test`, `pnpm typecheck` and `pnpm build` pass.

## Agent Notes

- 2026-12-09: Ticket scoped to generic, bounded context-candidate recovery.
  The local replay confirms that the relevant entities are on later pages;
  no Home Simulator model evaluation or Azure call was made. Ontology
  vocabulary feedback remains out of scope.
- 2026-12-09: Done. A "not present" `entity_uri` refusal now pages the
  unfiltered listing (`limit: 50`, `next_offset` must equal offset plus page
  length) up to eight pages. Candidates carry `uri`, `label` and bounded type
  IRIs; when all do not fit, a round-robin over type groups (untyped included,
  rarest first, type-IRI tie-break) fills the unchanged 12,000-character
  budget, measured on the whole feedback JSON. `candidates_truncated`,
  `included_candidates`, per-membership `type_counts` and a `continuation`
  report omissions; `listing_complete: false` with
  `listing_incomplete_reason` (and `listing_next_offset`) reports a page cap,
  unusable offset or failed later page while keeping earlier candidates. A
  failed first page keeps the original refusal. Local real-replay check
  (fresh `avatar-support` session, loopback bridge, adapter called directly,
  no model or cloud call): `entity_uri: "home"` listed 133 entities and
  returned 33 type-diverse candidates, including `resource/sam` (Person,
  AssistedResident) and `resource/walking-v1` (Household), in 11,964
  characters. The context listing is static, so the check ran at the
  session-start clock rather than the evening checkpoint. Tool description
  and `apps/server/README.md` updated; bridge, MCP and ontology unchanged.

- 2026-12-09: Azure confirmation (3 repetitions per checkpoint, 128 recorded
  provider contexts) scored 37/45, the same as 0108–0110. Every
  household-residents run recovered from a guessed `entity_uri` by copying
  Sam's URI from the candidates. All three then claimed nobody was home from
  the living-room sensor alone, so the rubric still fails 0/3 with a new
  unsupported presence claim. Not promoted on task success; see the
  [evaluation](../docs/evaluations/home-simulator-tool-use.md#confirmation-context-candidates-0111).
