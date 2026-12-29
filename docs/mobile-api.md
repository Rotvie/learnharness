# Mobile session API

The companion talks to Electron's authenticated mobile gateway. The gateway
forwards only these endpoints to the existing desktop-owned loopback server;
the phone never receives the desktop HTTP capability, provider keys or OAuth
credentials. The installed desktop remains the sole writer and model runner.

## Routes

- `GET /api/mobile/chats` → `{chats:[{id,title,kind,createdAt,updatedAt,pendingQuestion,pendingProblem,busy}]}`.
- `POST /api/mobile/chats`, body `{title?,kind?:"teach"|"practice"}` → `{id,title}`.
- `GET /api/mobile/chats/:id` → `MobileSession`, defined in
  `src/server/mobile-session-view.ts`.
- `POST /api/mobile/chats/:id`, body one action below → ordinary HTTP status
  with `{ok:true}` or the existing desktop error envelope.

- `DELETE /api/mobile/chats/:id` → `{ok:true}`. The desktop's own deletion in
  `preserve` mode, always: the session, its jobs and its extraction records go,
  and the graph keeps what it added. Removing the graph traces too stays on the
  desktop. 409 while a turn or a job runs, 503 while extraction winds down.
  Repeating it succeeds.
- `GET /api/mobile/chats/:id/images/:key` → `{mimeType,data}`, one submitted image.

- `POST /api/mobile/activity`, body `{chatId}` → `{ok:true}`. Answered by the
  gateway itself and never forwarded.

The app sends an activity note when the learner touches or types in a session,
at most once a minute. The gateway appends the time, device name and session id
to `mobile-activity.jsonl` in the app's user data folder, so study time can be
told apart from a screen left open. No content is recorded. A desktop without
this route answers 403, which the app ignores.

Creation preserves the desktop's per-session strong-model default. No model
configuration, credential administration, generic filesystem access, graph
deletion or plugin administration is exposed by this API.

## Voice

A voice session is a spoken conversation about one concept. ElevenLabs Agents
runs it, and audio goes straight between the phone and ElevenLabs. The desktop
keeps the API key, owns one agent per language and mints one call token at a time.

- `GET /api/mobile/voice` → `{available,sessions:[{id,topic,startedAt,status,seconds}]}`.
  `available` is false without an ElevenLabs key.
- `POST /api/mobile/voice`, body `{topic?,chatId?,fromId?,language?}` (a topic,
  a session or an earlier conversation is required; `language` is `es`, the default, or `en`) →
  `{id,topic,token,variables}`. With `chatId`, the variables carry that session's
  recent mistakes. `fromId` goes alone: it names a finished conversation, whose
  topic and session the new one takes, and the variables carry what was explained,
  what is open and how it ended, up to five conversations back. The new record
  keeps it as `continues`.
  With `lesson`, a name the phone makes up, the desktop first prepares the
  lesson: its plan and up to eight boards (`scenes`), written by the strong
  model in about a minute. Until it is ready the answer is `{preparing:true}`,
  and the phone repeats the request; the first answer takes under two seconds,
  and from then on `skip:true` starts without it. The desktop
  stops the work two minutes after it began, or 45 seconds after the phone last
  asked, and keeps a finished lesson for ten minutes in case the call does not
  connect. 402 when no ElevenLabs minutes are left, before any wait. Without
  `lesson`, `plan:true` waits up to 25 seconds for a plan alone.
- `POST /api/mobile/voice/:id`, body `{conversationId?,ended?,boards?}`: the phone
  reports the call's id once connected, then its end with the boards that came on
  screen. Without `boards`, the recap takes them from the tools the tutor called,
  which include some an interruption dropped.
- `GET /api/mobile/voice/:id` → the record: `status` (`active`, `processing`,
  `done` or `lost`), `turns`, `boards`, `understood`, `unclear`, `busy`, and
  `language`, missing in records older than the choice (Spanish).
- `DELETE /api/mobile/voice/:id` → `{ok,remote}`. Removes the record, then asks
  ElevenLabs to delete its copy; `remote` is false when that is not confirmed.
  The copy is only deleted when the id the phone reported is the one ElevenLabs
  issued with this call's token, so records older than that check stay
  unconfirmed. 409 while the call may be running (up to 25 minutes) or while
  its recap is being sent to a session. The linked session and later
  conversations stay. Repeating it succeeds.

During the call the tutor shows the prepared boards by their id with
`show_scene`. The phone leaves out the ones it cannot draw, tells the tutor what
each of the others shows (`mobile/src/lib/lesson.ts`), and refuses one that
answers a question until the learner has spoken and the tutor says what they
answered. For anything else the tutor fills the board itself: `show_on_screen`
(Markdown and LaTeX, with or without the drawing already there), `draw_plane`,
`draw_bars` and `draw_flow`. A saved board is `{title,markdown,visual?}`, where `visual` holds
the tool's name and arguments. The phone reads those defensively
(`mobile/src/lib/visual.ts`): function formulas are parsed, never evaluated.

The tutor asks for a board well before its voice gets there, so the phone holds
it until then, and drops the ones still held when the learner interrupts.

