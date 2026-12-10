# 0112 Spec: Home catalogue and grounded identifiers

Status: ready
Type: spec
Triage: ready-for-agent
Priority: high
Subsystem: assistant
Spec: related to [0098](0098-home-simulator-harness-tuning-spec.md)
Depends on: 0111
Research: [Grounding identifiers in LLM tool use](../docs/evaluations/identifier-grounding-for-tool-use.md),
[Ontology feedback after an empty SELECT](../docs/evaluations/ontology-empty-result-vocabulary-feedback.md)
Tickets: [0113](0113-home-catalogue-in-replay-addendum.md), [0114](0114-ranked-corrective-rejections.md), [0115](0115-ontology-vocabulary-check.md), [0116](0116-agentic-prompt-reminders.md), [0117](0117-measure-home-catalogue-benchmark.md)

## Problem Statement

A resident asks the companion a simple question about the home, such as
"Staat de tv nog aan?" ("Is the TV still on?"). The companion answers that it
cannot read the latest value, although the reading exists.

In the 2026-12-10 live conversation the companion had answered the same
question correctly one turn earlier. In the next turn it rebuilt the sensor
identifier from its own paraphrase (`sensor_tv-power`). The adapter rejected
the guess and listed the correct sensor. The companion then quoted that sensor
and still told the resident that no recent measurement was available.

This is not limited to sensors. Across the live and evaluation audits the
companion invented most `get_context` entity URIs (14 of 18). It invented
every `target_uri`, many sensor URIs, people and ontology classes and
predicates. Seven of ten SPARQL queries returned no rows, because an unknown
class or predicate silently matches nothing.

The tool descriptions tell the model to discover identifiers first.
gpt-4.1-mini often ignores that, and gives up when a rejection lists the right
candidate. The research note shows this is a well-known pattern: instructions
alone do not keep a model's identifiers grounded.

## Solution

The host does the discovery and checks the model's identifiers, instead of
asking the model to discover them.

1. **Home catalogue.** When a conversation turn starts, the Home Simulator
   adapter builds a compact catalogue of this home from the home's own data and
   adds it to the replay addendum. The catalogue lists rooms and spaces,
   appliances and devices, doors and windows, people and households, and every
   observed sensor with its target and property. Each entry has its exact
   identifier and human label.
   - The catalogue lists what exists, not current values. "Is the TV on?" still
     needs `query_sensor_data`.
   - Nothing is hardcoded per home.
2. **Corrective rejections the model can act on.** When `query_sensor_data` or
   `get_context` rejects an unknown identifier, candidates are ranked by
   similarity to the guess. A single clear best match is offered as a suggested
   retry. The reason text says plainly that this is a wrong identifier, not
   missing data.
3. **Ontology vocabulary check.** Before `query_ontology` runs a query, the
   adapter checks the query's classes and predicates against those used in the
   graph. An unknown class or predicate is rejected with its nearest real
   counterparts, instead of returning an empty result.
4. **Agentic prompt reminders.** The companion's base prompt gains a
   persistence reminder and a "never guess identifiers" rule. It also states
   that a corrected retry is expected after a rejection. The current wording
   ("Do not repeat equivalent failed calls") could be read as forbidding one.

The Home Simulator, its MCP tools and the host bridge stay unchanged
([ADR 0009](../docs/adr/0009-home-simulator-host-bridge.md)). The assistant
keeps the same five read-only tools.

## User Stories

1. As a resident, I want "Staat de tv nog aan?" answered from the latest
   reading, so that I get the real state instead of "I can't check that".
