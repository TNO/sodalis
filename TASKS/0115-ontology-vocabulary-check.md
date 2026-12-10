# 0115 Check query_ontology vocabulary before running a query

Status: ready
Triage: ready-for-agent
Priority: high
Subsystem: assistant
Spec: [0112](0112-home-catalogue-and-grounded-identifiers-spec.md)
Depends on: none

## Scope

Implement spec 0112 Solution part 3 and the "Ontology vocabulary check"
implementation decisions in
`apps/server/src/assistant/harness/homeSimulator.ts`:

- Add an established SPARQL parser dependency (for example `sparqljs`, MIT) to
  `apps/server` with pnpm.
- On the first `query_ontology` call of a workflow, read the used predicates
  and `rdf:type` objects with two bounded introspection queries. Reuse them for
  the rest of the workflow.
- Reject unknown predicate-position IRIs and unknown `rdf:type` object IRIs
  with `invalid_arguments`, nearest known IRIs (same local name first) and a
  pointer to `get_context`. Do not send the query to the simulator.
- Pass the query through when the parser cannot parse it or the vocabulary
  read fails. Valid vocabulary with no rows stays `no_data`.
- Update the server README's Home Simulator section for the vocabulary check.

## Acceptance Criteria

- These Seam 1 cases from the spec pass: an unknown class or an unknown
  predicate gets `invalid_arguments` with a same-local-name suggestion, and the
  simulator receives no query; valid vocabulary with no matches stays
  `no_data`; unparseable SPARQL is forwarded unchanged; a vocabulary read
  failure skips the check.
- `pnpm test`, `pnpm typecheck` and `pnpm build` pass.
