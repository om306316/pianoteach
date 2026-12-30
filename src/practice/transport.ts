import {
  noteName, selectedVoices, type AudioPort, type InputEvent, type Lesson, type LessonDecision, type LessonEvent, type LessonOptions,
  type LessonSnapshot, type PianoNoteEvent, type PracticeDecision, type Preferences, type Song,
} from '../contracts';
import { createLesson } from '../engine';
import { backingEvents, clockEpsilonMs, measureGrid, requiresPolyphony, sustainedReleases, upperBound } from '../engine/timeline';
import { diagnostic } from '../runtime/errors';

type Playback = Pick<Preferences, 'metronome' | 'sound' | 'source'> & {
  hearOtherHand?: boolean;
  onAudioError?: (cause: unknown) => void;
};

type PracticeAudio = Pick<AudioPort, 'nowMs' | 'onInput' | 'silence' | 'play' | 'stop' | 'playBacking' | 'stopBacking' | 'click'>;
type DecisionListener = (batch: readonly PracticeDecision[]) => void;
const replayLimit = 256;

export interface PracticeFeedback {
  readonly attack?: { pitch: number; velocity: number };
  readonly accepted?: LessonEvent;
  readonly error?: { pitch?: number };
}

export interface KeyStroke {
  readonly id: string;
  readonly channel?: number;
  readonly velocity: number;
  readonly startMs: number;
  readonly endMs?: number;
  /** Presentation only: input was detached without observing a note-off. */
  readonly retireMs?: number;
}

export type KeyStrokes = ReadonlyMap<number, KeyStroke>;
export type KeyTracks = Readonly<Record<number, readonly KeyStroke[]>>;

export function isRunning(phase: LessonSnapshot['phase']) {
  return phase !== 'IDLE' && phase !== 'PAUSED' && phase !== 'COMPLETED';
}

// Native and touch attacks enter synchronously. UI frames merely sample this transport.
export class PracticeTransport {
  readonly lesson: Lesson;
  private readonly bars: Float64Array;
  private readonly meters;
  private readonly observers = new Set<() => void>();
  private readonly decisionObservers = new Set<DecisionListener>();
  private readonly outbox: LessonDecision[] = [];
  private readonly replay: PracticeDecision[] = [];
  private replayCursor = 0;
  private decisionSeq = 0;
  private readonly voices = new Map<number, {
    onset: number; until: number; keyUp: number; velocity: number; backingEndMs?: number;
  }>();
  private strokes: KeyStrokes = new Map();
  private tracks: KeyTracks = {};
  private readonly chordVoices = new Map<number, { pitch: number; velocity: number }>();
  private releases?: Map<string, number>;
  private backing?: readonly LessonEvent[];
  private entryBeat: number;
  readonly demo: boolean;
  private firstDemoBeat?: number;
  private readonly finishesOnAttack: boolean;
  private playback?: Playback;
  private detach?: () => void;
  private nextVoice: number;
  private clickKey = '';
  private sequence = 0;
  private frame: LessonSnapshot;
  private published: LessonSnapshot;
  private displayed: LessonSnapshot;
  private presentation?: PracticeFeedback;
  private gate?: { positionMs: number; elapsedMs: number };
  private readonly endBeats = new Map<number, number>();
  microphoneReading?: { pitch: number; confidence: number };

  constructor(private readonly song: Song, private readonly options: LessonOptions, private readonly audio: PracticeAudio) {
    this.lesson = createLesson(song, options, this.outbox, this.observeKey);
    this.bars = measureGrid(song);
    this.meters = [
      { ...song.timeSignature, startBeat: 0 }, ...song.timeSignatureChanges ?? [],
    ].sort((a, b) => a.startBeat - b.startBeat);
    this.demo = options.mode === 'demo';
    this.finishesOnAttack = (options.mode ?? 'wait') === 'wait' && !options.strictHold && !options.assessRelease;
    if (this.demo) this.releases = sustainedReleases(song, this.bars[options.toMeasure ?? this.bars.length - 1]);
    this.frame = this.published = this.displayed = this.lesson.snapshot();
    this.entryBeat = this.frame.beat;
    this.nextVoice = this.frame.index;
  }

  get polyphonic() {
    return requiresPolyphony(this.lesson.events, this.options, this.frame.index);
  }

  get feedback() {
    return this.presentation;
  }

  get keyStrokes() {
    return this.strokes;
  }

  get keyTracks() {
    return this.tracks;
  }

  get demoStartBeat() {
    return this.firstDemoBeat;
  }

  get confirmedGate() {
    return this.gate;
  }

