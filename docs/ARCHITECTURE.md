# Architecture and integration contracts

KeyFlow is a single Android Expo development build. Expo Router handles the
stack, Zustand stores coarse app and connection state, and Expo SQLite is the
authority for student data. Native code lives under `modules`, not generated
`android`. Reanimated and Skia handle graphics; the renderer cannot mark notes
correct. The pure TypeScript modules and native parser are testable without a
device. Use small relative imports or `@/…` for `src/…`. `src/contracts` is the
one public vocabulary; coordinate extensions rather than redeclaring models.

## Music, time and evaluation

`Song` in `src/contracts/music.ts` is used everywhere including imports,
drills, review, backup and playback. Validate with `songSchema` at untrusted
boundaries. IDs are stable inside a song, MIDI channels 0-15, MIDI 60 is C4.
Offsets are quarter notes from **zero** even in compound time. Measures and
pages start at **one**. Preserve notated measure labels and pickup lengths.
Implement visible hand filters from `note.hand`, then `track.hand`. New MIDI
imports preserve unassigned hands; [legacy scores](LESSON_ENGINE.md#compile-once)
retain their fallback. Missing confidence means unknown, not 100%. Never
turn recognition errors into bundled music.

`src/engine` exports `createLesson(song, options?): Lesson`, `curriculum:
Song[]`, `recommend(preferences, sessions): Song`, `makeDrill(song, metrics):
Song | null`. Options, states and metrics are in `src/contracts/lesson.ts`.
Beats may be negative during count-in; tempo is current effective BPM;
progress is a fraction, accuracy a percentage. `index` points to the next
required event and `matched` lists pitches from that event. Demo advances
according to the score without recording practice. Never advance a waiting
event by clock alone. Prefer bounded input history and aggregate counters.

`modules/keyflow-audio` exports named `audio: AudioPort`, with no UI imports.
`audio.nowMs()` and event timestamps share the Android monotonic clock; never
compare Unix time with them. `src/runtime` manages subscriptions and permissions.
Feed input directly to the active transport, not through the router, store or
render cycle. Use one transport clock, pause on blur, app background, input
loss and interruptions. Persist progress outside the real-time path. Wall time
(`updatedAt` Unix milliseconds) is only for history and sync.

## Data and imports

`src/data` exports async `openRepository(bundledIds?: readonly string[]): Promise<Repository>` and
`createCloud(repo: Repository, setup?: CloudProject): Promise<ConfiguredCloud | null>`.
The optional cloud port resolves build defaults or a trusted device project on
account-screen access; local startup and practice do not depend on it. See
[Google sign-in and account pairing](DATABASE_SCHEMA.md#google-sign-in-on-android).
`android.scheme` declares the existing `exp+keyflow` link alongside the normal
`keyflow` links. Otherwise Expo's dev-client plugin also appends it to the
dedicated Google callback filter during prebuild. Keep that filter separate.

Library contains only user-created songs; the runtime adds curriculum. Session
IDs are upserted for checkpoints. A new run gets a fresh ID. Checkpoints store
the selected mode, filters, loop, tempo and next event index for exact resume;
`fullSong: false` excludes a partial run from mastery. No invented demo
history. Sync is a deliberate operation, separate from local startup. No
imports, OMR sources or microphone samples in progress sync. Do not commit
private keys or persist passwords. Restore rejects invalid records atomically.

`src/music` exports `parseMusicFile(file: ImportFile): Song` for MIDI, MusicXML,
MXL and supported recordings. For MIDI, `projectMidi(song)` inspects the original
tick timing and `analyzeMidi(song)` measures the current arrangement; both
use the [shared source contract](MUSIC_IMPORT_AND_OMR.md#midi-source-timing-and-analysis).
`src/runtime` supplies a unique ID and a bounded
byte array from the Android picker. A separate local Expo module renders PDF
pages on Android. The OMR boundary must process only selected pages on a
user-controlled endpoint, after consent. Return actual MusicXML/recognized
notes, review warnings and source page references. No network is required
to play a saved lesson.

## Routes and UI

`app/_layout.tsx` wraps the router in `StudioProvider` from `@/runtime`; the
provider boots the repository and contains error recovery. `app/index.tsx`
owns the branded launch transition and redirect to `/onboarding` or `/home`.
Other routes: `/learn`, `/library`, `/song?id=…`, `/devices`, `/progress`,
`/settings`, `/import`, `/practice?id=…`. Practice also accepts `mode` (wait,
continuous, demo), `hand`, `tracks` (JSON array of track IDs), `tempo` and
`resume=1`. Use router params, not serialized songs. `src/runtime` exports:

- `useStudio(selector)` over `{ready: boolean, preferences, songs, favorites,
  sessions, recommended: Song | null, error: string | null}`. `songs` includes
  curriculum and imports. `studio` actions return promises: `preferences(patch)`,
  `favorite(id, enabled)`, `deleteSong(id)`, `saveSong(song, corrections?)`,
  `saveSession(session)`, `clear()`, `backup()`, `restore()`, `reload()`.
  `studio.cloud()` resolves to `ConfiguredCloud | null`. `configureCloud(project)`
  and `removeCloud()` manage optional device setup. Surface rejected calls
  to the learner. Backup and restore use the platform document UI.
- `useDevice(selector)` over `{status: DeviceStatus, devices: MidiDevice[],
  available: boolean}` and `hardware` methods `refresh()`, `connect(id, port)`,
  `disconnect()`, `startMicrophone()`, `stopMicrophone()` (all async);
  `listen(listener: (e: InputEvent) => void): () => void` and `nowMs(): number`.
  No assumed connection on open. No automatic microphone permission at boot.
  Semantic controls, local loading, retry and empty states belong to the screen.
- `hardware.play(midiNote, velocity, durationMs)`, `hardware.click(accent)`,
  `hardware.silence()` are immediate audio commands. `hardware.stop(midiNote)`
  ends a sustained press (duration zero). Never echo audio while listening.

The `DesignProvider` uses `theme={preferences.theme}` and
`motion={preferences.motion}`; `useTheme()` returns resolved tokens. Follow
the component table in `UI_DESIGN_SYSTEM.md`. Colors on `AppText` are literal
color strings, variants match the six type keys. PracticeStage range is
`readonly [number, number]`; `onKey(pitch, down)` is present for touch only.
Snapshots interpolate toward `boundaryBeat` at `tempo` only when `moving`;
`revision` invalidates interpolation on a jump. Use `lesson.millisecondsAt`
for mapped score time, not wall time. Assessment strings are demonstrated
skills: `notes`, `rhythm`, `right`, `left`, `chords`, `reading`. Unlock through
the recommended lesson, previously attempted lessons and the next lesson
after a successful full completion. Never lock imported music.

Learn and Concert are [presentation choices](VISUALIZER_RENDERING_ARCHITECTURE.md)
on this same transport. `subscribeDecisions` delivers ordered, transient
evaluator decisions. Do not infer strikes from a moving playhead, a counter
delta or the latest snapshot; several holds may resolve on the same tick.

## Testing boundaries

Keep pure tests in `*.test.ts` with `node:test`, `node:assert/strict` and
`tsx`. Device UI test cases live in `*.ui.test.tsx` under Jest Expo. Never
import a native runtime through a barrel into a pure unit test. Native module
and Android build checks must be reported separately from a Metro export.
Status, individual subsystem documents and tests are the record of actual
coverage; these interfaces alone do not establish acceptance.
