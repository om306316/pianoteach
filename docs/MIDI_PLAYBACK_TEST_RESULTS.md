# MIDI playback: event integrity and device acceptance

**Für Elise, Original score:** all 905 notes now reach the native synth in
both host runs. The old scheduler lost five under the same UI stalls. This
is a comparison of actual Kotlin gate edges and offline PCM, not a listening
test. See the [baseline diagnosis](MIDI_PLAYBACK_DIAGNOSIS.md) for the
original traces and the [playback architecture](MIDI_PLAYBACK_ARCHITECTURE.md)
for the clock, voice model and limits.

## Same files before and after

Both runs use App piano, both hands, the file tempo, the default count-in
and no click. The stressed read path replaces selected 16 ms pulses with
112 ms intervals and skips intervening display frames. The reference is
an independent JDK SMF reader, not the production parser. An audio gap
here means at least 1 ms of consecutive zero PCM **inside** a positive
source gate. Intentional rests are excluded. The separate rest check
allows the synthesizer's ordinary 65 ms release but no additional sound.

| Recording / UI load | Eligible | Old attacks | New attacks | Old gaps | New gaps |
|---|---:|---:|---:|---:|---:|
| Für Elise, normal | 905 | 905 | 905 | 3 | 0 |
| Für Elise, stalled | 905 | 900 | 905 | 8 | 0 |
| The Entertainer, live, normal | 2,655 | 2,655 | 2,655 | 225 | 0 |
| The Entertainer, live, stalled | 2,655 | 2,643 | 2,655 | 232 | 0 |
| All nine baseline files, normal | 9,741 | 9,739 | 9,741 | 340 | 0 |
| All nine baseline files, stalled | 9,741 | 9,709 | 9,741 | 364 | 0 |

The first E5 (`t2:n1`) used to start 13.334 ms late. It now opens at
frame 80,000 and closes at 90,000, including count-in at 48 kHz. The
five missing events in the stalled profile all have one attack, one
release, a matching physical key stroke and a visible body:

| ID | Score onset (ms) | Attack frame | Release frame |
|---|---:|---:|---:|
| t2:n106 | 29,904.502 | 1,515,416 | 1,517,604 |
| t2:n107 | 29,952.245 | 1,517,708 | 1,519,895 |
| t2:n123 | 34,559.448 | 1,738,853 | 1,739,895 |
| t2:n125 | 34,687.486 | 1,744,999 | 1,749,999 |
| t2:n195 | 44,687.482 | 2,224,999 | 2,229,999 |

The 7,590-byte publisher MIDI, its stalled playback and the same bytes
opened as an import produced identical 130,416.6145 ms score timelines
and identical PCM. No additional repeats were inferred from the printed
score. The 60 Hz simulation withheld 341 frames; the imported 120 Hz
simulation withheld 749. Neither changed any gate. The old stalled gap
of 44.979 ms near 44.75 s is gone. Both full-score host runs peaked at
10 mixed voices and 80 projected visible notes (102 bodies with overscan).
In the live Joplin file all 412 CC64
messages and 908 extended gates survive; 142 premature closures in the
old nominal run became zero. Velocity and channel match the reference.

## Host coverage

The real `PracticeTransport` and bridge provide the packed score.
`ScorePipe.kt` renders through production `ScorePlayer` and `Synth` at
48 kHz in 192-frame blocks. A second observer checks required viewport
bodies, their geometry and key animation, with the same score clock.
The counts below are completed runs, including repeat tests of the same
sources, **not** unique library sizes or GPU frame counts.

| Input | Runs | Parsed | Scheduled | Triggered | Released | Required tiles |
|---|---:|---:|---:|---:|---:|---:|
| Deterministic SMFs | 17 | 2,246 | 2,246 | 2,246 | 2,246 | 2,246 |
| 14 published editions, normal | 14 | 18,169 | 18,169 | 18,169 | 18,169 | 18,169 |
| Same editions, stalled | 14 | 18,169 | 18,169 | 18,169 | 18,169 | 18,169 |
| Original import, touch, touch with Sustain | 3 | 2,715 | 2,715 | 2,715 | 2,715 | 2,715 |
| Private archive, raw channels | 81 | 131,991 | 131,991 | 131,991 | 131,991 | 131,991 |
| Private preload, piano selection | 12 | 61,668 | 61,668 | 61,668 | 61,668 | 61,668 |
| **Total** | **141** | **234,958** | **234,958** | **234,958** | **234,958** | **234,958** |

