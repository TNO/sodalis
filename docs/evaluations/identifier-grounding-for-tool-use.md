# Grounding identifiers in LLM tool use

- **Status:** research complete. No code, harness or model change, and no cloud call.
- **Date:** 2026-12-10
- **Related work:**
  - [0098](../../TASKS/0098-home-simulator-harness-tuning-spec.md)
  - [0108](../../TASKS/0108-corrective-feedback-for-unknown-identifiers.md)
  - [0111](../../TASKS/0111-complete-context-candidates-for-unknown-identifiers.md)
  - [0112](../../TASKS/0112-home-catalogue-and-grounded-identifiers-spec.md)
  - [Home Simulator tool-use tuning](home-simulator-tool-use.md)
  - [Ontology feedback after an empty SELECT](ontology-empty-result-vocabulary-feedback.md)

## Summary and recommendation

Question: the companion keeps inventing identifiers instead of discovering them. These include sensor URIs, entity URIs, people, and ontology classes and predicates. It does so although the tool descriptions say to discover first. Is this a known problem, how do others handle it, and is the model too small?

- **Known problem, with one shared conclusion.** Text-to-SQL calls it "schema linking". Knowledge-graph question answering calls it hallucinated predicates and entity linking. Tool-use benchmarks call it "tool content hallucination" and missing parameters. Smart-home agents call it nonexistent devices. None of these fields relies on telling the model to discover first.
- **What works.** Successful systems combine four techniques:
  1. Put the vocabulary in context: a schema, catalogue or semantic layer that the system builds from its own data.
  2. Retrieve and narrow candidates before the query is written.
  3. Use discovery tools that return candidates and actionable errors.
  4. Enforce or validate identifiers, then correct: enums, constrained decoding, or a validator followed by a correction loop.
- **Model size is a factor, not the cause.** gpt-4.1-mini trails gpt-4.1 by 12–13 points on τ-bench and is weak on BFCL "missing parameter" cases. GPT-4-class production systems still invent identifiers. Reasoning models are not uniformly better and are 3–8× slower.
- **What the LLM still does when given a catalogue.** The system owns the vocabulary and runs the queries. The LLM maps open, multi-turn, multilingual speech onto that vocabulary, asks when something is ambiguous, and phrases the answer. Rasa CALM and Home Assistant Assist pass the allowed values to the LLM for the same reason.
- **Ontology discoverability holds for the host, not the model.** The ontology lets the *host* build catalogues, candidate lists and validators. There is no evidence that the model uses that discoverability by itself.
- **Recommendation**, specified in [0112](../../TASKS/0112-home-catalogue-and-grounded-identifiers-spec.md):
  - a home catalogue built at runtime in the replay addendum;
  - corrective rejections ranked by similarity, with a suggested retry;
  - a vocabulary check before `query_ontology` runs;
  - agentic prompt reminders.

## Scope

- **In:**
  - Published research and practitioner write-ups on identifier grounding, from text-to-SQL, KGQA, tool-use benchmarks and smart-home agents.
  - Model-size and reasoning-model evidence.
  - The 2026-12-10 live conversation audit.
- **Out:**
  - Running a model.
  - Changing the adapter.
  - Vendor price comparisons beyond list prices.

## Method and hardware

