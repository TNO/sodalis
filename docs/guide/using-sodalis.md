# Using Sodalis

This guide is for someone using an already configured Sodalis prototype. An
administrator can follow the [setup guide](./setup.md) to start it.

## Open the desktop

Open the address supplied by your administrator, normally
`http://127.0.0.1:4176` on the machine running Sodalis. The desktop provides
ordinary graphical applications as well as a Sodalis assistant. This local
development address is not a production deployment.

The Sodalis controls are in Dutch; the built-in Aster applications keep their
own interface. Click the avatar or dots, or focus **Begin een gesprek met
Sodalis**, to open **Praat met Sodalis**. Type a message and send it. The assistant shows a
response and, when speech output is available, speaks it.

## Speak and read

Choose **Microfoon starten** or hold **Houd ingedrukt om te spreken**, allow microphone access
when the browser asks, and speak. The dots glow warmly while listening and
animate differently while speaking. The interface shows the listening state,
transcript, and response. Microphone permission is requested on activation,
not just because the desktop was opened. Short answers are sent for recognition
when speech is detected, but energy-based detection can still miss quiet or
very short words and cannot reliably distinguish coughs or background sounds
from speech.

Choose **Instellingen** on the desktop, or open `http://127.0.0.1:4176/setup`, to
find the Assistant sidebar.
**Spraak en ondertiteling** offers speech pacing and subtitle options. If
subtitles are hidden, **Antwoord lezen** still exposes the text; errors and
confirmations remain visible. If word timing is unavailable, the caption
remains visible without highlighting. The **Avatar** picker offers **Drie
stippen** as an alternative to a 3D avatar. Choose **Terug naar desktop** when finished.

## Ask about the simulated home

When the administrator has enabled the companion workflow and started a
replay, ask about the generated home data, for example “What is the
temperature in the home?” Answers depend on the dataset, replay time, and
model; a reading may be unavailable or an answer incorrect. The replay starts
before its first observation, so ask the administrator to advance it if no
data has appeared. The replay clock does not follow the real clock. Ask for
the simulated date and time explicitly and check them: a model may otherwise
describe an old replay reading as current.

The administrator can set `COMPANION_USER_NAME` in `.env` to the name Sodalis
should use to address the person speaking. This does not rename simulated
residents or associate their data with that person.

The replay is read-only. Conversation does not move its clock, change its
dataset, or operate real devices. The separate Home Assistant simulator is a
development facility, not evidence that the replay controls a home.

## Calendar and conversation log

The assistant can read, create and edit events in Aster's local Calendar.
Confirm each creation or edit in the desktop before it takes effect. Calendar
reads open the Calendar window. This browser-local calendar is separate from
the Home Simulator agenda and does not synchronise with an online calendar.
The confirmation lists the appointment details and can also be approved by
saying "bevestig afspraak" or cancelled by saying "annuleer"; a general
"ja" does not approve an action.
Sodalis is instructed to ask for missing appointment and email details one
at a time; this depends on the selected language model. A calendar event can
include its end time, location, participants and notes. "Teams" is only
stored as a location: no meeting link or invitations are created. The
desktop's Mock Mail is a simulation and does not send real email.
The **Demomail** app shows those sample messages and local drafts. Assistant
mail actions open this window and select the message or draft they use.
Its contents live in the current desktop session and are cleared on reload;
they are separate from the optional server-side mock email reader and from
any imported or real mail app.

To inspect a conversation, open **Gesprekslog** from the desktop app launcher
and choose **Opname starten** before starting a new conversation. The log
shows available prompts, messages and tool activity. It may contain sensitive
personal information; recognised secrets are redacted, and provider entries
represent SDK request data rather than a byte-for-byte network capture.
Private model reasoning is not available. Recording is off by default, held
only in memory, and cleared when the window closes. Stopping and restarting
recording does not capture an already running conversation. The log retains
up to 2,000 entries and 20 million characters, with a one-million-character
limit per entry. Older or oversized entries are omitted and the window reports
the number omitted. Longer recordings can use substantially more browser memory.

## If something does not work

Check that the stack is running and that the browser has microphone permission
if using speech. Try typing to separate microphone issues from conversation
issues. If assistant configuration discovery fails, the desktop displays the
error and retries automatically while it remains open. If the reply is visible but
silent, try **Voorlezen**.

If Sodalis shows **Spreekt** while the microphone is on but you hear nothing,
and the sound returns after **Microfoon stoppen**, the headset is likely
causing it. Using a Bluetooth headset's microphone can switch the headset to a
call mode that silences other audio. This also happens outside Sodalis; it has
been observed with Firefox on Windows. Select a built-in or USB microphone in
the browser's microphone permission and keep the headset for sound.

Ask the
administrator to consult the
[troubleshooting reference](https://github.com/TNO/sodalis/blob/main/docs/development-stack.md#troubleshooting).