  get contactEnds(): ReadonlyMap<number, number> {
    return this.endBeats;
  }

  subscribe = (notify: () => void) => {
    this.observers.add(notify);
    return () => { this.observers.delete(notify); };
  };

  subscribeDecisions = (notify: DecisionListener) => {
    this.decisionObservers.add(notify);
    return () => { this.decisionObservers.delete(notify); };
  };

  // Independent cursors let a new surface catch up without consuming another surface's history.
  decisionsSince = (seq: number): readonly PracticeDecision[] => {
    const count = Math.min(this.replay.length, this.decisionSeq - Math.floor(seq));
    const decisions: PracticeDecision[] = [];
    for (let i = count; i > 0; i--) {
      decisions.push(this.replay[(this.replayCursor + replayLimit - i) % replayLimit]);
    }
    return decisions;
  };

  nowMs = () => this.audio.nowMs();
  snapshot = () => this.published;
  displaySnapshot = () => this.displayed;
  phase = () => this.frame.phase;
  running = () => isRunning(this.frame.phase);
  finished = () => this.frame.phase === 'COMPLETED';

  setClick(enabled: boolean) {
    if (this.playback) this.playback = { ...this.playback, metronome: enabled };
  }

  beatInBar(frame: LessonSnapshot) {
    if (frame.phase === 'COUNTDOWN') return -Math.ceil(frame.boundaryBeat - frame.beat);
    const meter = this.meters[Math.max(0, upperBound(this.meters, frame.beat, m => m.startBeat) - 1)];
    const offset = frame.beat - (this.bars[frame.measure - 1] ?? 0);
    return Math.floor(Math.max(0, offset) * meter.denominator / 4 + 1e-7) + 1;
  }

  play(settings: Playback) {
    if (isRunning(this.frame.phase) || this.frame.phase === 'COMPLETED') return;
    if (!this.demo && settings.source === 'microphone' && this.polyphonic) {
      throw new Error('Microphone listens for one note. Choose Melody, MIDI or Touch for this section.');
    }
    if (!this.demo) {
      if (!settings.hearOtherHand || settings.sound !== 'app' || settings.source === 'microphone') {
        this.backing = undefined;
        this.voices.clear();
      } else if (!this.backing) {
        this.backing = backingEvents(this.song, this.options, this.bars);
        if (this.backing) {
          this.releases ??= sustainedReleases(this.song, this.bars[this.options.toMeasure ?? this.bars.length - 1]);
          // A checkpoint or jump is an entry boundary. A pause within the pass can resume a sustain.
          this.nextVoice = upperBound(this.backing, this.lesson.millisecondsAt(this.entryBeat) - clockEpsilonMs,
            event => this.lesson.millisecondsAt(event.startBeat));
        }
      }
    }
    const time = this.audio.nowMs();
    this.playback = settings;
    this.microphoneReading = undefined;
    const resume = this.frame.phase === 'PAUSED';
    if (!this.demo && settings.source !== 'touch') {
      this.detach = this.audio.onInput(this.receive);
    }
    this.update(resume ? this.lesson.resume(time) : this.lesson.start(time), undefined, resume);
  }

  pulse = () => {
    if (isRunning(this.frame.phase)) this.update(this.lesson.tick(this.audio.nowMs()));
  };

  touch = (midiNote: number, down: boolean) => {
    if (!isRunning(this.frame.phase)) return;
    this.receive({
      id: `touch:${++this.sequence}`, midiNote, noteName: noteName(midiNote),
      velocity: down ? 90 : 0, timestampMs: this.audio.nowMs(),
      eventType: down ? 'note_on' : 'note_off', confidence: 1, source: 'touch',
    });
  };

  private receive = (event: InputEvent) => {
    const settings = this.playback;
    if (!settings || this.demo || event.source !== settings.source || !isRunning(this.frame.phase)) return;
    const next = this.lesson.input(event);
    if (event.source === 'microphone' && event.eventType === 'note_on') {
      this.microphoneReading = { pitch: event.midiNote, confidence: event.confidence };
    }
    this.update(next, event);
  };

  pause = () => {
    if (isRunning(this.frame.phase)) this.update(this.lesson.pause(this.audio.nowMs()));
  };

  seekMeasure(measure: number) {
    const next = this.lesson.seekMeasure(measure);
    this.entryBeat = next.beat;
    this.nextVoice = next.index;
    if (this.demo) this.firstDemoBeat = this.lesson.events[next.index]?.startBeat;
    this.voices.clear();
    this.clickKey = '';
    this.microphoneReading = undefined;
    this.publish(next, true);
  }