- Zero missing or duplicate edges, required tile omissions, velocity
  mismatches, unexpected PCM gaps or filled rest samples. Worst scheduled
  lateness: zero frames. Against unrounded source time the tolerance is
  half a frame per edge (0.010417 ms), one frame per duration (0.020834 ms),
  plus 0.00001 ms numerical slack. All runs met it. The largest geometry
  error was below 0.000001 ms. All 14 normal/stalled PCM pairs were identical.
- Fixtures cover single notes, a trailing rest, a triad and 10/32/64-note
  chords, 128 rapid repetitions, overlapping unisons, 224 two-hand notes,
  piecewise and extreme tempos, same-tick releases, long holds, pedal,
  pedalled unison, 1,177 re-strikes under one pedal and 512 dense tiles.
  The last displayed all 512 bodies in the simulated viewport despite
  22 intentionally absent frames. Effects budgets do not cap note bodies.
- The 4 ms blocks had a worst per-file p95 render cost of 1.3723 ms,
  but a **17.6505 ms** single-block outlier on the host. Offline rendering
  does not drive an AudioTrack. No conclusion about Android underruns,
  acoustic gaps or latency follows from that timing or the PCM hashes.
- The archive contained 132,034 positive attacks, 43 without a matching
  release (23 and 20 in two files) and 57 orphan releases. These are
  reported as source anomalies, not successful playback or lost scheduled
  rows. Of 131,991 complete pairs, 3,225 are channel 10. The private piano
  arrangement excludes drums but retains the original bytes and CC64.

## Local import preflight

The local database preflight passed **735/735** after the mixer change
(previously 731/735). No imports failed or remained pending.
Reopening installed zero duplicates. The Library, Wait first
target, Demo rows, release permutation and roll projection covered 802,173
eligible piano notes, 176,386 CC64 events and 196,263 pedal extensions.
This checks selection and scheduling, **not** 735 complete PCM renders.

Four cases previously exceeded 256 logical gates. All
11,323 attacks and all 199 CC64 messages survived. The 2,701 decayed
strings freed mixer slots only after reaching silence; their original
release edges were still delivered. No audible voice was stolen.

The extreme-tempo test recovered all 148 previously omitted same-tick
pairs: 147 pedal-only voices and one zero-time gate. Other cases covered
drum exclusion, 512 visible bodies in a 640-body recording window,
unmatched note-offs and 42 minutes of score time. The observed peak of
201 mixed score voices is a measured example, not a new cap. Per-file
results stay local.

## Transport and controls

Native host tests at 44.1 and 48 kHz cover 1,270 loops without cumulative
rounding, dense cuts and stale generations, held keys across a long pedal,
silent seek restoration, 256 active score voices plus 128 touch pitches,
and an explicit rejection at 257 score voices. A separate pool allows 128
released live strings. Additional live lifts take the ordinary release.
There is one piano timbre, not a full General MIDI instrument bank.

On the full original E5 the touch version changes the mix, then matches
the untouched PCM byte-for-byte from 150 ms. With repeated sustained
touches it matches from 256 ms. Mounted and transport tests cover playing
and paused touches, Lock, ungraded Demo, persisted **Practice controls →
Playback → Sustain**, real key-up for strict holds, Wait/Continuous
ten-second jumps across tempo changes, paused and live jumps, section
and loop clamps and replacement rather than duplication of grades.
Matched 1080×608 CanvasKit captures show separate chord bodies with the
strike rail retained. These are not tablet screenshots.

## Reproducing the evidence

- `npm run test:midi` runs the deterministic and published replays.
  `node tools/testing/native.mjs all` also checks the standalone mixer
  and input cases (28 passed). The combined MIDI run with the optional
  archive and 12 preloads passed 135 tests. The seven selected mounted
  suites passed 116 tests with the verified JVM host enabled.