- **Desk research.** Eight research threads read primary sources (arXiv papers, vendor documentation, engineering blogs, source code at pinned versions). Quotes were taken verbatim. Gaps are listed under [Limitations](#limitations).
- **Live conversation audit.** The 2026-12-10 audit was a private, git-ignored log of one Dutch conversation against the `avatar-support` replay with gpt-4.1-mini. A script checked every identifier argument the model passed: had the value appeared in an earlier tool result in the same workflow, or in the chat history? The same check ran over the 2026-12-09 evaluation audits. No model or cloud call was made for this note.

## Results

### Our logs

- **2026-12-10, "Staat de tv nog aan"** ("Is the TV still on?"). The model sent `sensor_uri: "sensor_tv-power"`, rebuilt from its own earlier paraphrase "tv-power". The chat history keeps only text, not tool calls or results.
  - The adapter returned `invalid_arguments` with the correct `…/tv-power` URI in `source_feedback.sources`.
  - The model quoted that URI and still answered that no recent measurement was available.
  - An earlier turn (09:48) behaved the same way. The model guessed a URI, received the candidates, then asked the resident whether it should look the value up.
- **Earlier "no data" answers (09:40–09:43) were correct.** The replay clock was still before the first reading. Those answers stayed in the history and may have anchored later ones.
- **Identifier provenance across all audits.** "Guessed" means the value never appeared in an earlier tool result or in the history.

  | Argument | Guessed | Examples |
  | --- | --- | --- |
  | `get_context` `entity_uri` | 14 of 18 | `home`, `home:house_01`, `urn:home:device:voordeur` |
  | `query_sensor_data` `target_uri` | 30 of 30 | `bedroom`, `urn:room:badkamer`, `#slaapkamer` |
  | `query_sensor_data` `sensor_uri` | 28 of 117 | `sensor.oven_power`, `sensor:tv-power` |
  | `query_ontology` IRIs | 22 of 32 (overcounts standard vocabulary) | `home:Person`, `schema:Person`, `app:locatedIn` |

- **SPARQL outcomes.** 7 of 10 SPARQL queries returned no rows. The causes were:
  - classes in the wrong namespace;
  - invented predicates;
  - a wrong language tag (`"kitchen"@nl`);
  - an undeclared prefix.
- **Recovery.** 38 of 67 workflows that contained a guessed URI never went on to use a URI copied from a tool result. This is approximate: it ignores recovery through unfiltered discovery calls.
- **Why the evaluation missed this.** Every evaluation question runs in a fresh session. In the 2026-12-09 evaluation audits, 53 of 83 calls began with unfiltered discovery.

### Prevalence in other fields

| Field | Evidence |
| --- | --- |
| Text-to-SQL | In DIN-SQL, schema linking was "the largest number of failed queries", and remained the largest after a dedicated linking step[^dinsql]. |
| Production NL2SQL | Uber sees tables and columns "that don't exist", and invented values that return zero rows: "not completely solved"[^uber]. LinkedIn tracks a table/field hallucination rate[^linkedin]. |
| KGQA | Interactive-KBQA: hallucinations ("predicates not present in the observation") are 19–21 of 100 errors, and entity linking another 7–18[^ikbqa]. |
| Building ontologies | Zero-shot Brick/223P SPARQL scores 0.2–20% exact match, and 56–65% with three retrieved examples[^build2sparql]. |
| Tool use | Relign: "tool content hallucination" in 17.9% of GPT-4o-mini calls and 8.3% of GPT-4o calls[^relign]. BFCL tests "Missing Parameters"[^bfclv3]. |
| Smart home | Sasha: targeting devices is "a challenge, even for the highest-performing models"[^sasha]. HomeBench: errors "due to the operation of non-existent devices"[^homebench]. |

### Why the instruction is ignored

- **Vendors say to enforce, not instruct.**
  - OpenAI: "Use enums and object structure to prevent invalid states"[^oaifc].
  - Anthropic: design the tool so the mistake cannot happen (poka-yoke)[^anthtools].
  - Databricks: text instructions are a "last resort"[^genie].
- **Priors beat context, especially in small and instruction-tuned models.**
  - Small models "rely primarily on semantic priors"[^wei].
  - Confident priors resist retrieved evidence[^clasheval].
  - Self-knowledge is poorly calibrated on new tasks[^kadavath].
- **gpt-4.1-mini scores low on missing information.** On BFCL multi-turn it scores 30.5% on "Missing Parameters" and 22.5% on "Missing Functions"[^bfcl].
- **"Must call a tool" can backfire.** OpenAI warns it "may hallucinate tool inputs"[^gpt41guide].
- **Why it gives up after an actionable error.**
  - Mixed evidence triggers confirmation bias[^xie]. Our rejection opens with "No reading … was observed", which is consistent with the earlier "no data" belief.
  - Early mistakes snowball[^snowball].
  - Models lose about 35–39% in multi-turn settings and "do not recover"[^lost].
  - External feedback does help[^critic]. SWE-agent's lint guardrail was worth 3.0 points[^sweagent].

### How others ground identifiers

| Pattern | Examples |
| --- | --- |
| Vocabulary in context | Home Assistant puts a YAML overview of exposed entities in the prompt: names, aliases, areas, domain, state. It hides `entity_id`, and live values come from a tool[^ha]. The LangChain SPARQL chain loads ontology classes and properties into the prompt[^lcsparql]. With strong models, pruning the schema helps little when the full schema fits in context[^death]. |
| Retrieve and narrow | Uber: workspaces, then a table agent[^uber]. LinkedIn: top 20 by embedding, then an LLM picks 7[^linkedin]. Rasa: top 20 flows[^rasa]. Neo4j: sub-schema retrieval[^neo4j]. |
| Discovery tools with candidates | Interactive-KBQA's search tools score 71.89 vs about 40 for one-shot on KQA Pro[^ikbqa]. SAGE maps a name to an ID through a tool[^sage]. |
| Validate, then correct | LinkedIn checks existence and runs `EXPLAIN` before a self-correction agent[^linkedin]. LangChain's Cypher corrector checks schema triples[^lccypher]. PICARD and grammar-constrained decoding restrict output to valid symbols[^picard][^gcd]. OpenAI strict mode supports enums up to 1000 values in total[^structured]. |
| Names over opaque IDs | Anthropic: resolving UUIDs to meaningful names "significantly improves … precision … by reducing hallucinations"[^anthtools]. |
| Keep evidence across turns | APIs expect `tool_calls` and the matching tool results to stay in history[^oaistate]. Anthropic clears old results but keeps the calls, with a placeholder[^anthctx]. |

### Model comparison

| Benchmark | gpt-4.1-mini | gpt-4.1 | o4-mini | GPT-5-mini | Claude Opus 4.5 |
| --- | --- | --- | --- | --- | --- |
| τ-bench retail[^gpt41] | 55.8% | 68.0% | – | – | – |
| τ-bench airline[^gpt41] | 36.0% | 49.4% | – | – | – |
| BFCL multi-turn[^bfcl] | 34.1% | 38.9% | 41.8% | 27.5% | 68.4% |
| BFCL mean latency[^bfcl] | 1.32 s | 1.63 s | 3.71 s | 8.32 s | 4.38 s |

## Analysis

- **"Put the vocabulary in context" means the host does the discovery.** For Sodalis, the host builds a short catalogue from the home's own data: the `get_context` listing and the latest-reading index. It goes in the per-turn replay addendum.
  - Nothing is hardcoded per home.
  - For this home it is about 500–2,000 tokens.
  - A first-turn request is currently about 2,400 tokens. At gpt-4.1-mini list price, 1,000 extra input tokens cost about $0.0004 per model call, before any prompt-cache discount.
  - Retrieval becomes necessary only for homes with hundreds of entities.
- **The catalogue does not replace the LLM.** The LLM still has to:
  - map "fornuis" or the misheard "voornuis" to the stove sensor;
  - resolve "ze" and "en de tv?" from earlier turns;
  - turn "gisteravond" into a time window;
  - ask which TV when there are two;
  - phrase power readings in plain Dutch.

  Rasa's hybrid passed 95.8% of conversations against 47.9% for intent NLU, driven by corrections, negations and disambiguation[^rasa].
- **Ontology vocabulary should be checked by the host.** SPARQL matches IRIs exactly and has no error for an unknown predicate. Checking the query's classes and predicates against the graph before execution turns a silent empty result into an actionable rejection. This extends the [empty-SELECT note](ontology-empty-result-vocabulary-feedback.md): a diagnostic, not a raw vocabulary dump.
- **Prompt headroom.** OpenAI reports about 20% on SWE-bench Verified from three reminders: persistence, "do NOT guess", and planning[^gpt41guide]. GPT-4.1 follows instructions literally, and the later instruction wins a conflict. Our rule "Do not repeat equivalent failed calls" can be read as discouraging a corrected retry.

## Limitations

- **Benchmarks are not our task.** Some GPT-5 and o-series BFCL rows may depend on harness settings. The τ-bench columns beyond the GPT-4.1 family were mapped by column order.
- **The confirmation-bias explanation is inferred.** Linking "gives up after candidates" to confirmation bias and snowballing comes from papers on factual QA, not tool errors.
- **Not retrieved:**
  - Pinterest and Snowflake accuracy figures;
  - BIRD error percentages;
  - GPT-5 `minimal` latency.
- **Not verified:**
  - Whether strict schemas pass through the Pi SDK and the `sodalis-llm` facade.
  - Whether Azure applies prompt caching to our deployment.
- **Audit sample.** The audit counts come from one live conversation and the 2026-12-09 evaluation audits. "Guessed" is a provenance heuristic.

## Open items

- Implement and measure [0112](../../TASKS/0112-home-catalogue-and-grounded-identifiers-spec.md). Any Azure run needs per-invocation consent.
- Possible follow-ups not selected for 0112:
  - a multi-turn evaluation case;
  - keeping tool identifiers across turns;
  - strict enums;
  - a stronger-model comparison;
  - retrieval for large catalogues.

[^dinsql]: Pourreza & Rafiei, "DIN-SQL", NeurIPS 2023, arXiv:2304.11015, §3, §4.1, §5.5.3.
[^uber]: Uber Engineering, "QueryGPT – Natural Language to SQL Using Generative AI", 2024-09-19, <https://www.uber.com/blog/query-gpt/>.
[^linkedin]: LinkedIn Engineering, "Practical text-to-SQL for data analytics", 2024-12-09, <https://www.linkedin.com/blog/engineering/ai/practical-text-to-sql-for-data-analytics>.
[^ikbqa]: Xiong, Bao & Zhao, "Interactive-KBQA", ACL 2024, arXiv:2402.15131, Tables 2, 7–9.
[^build2sparql]: Jung, "Build2SPARQL", arXiv:2610.00224, abstract.
[^relign]: Xu et al., "Reducing Tool Hallucination via Reliability Alignment", arXiv:2412.04141, §2.1, Table 2.
[^bfclv3]: Mao et al., "BFCL V3 Multi-Turn & Multi-Step Function Calling Evaluation", <https://gorilla.cs.berkeley.edu/blogs/13_bfcl_v3_multi_turn.html>.
[^sasha]: King et al., "Sasha", IMWUT 2024, arXiv:2305.09802, §4.4.3.
[^homebench]: Li et al., "HomeBench", ACL 2025, arXiv:2505.19628, §1, §5.3.
[^oaifc]: OpenAI, Function calling guide, "Best practices for defining functions", <https://developers.openai.com/api/docs/guides/function-calling>.
[^anthtools]: Anthropic, "Writing effective tools for agents", <https://www.anthropic.com/engineering/writing-tools-for-agents>; "Building effective agents", Appendix 2, <https://www.anthropic.com/research/building-effective-agents>.
[^genie]: Databricks, "Curate an effective Genie Agent", <https://docs.databricks.com/aws/en/genie-agents/best-practices>.
[^wei]: Wei et al., "Larger language models do in-context learning differently", arXiv:2303.03846.
[^clasheval]: Wu, Wu & Zou, "ClashEval", arXiv:2404.10198.
[^kadavath]: Kadavath et al., "Language Models (Mostly) Know What They Know", arXiv:2207.05221.
[^bfcl]: Berkeley Function Calling Leaderboard V4, <https://gorilla.cs.berkeley.edu/leaderboard.html>, FC mode, data updated 2026-04-12.
[^gpt41guide]: OpenAI Cookbook, "GPT-4.1 Prompting Guide", §1, §4, <https://developers.openai.com/cookbook/examples/gpt4-1_prompting_guide>.
[^xie]: Xie et al., "Adaptive Chameleon or Stubborn Sloth", ICLR 2024, arXiv:2305.13300.
[^snowball]: Zhang et al., "How Language Model Hallucinations Can Snowball", arXiv:2305.13534.
[^lost]: Laban et al., "LLMs Get Lost In Multi-Turn Conversation", arXiv:2505.06120, §6.2, §7.1.
[^critic]: Gou et al., "CRITIC", ICLR 2024, arXiv:2305.11738.
[^sweagent]: Yang et al., "SWE-agent", arXiv:2405.15793, §5.1.
[^ha]: Home Assistant `homeassistant/helpers/llm.py` at tag 2025.6.0, lines 76–89, 517–529, 600–691, 1095–1109, <https://github.com/home-assistant/core/blob/2025.6.0/homeassistant/helpers/llm.py#L517-L529>.
[^lcsparql]: LangChain `graph_qa/prompts.py` lines 136–150 and `graphs/rdf_graph.py` lines 59–84 at commit f425a3e, <https://github.com/langchain-ai/langchain-community/blob/f425a3ed1933173fb3694b81359d1519c4f82d36/libs/community/langchain_community/chains/graph_qa/prompts.py#L136-L150>.
[^death]: Maamari et al., "The Death of Schema Linking?", arXiv:2408.07702, §4, Table 1.
[^rasa]: Bocklisch et al., "Task-Oriented Dialogue with In-Context Learning" (Rasa CALM), arXiv:2402.12234, §3.4, §3.7, §4.2 Table 2.
[^neo4j]: Neo4j, "Text2Cypher guide", <https://neo4j.com/blog/genai/text2cypher-guide/>.
[^sage]: Rivkin et al., "SAGE", arXiv:2311.00772.
[^lccypher]: LangChain `graph_qa/cypher.py` lines 329–384 and `cypher_utils.py` lines 126–260 at commit f425a3e, <https://github.com/langchain-ai/langchain-community/blob/f425a3ed1933173fb3694b81359d1519c4f82d36/libs/community/langchain_community/chains/graph_qa/cypher_utils.py#L126-L154>.
[^picard]: Scholak et al., "PICARD", EMNLP 2021, arXiv:2109.05093.
[^gcd]: Geng et al., "Grammar-Constrained Decoding for Structured NLP Tasks without Finetuning", EMNLP 2023, arXiv:2305.13971.
[^structured]: OpenAI, Structured Outputs guide, <https://platform.openai.com/docs/guides/structured-outputs>.
[^oaistate]: OpenAI, Conversation state guide, <https://platform.openai.com/docs/guides/conversation-state>.
[^anthctx]: Anthropic, Context editing, <https://platform.claude.com/docs/en/build-with-claude/context-editing>; "Effective context engineering for AI agents", <https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents>.
[^gpt41]: OpenAI, "Introducing GPT-4.1 in the API", 2025-04-14, <https://openai.com/index/gpt-4-1/>.