  private scoreVoices(next: LessonSnapshot, resume: boolean) {
    if (this.backing && next.phase === 'COUNTDOWN') return next;
    const events = this.backing ?? this.lesson.events;
    const now = this.lesson.millisecondsAt(next.beat);
    if (next.iteration !== this.frame.iteration) {
      this.nextVoice = 0;
      this.voices.clear();
      if (this.demo) {
        this.firstDemoBeat = undefined;
        this.endBeats.clear();
        this.audio.silence();
      } else this.audio.stopBacking();
    }
    if (this.demo) this.firstDemoBeat ??= events[this.nextVoice]?.startBeat;
    // The learner index advances on credit. Only the gated score beat can introduce a backing onset.
    const through = this.demo ? next.index :
      upperBound(events, now + clockEpsilonMs, event => this.lesson.millisecondsAt(event.startBeat));
    for (const [pitch, voice] of this.voices) {
      if (voice.until <= now + clockEpsilonMs ||
        (voice.backingEndMs !== undefined && voice.backingEndMs <= next.elapsedMs + clockEpsilonMs)) {
        this.voices.delete(pitch);
      }
    }
    // Retain long voices across a stall, but issue at most one attack per sounding pitch.
    for (let i = this.nextVoice; i < through; i++) {
      for (const note of events[i].notes) {
        const keyUp = note.startBeat + note.durationBeats;
        if (this.demo && keyUp > (this.endBeats.get(note.midiNote) ?? -Infinity)) this.endBeats.set(note.midiNote, keyUp);
        let release = keyUp;
        // A shorter unison on another channel may have a longer pedal tail.
        if (this.releases?.size) {
          for (const voice of selectedVoices(note)) release = Math.max(release, this.releases.get(voice.id) ?? 0);
        }
        const until = this.lesson.millisecondsAt(release);
        if (until <= now + clockEpsilonMs) continue;
        const prior = this.voices.get(note.midiNote);
        this.voices.set(note.midiNote, {
          onset: i, velocity: note.velocity ?? 80, until: Math.max(until, prior?.until ?? 0),
          keyUp: Math.max(this.lesson.millisecondsAt(keyUp), prior?.keyUp ?? 0),
        });
      }
    }
    if (isRunning(next.phase) && this.playback?.sound === 'app') {
      for (const [pitch, voice] of this.voices) {
        if (!resume && voice.onset < this.nextVoice) continue;
        if (this.demo) this.audio.play(pitch, voice.velocity, voice.until - now);
        else {
          // A closed gate stops new onsets, not the synth envelope. Pauses stop both.
          const remaining = Math.min(voice.until - now, (voice.backingEndMs ?? Infinity) - next.elapsedMs);
          this.audio.playBacking(pitch, voice.velocity, remaining);
          voice.backingEndMs = next.elapsedMs + remaining;
        }
      }
    }
    this.nextVoice = through;
    if (!this.demo) return next;
    const pressed: number[] = [];
    for (const [pitch, voice] of this.voices) if (voice.keyUp > now + clockEpsilonMs) pressed.push(pitch);
    return { ...next, held: [...this.voices.keys()], pressed };
  }

  private renderAudio(next: LessonSnapshot, event: InputEvent | undefined, resume: boolean) {
    const settings = this.playback;
    const echo = settings?.sound === 'app' && settings.source !== 'microphone';
    if (!isRunning(next.phase)) {
      this.audio.silence();
      // A pause samples the same voices as a tick, without playing or retriggering them.
      if (this.demo) return this.scoreVoices(next, false);
      // A final accepted attack clears held keys immediately. Let its sound finish.
      if (echo && this.finishesOnAttack && event?.eventType === 'note_on' && event.velocity &&
        next.metrics.correct > this.frame.metrics.correct) {
        for (const voice of this.chordVoices.values()) this.audio.play(voice.pitch, voice.velocity, 260);
        this.audio.play(event.midiNote, event.velocity, 260);
      }
    } else if (settings) {
      if (this.demo || this.backing) next = this.scoreVoices(next, resume);
      if (!this.demo && echo && event) {
        // MIDI velocity observations distinguish a real pedal re-strike from a duplicate down.
        if (event.eventType === 'note_on' && event.velocity && next.held.includes(event.midiNote) &&
          (!this.frame.held.includes(event.midiNote) ||
            next.metrics.observations?.velocityCount !== this.frame.metrics.observations?.velocityCount)) {
          this.audio.play(event.midiNote, event.velocity, 0);
        }
        for (const pitch of this.frame.held) if (!next.held.includes(pitch)) this.audio.stop(pitch);
      }
      if (echo && this.finishesOnAttack) {
        if (next.revision !== this.frame.revision) this.chordVoices.clear();
        for (const pitch of this.chordVoices.keys()) if (!next.matched.includes(pitch)) this.chordVoices.delete(pitch);
        if (event?.eventType === 'note_on' && event.velocity) {
          const target = next.matched.find(pitch => !this.chordVoices.has(pitch));
          if (target !== undefined) this.chordVoices.set(target, { pitch: event.midiNote, velocity: event.velocity });
        }
      }
      const beat = this.beatInBar(next);
      const key = `${next.iteration}:${next.measure}:${beat}`;
      if (key !== this.clickKey && (this.demo || settings.source !== 'microphone')
        && settings.sound !== 'silent' && settings.metronome) this.audio.click(beat === 1);
      this.clickKey = key;
    }
    return next;
  }