- Optional file-only inputs: `KEYFLOW_TEST_MIDI_ARCHIVE` for a local zip;
  `KEYFLOW_TEST_MIDI_ORDINALS` for a private test selection, with the local
  `KEYFLOW_PRIVATE_PACK` selected in that process only. These inputs are
  not needed by a normal build. The separate Mido catalogue comparison
  passed 1,827 checks on 86,831 notes across 260 tracks in 87 shipped SMFs.
- Ignored local evidence: `test-results/midi-playback/summary.json`,
  `<case>.events.json`, `private-summary.json` (each private run including
  unmatched IDs), `preload-preflight.json` and `mido-catalogue.json`.
  Baseline: `test-results/concert-flow/before-3023c77/`. Matched renders:
  `test-results/contact/flow-before-3023c77/` and `flow-after-score-clock/`.

## Android release verification (host)

Built `f41d5d9fed4cc65cf4f1aede45b0f49777998bf9` offline for ARM64.
The three builds forced `createBundleReleaseJsAndAssets`, `packageRelease`
and `assembleRelease` in separate processes, with the build cache disabled.
Only the middle build selected the personal pack and playback counters.

| Release, 2026-12-27 (UTC) | APK bytes | Catalogue scores | Personal originals | Playback counters |
|---|---:|---:|---:|---|
| Default, 12:04:43 | 56,673,511 | 126 | 0 | Off |
| Local preload | Not published | 126 | Included | On |
| Default restored, 12:19:51 | 56,673,511 | 126 | 0 | Off |

The audit matched each embedded Hermes key and payload to its input,
not just the catalogue labels. All three contained 334 Academy exercises
and the corrected Skia recorder. `app.keyflow.piano` (version code 1),
permissions, single v2 certificate and signing key matched the archived
previous release. This is **not** a check of the currently installed APK.
The normal Android output was rebuilt after the private build and is
byte-identical to the original default APK (SHA-256
`4794b4cf84cb9a6b99078d1b947a46601e28e0b70d16a90d89aa170a66a2f78f`).
Per-build receipts are local `test-results/<profile>-f41d5d9/package-check.json`
files (`standalone`, `private`, `restored`). The owner build and its inputs
must stay private.

## Android acceptance

### Moto Pad, 2026-12-28: `e2bd5a8` installed and opening recorded

The three ARM64 release builds from
`e2bd5a81904b1d07eabeb2a08462f11025c550a5` matched the `9002749`
application ID (`app.keyflow.piano`), version code 1, permissions,
single v2 signer and public key. All had 126 offline editions. Only
the owner build included the 735 verified originals in 16 categories
and playback counters. The initial and restored default builds and
the final Gradle output were identical (56,846,419 bytes, SHA-256
`8377b96d607de21ca17af74dfebe49ce6920f765b0f6522c7951ca97c416b4bd`).
Local receipts: `test-results/{standalone,private,restored}-e2bd5a8/package-check.json`.

With the expected `9002749` package idle on learner Home, one owner
update succeeded in place. The installed bytes matched the locally verified APK.
The UID and first installation time were unchanged. Home reopened
with Academy. No uninstall, data clear or preference change occurred.