2. As a resident, I want follow-up questions such as "en het fornuis?" ("and
   the stove?") answered correctly in later turns, so that the conversation
   doesn't degrade the longer we talk.
3. As a resident, I want misheard words such as "voornuis" or "voordeur"
   ("front door") matched to the right device or room, so that speech
   recognition errors don't end the conversation.
4. As a resident, I want the companion to ask which one I mean when there are
   two televisions, so that it doesn't silently pick the wrong one.
5. As a resident, I want the companion never to claim a device or reading is
   missing when it only guessed the wrong name, so that I can trust its
   answers.
6. As a resident, I want questions about who lives here answered from the
   household data, so that "Wie woont hier?" ("Who lives here?") does not
   return "nobody is registered".
7. As a resident, I want answers about doors, presence and temperature to use
   the right room, so that "Is er iemand in de slaapkamer?" ("Is anyone in the
   bedroom?") checks the bedroom sensor.
8. As a resident, I want answers as quick as today, so that voice
   conversations stay natural.
9. As a resident, I want the companion to keep trying a different lookup after
   a failed one when that can help, so that it doesn't give up after one error.
10. As a resident, I want the companion to say plainly what it cannot check
    when the data really is unavailable, so that I'm not misled.
11. As a study operator deploying Sodalis in another home, I want the catalogue
    built from that home's own data at runtime, so that I don't have to
    configure entity lists per home.
12. As a study operator, I want the catalogue to reflect the sensors observed
    up to the replay clock, so that sensors appearing later in the replay
    become usable once observed.
13. As a study operator, I want the companion to keep working if the catalogue
    cannot be built, so that a slow or failed listing doesn't block
    conversations.
14. As a study operator, I want a large home's catalogue to be bounded and to
    say when it is truncated, so that token cost stays predictable and the
    model knows to discover the rest.
15. As a researcher, I want the audit log to show the catalogue the model
    received, so that I can tell grounding failures from catalogue gaps.
16. As a researcher, I want rejected identifiers to carry a suggested retry
    only when there is one clear match, so that the adapter never substitutes
    a guess on the model's behalf.
17. As a researcher, I want the rejection to keep the existing statement that
    an unknown identifier does not prove the device is absent, so that
    open-world semantics are preserved.
18. As a researcher, I want an unknown SPARQL class or predicate reported as an
    invalid argument, so that a vocabulary error is distinguishable from a
    true empty result.
19. As a researcher, I want SPARQL queries with valid vocabulary but no
    matches to stay `no_data`, so that genuine absence in the snapshot is
    reported as before.
20. As a researcher, I want the vocabulary check to suggest same-local-name
    terms (`home:Person` → `app:Person`), so that the model can fix namespace
    errors in one step.
21. As a researcher, I want the vocabulary check to point to `get_context` for
    instances and relationships, so that the model isn't pushed into longer
    SPARQL when a context read answers the question.
22. As a researcher, I want SPARQL the adapter cannot parse passed through
    unchanged, so that the simulator's own error remains the source of truth.
23. As a researcher, I want the 0112 change measured with the existing
    checkpointed benchmark against the current baseline, so that its effect is
    known rather than assumed.
24. As a Sodalis developer, I want catalogue building, rejection ranking and
    vocabulary checking inside the Home Simulator adapter, so that the
    workflow, Pi session and other tool sources stay unaware of them.
25. As a Sodalis developer, I want the catalogue to use the same exact
    identifiers the tools accept, so that copying from it can never produce an
    invalid argument.
26. As a Sodalis developer, I want the catalogue placed before the
    time-dependent clock text in the addendum, so that the stable part of the
    prompt can benefit from provider prompt caching.
27. As a Sodalis developer, I want the base prompt reminders worded
    domain-neutrally, so that the email and graph tool paths are not misled.
28. As a Sodalis developer, I want tool descriptions to point to the catalogue
    first and keep discovery parameters for anything not listed, so that
    descriptions and catalogue don't contradict each other.
29. As a Sodalis developer, I want the server README to describe the
    catalogue, ranked rejections and vocabulary check, so that the behaviour
    is documented where the tools are.
30. As a Sodalis maintainer, I want behaviour tests at the adapter's public
    interface with the existing fake simulator, so that refactors keep these
    guarantees.

## Implementation Decisions

### Home catalogue

- **Module and interface.** The Home Simulator adapter owns catalogue
  building. The function that produces the replay addendum takes the Home
  Simulator source and returns the addendum text, which now includes the
  catalogue. The companion configuration calls it once per workflow, next to
  the existing clock read. The workflow and Pi session interfaces do not
  change.
- **Sources.** Only data the bridge already serves is used:
  - the unfiltered `get_context` listing, paged with the existing bounded
    context scan used for 0111 candidates;
  - the latest-reading index snapshot, read once, for sensor rows.

  No bridge endpoint is added.
- **Built per workflow, not cached.** The bridge exposes no dataset identity.
  The reads are local and small, and sensor rows must reflect the replay clock
  of that conversation turn.
- **Contents.**
  - Entities are grouped by kind: home and household, people, rooms and
    spaces, appliances and devices, doors and windows, other labelled
    entities. Each has its exact URI and label.
  - Sensor rows give `sensor_uri`, `target_uri` (with the target's label when
    listed), `property` and unit.
  - Each group names the class IRI(s) it came from, so the model sees real
    class IRIs.
- **Filtering.** Structural, non-resident-facing entities are excluded:
  geometry, detection areas, measurement capabilities, deployments, and
  entities whose label is only their URI. The exclusion rule is a documented
  type list in the adapter. It is ontology-specific, not home-specific.
- **Identifier form.** Identifiers are written in full, exactly as the tools
  accept them, so a copied value is always valid. Relative identifiers and
  adapter-side expansion are a possible later token optimisation.
- **Framing.** The catalogue states three things:
  - it lists what exists at the replay clock, not current values;
  - current values come from `query_sensor_data`;
  - entities missing from it are not proven absent.
- **Bounds.**
  - The catalogue has a fixed character budget, sized for about 2,000 tokens.
  - When it does not fit, sensors, rooms and people are kept first, then the
    other groups.
  - Truncation is stated with per-group omitted counts and a pointer to
    `get_context` paging. Nothing is dropped silently.
- **Failure.** If the listing or snapshot fails or exceeds the existing
  external read timeout, the addendum says that the home catalogue is
  unavailable and that identifiers must be discovered with the tools. The
  conversation still starts. A partial listing is marked incomplete.
- **Placement.** Within the addendum, the catalogue comes before the replay
  clock sentence.
- **Tool descriptions.**
  - `query_sensor_data` and `get_context` tell the model to copy identifiers
    from the home catalogue when present, and to use discovery for anything not
    listed.
  - `query_ontology` tells the model that the catalogue shows real class IRIs,
    and that unknown classes and predicates are rejected.

### Corrective rejections

- **Sensor rejection.**
  - The status stays `invalid_arguments`, with the bounded `source_feedback`
    as today.
  - The reason opens by stating that the identifier is wrong and that this is
    not missing data, then asks for a retry with a listed source.
  - The existing open-world caveat is kept.
- **Ranking.** Candidates are ordered by similarity to the rejected
  `sensor_uri`, `target_uri` and `property`. The score combines
  case-insensitive token overlap between local names and labels with a small
  edit-distance tolerance. Exact property matches still rank highly.
- **Suggested retry.** A `suggested` candidate is included only when exactly
  one candidate has the top score above a minimum threshold. On a tie (for
  example two TVs) it is omitted, and the reason says to ask the resident or
  query each candidate.
- **`get_context` rejection.** The 0111 candidate list keeps its bounds and
  type diversity. Similarity-ranked matches are placed first, then the
  existing diverse order. The same single-best `suggested` rule applies.
- **No auto-substitution.** The adapter never runs a different identifier on
  the model's behalf.

### Ontology vocabulary check

- **Vocabulary source.** The graph's used vocabulary is read through
  `query_ontology` with two bounded introspection queries:
  - distinct predicates;
  - distinct `rdf:type` objects.

  It is read on the first `query_ontology` call of a workflow and reused for
  that workflow. Listed entity URIs from the catalogue count as known
  instances.
- **Parsing.** The query is parsed with an established SPARQL parser
  dependency (for example `sparqljs`, MIT). Prefixed names are resolved
  against the query's own `PREFIX` declarations.
- **Checks.**
  - IRIs in predicate position must be used predicates, or `rdf:type`.
  - IRIs in the object position of `rdf:type` must be used classes.
  - Other constant IRIs are not rejected.
  - Standard RDF, RDFS, OWL and XSD terms are accepted when used in the graph.
- **Rejection.**
  - An unknown class or predicate returns `invalid_arguments`, listing each
    unknown IRI.
  - Each unknown IRI gets bounded nearest known IRIs: same local name first,
    then token or edit-distance similarity.
  - The response points to `get_context` for instances and relationships.
  - The query is not sent to the simulator.
- **Pass-through.**
  - Queries the parser cannot parse are forwarded unchanged.
  - When the vocabulary cannot be read, queries run without the check.
  - Queries with valid vocabulary and no matches keep today's `no_data`.
- **Not checked:** language tags, literal values and query shape are out of
  scope for this check.

### Prompt reminders

- **Persistence.** The base companion prompt asks the model to keep working
  until the question is answered or it can say what cannot be checked.
- **Grounding rule.** Never guess identifiers. Copy them from supplied context
  or tool results.
- **Retry rule.** "Do not repeat equivalent failed calls without a reason to
  expect change" is replaced by wording that keeps the anti-loop intent and
  makes a retry with a listed or suggested identifier the expected response to
  a rejection.
- **Wording and placement.** The wording stays domain-neutral, because the
  same prompt serves the graph and email paths. Because GPT-4.1 favours the
  later instruction in a conflict, the reminders go after the general tool
  guidance.

### Documentation

- The server README's Home Simulator section is updated, and so are the tool
  descriptions.
- After a consented run, the result is recorded in
  [Home Simulator tool-use tuning](../docs/evaluations/home-simulator-tool-use.md).

## Testing Decisions

- **What a good test is.** Assert only externally visible behaviour: the
  addendum text a session receives, and tool results returned to the model.
  Do not assert scoring weights, internal helpers or exact prose beyond key
  phrases and fields the model relies on. Prompt wording (part 4) gets no unit
  test, per [ADR 0006](../docs/adr/0006-ci-cd.md). The benchmark measures it.
- **Seam 1: the Home Simulator adapter's public interface.** This is the
  addendum builder plus the tools from the adapter's tool factory, run against
  the existing fake Home Simulator HTTP server. Cases:
  - The catalogue lists filtered entities and sensor rows with exact
    identifiers. Structural entities are excluded.
  - The catalogue is bounded: a large listing truncates groups in priority
    order and reports omitted counts.
  - A failed or timed-out listing yields the "catalogue unavailable" addendum,
    and the clock text is kept.
  - A partial listing is marked incomplete.
  - A guessed `sensor_uri` that resembles one source returns that source as
    `suggested`, ranked first, with the reworded reason.
  - Two equally similar sources (two TVs) get no `suggested`.
  - A `get_context` rejection ranks similar entities first, keeps 0111's
    bounds, and suggests a clear best match.
  - A `query_ontology` SELECT with an unknown class gets `invalid_arguments`
    with a same-local-name suggestion, and the simulator receives no query.
  - Same for an unknown predicate.
  - Valid vocabulary with no matches stays `no_data`.
  - Unparseable SPARQL is forwarded unchanged.
  - A vocabulary read failure skips the check.
- **Seam 2: the companion workflow.** One wiring test checks that, with the
  simulator on, the effective system prompt sent to the model contains the
  catalogue before the replay clock text. A catalogue build failure still
  starts the workflow.
- **Prior art.**
  - The 0108 and 0111 behaviour tests in the Home Simulator adapter test
    suite, with the fake simulator's per-path replies.
  - The workflow tests that inspect `effectiveSystemPrompt` for the replay
    clock.
- **Gates.** `pnpm test`, `pnpm typecheck` and `pnpm build`.
- **Benchmark.** The checkpointed `avatar-support` benchmark (0107) is
  compared with the current result, with per-invocation consent for each
  Azure run. No benchmark code changes in this spec.

## Out of Scope

- A multi-turn evaluation case.
- Keeping tool calls or identifiers in the cross-turn history.
- Strict JSON-schema enums for identifier arguments.
- Comparing against a stronger or reasoning model.
- Retrieval or top-k selection of catalogue rows for very large homes.
- Relative identifiers with adapter-side expansion.
- Validating SPARQL literals, language tags or query shape. Returning
  vocabulary after a true empty result.
- Any change to the Home Simulator, its MCP tools, the host bridge, or the
  Neo4j and SQLite paths.
- Automatic substitution of a suggested identifier.

## Further Notes

- **Cost estimate.** For the `avatar-support` home the catalogue is roughly
  500–2,000 tokens against about 2,400 input tokens per first request today.
  At gpt-4.1-mini list price that is under $0.001 per model call, before any
  prompt-cache discount. Whether Azure caches our deployment's prompts is
  unverified.
- **Earlier "no data" answers.** In the live conversation these came from a
  replay clock still before the first reading. They were correct, but they
  stayed in the history and may have anchored later answers. The catalogue's
  sensor rows give the model current evidence that sensors exist.
- **The ontology still matters.** The ontology's role shifts from something
  the model explores to the host's source for the catalogue and the vocabulary
  check. See the research note's analysis.
- **Cloud calls need consent.** Any cloud run (benchmark, live checks) needs
  the user's consent for that invocation. Check which providers `.env`
  selects first.
