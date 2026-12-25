import type { Song, SongTrack } from '../contracts/music';
import { arrange, type WrittenBar } from './arrangement';
import { byBeat, check, COMMON_TIME, explicitHand, fileTitle, MAX_MEASURES, metadata, type Source } from './common';
import { barlines, instrumentInfo, readPartBar, type Instrument, type PartState } from './notation';
import type { XmlElement } from './xml';

interface ScorePage {
  root: XmlElement;
  page?: number;
}

function structure(root: XmlElement) {
  const parts = new Map<string, XmlElement[]>();
  let measures: XmlElement[] = [];
  if (root.tag === 'score-partwise') {
    for (const element of root.all('part')) {
      const id = element.attr.id;
      check(id && !parts.has(id), 'Missing or duplicated MusicXML part ID.');
      parts.set(id, element.all('measure'));
    }
    measures = parts.values().next().value ?? [];
  } else {
    measures = root.all('measure');
    measures.forEach((m, i) => {
      for (const p of m.all('part')) {
        const id = p.attr.id;
        const list = parts.get(id) ?? [];
        check(id && list.length === i, 'Missing or duplicated MusicXML part in a measure.');
        list.push(p);
        parts.set(id, list);
      }
    });
  }
  check(parts.size > 0 && parts.size <= 256 && measures.length > 0,
    'The MusicXML score must contain measures and 1–256 parts.');
  check([...parts.values()].every(p => p.length === measures.length),
    'The MusicXML parts have different measure counts. Align them before import.');
  const definitions = new Map<string, XmlElement>();
  for (const part of root.get('part-list')?.all('score-part') ?? []) {
    check(part.attr.id && !definitions.has(part.attr.id), 'Missing or duplicated MusicXML part definition.');
    definitions.set(part.attr.id, part);
  }
  return { parts, measures, definitions };
}

function partState(definition: XmlElement | undefined, i: number): PartState {
  const instruments = new Map<string, Instrument>();
  for (const el of definition?.all('score-instrument') ?? []) {
    instruments.set(el.attr.id, { name: el.text('instrument-name') || undefined });
  }
  for (const el of definition?.all('midi-instrument') ?? []) {
    instruments.set(el.attr.id, { ...instruments.get(el.attr.id), ...instrumentInfo(el) });
  }
  const instrument = instruments.values().next().value;
  const name = definition?.text('part-name') || instrument?.name || `Part ${i + 1}`;
  const track: SongTrack = {
    id: `t${i + 1}`, name, notes: [], hand: explicitHand(name),
    instrument: instrument?.name, program: instrument?.program, channel: instrument?.channel,
  };
  return { track, instruments, divisions: 1, staves: 1, meter: COMMON_TIME, transpose: 0 };
}

function deduplicate<T extends { startBeat: number }>(events: T[], warnings: Set<string>): T[] {
  const result: T[] = [];
  for (const event of events.sort(byBeat)) {
    const previous = result.at(-1);
    if (previous && Math.abs(previous.startBeat - event.startBeat) < 1e-7) {
      if (JSON.stringify(previous) !== JSON.stringify(event)) {
        warnings.add('Some parts disagree on tempo, key or meter. The first marking was used.');
      }
    } else result.push(event);
  }
  return result;
}

export function readMusicXml(file: Source, scores: ScorePage[]): Song {
  const warnings = new Set<string>();
  const bars: WrittenBar[] = [];
  const tracks: SongTrack[] = [];
  const first = scores[0].root;
  const identification = first.get('identification');
  const pdf = scores[0].page !== undefined;
  const recognized = pdf || identification?.get('encoding')?.all('software')
    .some(el => /\b(audiveris|homr|andromr)\b/i.test(el.value));
  if (recognized) {
    warnings.add('Compare pitches, rhythms and missing notes with the printed score. Recognition can be wrong.');
  }
  if (scores.length > 1) {
    warnings.add('Pages were recognized independently. Verify the part order, key, meter and ties at page breaks.');
  }
  for (const [pageIndex, { root, page }] of scores.entries()) {
    const { parts, measures, definitions } = structure(root);
    const previous = scores[pageIndex - 1]?.page;
    const gap = previous !== undefined && page !== previous + 1;
    if (gap) warnings.add('Skipped pages are not played. Check musical context at each gap.');
    check(measures.length + bars.length <= MAX_MEASURES, 'Too many MusicXML measures.');
    check(!pageIndex || parts.size === tracks.length, 'Page parts differ. Import pages separately or export one movement.');
    const pageBars: WrittenBar[] = measures.map((m, i) => ({
      label: m.attr.number || undefined, implicit: m.attr.implicit === 'yes',
      gap: gap && i === 0, span: 0, parts: [], tempos: [], keys: [], meters: [],
    }));
    let hasNotes = false;
    let t = 0;
    for (const [id, music] of parts) {
      const state = partState(definitions.get(id), t);
      if (!pageIndex) tracks.push(state.track);
      else {
        check(tracks[t].name === state.track.name && tracks[t].instrument === state.track.instrument,
          'The selected pages have different parts. Import them separately or export one movement.');
      }
      for (const [i, measure] of music.entries()) {
        const bar = pageBars[i];
        const part = readPartBar(measure, bar, state, page, warnings);
        if (part.notes.length) hasNotes = true;
        bar.parts.push(part);
        barlines(measure, pageBars, i, warnings);
      }
      if (state.staves === 2 && !tracks[t].hand) tracks[t].hand = 'both';
      t++;
    }
    if (page !== undefined) check(hasNotes, `No playable notes on page ${page}. Retry or export that page separately.`);
    for (const bar of pageBars) {
      bar.tempos = deduplicate(bar.tempos, warnings);
      bar.meters = deduplicate(bar.meters, warnings);
      bar.keys = deduplicate(bar.keys, warnings);
      bars.push(bar);
    }
  }
  if (!bars[0].tempos.some(e => e.startBeat === 0)) warnings.add('No opening tempo. Playback starts at 120 BPM.');
  if (!bars[0].meters.some(e => e.startBeat === 0)) warnings.add('No opening meter. Playback starts in 4/4.');
  const playback = arrange(bars, tracks, warnings);
  return {
    id: file.id, sourceType: pdf ? 'pdf' : 'musicxml',
    title: first.get('work')?.text('work-title') || first.text('movement-title') || fileTitle(file),
    composer: identification?.all('creator').find(c => c.attr.type === 'composer')?.value || undefined,
    ...playback, metadata: metadata(file, warnings, recognized),
  };
}