The ungraded Concert Auto Fit Demo used App piano, sustain and click
off, without the microphone. The [silent playing-field recording](TILE_PREINITIALIZATION.md#moto-pad-opening-comparison)
was saved before a subsequent Android activity timestamp change ended
the pass. The last observed Demo progress was bar 17, beat 3 (26%).
No further device access occurred. Completion, return to Home,
end-of-run counters, audible continuity and online preview are not
verified. Local receipts: `test-results/moto-flow-e2bd5a8/`.

### Moto Pad, 2026-12-28: `9002749` installed in place

Two checks confirmed the intended unlocked owner tablet in landscape,
idle on KeyFlow Home with no competing surface, active playback or
microphone. The installed `a7f53b4` APK matched the signed archive.
The combined release matched its package, version, ABI, single v2 signer
and public key. One owner-only `install -r` succeeded in 2.000 s. The
installed APK matched the locally verified candidate.
The owner UID and first install time were unchanged. The existing
learner Home with Academy reopened (Android total 643 ms, wait 647 ms).
There was no uninstall, reset, permission grant or settings change.
This verifies installation continuity, not every database row.

At 09:32:44 IST the next guard could not establish all three conditions:
screen awake, no touch and expected active owner. It does not identify
which condition failed. All device access stopped **before** opening
the Demo. Home was the last confirmed screen, not a later observation.
This pass produced no playback, video, performance or online preview
result. Local receipts: `test-results/moto-flow-9002749/` (`survey`,
`before`, `install-intent`, `install-return`, `installed`, `opened`
and `stopped` JSON files).

### Moto Pad, 2026-12-28: `a7f53b4` installed, playback not verified

The existing `f41d5d9` installation matched the archived package and
signer. With KeyFlow idle on Home, a single in-place owner update took
2.235 s. The installed release bytes matched the owner APK. The UID,
first install time and learner Home with Academy were retained. Android
reported 650 ms launch time and 652 ms wait time. No uninstall, data
clear, microphone use or system setting change was needed.

Library showed 126 offline arrangements and no pending import or error.
All **16 primary category counts** matched the local index and summed
to **735**. These are counts displayed by the upgraded app, not a
byte-level readback of its database or 735 playback tests. Unlike the
earlier shelves below, each file has one primary category.

An imported, ungraded Concert Demo opened in [landscape Auto Fit](ADAPTIVE_KEYBOARD_VIEWPORT.md#e--moto-pad-2026-12-28-stationary-landscape-check).
Practice controls showed App piano, Sustain off and metronome off. The
sheet was canceled without applying changes. After one Play command,
the accessibility read returned no complete control hierarchy. The
next read-only guard detected a changed Android user-activity timestamp.
Testing stopped without further input. No Pause or return to Home was
attempted; the final screen and playback state are unknown.

Only the pre-Play field was retained. There is no usable device movie,
verified progress, completion, attack/release count, audible gap check,
underrun count, lateness, peak voice/tile count, frame pacing or memory
result for this run. The remaining transport, touch/Lock, Sustain,
linked-file and full-score cases are not verified on `a7f53b4`.
Local receipts: `test-results/moto-flow-a7f53b4/`. Neither the host
results nor the earlier partial run below fill those gaps.

### Earlier release: `f41d5d9`

**Moto Pad, 2026-12-27: installed, playback partially observed.** Earlier
checks stopped before input. On a fresh handoff the Home tab was idle
and unobstructed on four reads. The installed `3907ebf` release matched
the archived bytes and the candidate's package and signer. One in-place
owner update took 1.922 s. The installed bytes matched the private
`f41d5d9` APK. The UID, first installation time and existing learner Home
with Academy were retained, without uninstalling or clearing data.
Android reported 669 ms launch time and 678 ms wait time.

The Library showed 126 offline arrangements and no pending import or
error. Each shelf showed 12 **Your file** cards in the first viewport.
The device's shelf counts matched the local input. Shelves can overlap; this
is not a device-side count of every import.

**Für Elise — Original score, Learn Demo.** All bars, App piano, click
off. The active display reported 60 Hz. The falling-note surface measured
2,944 by 1,094 pixels and met the keyboard at y=1,416. The figures below
are cumulative observations from the guarded run, not musical event counts.

| Observation (s) | Samples with KeyFlow's audio route active | Distinct roll presentation timestamps |
|---:|---:|---:|
| 0.1 | 1 | 86 |
| 45.2 | 17 | 2,770 |
| 90.8 | 34 | 5,505 |

The first poll includes startup. The next two polls differ by 2,735
timestamps in 45.6 s, approximately 60 presentations/s. This does not
establish a dropped-frame count or prove continuous sound. The Android
activity timestamp changed before the final counters were collected. The
run stopped immediately without further input, including navigation or
restoring the previous Concert view. Completion and the final screen
are unconfirmed.

**Still unmeasured on this device:** attack and release totals, gaps,
AudioTrack underruns, scheduler lateness, output latency, peak voices
and tile bodies, missed presentations, CPU and memory. No Concert,
dense-file, transport, lifecycle, touch/Lock, Sustain, ten-second jump
or linked-file playback result was obtained in this run. Do not treat
an unavailable counter as zero. The installation, shelf, start, partial
and stop receipts are local to `test-results/moto-flow-f41d5d9/`.
