import { selectedVoices, type Lesson, type LessonOptions, type LessonSnapshot, type PlaybackNote, type Song } from '../contracts';
import { clockEpsilonMs, sustainedReleases, tempoMap, upperBound } from '../engine/timeline';

export function scorePosition(frame: LessonSnapshot, lesson: Lesson) {
  // A count-in uses the entry tempo even when a previous bar had a different tempo.
  return frame.phase === 'COUNTDOWN'
    ? lesson.millisecondsAt(frame.boundaryBeat) - (frame.boundaryBeat - frame.beat) * 60_000 / frame.tempo
    : lesson.millisecondsAt(frame.beat);
}

// One run per bar or tempo change, not one object per beat of a long rest.
export function beatGrid(song: Song, bars: Float64Array, options: LessonOptions, frame: LessonSnapshot) {
  const time = tempoMap(song, options.tempo);
  const meters = [{ ...song.timeSignature, startBeat: 0 }, ...song.timeSignatureChanges ?? []]
    .sort((a, b) => a.startBeat - b.startBeat);
  const grid: number[] = [];
  if (frame.phase === 'COUNTDOWN') {
    const period = 60_000 / frame.tempo;
    const count = options.countInBeats ?? 2;
    grid.push(time.millisecondsAt(frame.boundaryBeat) - period * count, period, count, -1);
  }
  const end = options.toMeasure ?? bars.length - 1;
  for (let bar = (options.fromMeasure ?? 1) - 1; bar < end; bar++) {
    const first = bars[bar];
    const meter = meters[upperBound(meters, first, m => m.startBeat) - 1];
    const step = 4 / meter.denominator;
    let beat = first;
    while (beat < bars[bar + 1]) {
      const limit = Math.min(bars[bar + 1], time.nextChange(beat));
      const count = Math.max(1, Math.ceil((limit - beat) / step - 1e-9));
      grid.push(time.millisecondsAt(beat), step * 60_000 / time.bpmAt(beat), count, beat === first ? 1 : 0);
      if (limit === bars[bar + 1]) break;
      beat += count * step;
    }
  }
  return Float64Array.from(grid);
}

export function playbackNotes(song: Song, lesson: Lesson, endBeat: number): PlaybackNote[] {
  const { millisecondsAt } = lesson;
  const releases = sustainedReleases(song, endBeat);
  const tracks = new Map<string, string>();
  for (const track of song.tracks) for (const note of track.notes) tracks.set(note.id, track.id);
  const notes: PlaybackNote[] = [];
  for (const event of lesson.events) {
    const startMs = millisecondsAt(event.startBeat);
    for (const target of event.notes) {
      for (const voice of selectedVoices(target)) {
        const { id, channel, startTick, endTick, midiNote, velocity = 80 } = voice;
        const keyUp = Math.min(endBeat, voice.startBeat + voice.durationBeats);
        const endMs = millisecondsAt(keyUp);
        notes.push({
          id, trackId: tracks.get(id)!, channel, startTick, endTick, midiNote, velocity, startMs, endMs,
          releaseMs: millisecondsAt(Math.max(keyUp, releases.get(id) ?? keyUp)),
        });
      }
    }
  }
  return notes;
}

// A view of the score, not a scheduler. A stalled reader can miss an entire
// note and still reconstruct every active instance, including a pedal-only tail.
export class DemoKeys {
  private cursor = 0;
  private readonly sounding = new Set<PlaybackNote>();

  constructor(readonly notes: readonly PlaybackNote[]) {}

  reset() {
    this.sounding.clear();
    this.cursor = 0;
  }

  sample(positionMs: number) {
    const through = positionMs + clockEpsilonMs;
    for (const voice of this.sounding) if (voice.releaseMs <= through) this.sounding.delete(voice);
    while (this.cursor < this.notes.length && this.notes[this.cursor].startMs <= through) {
      const note = this.notes[this.cursor++];
      if (note.releaseMs > through) this.sounding.add(note);
    }
    const held = new Set<number>(), pressed = new Set<number>();
    for (const voice of this.sounding) {
      held.add(voice.midiNote);
      if (voice.endMs > through) pressed.add(voice.midiNote);
    }
    return { held: [...held], pressed: [...pressed] };
  }
}