  private update(next: LessonSnapshot, event?: InputEvent, resume = false) {
    try {
      next = this.renderAudio(next, event, resume);
    } catch (cause) {
      // Android may lose foreground after grading but before playing the sound.
      const report = this.playback?.onAudioError;
      this.publish(this.lesson.pause(next.clockMs), true);
      try { this.audio.silence(); } catch (error) { diagnostic('Silencing interrupted audio', error); }
      if (!report) throw cause;
      report(cause);
      return;
    }
    this.publish(next, !!event, event);
  }

  private takeDecisions() {
    if (!this.outbox.length) return;
    const batch = this.outbox.map(entry => {
      const decision = Object.freeze({ ...entry, seq: ++this.decisionSeq });
      this.replay[this.replayCursor] = decision;
      this.replayCursor = (this.replayCursor + 1) % replayLimit;
      return decision;
    });
    this.outbox.length = 0;
    return Object.freeze(batch);
  }

  // Retain the last evaluated edge across a batched note-off, not across a new pass.
  private feedbackFor(
    before: LessonSnapshot, next: LessonSnapshot, decision?: PracticeDecision, event?: InputEvent,
  ): PracticeFeedback | undefined {
    if (this.demo || !isRunning(before.phase) || next.phase === 'PAUSED') return;
    if (next.iteration !== before.iteration && decision?.iteration !== next.iteration) return;
    const attack = event?.eventType === 'note_on' && event.source === 'midi' && event.velocity &&
      next.metrics.observations?.velocityCount !== before.metrics.observations?.velocityCount
      ? { pitch: event.midiNote, velocity: event.velocity } : undefined;
    if (decision?.kind === 'accepted') return { attack, accepted: decision.event };
    if (decision?.kind === 'muted') return { attack, error: { pitch: decision.actual } };
    if (decision?.kind === 'missed') return { attack, error: { pitch: decision.missing[0]?.midiNote } };
    if (attack) return { attack };
    if (next.index === before.index && next.revision === before.revision &&
      next.matched.length <= before.matched.length) return this.presentation;
    return undefined;
  }

  private observeKey = (event: PianoNoteEvent, repeatedDown: boolean) => {
    const { midiNote: pitch, channel = 0, velocity, id } = event;
    const at = this.frame.elapsedMs + (event.timestampMs - this.frame.clockMs);
    const line = this.tracks[pitch] ?? [];
    if (event.eventType === 'note_on' && velocity) {
      const strike = { id, channel, velocity, startMs: at };
      if (!repeatedDown) this.strokes = new Map(this.strokes).set(pitch, strike);
      this.tracks = { ...this.tracks, [pitch]: [...line.filter(n => n.retireMs === undefined), strike] };
      return;
    }
    // MIDI 1.0 carries no release ID. Pair FIFO within this channel, as in the file parser.
    const pressed = line.find(n => n.channel === channel && n.endMs === undefined && n.retireMs === undefined);
    if (!pressed || at < pressed.startMs) return;
    const keep = line.filter(n => n.channel !== channel ||
      (n !== pressed && n.endMs === undefined && n.retireMs === undefined));
    this.tracks = { ...this.tracks, [pitch]: [...keep, { ...pressed, endMs: at }] };
  };

