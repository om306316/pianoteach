# KeyFlow Android testing strategy

The [PRD](PRD.md) defines acceptance;
the [architecture](ARCHITECTURE.md) and `src/contracts` define the boundaries.
Lane owners test their units. QA exercises the integrated paths independently,
reviews failures with the owner and retests the fix. See
[repeatable verification](TESTING_INFRASTRUCTURE.md) for runner ownership,
test-only adapters, emulator flows and machine-readable results.

## Release matrix

Run each gate when its [phase](DEVELOPMENT_PLAN.md) lands, rerun affected
gates after fixes, then run the matrix against one candidate in phase 9.
Record SDK, emulator and physical phone availability separately. A working
bundle, host test or simulator cannot pass a physical or live-service gate.

| Gate | Host evidence | Separate acceptance evidence |
| --- | --- | --- |
| F · Foundation (1) | Strict typecheck, existing lint/tests, startup, navigation, boot error and retry | Android prebuild, clean native compile, install and offline cold launch; record each separately from Metro export |
| I · Input (2) | Native parser checks plus production subscription, status and cleanup with replayed events | Real USB and Bluetooth MIDI sessions, disconnect and recovery |
| P · Practice (3) | Event → lesson → rendered cues, controls, timing, metrics and pause | Play the reference phrase, chord and hold; check orientation, latency and frames |
| M · Imports (4) | MIDI, MusicXML and MXL bytes → validated song → playable lesson; rejection cases | Android picker, cancel, retry, save and reopen offline |
| S · Printed scores (5) | Selected-page request, known MusicXML response, correction, save and replay | Android page rendering and actual opt-in recognizer against independently annotated pages |
| A · Listening (6) | Supported recording → lesson; single-note event, permission and interruption flows | Physical microphone, noise, silence, denial, revocation and feedback timing |
| T · Teaching (7) | Attempts → assessment, progress, weak passage, drill and recommendation | Follow the resulting lesson from the learner's screens; verify accessible feedback |
| D · Retention (8) | Real SQLite queries, migration, checkpoint, restore, isolation and sync failure paths | Android restart/upgrade, document backup/restore and authorized two-account sync with disposable data |
| R · Release (9) | Integrated review, regression results, unresolved defects and retests | Candidate build, real-device checklist and measured evidence for every claimed capability |

## How to exercise the host paths

- Use `tests\*.test.ts` with `node:test`, strict assertions, `tsx` and Node 26
  `node:sqlite`. Use the production migrations and repository queries, not an
  array substitute. Keep native imports out of the pure runner. Run
  `tests\*.ui.test.tsx` separately with Jest Expo and React Native Testing
  Library under Expo 59 / RN 0.89.1.
- Replace platform boundaries, not the behavior being asserted. Drive a
  controllable `AudioPort` clock, `onInput` and `onStatus` through the actual
  runtime, lesson and controlled views. Stub platform file selection, native
  drawing and network responses as needed. Test visible labels, state and
  actions rather than snapshots of mocks. Mark any unexercised seam explicitly.

### Independent selectors

From the repository root, run only the affected tests during development:

```powershell
node --import tsx --test .\tests\score-contract.test.ts .\tests\lesson.test.ts .\tests\source-to-lesson.test.ts .\tests\transport.test.ts
.\node_modules\.bin\jest.cmd --runInBand --runTestsByPath .\tests\runtime.ui.test.tsx .\tests\printed-lesson.ui.test.tsx
```

`transport.test.ts` starts at a host event queue, not a physical port or
Kotlin packet parser. It drives `createAudioPort`, `PracticeTransport` and the
lesson, then reopens a serialized SQLite database on a new connection. The
100 BPM Wait trace holds a wrong D4 across the accepted C4; the next target
requires a release and a fresh D4. Demo checks the planned voices, played
head, seek and interruption behavior without grades. `npm run test:midi`
also sends the actual score buffer to the production Kotlin mixer, compares
the resulting gates to an independent SMF reader and scans offline PCM.
See [MIDI playback](MIDI_PLAYBACK_ARCHITECTURE.md).

`runtime.ui.test.tsx` mounts the real `usePractice` hook with `hardware`,
`studio` and the production repository. It substitutes focus, Android events,
permissions, audio I/O and the Expo database opener. It exercises failed
library startup and a failed grade write with rollback/retry. It does **not**
test navigation, a platform permission dialog, sound, rendering or device
latency. Run the real routes and Android flows separately.

`printed-lesson.ui.test.tsx` drives the real Import → Piece details →
Practice routes through Expo Router. The platform picker, staged files,
native page and audio modules, drawing and screen-reader availability are
host doubles. The picker adapter, consent, corrections, lesson, keyboard
actions and SQL are real. Pair a synthetic export with page 2, change F♯4
to G4, prove F♯4 is now rejected, resume at A4 and verify the final grade
and edit history on a separate SQLite connection. The offline path must
not start recognition, sign-in, microphone capture or a physical input
subscription. This does not establish Android picker, rendering or TalkBack
behavior.

