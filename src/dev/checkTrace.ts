import { audio } from '../../modules/keyflow-audio';
import type { Song } from '../contracts';
import type { PracticeTransport } from '../practice/transport';

export function observe(song: Song, transport: PracticeTransport) {
  const tag = `KFTAB ${song.id} `;
  let previous = '';
  let budget = 360;
  const off = audio.onInput(e => {
    if (e.source !== 'midi' || --budget < 0) return;
    console.info(tag + JSON.stringify({ rx: e.eventType, at: e.timestampMs, channel: e.channel,
      value: e.eventType === 'pedal' ? e.down : e.midiNote }));
  });
  const frame = transport.subscribe(() => {
    const s = transport.snapshot();
    const m = s.metrics;
    const v = { phase: s.phase, index: s.index, target: s.current?.notes.map(n => n.midiNote),
      matched: s.matched, held: s.held, wrong: s.wrong, correct: m.correct, errors: m.wrong,
      extras: m.extras, misses: m.missed, early: m.earlyReleases, chords: m.chords };
    const key = JSON.stringify(v);
    if (key === previous || --budget < 0) return;
    previous = key;
    console.info(tag + JSON.stringify({ ...v, time: s.clockMs, wall: Date.now() }));
  });
  return () => { off(); frame(); };
}
