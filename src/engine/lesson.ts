import type {
  InputEvent, Lesson, LessonDecision, LessonEvent, LessonOptions, LessonPhase, LessonSnapshot,
  PianoNoteEvent, Song, SongNote,
} from '../contracts';
import { Feedback, releaseWindow, type Strike } from './feedback';
import { clockEpsilonMs, compile, upperBound } from './timeline';

interface Key {
  pitch: number;
  channel: number;
  source: InputEvent['source'];
  down: boolean;
  wrong: boolean;
  time: number;
  strike?: Strike;
}

interface Proof {
  index: number;
  remaining: number;
  failed: boolean;
  earned: Strike[];
}

type Status = 'IDLE' | 'ACTIVE' | 'PAUSED' | 'COMPLETED';

// Allow a native drain across two practice pulses. Microphone releases are
// backdated by half a 64 ms analysis window plus four 12 ms dropout hops.
const pulseMs = 32;
const releaseLookbackMs = { touch: 0, midi: 2 * pulseMs, microphone: 32 + 4 * 12 + pulseMs };

export function createLesson(
  song: Song, options: LessonOptions = {}, outbox?: LessonDecision[],
  observeKey?: (event: PianoNoteEvent, repeatedDown: boolean) => void,
): Lesson {
  const score = compile(song, options);
  const { events, map, windows, startIndex, startMs, endMs, startBeat, endBeat } = score;
  const wait = !options.mode || options.mode === 'wait';
  const demo = options.mode === 'demo';
  const loop = options.loop ?? false;
  const assessRelease = !!options.assessRelease;
  const strict = options.strictHold || assessRelease;
  const penalize = options.penalizeExtras ?? true;
  const octave = options.tolerateOctave ?? false;
  const latency = options.latencyMs ?? 0;
  const chordWindow = options.chordWindowMs ?? 200;
  const countIn = options.countInBeats ?? 2;
  const entry = startIndex === 0 ? startBeat : events[startIndex]?.startBeat ?? endBeat;
  const entryMs = map.millisecondsAt(entry);
  const leadInMs = wait || demo ? 0 : Math.min(0, (windows[startIndex]?.at ?? entryMs) - entryMs + latency);
  const entryTempo = map.bpmAt(entry);
  const countMs = countIn * 60_000 / entryTempo;
  if (countIn < 0 || chordWindow < 0 || !Number.isFinite(latency + chordWindow + countMs)) {
    throw new RangeError('Check count-in, latency and chord window.');
  }
  const last = windows[windows.length - 1];
  const lastDeadline = last.late + Math.max(latency, startMs - last.at);
  const normalEnd = demo ? endMs : Math.max(endMs, lastDeadline);
  const previous = demo ? undefined : options.previous;
  const priorElapsed = previous?.elapsedMs ?? 0;
  if (!Number.isFinite(priorElapsed) || priorElapsed < 0) throw new RangeError('Invalid saved practice time.');

  const keys = new Map<string, Key>();
  const pedals = new Set<number>();
  const seen = new Set<string>();
  const matched = new Map<number, Strike>();
  const proofs = new Map<Strike, Proof>();
  const pendingGrades = new Set<Proof>();
  const missed = new Map<number, SongNote>();
  let feedback = new Feedback(previous?.metrics);
  const checkpoint = previous && feedback.snapshot();
  let passMetrics = checkpoint;
  let passStart = startIndex;
  // Grades can settle out of order (a long bass under short melody notes).
  // Retain their original targets, not a copy of every cumulative snapshot.
  let grades: { beat: number; apply: (result: Feedback) => void }[] = [];
  let status: Status = 'IDLE';
  let cue: LessonPhase | undefined;
  let index = startIndex;
  let clock = 0;
  let started = 0;
  let elapsedAtEnd = 0;
  let finishedBeat = endBeat;
  let acceptFrom = 0;
  let countUntil = 0;
  let origin = 0; // Native timestamp at mapped beat zero, re-anchored only at transport changes.
  let playableFromMs = entryMs - countMs;
  let passEnd = normalEnd;
  let iteration = 1;
  let revision = 0;
  let seekCount = 0;

  function grade<T>(event: LessonEvent, apply: (result: Feedback) => T): T {
    grades.push({ beat: event.startBeat, apply });
    return apply(feedback);
  }

  function rewindGrades(target: number) {
    // A reopened checkpoint contains totals, not individual grades. Once
    // inside that prefix it cannot also count towards a new performance.
    if (target < passStart) {
      passStart = 0;
      passMetrics = undefined;
    }
    const before = events[target]?.startBeat ?? endBeat;
    feedback = new Feedback(passMetrics);
    grades = grades.filter(mark => mark.beat < before);
    for (const mark of grades) mark.apply(feedback);
  }

  function offset(i: number) {
    // Negative calibration can use the count-in, but not time before Play.
    return wait ? latency : Math.max(latency, playableFromMs - windows[i].at);
  }

  function deadline(i: number) {
    return windows[i].late + offset(i);
  }

  function resetPass(firstPlayableMs: number) {
    playableFromMs = firstPlayableMs;
    passEnd = demo ? endMs : Math.max(endMs, deadline(windows.length - 1));
  }

  function liveBeat(limit = endBeat, atGate = false) {
    if (clock < countUntil) return entry - (countUntil - clock) * entryTempo / 60_000;
    return atGate ? limit : Math.min(limit, map.beatAt(clock - origin));
  }

  // Copy only the presentation fields, in target order even when proofs resolve out of order.
  function accepted(event: LessonEvent, strikes: Iterable<Strike>) {
    if (!outbox) return;
    const hits = Array.from(strikes, ({ attackId, note, actual, velocity, source, time }) =>
      Object.freeze({ attackId, note, actual, velocity, source, attackMs: time }));
    hits.sort((a, b) => a.note.midiNote - b.note.midiNote);
    outbox.push({
      kind: 'accepted', iteration, clockMs: clock, event, hits: Object.freeze(hits),
      beat: wait ? event.startBeat : liveBeat(),
    });
  }

  function muted(event: LessonEvent, reason: Extract<LessonDecision, { kind: 'muted' }>['reason'], actual?: number) {
    outbox?.push({ kind: 'muted', iteration, clockMs: clock, event, reason, actual });
  }

  function snapshot(): LessonSnapshot {
    const current = events[index] ?? null;
    const counting = status !== 'IDLE' && status !== 'COMPLETED' && clock < countUntil;
    const atGate = wait && current && clock + clockEpsilonMs >= origin + windows[index].at;
    const limit = counting ? entry : wait && current ? current.startBeat : endBeat;
    let beat: number;
    if (status === 'IDLE') beat = entry;
    else if (status === 'COMPLETED') beat = finishedBeat;
    else beat = liveBeat(limit, !!atGate);
    const moving = status === 'ACTIVE' && beat < limit;
    let phase: LessonPhase;
    if (status !== 'ACTIVE') phase = status;
    else if (counting) phase = 'COUNTDOWN';
    else if (cue) phase = cue;
    else if (current && matched.size > 0 && matched.size < current.notes.length) phase = 'PARTIAL_CHORD';
    else phase = atGate ? 'WAITING_FOR_INPUT' : 'APPROACHING';

    const held = new Set<number>();
    const pressed = new Set<number>();
    const wrong = new Set<number>();
    for (const key of keys.values()) {
      held.add(key.pitch);
      if (key.down) pressed.add(key.pitch);
      if (key.wrong) wrong.add(key.pitch);
    }
    const result: LessonSnapshot = {
      phase, index, current, beat,
      measure: counting && current ? current.measure : score.measureAt(beat),
      tempo: counting ? entryTempo : map.bpmAt(beat),
      progress: index / events.length,
      matched: [...matched.keys()].sort((a, b) => a - b),
      pressed: [...pressed].sort((a, b) => a - b),
      held: [...held].sort((a, b) => a - b), wrong: [...wrong].sort((a, b) => a - b),
      metrics: feedback.snapshot(),
      elapsedMs: priorElapsed + (status === 'COMPLETED' ? elapsedAtEnd : clock - started),
      iteration, clockMs: clock, moving,
      // A paused count-in still belongs to the destination tempo, not the preceding bar.
      boundaryBeat: counting ? entry : moving ? Math.min(limit, map.nextChange(beat)) : beat,
      revision, ...(seekCount && { seekCount }),
    };
    if (proofs.size > 0) {
      const first = pendingGrades.values().next().value;
      if (first) {
        result.pendingHold = { index: first.index, measure: events[first.index].measure, progress: first.index / events.length };
      }
      let fraction = 1;
      for (const s of proofs.keys()) {
        const elapsed = clock - s.time;
        fraction = Math.min(fraction, elapsed / s.length);
        if (assessRelease && elapsed >= s.length - releaseWindow(s.length) / 2) {
          (result.releaseDue ??= []).push(s.actual);
        }
      }
      result.holdProgress = Math.max(0, fraction);
    }
    return result;
  }

  function clearInput() {
    matched.clear();
    missed.clear();
    proofs.clear();
    pendingGrades.clear();
    keys.clear();
    pedals.clear();
    cue = undefined;
  }

  function finish(when: number, beat = endBeat) {
    clearInput();
    elapsedAtEnd = Math.max(0, when - started);
    finishedBeat = beat;
    grades.length = 0;
    status = 'COMPLETED';
    revision++;
  }

  function repeat(when: number, passes: number) {
    missed.clear();
    passMetrics = feedback.snapshot();
    passStart = 0;
    grades.length = 0;
    iteration += passes;
    revision += passes;
    index = 0;
    acceptFrom = when;
    origin = when - startMs;
    resetPass(startMs);
    cue = undefined;
    for (const key of keys.values()) {
      key.strike = undefined;
      key.wrong = false;
    }
  }

  function releaseGate() {
    let attack = 0;
    let ready = 0;
    for (const s of matched.values()) {
      attack = Math.max(attack, s.time);
      ready = assessRelease ? clock : Math.max(ready, s.time + (strict ? s.length : 0));
      grade(s.event, result => result.correct(s));
    }
    if (matched.size > 1) grade(events[index], result => result.chord(true));
    accepted(events[index], matched.values());
    matched.clear();
    const previous = windows[index++];
    if (index === events.length) {
      if (loop) repeat(ready, 1);
      else finish(ready, events[index - 1].startBeat);
      return;
    }
    // Spend the verified hold on the next gap, but never pass the next gate.
    origin = Math.max(attack - previous.at, ready - windows[index].at);
    revision++;
    cue = 'CORRECT';
  }

  function detach(s: Strike) {
    const key = keys.get(s.key);
    if (key?.strike === s) key.strike = undefined;
    proofs.delete(s);
  }

  function retry() {
    for (const s of matched.values()) detach(s);
    matched.clear();
    cue = 'RETRY';
    revision++;
  }

  function commitContinuousHolds() {
    // A pause replays from the first open proof. Later, shorter notes must
    // not earn credit twice when their onsets fall inside that replay.
    for (const proof of pendingGrades) {
      if (proof.remaining) break;
      for (const s of proof.earned) grade(s.event, result => result.correct(s));
      if (events[proof.index].notes.length > 1) grade(events[proof.index], result => result.chord(!proof.failed));
      if (!proof.failed) accepted(events[proof.index], proof.earned);
      pendingGrades.delete(proof);
    }
  }

  function resolveHold(s: Strike, group: Proof, duration: number) {
    detach(s);
    const error = grade(s.event, result => result.hold(s, duration, true, assessRelease));
    group.remaining--;
    if (error) {
      group.failed = true;
      muted(s.event, error, s.actual);
      if (wait) {
        if (s.event.notes.length > 1) grade(s.event, result => result.chord(false));
        retry();
        return;
      }
      cue = 'WRONG_INPUT';
    } else if (!wait) group.earned.push(s);
    if (group.remaining === 0) {
      if (wait) releaseGate();
      else commitContinuousHolds();
    }
  }

  function verifyHolds(input?: InputEvent) {
    for (const [s, group] of proofs) {
      // A same-tick tap has an onset to grade but no physical hold to prove.
      if (s.length === 0) {
        resolveHold(s, group, 0);
        continue;
      }
      const key = keys.get(s.key);
      if (!key || (input && input.source !== key.source)) continue;
      // An ordered source edge proves the stream has reached its timestamp.
      // A render sample alone may be ahead of releases still in flight.
      const through = input?.timestampMs ?? clock - releaseLookbackMs[key.source];
      if (assessRelease) {
        // Only a real lift can pass. A key still sounding past the window fails once.
        if (through > s.time + s.length + releaseWindow(s.length) + clockEpsilonMs) {
          resolveHold(s, group, through - s.time);
        }
      } else if (through + clockEpsilonMs >= s.time + s.length) resolveHold(s, group, s.length);
    }
  }

  function closeAttack(event: LessonEvent, complete: boolean, input?: InputEvent) {
    const requiresProof = strict && matched.size > 0;
    if (requiresProof) {
      const proof: Proof = { index, remaining: matched.size, failed: !complete, earned: [] };
      if (!wait) pendingGrades.add(proof);
      for (const s of matched.values()) {
        proofs.set(s, proof);
        if (!wait) passEnd = Math.max(passEnd, s.time + s.length - origin);
      }
    } else if (wait) {
      releaseGate();
      return;
    } else {
      for (const s of matched.values()) grade(event, result => result.correct(s));
      if (event.notes.length > 1) grade(event, result => result.chord(complete));
      if (complete) accepted(event, matched.values());
    }
    if (!wait) {
      index++;
      matched.clear();
      if (complete) {
        missed.clear();
        if (!requiresProof) cue = 'CORRECT';
      }
    }
    if (requiresProof) verifyHolds(input);
  }

  function expirePartial(now = clock) {
    const event = events[index];
    if (!event || !matched.size || matched.size === event.notes.length) return;
    let first = Infinity;
    for (const hit of matched.values()) first = Math.min(first, hit.time);
    const expires = first + chordWindow;
    if (now <= expires + clockEpsilonMs || (!wait && expires >= origin + deadline(index))) return;
    const missing = event.notes.find(n => !matched.has(n.midiNote))!;
    grade(event, result => result.timeout(event, missing));
    muted(event, 'timeout');
    retry();
  }

  function advanceTimed(input?: InputEvent) {
    if (demo) {
      index = Math.max(index, upperBound(windows, clock + clockEpsilonMs, w => origin + w.at));
      return;
    }
    while (index < events.length && clock > origin + deadline(index) + clockEpsilonMs) {
      const event = events[index];
      missed.clear();
      for (const n of event.notes) {
        if (!matched.has(n.midiNote)) {
          grade(event, result => result.miss(n, event));
          missed.set(n.midiNote, n);
        }
      }
      outbox?.push({ kind: 'missed', iteration, clockMs: clock, event, missing: Object.freeze([...missed.values()]) });
      closeAttack(event, false, input);
    }
  }

  function advance(now: number, input?: InputEvent) {
    if (status !== 'ACTIVE' || !Number.isFinite(now) || now < clock) return;
    if (now > clock) cue = undefined;
    clock = now;
    if (clock + clockEpsilonMs < countUntil + leadInMs) return;
    verifyHolds(input);
    expirePartial(input?.timestampMs);
    if (wait) {
      // A seek can land in the rest after the last gate. There is then
      // nothing left to wait for, but the remaining score time still runs.
      if (index === events.length && clock + clockEpsilonMs >= origin + endMs) {
        if (loop) repeat(origin + endMs, 1);
        else finish(origin + endMs);
      }
      return;
    }
    advanceTimed(input);
    finishPass(input);
  }

  function finishPass(input?: InputEvent) {
    const end = origin + passEnd;
    if (index < events.length || proofs.size || clock + clockEpsilonMs < end) return;
    if (!loop) {
      finish(assessRelease ? clock : end);
      return;
    }
    const period = normalEnd - startMs;
    let skipped = Math.max(0, Math.floor((clock - end) / period));
    if (!demo && skipped && normalEnd === lastDeadline && clock <= end + skipped * period + clockEpsilonMs) skipped--;
    if (!demo && skipped) {
      feedback.missedPasses(events, skipped);
      outbox?.push({ kind: 'missedPasses', iteration: iteration + 1, clockMs: clock, count: skipped });
    }
    repeat(end + skipped * period, skipped + 1);
    advanceTimed(input);
  }

  function lift(id: string, key: Key, when: number) {
    keys.delete(id);
    const s = key.strike;
    if (!s) return;
    const proof = proofs.get(s);
    if (proof) resolveHold(s, proof, when - s.time);
    else if (matched.get(s.note.midiNote) === s) matched.delete(s.note.midiNote);
    else if (!strict) grade(s.event, result => result.hold(s, when - s.time, false));
  }

  function extra(key: Key, event: LessonEvent) {
    if (!penalize) return;
    grade(event, result => result.extra(event, key.pitch));
    muted(event, 'extra', key.pitch);
    key.wrong = true;
    cue = 'WRONG_INPUT';
  }

  function attack(id: string, key: Key, input: PianoNoteEvent) {
    if (key.time + clockEpsilonMs < countUntil + leadInMs) return;
    const event = events[index];
    const window = windows[index];
    const early = event && key.time + clockEpsilonMs < origin + (wait ? window.at : window.early + offset(index));
    const late = missed.get(key.pitch);
    if (key.source === 'midi') {
      const target = late && (early || !event) ? events[index - 1] : event ?? events[events.length - 1];
      grade(target, result => result.velocity(input.velocity));
    }
    if (late && (early || !event)) {
      // The missed target is already charged. Preserve the timing evidence
      // without reopening it or also charging an extra key for the same miss.
      const previous = windows[index - 1];
      if (key.time > origin + deadline(index - 1)) {
        const deviation = key.time - (origin + previous.at) - offset(index - 1);
        grade(events[index - 1], result => result.late(late, key.pitch, deviation));
        muted(events[index - 1], 'late', key.pitch);
        missed.delete(key.pitch);
        key.wrong = true;
        cue = 'WRONG_INPUT';
      }
      return;
    }
    if (!event || matched.size === event.notes.length) {
      extra(key, event ?? events[events.length - 1]);
      return;
    }
    if (input.source === 'microphone' && event.notes.length > 1) return;
    // A backdated member cannot complete a newer partial outside its window.
    for (const hit of matched.values()) {
      if (hit.time > key.time + chordWindow + clockEpsilonMs) return;
    }
    const deviation = key.time - (origin + window.at) - offset(index);
    const remaining = event.notes.filter(n => !matched.has(n.midiNote));
    const distance = (n: SongNote) => Math.abs(n.midiNote - key.pitch);
    const nearest = (notes: SongNote[]) => notes.reduce((a, b) => distance(a) <= distance(b) ? a : b);
    const sameClass = remaining.filter(n => distance(n) % 12 === 0);
    const target = sameClass.length ? nearest(sameClass) : nearest(remaining);
    const pitchMatches = target.midiNote === key.pitch || (octave && !!sameClass.length);
    if (!pitchMatches || early) {
      if (!pitchMatches && (matched.size || early)) extra(key, early && index ? events[index - 1] : event);
      else {
        grade(event, result => result.wrong(target, key.pitch, early ? deviation : undefined));
        muted(event, 'wrong', key.pitch);
        key.wrong = true;
        cue = 'WRONG_INPUT';
      }
      return;
    }
    cue = undefined;
    const release = Math.min(endBeat, target.startBeat + target.durationBeats);
    const strike: Strike = {
      attackId: input.id, event, note: target, key: id, actual: key.pitch, time: key.time,
      source: input.source, velocity: input.velocity,
      length: map.millisecondsAt(release) - window.at,
      deviation: Math.abs(deviation) < clockEpsilonMs ? 0 : deviation, tolerance: window.tolerance,
    };
    key.strike = strike;
    matched.set(target.midiNote, strike);
    if (matched.size === event.notes.length) closeAttack(event, true, input);
  }

  function input(e: InputEvent) {
    const channel = e.channel ?? 0;
    if (status !== 'ACTIVE' || demo || !Number.isFinite(e.timestampMs) ||
        e.timestampMs < acceptFrom || seen.has(e.id) || !Number.isInteger(channel) || channel < 0 || channel > 15) {
      return snapshot();
    }
    if (e.eventType !== 'pedal' && (!Number.isInteger(e.midiNote) || e.midiNote < 0 || e.midiNote > 127 ||
        !Number.isInteger(e.velocity) || e.velocity < 0 || e.velocity > 127)) return snapshot();
    if (seen.size === 1024) seen.delete(seen.values().next().value!);
    seen.add(e.id);
    // This edge can itself prove the final hold, which detaches input in advance().
    if (e.eventType === 'note_off' || (e.eventType === 'note_on' && !e.velocity)) observeKey?.(e, false);
    advance(Math.max(clock, e.timestampMs), e);
    if (status !== 'ACTIVE' || e.timestampMs < acceptFrom) return snapshot();
    if (e.eventType === 'pedal') {
      if (e.down) pedals.add(channel);
      else {
        pedals.delete(channel);
        for (const [id, key] of keys) {
          if (key.source === 'midi' && key.channel === channel && !key.down && e.timestampMs >= key.time) {
            lift(id, key, e.timestampMs);
          }
        }
      }
    } else {
      const id = `${e.source}:${channel}:${e.midiNote}`;
      const old = keys.get(id);
      if (e.eventType === 'note_off' || !e.velocity) {
        if (old?.down && e.timestampMs >= old.time) {
          old.down = false;
          if (old.source !== 'midi' || !pedals.has(channel)) lift(id, old, e.timestampMs);
        }
      } else if (!old || e.timestampMs >= old.time) {
        // MIDI sequencers can overlap distinct attacks on one channel/key.
        // Show each instance, but require a fresh physical press for credit.
        if (old?.down) {
          if (e.source === 'midi') observeKey?.(e, true);
          return snapshot();
        }
        observeKey?.(e, false);
        if (wait && old?.strike && proofs.has(old.strike)) {
          // A re-strike while the pedal is still down did not silence this hold.
          old.down = true;
          old.time = e.timestampMs;
          grade(old.strike.event, result => result.velocity(e.velocity));
          extra(old, old.strike.event);
          return snapshot();
        }
        if (old) lift(id, old, e.timestampMs);
        const key: Key = {
          pitch: e.midiNote, channel, source: e.source, down: true,
          wrong: false, time: e.timestampMs,
        };
        keys.set(id, key);
        attack(id, key, e);
      }
    }
    if (!wait && index === events.length) finishPass(e);
    return snapshot();
  }

  function moveTo(position: number, target: number) {
    clearInput();
    if (status === 'IDLE') status = 'PAUSED';
    index = target;
    acceptFrom = countUntil = clock;
    origin = clock - position;
    resetPass(position);
    if (target === events.length) passEnd = endMs;
    seekCount++;
    revision++;
    return snapshot();
  }

  return {
    events, millisecondsAt: map.millisecondsAt, snapshot, input,
    start(now) {
      if (!Number.isFinite(now) || now < 0) throw new RangeError('Expected a monotonic start time.');
      clearInput();
      seen.clear();
      if (status !== 'IDLE') feedback = new Feedback(checkpoint);
      passMetrics = checkpoint;
      passStart = startIndex;
      grades.length = 0;
      status = 'ACTIVE';
      started = clock = acceptFrom = now;
      index = startIndex;
      iteration = 1;
      seekCount = 0;
      revision++;
      resetPass(entryMs - countMs);
      countUntil = now + countMs;
      origin = countUntil - entryMs;
      if (index === events.length) finish(now);
      else advance(now);
      return snapshot();
    },
    tick(now) {
      advance(now);
      return snapshot();
    },
    pause(now) {
      advance(now);
      if (status === 'ACTIVE') {
        const interrupted = pendingGrades.values().next().value;
        if (interrupted) {
          index = interrupted.index;
          countUntil = clock;
          origin = clock - windows[index].at;
          resetPass(windows[index].at);
        }
        status = 'PAUSED';
        clearInput();
        revision++;
      }
      return snapshot();
    },
    seekMeasure(measure) {
      if (status !== 'IDLE' && status !== 'PAUSED') throw new Error('Pause before moving to another measure.');
      const beat = score.bars[measure - 1];
      if (!Number.isInteger(measure) || !(beat >= startBeat && beat < endBeat)) {
        throw new RangeError('Choose a measure inside the current section.');
      }
      const target = upperBound(events, measure - 1, event => event.measure);
      if (target >= events.length) throw new RangeError('There are no more notes in this part.');
      return moveTo(map.millisecondsAt(beat), target);
    },
    seekBy(seconds) {
      if (demo || status === 'COMPLETED') throw new Error('Choose an active or paused practice run.');
      if (seconds !== -10 && seconds !== 10) throw new RangeError('Choose a ten-second practice jump.');
      // Count-in is outside the score. At a Wait gate the real clock keeps
      // advancing but the mapped position stays at the required onset.
      const here = status === 'IDLE' || clock < countUntil ? entryMs :
        Math.min(clock - origin, wait && windows[index] ? windows[index].at : endMs);
      const position = Math.max(startMs, Math.min(endMs, here + seconds * 1000));
      const target = upperBound(windows, position - clockEpsilonMs, window => window.at);
      if (seconds < 0) rewindGrades(target);
      return moveTo(position, target);
    },
    resume(now) {
      if (status === 'PAUSED' && Number.isFinite(now) && now >= clock) {
        const gap = now - clock;
        origin += gap;
        started += gap;
        countUntil += gap;
        acceptFrom = clock = now;
        status = 'ACTIVE';
        revision++;
      }
      return snapshot();
    },
  };
}
