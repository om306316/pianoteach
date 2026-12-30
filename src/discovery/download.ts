import { DuplicateMidiError, noteName, type LibraryPiece, type Song } from '../contracts';
import { tempoMap } from '../engine/timeline';
import { analyzeMidi, parseMusicFile } from '../music';
import { sha256Hex } from '../repertoire/bytes';
import type { RightsDraft } from '../import/provenance';
import { rightsDraft } from '../import/provenance';
import { practiceParts } from '../repertoire/arrangements';
import { browserUrl, type MidiResult } from './model';
import { midiHost, readResponse, SourceError, withDeadline, type RequestFile } from './network';
import { commonsLicence, mutopiaLicence, reviewedCanon } from './providers';

function reviewed(item: MidiResult) {
  return item.sourceName === 'Mutopia' && item.sourceUrl === reviewedCanon.sourceUrl
    && item.downloadUrl === reviewedCanon.url && item.licence === reviewedCanon.licence
    && item.sha256 === reviewedCanon.sha256 && item.fileSize === reviewedCanon.size;
}

export function canCheck(result: MidiResult) {
  if (!result.downloadUrl || !result.licence || result.format !== 'midi' || result.access !== 'direct'
    || !browserUrl(result.sourceUrl) || midiHost(result.downloadUrl) !== result.sourceName) return false;
  if (result.licenceStatus === 'verified') return reviewed(result);
  if (result.downloadUrl === reviewedCanon.url || result.sourceUrl === reviewedCanon.sourceUrl) return false;
  if (result.licenceStatus !== 'unverified') return false;
  return result.sourceName === 'Mutopia'
    ? /^https:\/\/www\.mutopiaproject\.org\/cgibin\/piece-info\.cgi\?id=\d+$/.test(result.sourceUrl) && mutopiaLicence.test(result.licence)
    : result.sourceUrl.startsWith('https://commons.wikimedia.org/') && commonsLicence.test(result.licence);
}

function sourceRights(item: MidiResult, song: Song): RightsDraft {
  const draft = rightsDraft(song);
  const known = reviewed(item) && song.metadata.midi?.sha256 === reviewedCanon.sha256;
  return {
    ...draft, sourceUrl: item.sourceUrl, repository: item.sourceName,
    discovery: {
      sourceUrl: item.sourceUrl, publisher: item.sourceName, title: item.title, license: item.licence ?? 'Unknown',
      verification: known ? 'reviewed_hash' : 'source_statement',
    },
    composer: item.composer ?? draft.composer, arranger: item.arranger ?? draft.arranger,
    attribution: known ? reviewedCanon.credit : draft.attribution || item.attribution || '', license: item.licence ?? draft.license,
    ...(known && { rights: 'purchased_or_licensed', commercialUse: 'yes', redistribution: 'yes', modification: 'yes' }),
  };
}

// Keep only facts about the original on the search card. Corrections and playback settings belong to review.
export function comparison(song: Song) {
  const source = song.metadata.midi;
  if (!source) throw new SourceError('Missing MIDI source record.');
  const { metrics, tracks, difficulty } = analyzeMidi(song);
  const duration = tempoMap(song).millisecondsAt(source.durationTicks / source.ticksPerQuarterNote);
  const instruments = new Set(tracks.filter(track => track.noteCount).map(track =>
    track.instrument || (track.piano === 'possible' ? 'Possible piano' : track.piano)));
  const tempo = `${Number(song.tempo.toFixed(2))} BPM${source.tempos.some(t => t.tick === 0) ? '' : ' (default)'}`;
  return {
    sha256: source.sha256,
    summary: `${Number((duration / 1000).toFixed(2))} s · ${tempo} · ${metrics.noteCount} notes · ${source.trackCount} tracks`,
    range: `${noteName(metrics.pitchMin)}–${noteName(metrics.pitchMax)} · ${[...instruments].slice(0, 3).join(', ')}`,
    arrangement: `${practiceParts(song).fullPart} · ${difficulty} estimate`,
  };
}

export async function checkMidi(item: MidiResult, request: RequestFile, signal: AbortSignal, id: string, library: readonly LibraryPiece[]) {
  const url = item.downloadUrl;
  if (!url || !canCheck(item)) throw new SourceError('Open the source to review this edition.');
  const bytes = await withDeadline(signal, 20_000, token => readResponse(request, url, token, true));
  if (signal.aborted) throw new SourceError('Cancelled.');
  if (bytes.length < 14 || String.fromCharCode(...bytes.subarray(0, 4)) !== 'MThd') throw new SourceError('Not a standard MIDI file.');
  const hash = sha256Hex(bytes);
  if ((item.fileSize !== undefined && item.fileSize !== bytes.length) || (item.sha256 && item.sha256 !== hash)) {
    throw new SourceError('The file differs from the source record. Nothing was imported.');
  }
  if (library.some(piece => 'sha256' in piece ? piece.sha256 === hash :
    piece.id.startsWith('import:') && piece.metadata.midi?.sha256 === hash)) throw new DuplicateMidiError();
  const song = parseMusicFile({ id, name: `${item.title.slice(0, 500)}.mid`, bytes });
  song.title = item.title;
  if (item.composer) song.composer = item.composer;
  return { song, originalMidi: bytes, rights: sourceRights(item, song) };
}
