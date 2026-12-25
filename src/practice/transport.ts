import {
  noteName, type AudioPort, type InputEvent, type Lesson, type LessonOptions,
  type LessonSnapshot, type Preferences, type Song,
} from '../contracts';
import { createLesson } from '../engine';
import { measureGrid, upperBound } from '../engine/timeline';
import { diagnostic } from '../runtime/errors';

type Playback = Pick<Preferences, 'metronome' | 'sound' | 'source'> & {
  onAudioError?: (cause: unknown) => void;
};

export function isRunning(phase: LessonSnapshot['phase']) {
  return phase !== 'IDLE' && phase !== 'PAUSED' && phase !== 'COMPLETED';
}

// Native and touch attacks enter synchronously. UI frames merely sample this transport.
export class PracticeTransport {
  readonly lesson: Lesson;
  readonly polyphonic: boolean;
  private readonly bars: Float64Array;
  private readonly meters;
  private readonly observers = new Set<() => void>();
  private readonly voices = new Map<number, { until: number; velocity: number }>();
  private readonly demo: boolean;
  private playback?: Playback;
  private detach?: () => void;
  private nextVoice: number;
  private clickKey = '';
  private sequence = 0;
  private frame: LessonSnapshot;
  private published: LessonSnapshot;
  microphoneReading?: { pitch: number; confidence: number };

  constructor(song: Song, options: LessonOptions, private readonly audio: AudioPort) {
    this.lesson = createLesson(song, options);
    this.polyphonic = this.lesson.events.some(e => e.notes.length > 1);
    this.bars = measureGrid(song);
    this.meters = [
      { ...song.timeSignature, startBeat: 0 }, ...song.timeSignatureChanges ?? [],
    ].sort((a, b) => a.startBeat - b.startBeat);
    this.demo = options.mode === 'demo';
    this.frame = this.published = this.lesson.snapshot();
    this.nextVoice = this.frame.index;
  }

  subscribe = (notify: () => void) => {
    this.observers.add(notify);
    return () => { this.observers.delete(notify); };
  };

  snapshot = () => this.published;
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

  private demoVoices(next: LessonSnapshot, resume: boolean) {
    const now = this.lesson.millisecondsAt(next.beat);
    if (next.iteration !== this.frame.iteration) {
      this.nextVoice = 0;
      this.voices.clear();
      this.audio.silence();
    }
    for (const [pitch, voice] of this.voices) {
      if (voice.until <= now) this.voices.delete(pitch);
      else if (resume && this.playback?.sound === 'app') this.audio.play(pitch, voice.velocity, voice.until - now);
    }
    // Never replay a backlog of expired attacks after a stalled JS tick.
    for (let i = Math.max(this.nextVoice, next.index - 128); i < next.index; i++) {
      for (const note of this.lesson.events[i].notes) {
        const until = this.lesson.millisecondsAt(note.startBeat + note.durationBeats);
        if (until <= now) continue;
        const velocity = note.velocity ?? 80;
        this.voices.set(note.midiNote, { until, velocity });
        if (this.playback?.sound === 'app') this.audio.play(note.midiNote, velocity, until - now);
      }
    }
    this.nextVoice = next.index;
    return { ...next, held: [...this.voices.keys()] };
  }

  private renderAudio(next: LessonSnapshot, event: InputEvent | undefined, resume: boolean) {
    const settings = this.playback;
    const echo = settings?.sound === 'app' && settings.source !== 'microphone';
    if (!isRunning(next.phase)) {
      this.audio.silence();
      // A final accepted attack clears held keys immediately. Let its sound finish.
      if (echo && event?.eventType === 'note_on' && next.metrics.correct > this.frame.metrics.correct) {
        for (const pitch of [...this.frame.matched, event.midiNote]) this.audio.play(pitch, event.velocity, 260);
      }
    } else if (settings) {
      if (this.demo) next = this.demoVoices(next, resume);
      else if (echo && event) {
        if (event.eventType === 'note_on' && event.velocity && next.held.includes(event.midiNote)) {
          this.audio.play(event.midiNote, event.velocity, 0);
        }
        for (const pitch of this.frame.held) if (!next.held.includes(pitch)) this.audio.stop(pitch);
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
    this.publish(next, !!event);
  }

  private publish(next: LessonSnapshot, input: boolean) {
    const previous = this.frame;
    if (!isRunning(next.phase)) {
      this.detach?.();
      this.detach = undefined;
      if (next.phase === 'COMPLETED') this.voices.clear();
    }
    this.frame = next;
    if (!input && previous.phase === next.phase && next.beat === previous.beat &&
        previous.index === next.index && previous.holdProgress === next.holdProgress &&
        next.iteration === previous.iteration) return;
    this.published = next;
    for (const notify of this.observers) notify();
  }
}
