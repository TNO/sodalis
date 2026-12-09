# Vocabulary feedback after an empty ontology SELECT

- Status: research complete; no code, harness or model change, and no cloud call
- Date: 2026-12-09
- Related work: [0098](../../TASKS/0098-home-simulator-harness-tuning-spec.md),
  [0108](../../TASKS/0108-corrective-feedback-for-unknown-identifiers.md),
  [Home Simulator tool-use tuning](home-simulator-tool-use.md) ("Next interventions", option B)

## Summary and recommendation

Question: after an empty `query_ontology` SELECT, is returning the graph's
observed classes and predicates a documented or established recovery pattern,
and would it fix the `household-residents` failure better than paging
`get_context` entities?

- **Not a documented pattern.** The W3C SPARQL, RDF and OWL specifications
  define no feedback for an empty SELECT. An empty result is simply "no
  subgraph matched". The nearest established practice is **publisher-side
  dataset metadata** (VoID class and property partitions), not query-time
  recovery. Introspective queries such as `SELECT DISTINCT ?type { ?s a ?type }`
  are common practice, but the specifications do not present them as recovery.
  Treat option B as a Sodalis engineering choice, justified by its precedent in
  [0108](../../TASKS/0108-corrective-feedback-for-unknown-identifiers.md), not
  as a standard.
- **A bare vocabulary list is necessary but not sufficient.** It answers "which
  class and predicate IRIs exist". The failure also needs "which individual is
  the household, and what does it `hasResident`". That needs a second, correctly
  shaped query or a `get_context` read of the household.
- **Option B can recover this case only conditionally**, in two further steps
  (read the list, then write a relationship query), and it was not tested with a
  model. Paging `get_context` reaches the household deterministically in four
  calls, and needs no SPARQL. Do not assume B solves the failure.
- **Recommendation.** If B is tried, make it *diagnostic*, not a raw dump:
  report which IRIs in the query are absent from the graph, any same-local-name
  matches (`home:Person` against `app:Person`), and a bounded, compact
  vocabulary. Add a pointer to `get_context` for instances and relationships.
  Run it as its own ticket and keep paging/list improvements as the fallback.
  Compare both against the failing question, with consent for any Azure run.

## Scope

- In: what the W3C specifications say about empty results, IRI matching, the
  vocabulary/instance distinction and open-world semantics. What the first-party
  Sodalis adapter and Home Simulator facade do for this case.
- Out: running a model, changing the adapter or its tests, and reading other
  vendors' behaviour.

## Method and hardware

- Read the W3C documents below and checked each quoted phrase against the live
  page on 2026-12-09.
- Read the Sodalis adapter and the sibling Home Simulator facade (commit
  `2f84f6c`).
- Loaded the exact dataset of the failing runs
  (`dataset-63277a1f9c35bd64`, `ontology.ttl` plus `serving/instances.ttl`, the
  same two files `get_context` and `query_ontology` read) into a local RDF
  library, **read-only**, and ran the queries below. The numbers come from that
  dataset only. No simulator bridge, model or network call was involved.

## Results

### Primary sources