### Musical reference and recovery

Use an original, independently specified 4/4 score at 60 BPM with no count-in.
Measure 1 has C4, D4, E4, G4 (60, 62, 64, 67) on beats 0–3, one beat each.
Measure 2 has a one-beat C4/E4/G4 chord at beat 4, A4 (69) at beat 5 for
two beats, then a rest. Keep this expected sequence independent of parser and
engine output. Use monotonic milliseconds for events and ticks, Unix time only
for saved history. Avoid sleeps.

1. In Wait for Me, tick well past C4. The strike line, indicated key, score
   and `current` must still agree. A wrong key shows an error without credit;
   release alone cannot unlock D4. Play and release each correct pitch.
   Check `index`, target, held/wrong cues and earned progress at every step.
2. Play two chord members in reverse order, repeat one, then add the missing
   pitch within the configured window. Only the complete chord advances.
   Check the timeout/retry path. With strict hold and pedal up, release A4
   early, verify the mistake, retry and hold for the required duration.
3. Repeat with count-in, tempo changes, hand/track filters, loop boundaries,
   octave/extra-note preferences and latency offset. In Continuous Play omit
   a note and play early/late; check misses and timing. Demo must not create
   practice history. Check hand/chord totals, fractional progress, percentage
   accuracy and a drill targeting the actual weak measure, not canned results.
4. Interrupt a chord or hold by pausing, switching source, losing input,
   leaving the route and backgrounding. No stuck sound, stale credit, duplicate
   listener, catch-up on resume or continued microphone capture. Repeated runs
   must bound retained events and mistakes; inspect for database, network or
   whole-screen work on each input or frame.

### Import and privacy checks

- Hand-author equivalent input files and a variant with a changed pitch to
  catch sample substitution. Check pitch, onset, duration, chord, track/hand,
  tempo, pickup, rests and one-based measures through save, reload and play.
  Compare supported recordings with a known single-note sequence. Try empty,
  malformed, truncated, oversized and unsupported inputs; expect actionable
  errors, no partial song and a successful next import.