While the tutor speaks, the phone lights the figure being named, in step with
the voice's own timing. The names come from the drawing: a label, or a kind with
its colour or dashes (`mobile/src/lib/pointing.ts`). The model sends nothing for
it, and a doubtful name lights nothing.

The phone ends a call that has been paused for four minutes. Every call ends at
20 minutes. Listing sessions also recovers calls whose phone never reported the
end.

The desktop reads the finished call back from ElevenLabs by its id, so a phone
that stops mid-call loses nothing if it reported the id. ElevenLabs keeps the
transcript for 7 days and no audio. Records live in `voice/` in the data folder.
They never enter the graph, and open points reach a study session only when the
learner sends them.

The desktop window reads the same records through `GET /api/voice` and
`GET /api/voice/:id`, where `chat` is the linked session if it still exists, and
deletes them through `DELETE /api/voice/:id`.
`POST /api/voice/:id/continue` → `{chatId}` sends the recap to that session, or
to a new one it is then linked to. It sends once: `sentAt` marks it, and later
calls only answer with the session. Every saved change emits `voice-changed`.

## Snapshot

```ts
interface MobileSession {
  id: string; title: string; kind: "teach" | "practice";
  messages: {id: string; role: "user" | "assistant"; parts: MobilePart[]}[];
  pendingQuestion: null | {
    id: string; toolCallId: string; kind: "quiz" | "ask" | "explain";
    question: string; context?: string;
    mode: "single-select" | "multi-select" | "text";
    options: {label: string; value: string; index: number}[];
    questionType?: "predict" | "check";
    occurrence: Occurrence;
  };
  pendingProblem: null | {
    toolCallId: string; statement: string; mode?: string; occurrence: Occurrence;
  };
  unsupportedInteraction: string | null;
  acceptsImages: true; // absent on older desktops: do not offer photos
  busy: boolean; error: string | null; canContinue: boolean; canNext: boolean;
}
type Occurrence = {messageId:string; contentIndex:number; toolCallId:string; toolName:string};
type MobilePart =
  | {type:"text";text:string}
  | {type:"question-result";question:string;answer:string;correct?:boolean;explanation?:string;images?:string[];thinkingImages?:string[]}
  | {type:"images";images:string[]}
  | {type:"problem";statement:string}
  | {type:"reveal";statement:string;solution:string;feedback?:string}
  | {type:"notice";text:string}
  | {type:"artifact";title:string};
```

This is a projection of the saved native record, using the desktop's
`projectView`. Raw tool inputs/results, reasoning, file paths and provider
metadata are not returned. Quiz keys and explain commitments remain on the
desktop until answered; practice solutions appear only after successful
conclusion. Unimplemented plugin interactions show a specific desktop-needed
notice, rather than accepting a misleading plain-text submission.

## Actions

```ts
{type:"text",text:string,images?:Image[]}
{type:"answer",toolCallId:string,occurrence:Occurrence,
 values?:string[],text?:string,other?:string,dontKnow?:boolean,
 thinking?:string,readingThinking?:string,confidence?:number,images?:Image[]}
{type:"thinking",problemCallId:string,text:string,occurrence:Occurrence,images?:Image[]}
// Image = {type:"image",mimeType:string,data:base64}; at most 3. Text may be empty with one.
{type:"dismiss",toolCallId:string,occurrence:Occurrence}
{type:"dismiss-problem",problemCallId:string,occurrence:Occurrence}
{type:"next"} | {type:"continue"} | {type:"retry"} | {type:"stop"}
```

Always echo the snapshot's `occurrence` for question/problem actions. Stale
occurrences return 412; preserve the draft and refresh. Options use the exact
returned values, not their labels or display positions. The server performs
the same deterministic option ordering and grading as desktop; supplied
`correct`, answer keys or other extra fields have no authority.

An active native question requires `answer`; an active practice problem
requires `thinking`. A concluded practice problem waits for an explicit
`next`. Dismissal is silent and wakes no agent. `stop` aborts the selected
existing turn; a 409 means no turn remains and the client should refresh.
Model setup/subscription errors preserve the existing desktop status/envelope.

## Refresh behavior

This initial version uses snapshots: poll while visible (about one second
while busy, five seconds idle), refresh on foreground/navigation, suspend in
the background. Replies appear when the server persists a completed turn;
there is no token-by-token mobile stream yet. Polling or leaving the app
never cancels execution. Refresh after each successful action or stale-state
error. Avoid blindly retrying POSTs after network loss: first read the saved
session to determine whether the action was accepted.

Snapshots carry only image keys, since they are polled; the bytes are read once per
image. On an open question, photos are the answer; beside options they are the
learner's thinking.

Rich plugin editors and interactive desktop
artifacts are not included in this first companion. Their safe fallback is
to continue the relevant item on the computer.

Completed `demo` and `visual` steers project to assistant `artifact` cards with a
display title only. Failed or aborted visual deliveries project to a generic
notice. Their HTML/SVG, result notes, machine-facing steer text and image paths
are excluded. The local example mode uses these same DTOs but never calls this
API or persists example conversations to the paired desktop.