| Claim | Source |
| --- | --- |
| BGP matching is subgraph matching against the active graph. An empty result is the absence of any such match. The specification defines no diagnostic or hint. (The "empty" reading is inferred, and a search for hint/suggest/diagnostic wording found none.) | [SPARQL 1.1 Query §5.1.2](https://www.w3.org/TR/sparql11-query/#BasicGraphPatterns), §18.3.1: "SPARQL evaluates basic graph patterns using subgraph matching, which is defined for simple entailment."; "P(BGP) is a subgraph of G" |
| Default semantics is simple entailment. Entailment regimes only *add* answers that follow from the graph. They cannot make an absent IRI match. (The second sentence is inferred.) | [SPARQL 1.1 Entailment Regimes §1](https://www.w3.org/TR/sparql11-entailment/): "also called simple entailment"; "also allow for retrieving solutions that implicitly follow from the queried graph" |
| IRIs are equal only by simple string comparison. No normalization, so `home:Person` and `app:Person` are unrelated. | [RDF 1.1 Concepts §3.2](https://www.w3.org/TR/rdf11-concepts/#section-IRIs): "Two IRIs are equal if and only if they are equivalent under Simple String Comparison" |
| A vocabulary is a set of IRIs for use in graphs. Class and property IRIs describe data. They are not themselves the instances. | [RDF 1.1 Concepts §1.4](https://www.w3.org/TR/rdf11-concepts/): "An RDF vocabulary is a collection of IRIs intended for use in RDF graphs."; [RDF Schema §1](https://www.w3.org/TR/rdf-schema/): "RDF Schema provides a data-modelling vocabulary for RDF data" |
| `rdf:type`, `rdfs:domain`, `rdfs:range` state instance and property typing. That typing is data inside the graph, to be queried like any other triple. | [RDF Schema §3](https://www.w3.org/TR/rdf-schema/) |
| OWL assumes an open world: a missing statement may be true but unstated. SPARQL answers only over the data present. Absence from a result is not evidence of absence in the world. | [OWL 2 Primer §2](https://www.w3.org/TR/owl2-primer/): "following the open-world assumption"; contrast "the so-called closed-world assumption" |
| `DISTINCT` removes duplicate solutions, which is what class and predicate inventory queries use. | [SPARQL 1.1 Query §15.3.1](https://www.w3.org/TR/sparql11-query/#modDistinct): "The DISTINCT solution modifier eliminates duplicate solutions." |
| Established vocabulary inventory is publisher metadata: VoID lists vocabularies, and class or property partitions record which classes and properties occur. It is not a query-time recovery. | [VoID §4.3, §4.5](https://www.w3.org/TR/void/): "The void:vocabulary property can be used to list vocabularies used in a dataset."; "It can not be used to express that individual classes and properties occur in a dataset"; "The partition contains all triples that have this property as their predicate." |
| `DESCRIBE` returns processor-defined data for a resource, so it is no portable instance-discovery recovery. | [SPARQL 1.1 Query §16.4](https://www.w3.org/TR/sparql11-query/#describe) (informative): "The description is determined by the query service." |
| SPARQL 1.1 Service Description covers service and graph-level discovery. It offers no class or property inventory. (Based on reading the abstract and class list; not exhaustively checked.) | [SPARQL 1.1 Service Description](https://www.w3.org/TR/sparql11-service-description/) |

### The Home Simulator case, on the real dataset

First-party behaviour:

- `query_ontology` runs the SELECT over `ontology.ttl` plus `serving/instances.ttl`
  without inference. An empty SELECT returns zero rows, and the adapter maps
  zero rows to `no_data` with no extra feedback
  (`home_simulator/services/facade.py:132-159`;
  [`homeSimulator.ts`](../../apps/server/src/assistant/harness/homeSimulator.ts)
  line 245, the `status` expression returning `"no_data"`).
- `get_context` with no `entity_uri` lists only subjects that have an
  `rdf:type` under `.../regiodeal/resource/`, sorted by IRI, with `uri`, `name`
  and `types` per entity. With an `entity_uri` it returns that entity's
  predicate and value pairs (`home_simulator/services/facade.py:132-143`).
- The 0108 candidates are the **first 50** listing entries, as `uri` and
  `label` only ([`homeSimulator.ts`](../../apps/server/src/assistant/harness/homeSimulator.ts)
  `withContextCandidates`). They drop `types`.

Captured failing queries (private audit logs): `?person a home:Person`,
`?person a ex:Person`, `?person a <https://schema.org/Person>` joined with an
invented `app:residence`. The only query using the real class IRI
(`app:Person`) appears in a different audit file and only asks for persons.

Measured on the dataset:

| Fact | Value |
| --- | --- |
| Guessed `home:Person` or `schema:Person` instances | 0 rows |
| Distinct classes used by `rdf:type` | 49 (about 2.1 KB as full IRIs); 82 `owl:Class` declarations |
| Distinct predicates used | 113 (about 5.2 KB as full IRIs); 158 declared properties |
| `class -> predicate -> class` signatures | 642: too large for a feedback payload |
| Entities listed by `get_context` | 133 typed IRIs; with the adapter's 50-entity pages, that is 3 pages |
| Position of `walking-v1` and `sam` in the sorted listing | 132 (last) and 115, both on page 3 |
| Only household-to-resident triple | `resource/walking-v1 app:hasResident resource/sam` |
| Similar but different predicates | `app:resident` (binding to Sam), `app:usesHousehold` (scenario to household), `app:forHome` |

Both follow-up queries below were run against the dataset and returned the
expected result:

1. `SELECT ?h ?r ?l WHERE { ?h a app:Household ; app:hasResident ?r .
   OPTIONAL { ?r rdfs:label ?l } }` returned `walking-v1`, `sam`, label "Sam".
2. The class-only query `?p a app:Person` returns Sam, but without a household
   relationship.

## Analysis

**Vocabulary discovery and instance discovery are different problems.** Class
and predicate IRIs (`app:Person`, `app:Household`, `app:hasResident`) are
vocabulary. Sam, `walking-v1` and the `hasResident` edge between them are
instance data. The specifications keep these apart: IRIs are opaque strings,
vocabulary is a set of IRIs, and instance data are triples using them. A list of
49 classes and 113 predicates therefore cannot name Sam, cannot name the
household, and does not say which of `hasResident`, `resident` and
`usesHousehold` links which two things. Only the 642 signatures would show
direction and endpoints, and that list is too long for feedback.

**Empty-result semantics.** An empty SELECT means no match in the queried graph.
Because the matching is exact (simple entailment, string-equal IRIs), a wrong
IRI and a true absence look identical. Open-world reasoning adds that even a
correct, empty answer would not prove absence. This is why the failed runs'
claim that residents are not registered was unsupported. A harness that returns
vocabulary after an empty result is adding information the query language does
not provide, in the same spirit as 0108 did for sensors.

**What B would require here.**

1. The model must read the vocabulary and notice that its IRI was wrong. A
   diagnostic ("`home:Person` is not in the graph; `app:Person` has the same
   local name") makes that likelier than a long list.
2. For *this* question the model must then pick `app:hasResident` among
   look-alike predicates and write the relationship query. Replacing the wrong
   class (`app:Person`) is not enough: that returns Sam but does not show that he
   is a resident of the household, which the rubric requires.
3. Or the model follows a hint to `get_context` and reads the household. B does
   not by itself identify the household entity.

So B changes "empty and unexplained" into "empty, with vocabulary", which still
needs one more informed query. That is no fewer steps than paging `get_context`.

**Comparison with paging `get_context`.**

| | Vocabulary after empty SELECT (B) | Page `get_context` |
| --- | --- | --- |
| Needs correct SPARQL | Yes, second query | No |
| Finds vocabulary | Yes | Partly, via `types` on listed entities |
| Finds Sam and the household | Not by itself | Yes, listing entries 115 and 132 |
| Calls on this dataset | One failed query plus, if the model succeeds, one more | Three pages plus one entity read |
| Failure mode | Look-alike predicates, truncated list, model ignores feedback | Last page is never fetched; 0108 shows only page 1 |
| Cost | Tokens for the list, about 7 KB full | Three or four tool results |

The 0108 failure was exactly "gave up after page 1 of 50": `walking-v1` is the
very last of 133 entries. Widening the 0108 candidate list or adding `types`
to it would find the household in one step for this dataset, without SPARQL.
Because the listing is sorted by IRI, other datasets need not be this
favourable.

**Practical limits of complete vocabulary lists.**

- Size grows with the model. The 2.1 KB and 5.2 KB figures are full IRIs for one
  scenario. Compacting with prefixes helps, but the 642-signature form does not
  fit, and a list capped for size is truncated like the 50-entity candidate list
  was.
- The list omits domain and range, cardinality and meaning, so look-alike names
  stay ambiguous.
- Vocabulary can mix schema and instance usage. The dataset has 82 declared
  classes but 49 used ones, and `owl:Class` appears as a "class" because of the
  declarations. A list must pick *declared*, *used* or both, and say which.
- It does not prove absence. Absence of a class from the list is evidence about
  this snapshot only (open world), not about the home.
- Heuristic suggestions such as local-name matching are not in any standard.
  They would be Sodalis code to maintain, with false suggestions possible.

## Limitations

- No model was run. Every statement about what a model would do is inference.
- The measurements are one dataset on a local RDF library. The Home Simulator's
  own SPARQL worker was not used for these checks, and the adapter's byte limits
  could shorten what a page shows (not checked).
- Specification statements marked inferred were not found as literal sentences.
  Anchors were not verified for every section, only the section numbers.
- Confirmation run counts (33/45 against 37/45, household 0/3 in both) are small
  samples, from the main evaluation note.

## Open items

- Ticket [0111](../../TASKS/0111-complete-context-candidates-for-unknown-identifiers.md)
  selects bounded, type-diverse `get_context` candidate recovery for the
  rejected-URI path. Vocabulary feedback remains a possible separate
  intervention; if pursued, specify its diagnostic shape and test it through
  the public tool interface.
- Any Azure comparison of the two needs fresh per-invocation consent.
- This note is indexed in [`README.md`](README.md).