  private retireKeys(next: LessonSnapshot) {
    if (next.phase === 'IDLE' || next.seekCount !== this.frame.seekCount) {
      this.strokes = new Map();
      this.tracks = {};
      return;
    }
    if (next.phase === 'PAUSED') this.strokes = new Map();
    // Non-strict Wait ends on attack. Let just those still-down levers
    // follow the final written voices, without inventing a physical release.
    const last = this.outbox.at(-1);
    const closing = this.finishesOnAttack && next.phase === 'COMPLETED' && last?.kind === 'accepted'
      ? last.hits : [];
    function retire(stroke: KeyStroke): KeyStroke {
      if (stroke.endMs !== undefined || stroke.retireMs !== undefined) return stroke;
      const hit = closing.find(h => h.attackId === stroke.id);
      const remaining = hit ? millisecondsAt(hit.note.startBeat + hit.note.durationBeats) - millisecondsAt(next.beat) : 0;
      return { ...stroke, retireMs: next.elapsedMs + remaining };
    }
    const { millisecondsAt } = this.lesson;
    this.tracks = Object.fromEntries(Object.entries(this.tracks).map(([pitch, line]) => [pitch, line.map(retire)]));
  }

  private publish(next: LessonSnapshot, input: boolean, event?: InputEvent) {
    const previous = this.frame;
    if (next.iteration !== previous.iteration) this.entryBeat = this.bars[(this.options.fromMeasure ?? 1) - 1];
    // A jump or interrupted Continuous hold can rewind the score while paused.
    if (this.backing && next.phase === 'PAUSED' && (next.seekCount !== previous.seekCount ||
      next.iteration !== previous.iteration || next.beat < previous.beat)) {
      this.backing = undefined;
      this.voices.clear();
    }
    if (!isRunning(next.phase)) {
      if (!this.demo) this.retireKeys(next);
      this.detach?.();
      this.detach = undefined;
      this.chordVoices.clear();
      if (next.phase === 'COMPLETED') this.voices.clear();
    }
    this.frame = next;
    const batch = this.takeDecisions();
    if (next.iteration !== previous.iteration || next.seekCount !== previous.seekCount) {
      this.gate = undefined;
      if (!this.demo || next.seekCount !== previous.seekCount) this.endBeats.clear();
    }
    if (batch) {
      for (const decision of batch) {
        if (decision.kind !== 'accepted' || decision.iteration !== next.iteration) continue;
        // The replay ring clears on pause. Keep only the furthest admitted
        // release per pitch so an overlapping note can outlast the final tap.
        for (const { note } of decision.hits) {
          const end = note.startBeat + note.durationBeats;
          if (end > decision.beat && end > (this.endBeats.get(note.midiNote) ?? -Infinity)) {
            this.endBeats.set(note.midiNote, end);
          }
        }
        if (!(this.options.strictHold || this.options.assessRelease) || (this.options.mode ?? 'wait') !== 'wait') continue;
        // releaseGate spends the proven hold immediately; the roll still traverses that gap.
        const onset = this.lesson.millisecondsAt(decision.event.startBeat);
        const limit = this.gate ? this.gate.positionMs + next.elapsedMs - this.gate.elapsedMs : onset;
        this.gate = { positionMs: Math.min(onset, limit), elapsedMs: next.elapsedMs };
      }
    }
    if (next.phase === 'PAUSED' || previous.phase === 'PAUSED') {
      this.replay.length = this.replayCursor = 0;
    }
    const changed = input || previous.phase !== next.phase || next.beat !== previous.beat ||
      previous.index !== next.index || previous.holdProgress !== next.holdProgress ||
      next.iteration !== previous.iteration;
    if (changed || batch) this.presentation = this.feedbackFor(previous, next, batch?.at(-1), event);
    if (changed) {
      this.published = next;
      // UI components describe musical changes; fractional travel runs on the display clock.
      const drawn = this.displayed;
      if (input || batch || next.phase !== drawn.phase || next.revision !== drawn.revision ||
        next.moving !== drawn.moving || next.index !== drawn.index || next.tempo !== drawn.tempo ||
        next.measure !== drawn.measure || Math.floor(next.beat) !== Math.floor(drawn.beat) ||
        this.beatInBar(next) !== this.beatInBar(drawn) || next.held.length !== drawn.held.length ||
        next.pressed?.length !== drawn.pressed?.length ||
        (next.holdProgress !== drawn.holdProgress && (next.holdProgress === undefined ||
          drawn.holdProgress === undefined || next.clockMs - drawn.clockMs >= 64))) {
        this.displayed = next;
      }
    }
    // Notify the current listeners once, even if the frame coalesces or a surface remounts during delivery.
    if (batch) {
      for (const notify of [...this.decisionObservers]) {
        try { notify(batch); } catch (cause) { diagnostic('Practice decision observer', cause); }
      }
    }
    if (changed) for (const notify of this.observers) notify();
  }
}
