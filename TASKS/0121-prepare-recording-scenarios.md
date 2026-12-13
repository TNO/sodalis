# 0121 Prepare the recording scenarios

Status: blocked
Priority: high
Subsystem: desktop, assistant, home
Depends on: 0077, 0118, 0119, 0120

## Context

Prepare the local synthetic demonstration for recordings on 2026-12-14:
read dummy mail, compose a mail, create a calendar appointment, ask for a
temperature, and receive a fridge-door warning. Work in that order of
priority: fridge warning, visible mail, calendar, temperature and timing,
then integration and rehearsal. The source of truth for the earlier
assessment is the user conversation; none of these journeys is accepted
solely because a lower-level unit test passes.

## Acceptance Criteria

- [ ] Enable and exercise a repeatable, explicitly synthetic fridge-door
  scenario through the configured reactive engine and avatar, with real
  source mappings and an advancing simulation clock. Preserve occupancy
  guards, cancellation and notification-only authority.
- [x] Read and compose synthetic mail through the assistant with the
  relevant message or draft visible in the desktop. No real mail account
  or message delivery is needed.
- [x] Exercise appointment creation through the local Aster Calendar,
  including the existing user confirmation and visible result.
- [ ] Prepare a repeatable available temperature reading and verify the
  real local model gives a grounded answer. Rehearse speech, avatar,
  microphone and timing for all journeys.
- [x] Integrate the current work with the latest main without losing
  existing changes; document setup and realistic remaining limitations.

## Implementation Notes

- The reactive engine exists in `apps/server/src/assistant/harness/`. The
  example mappings are placeholders and disabled. Never invent room-wide
  occupancy evidence. A recording-only source must identify itself as
  synthetic and must not be presented as Home Simulator telemetry.
- The desktop assistant's `MockMailApplication` is a separate in-memory
  fixture, not the visible Aster Mail. Preserve the Aster iframe sandbox;
  expose only explicit semantic capabilities via `packages/desktop-host`.
- Local Aster Calendar and the Home Simulator agenda are different sources.
  Task 0074 and real-account integration are not prerequisites.
- Use local/mock providers; cloud runs require explicit consent for each run.
  Do not modify the separately owned Home Simulator MCP tools.
- Run the repository's required workspace gates for code changes. Record
  which end-to-end demonstrations were actually verified and which need
  human audio or visual review.

## Agent Notes

- 2026-12-12: Created from the recording-readiness assessment. Existing
  prepared-session and local memory changes are uncommitted and must be
  preserved. Main includes merged memory controls not in this checkout.
- 2026-12-12: Added opt-in Compose rules file and persistent state wiring.
  The current Home Simulator's complete entity catalogue and advertised
  situation types contain no fridge sensor, refrigerator event, or
  kitchen-wide presence sensor. Its scenario API supports a different
  `start_date` but does not advertise real-time clock control or sensor
  authoring. Do not map unrelated readings as fridge or presence data.
- 2026-12-12: Added a clearly synthetic, opt-in refrigerator fixture with a
  host-clock-based rule source, occupancy guard and cancellation. The
  notification reached the three-dot avatar in an isolated browser using
  mock speech. This does not verify audible TTS or microphone operation.
- 2026-12-12: Added an in-memory Sodalis Demomail view shared with the
  assistant's mock mail actions; it is not Aster Mail or a real account and
  does not send or persist mail. Reading and composing were exercised with
  the local model in an isolated desktop.
- 2026-12-12: Created and confirmed a local Aster Calendar appointment in
  the isolated desktop. A first model response misstated the weekday; the
  calendar action now calculates it and supplies it to the confirmation
  and model. A subsequent local-model run reported Monday 14 December 2026
  correctly. This grounding cannot guarantee arbitrary model prose.
- 2026-12-12: The active Home Simulator replay is historical and initially
  contains no observations. The local model reported that it could not
  provide a current temperature; do not describe replay data as real-time.
  An isolated `avatar-support` replay advanced three interaction windows
  contained a synthetic bathroom reading of 20.04 °C at
  2025-02-15 10:30 +01:00. The local model reported the value through both
  the harness and desktop, but omitted the simulated date and described it
  as current despite system guidance. A follow-up question explicitly
  asking for the simulated date and time produced the correct 15 February
  2025, 10:30 +01:00 answer. The replay clock does not follow wall time;
  ordinary questions are not reliably labelled as simulated.
- 2026-12-12: An earlier fridge prompt prefixed the warning with "Uitspraak
  uit de opname". After revision, the local model generated a polite Dutch
  request without that prefix. Model wording remains nondeterministic.
  The example fixture, launcher setup and limitations are documented in
  `apps/server/README.md`. The three-dot delivery test used mock speech,
  not a human-observed microphone, avatar animation or audible TTS.
- 2026-12-12: Workspace tests, typecheck and build passed. Human audio and
  visual rehearsal is still needed. The current worktree also contains
  earlier uncommitted prepared-session and memory changes; preserve them.
  Main has newer overlapping changes. Integration and its required full
  gates remain outstanding; do not mark the task done or overwrite changes.
- 2026-12-12: Preserved the session work in checkpoint commit `856a9e8` and
  resolved the current main merge. The main-branch memory settings assumed
  consent controlled activation; this was false in the local always-on mode.
  The status API now reports the policy, rejects ineffective deactivation,
  and the UI accurately displays the active state while allowing independent
  health consent. The local model named the temperature source as simulated
  once the guidance was placed in the active household-context prompt, but
  still omitted the date; explicitly asking for it worked. Live speech and
  microphone rehearsal remain unverified.
- 2026-12-12: The local Phonon image and model are not available in this
  environment and no speech service is running. The avatar/microphone and
  audible speech require a human rehearsal. The synthetic fridge fixture
  advances with wall time, not the Home Simulator replay clock; CR-4 and
  CR-5 describe the missing upstream capabilities.
- 2026-12-12: Strengthened the actual household-context instruction to name
  the observation date including year. A new local-model run answered the
  ordinary bathroom question with the simulated value, date and time.
  `apps/server/README.md` now gives the tested replay staging and atomic
  fridge-fixture commands. Model wording still is not deterministic.
- 2026-12-12: As a local alternative to unavailable Phonon, tested Piper
  1.8.0 with the Dutch Ronnie voice through the actual `PiperHttpEngine`
  adapter; it returned PCM for a synthetic fridge warning. The separate
  Piper engine is GPL-3.0-or-later; its distribution implications remain
  subject to review. This does not verify playback, microphone, avatar
  animation or an end-to-end voice conversation. The documented Piper
  setup is in `docs/development-stack.md`.
- 2026-12-13: Correction to the Phonon availability notes above: the earlier
  check used Docker rather than Podman. The Phonon image is cached in Podman
  and `sodalis-phonon` is running and healthy; no new model authorization
  was needed. This does not establish that the recording scenarios have
  been rehearsed with audible speech and a microphone.