- Preview a multi-page original PDF locally. Select a non-first page with a
  distinct phrase. Observe zero requests before consent; inspect that only
  selected pages go to the chosen endpoint. Include non-adjacent pages 2
  and 4; verify one request at a time and a decreasing response byte budget.
  Background once during confirmation and once during the first request.
  Old approval and late responses must not trigger further uploads on return;
  clear the token and require new consent. Test cancel, second-page timeout,
  invalid response and late results after a new selection. Seed a wrong note and
  unknown confidence; verify page reference, warning, correction and explicit
  review before saving. Reopen offline and play the **corrected** phrase.
  For live OMR separately compare raw notes, durations, measures and omissions
  to manual annotations before edits. Record mismatches and fixture limits;
  a stub, successful request or corrected score is not recognition accuracy.
  Keep the [measured print comparisons](MUSIC_IMPORT_AND_OMR.md#measured-print-results)
  separate: readable exports can have the wrong pitches or rhythms.
- Inspect calls, logs, saved files, cache cleanup and backup contents using
  synthetic markers. No raw microphone samples, private content or credentials
  in diagnostics; no saved passwords. Startup and practice require neither
  account nor network. OMR consent and deliberate progress sync are independent;
  no imported music, page images or recordings in sync.

### Storage and screens

- Start empty, migrate an older database, favorite and delete material, save
  mid-lesson, close and reopen. Repeated checkpoints upsert one session; a
  fresh run has a new ID. Check completed and interrupted attempts, saved
  measure, history and recommendation after restart. Simulate a failed write,
  retry, round-trip a backup, reject a malformed restore atomically and verify
  clear. With no cloud configuration stay local. Exercise offline failure,
  retry without duplicates, conflicting updates, sign-out, account switch and
  clear; verify one account cannot see or erase another's data.
- Start at launch → onboarding → home; return directly to home on relaunch.
  Navigate Learn, Library, Song, Import, Devices, Practice, Progress and
  Settings; exercise back, resume, mode/view changes, empty/loading/error
  states, bad route parameters, denied permissions, destructive confirmation
  and retry. Assert accessible names, roles, selected/disabled states and
  non-color cues. Host rendering cannot verify Android layout or TalkBack.

## Physical Android checklist

Use a development build for diagnosis, not Expo Go. Repeat acceptance on a
release-like build without a debugger. Record build, handset, Android/API,
refresh rate, keyboard, transport and test conditions. Use a representative
mid-range phone and a second supported Android version where available.

- [ ] USB OTG, 61-key keyboard: open the correct MIDI output port, verify low,
      middle and high keys, note-on/off including zero velocity, simultaneous
      keys and sustain. Unplug while held; verify pause, silence and reconnect.
- [ ] Bluetooth MIDI: confirm a registered port, then separately try a
      bonded BLE keyboard not already exposed to Android MIDI. Deny Nearby
      devices, retry, cancel a pending open, allow the 20-second timeout,
      then play a key to confirm input. Check radio loss and reconnect.
      Pairing alone must not report a connected keyboard.
- [ ] Microphone: no prompt before action; grant, deny, revoke and retry.
      Test isolated pitches, repeated notes, quiet and noisy rooms, headphones
      and speaker feedback. Compare level, session peak, attack count and
      delivered note events. Check Android's mic indicator after stop, focus
      loss, background and exit. Do not infer chord support.
- [ ] Rotate during practice and import, lock/unlock, interrupt audio, use
      Android Back, kill/relaunch after checkpoint and upgrade with data.
      Check key/strike alignment, reachability, TalkBack order, large fonts,
      contrast and reduced motion. Verify no stale input or duplicate run.
- [ ] Inspect the built release manifest and installed app, not just source:
      no developer MIDI service, simulation controls or debug test routes.
      Confirm the backup policy and the final permission list. Check private
      import storage after save, discard, process kill and next launch. Ensure
      only the authorized page images reach the chosen HTTPS origin; never
      capture real credentials or personal music in test artifacts.
- [ ] Profile normal and dense passages plus a repeated play/import cycle
      with Android frame traces and memory observations. Record sustained FPS,
      missed frames and stalls against the 60 fps target. Check for growing
      memory, listeners, open ports or orphan playback.
- [ ] Measure key press or audible onset to visible feedback with synchronized
      high-speed capture. Report sample count, resolution, median, p95, max,
      misses and target exceedances separately for USB, Bluetooth and mic.
      Compare with MIDI under 30 ms and mic under 250 ms. Label internal
      timestamp-to-render traces as partial; they exclude upstream delay.

## Recovery and lifecycle regressions

Resume via `newRun` and `lessonOptions` from the saved selection and next
filtered event index. Retain elapsed time, evidence and run identity; a
filtered pass must remain `fullSong: false`. Save a paused transport only
after it has accounted for interrupted holds. In strict Continuous play a
live cursor can already point **past** the note still being proved.

| Case | Reproduction | Required result |
| --- | --- | --- |
| Hold / pause | Interrupt the final G4 after 150 ms of a one-second strict hold, save and resume. | Require G4 again. Do not complete from the checkpoint alone. |
| Hold / autosave | At 20 BPM start G4 100 ms late; the 12-second save falls before the hold ends. | Defer a live save while a proof is pending; never store the next cursor as resolved. |
| Wait / autosave | Accept C4 then wait at D4 for over 12 seconds with no visual movement. | Preserve C4 even if the published frame stays unchanged. |
| Capture / cancellation | Leave practice during the permission prompt, then deliver a grant. | Do not request capture for the departed screen, even briefly. |
| Capture / status failure | Allow native microphone start, then reject the confirming status read before an input listener exists. | Stop capture before reporting failure. Leaving Devices cannot depend on a listener or successful status read to release the microphone. |
| Device / stale error | Start a status read, receive a newer connected-port event, then reject the original read. | Keep the newer port and inventory; do not spuriously interrupt practice. |
| Output / startup | Reject the first metronome click after MIDI subscribes, before a playing frame is published. Retry, then pause. | Report the interruption. No listener while stopped, one on retry, none after pause. |
| Output / playing | Reject app playback during a correct MIDI attack or demo tick, as can happen when Android leaves the foreground before JS receives the lifecycle event. | No uncaught event or timer error. Silence, detach and pause; preserve earned credit and visibly report the interruption. |

## Reporting

Use `PASS`, `FAIL`, `SKIP`, `NOT RUN` and `REQUIRES PHYSICAL HARDWARE`
consistently with the runner. Record blockers explicitly, not as passes.
Record the candidate revision and open issues in `DEVELOPMENT_STATUS.md`;
`test-results\summary.md` and `.json` hold environment, steps,
expected/actual results and evidence. Track defect ID, impact, owner,
reproduction, status, fix and retest. Privacy violations, data loss, crashes
and incorrect core musical progression block release. Keep failed and
unverified required gates open.

## Independent regression retest · 2026-12-25

**PASS — 15/15, none skipped.** Ran only the two Jest Expo suites above on
Windows, in band with `--cacheDirectory=.\test-results\independent-jest`.

- `runtime.ui.test.tsx` **12/12**. All three reported regressions passed:
  a failed first click releases MIDI and retry restores one listener; an
  interrupted attack pauses without losing credit; a failed microphone
  status check stops capture. The new demo-tick case also stopped playback
  without recording a grade. Injected failures produced expected diagnostics.
- `printed-lesson.ui.test.tsx` **3/3**. Backgrounding invalidated pending
  consent and blocked further page requests. A second-page failure saved no
  partial song or private diagnostic. The corrected offline lesson resumed
  and retained its grade and edit history after SQLite reopen.

This host retest does not close the physical Android checklist. No device,
live recognition service or network transfer was exercised. Native capture,
audio output, page rendering, TalkBack, frame rate and end-to-end latency
still require separate acceptance.
