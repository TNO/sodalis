# 0117 Measure the 0112 change with the checkpointed benchmark

Status: done
Triage: needs-human (Azure consent per run)
Priority: high
Subsystem: assistant
Spec: [0112](0112-home-catalogue-and-grounded-identifiers-spec.md)
Depends on: 0113, 0114, 0115, 0116

## Scope

Run the checkpointed `avatar-support` benchmark (0107) on the integrated 0112
change and compare it with the current result (37/45). Record the result in
[Home Simulator tool-use tuning](../docs/evaluations/home-simulator-tool-use.md).
Change no benchmark code.

Every Azure run needs the user's explicit consent for that invocation. Check
which providers `.env` selects first.

## Acceptance Criteria

- The evaluation note records the score, per-case changes and catalogue token
  cost, and the evaluations README row is updated.

## Result

38/45 against 37/45 for 0111, with 98 model calls against 128. Every
identifier was grounded in the catalogue. See
[Confirmation: home catalogue and grounded identifiers (0112)](../docs/evaluations/home-simulator-tool-use.md#confirmation-home-catalogue-and-grounded-identifiers-0112).
