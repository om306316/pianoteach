import { noteName, type Song } from '../contracts';
import { analyzeMidi } from '../music';

export interface MidiFacts {
  durationMs: number;
  tracks: number;
  notes: number;
  tempo: number;
  // From instrument programs and names in the file, not from the title.
  piano: 'solo' | 'includes' | 'none';
  // Estimated from the pitch layout. One-hand files are mostly melody lines.
  hands: 'one' | 'two';
  difficulty: string;
  range: string;
  instruments: string[];
}

export function midiFacts(song: Song): MidiFacts {
  const { metrics, tracks, difficulty } = analyzeMidi(song);
  const sounding = tracks.filter(track => track.noteCount > 0);
  const piano = sounding.filter(track => track.piano === 'piano' || track.piano === 'possible');
  const instruments = [...new Set(sounding.map(track => track.instrument || (track.piano === 'possible' ? 'Possible piano' : track.piano)))];
  const share = (count: number) => metrics.noteCount ? count / metrics.noteCount : 0;
  return {
    durationMs: metrics.durationMs,
    tracks: sounding.length,
    notes: metrics.noteCount,
    tempo: Number(song.tempo.toFixed(1)),
    piano: piano.length && piano.length === sounding.length ? 'solo' : piano.length ? 'includes' : 'none',
    hands: share(metrics.leftNoteCount) >= 0.1 && share(metrics.rightNoteCount) >= 0.1 ? 'two' : 'one',
    difficulty: String(difficulty),
    range: metrics.noteCount ? `${noteName(metrics.pitchMin)}–${noteName(metrics.pitchMax)}` : '',
    instruments: instruments.slice(0, 4),
  };
}

export function duration(ms: number) {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
