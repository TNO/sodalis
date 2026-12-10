import { Parser, type BgpPattern, type IriTerm, type SparqlQuery } from "sparqljs";
import type { HomeSimulatorBridge } from "./homeSimulator.js";

const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const VOCABULARY_LIMIT = 1_000;

async function readVocabulary(bridge: HomeSimulatorBridge, pattern: string, signal: AbortSignal): Promise<Set<string> | undefined> {
  // Ask for one extra solution so the bridge can report truncation.
  const query = `SELECT DISTINCT ?term WHERE { ${pattern} FILTER(isIRI(?term)) } LIMIT ${VOCABULARY_LIMIT + 1}`;
  const reply = await bridge.call("query_ontology", { query, limit: VOCABULARY_LIMIT }, signal);
  if (reply.status !== "ok") return undefined;
  const { has_more, variables, rows } = reply.data;
  if (has_more !== false || !Array.isArray(variables) || variables.length !== 1 || variables[0] !== "term" ||
      !Array.isArray(rows) || rows.length > VOCABULARY_LIMIT) return undefined;
  const terms = new Set<string>();
  for (const { term } of rows) {
    if (term?.kind !== "iri" || typeof term.value !== "string") return undefined;
    terms.add(term.value);
  }
  return terms;
}

function* triples(root: unknown): Generator<BgpPattern["triples"][number]> {
  // A basic graph pattern can be nested in a subquery or an expression such as EXISTS.
  const pending = [root];
  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node !== "object") continue;
    if ("type" in node && node.type === "bgp") yield* (node as BgpPattern).triples;
    else for (const child of Object.values(node)) pending.push(child);
  }
}

/** The last segment of an IRI or prefixed name, after its final `/`, `#` or `:`. */
export function localName(iri: string): string {
  return iri.slice(Math.max(iri.lastIndexOf("#"), iri.lastIndexOf("/"), iri.lastIndexOf(":")) + 1);
}

function* predicateIris(predicate: BgpPattern["triples"][number]["predicate"]): Generator<IriTerm> {
  if ("termType" in predicate) {
    if (predicate.termType === "NamedNode") yield predicate;
  } else {
    for (const item of predicate.items) yield* predicateIris(item);
  }
}

/** Levenshtein distance up to `limit` edits, or Infinity beyond; strips common edges before comparing the rest. */
export function boundedEditDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return Infinity;
  let start = 0;
  let endA = a.length;
  let endB = b.length;
  while (start < Math.min(endA, endB) && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const width = endB - start;
  let previous = Array.from({ length: Math.min(width, limit) + 1 }, (_, i) => i);
  for (let i = 1; i <= endA - start; i++) {
    const current: number[] = [i];
    let best = i;
    for (let j = Math.max(1, i - limit); j <= Math.min(width, i + limit); j++) {
      current[j] = Math.min((previous[j] ?? Infinity) + 1, (current[j - 1] ?? Infinity) + 1,
        (previous[j - 1] ?? Infinity) + Number(a[start + i - 1] !== b[start + j - 1]));
      best = Math.min(best, current[j]!);
    }
    if (best > limit) return Infinity;
    previous = current;
  }
  const distance = previous[width] ?? Infinity;
  return distance <= limit ? distance : Infinity;
}

function suggestions(iri: string, known: Set<string>): string[] {
  const name = localName(iri);
  const folded = name.toLowerCase();
  return [...known].map((candidate) => {
    const other = localName(candidate);
    return { candidate, distance: other === name ? -1 : boundedEditDistance(folded, other.toLowerCase(), 2) };
  }).filter(({ distance }) => Number.isFinite(distance))
    .sort((a, b) => a.distance - b.distance || a.candidate.localeCompare(b.candidate))
    .slice(0, 3).map(({ candidate }) => candidate);
}

export function createOntologyVocabularyCheck(bridge: HomeSimulatorBridge, timeoutMs: number) {
  async function load() {
    // Share the read across parallel calls without tying it to the first call's cancellation.
    const signal = AbortSignal.timeout(timeoutMs);
    const [predicates, classes] = await Promise.all([
      readVocabulary(bridge, "?subject ?term ?object .", signal),
      readVocabulary(bridge, `?subject <${RDF_TYPE}> ?term .`, signal),
    ]).catch(() => []);
    if (!predicates || !classes) return undefined;
    predicates.add(RDF_TYPE);
    return { predicates, classes };
  }
  let vocabulary: ReturnType<typeof load> | undefined;
  return async (query: string, signal: AbortSignal) => {
    const terms = await (vocabulary ??= load().then((terms) => {
      if (!terms) vocabulary = undefined;
      return terms;
    }));
    signal.throwIfAborted();
    if (!terms) return undefined;
    let parsed: SparqlQuery;
    try {
      parsed = new Parser().parse(query);
    } catch {
      return undefined;
    }
    if (parsed.type !== "query" || (parsed.queryType !== "SELECT" && parsed.queryType !== "ASK")) return undefined;
    const { predicates, classes } = terms;
    const unknownClasses = new Set<string>();
    const unknownPredicates = new Set<string>();
    for (const { predicate, object } of triples(parsed)) {
      for (const term of predicateIris(predicate)) {
        if (!predicates.has(term.value)) unknownPredicates.add(term.value);
      }
      if ("termType" in predicate && predicate.termType === "NamedNode" && predicate.value === RDF_TYPE &&
          object.termType === "NamedNode" && !classes.has(object.value)) unknownClasses.add(object.value);
    }
    if (!unknownClasses.size && !unknownPredicates.size) return undefined;
    return {
      status: "invalid_arguments",
      reason: "Unknown ontology vocabulary in this graph, not missing data. Use get_context for instances and relationships.",
      unknown_vocabulary: [
        ...[...unknownClasses].map((iri) => ({ kind: "class", iri, suggestions: suggestions(iri, classes) })),
        ...[...unknownPredicates].map((iri) => ({ kind: "predicate", iri, suggestions: suggestions(iri, predicates) })),
      ],
    };
  };
}
