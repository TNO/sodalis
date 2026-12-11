# Future work

Sodalis demonstrates how a conversational companion and a personal desktop
can work together. Its next stage is about turning that technical foundation
into dependable, useful support for everyday life, particularly for older
adults and people with different abilities.

The directions below are opportunities for further research and development,
not commitments or capabilities already available in the prototype.

## Companion reliability and convergence

A valuable companion must understand a question, find relevant information,
and give a clear answer that reflects what is actually known. Improving that
reliability is more important than simply adding more tools. Sodalis should
also make uncertainty understandable and remain responsive when information
is missing or a person changes their mind.

The longer-term ambition is a coherent assistant experience that combines
conversation, personal context, and carefully controlled actions. People
should not need to understand different internal operating modes to benefit
from those capabilities.

### Defined simulator-first follow-ups

The four tasks confirmed on 2026-12-10 sequence this work. Memory integration
in 0076, household startup context in 0119, in-process side-session
coordination in 0118 and native opt-in reactive rules in 0120 are implemented.
The related confirmed desktop-action bridge in 0077 is also implemented:

- [0076](https://github.com/TNO/sodalis/blob/main/TASKS/0076-preserve-memory-in-harness.md)
  integrates existing permission-governed memory into Pi.
- [0077](https://github.com/TNO/sodalis/blob/main/TASKS/0077-preserve-confirmed-actions-in-harness.md)
  connects existing registered desktop actions with desktop-owned confirmation.
- [0118](https://github.com/TNO/sodalis/blob/main/TASKS/0118-session-coordination.md)
  safely pauses a main conversation for a short side session and resumes it.
- [0119](https://github.com/TNO/sodalis/blob/main/TASKS/0119-household-session-context.md)
  supplies fresh, sourced household/resident context at session start/resume.
- [0120](https://github.com/TNO/sodalis/blob/main/TASKS/0120-reactive-household-rules.md)
  adds deterministic rules, durable deadlines, and queued notification-only
  sessions, without automatic listening or autonomous appliance control.

Memory and context can start independently; session coordination needs the
context builder, and reactive delivery needs both. The initial data is
synthetic, including full available resident profiles under the agreed
signup-consent assumption; this does not change existing memory permissions
or establish production consent validity. Real Home Assistant/account
integration, durable LLM-run recovery, and hands-free activation remain
separate. Rule-based reminders are not emergency monitoring.

## Real integrations and everyday capabilities

Connecting Sodalis to real household systems could extend the simulated-home
experience into practical support: understanding conditions in the home and
helping with appropriate controls. Email, calendar, and reminders offer
another route toward assistance with daily organisation and staying in touch.

Document explanation, message drafting, and grocery-list preparation are
promising examples of useful application support. These opportunities must
preserve user control: access to personal information and consequential
actions require clear permission and appropriate confirmation. Real-home
and personal-account integrations remain future work.

## Memory that remains correct and controllable

Personal context could make Sodalis more helpful over time, allowing it to
remember preferences and avoid asking the same questions repeatedly. The
research challenge is not just remembering more, but remembering accurately,
recognising when circumstances change, and using that information
appropriately.

People need understandable choices about what is remembered, straightforward
ways to correct or forget information, and particular care around sensitive
data. The value of memory should be demonstrated through better everyday
experiences, rather than measured only by retrieval performance.

## Accessible speech, presence, and activation

Further work could make conversation faster, clearer, and more comfortable
across different voices, abilities, and devices. Speech, readable text, and
the graphical interface should complement one another rather than make any
single interaction method essential.

Different presentations, from abstract dots to a restrained human avatar,
offer opportunities to explore comfort and accessibility. No single avatar
has been established as best for older adults. A deliberate physical button
is another possible direction for making activation easier; its form remains
open, and wake-word activation is not the current direction.

## Research validation and deployment readiness

The central question is whether Sodalis helps people accomplish meaningful
tasks with greater confidence and independence. Studies with intended users
should examine usefulness, accessibility, error recovery, and trust, while
recognising that older adults are not one uniform group.

Moving beyond the prototype also requires evidence that the system can be
operated responsibly: protecting personal information, maintaining reliable
service, and making limitations clear. A working demonstration alone does
not establish production readiness or clinical benefit.

## Further reading

The [key decisions and evidence](../architecture/decisions.md) explain the
rationale behind these directions. The
[task index](https://github.com/TNO/sodalis/blob/main/TASKS/README.md) contains
the detailed engineering follow-ups.
