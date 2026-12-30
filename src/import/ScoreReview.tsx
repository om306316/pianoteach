import { randomUUID } from 'expo-crypto';
import { ChevronLeft, ChevronRight, Pencil, TriangleAlert, Undo2, Volume2 } from 'lucide-react-native';
import { useMemo, useRef, useState, type RefObject } from 'react';
import { View } from 'react-native';
import { noteName, type Difficulty, type Song, type SongNote } from '../contracts';
import { AppText, Button, Card, Phraseprint, Reveal, useTheme } from '../design';
import { tempoMap } from '../engine/timeline';
import { inspectMidi } from '../music/midiAnalysis';
import { hardware, useDevice } from '../runtime';
import type { PickedDocument } from '../runtime/documents';
import { describeSong, levels, measureLabel, sources, timeLabel } from '../screens/model';
import {
  Caption, Choices, Columns, ErrorNotice, Field, Heading, Page, SectionHeader, Stepper, Toggle, ui, useAction,
} from '../screens/ui';
import { ScorePreview } from '../visuals/ScoreView';
import { makeScoreTimeline } from '../visuals/timeline';
import { handModeLabels, suggestCatalogueSong } from '../repertoire/catalogue';
import { filedShelves, suggestedFiling, withFiledShelves } from '../repertoire/filing';
import { ShelfPicker } from '../screens/filing';
import { ImportSteps, Processing } from './ImportProgress';
import { ImportRights } from './ImportRights';
import { MidiArrangement, MidiValidation } from './MidiArrangement';
import { MidiPreview } from './MidiPreview';
import { PdfPreview } from './PdfPreview';
import type { PrintSource } from './PdfSource';
import { provenanceOf, rightsDraft, rightsProblem, statedHandMode, withProvenance, type RightsDraft } from './provenance';
import { atTempo, correctNote, editDraft, editHistory, finalizeScore, inverseEdit, measureEdit, selectedScore, startDraft, type Edit, type NoteValues } from './review';

const hands = { left: 'Left', right: 'Right' };
const difficulties = { auto: 'Auto', ...levels };
const format = (n: number) => String(Number(n.toFixed(6)));
const count = (n: number, name: string) => `${format(n)} ${name}${n === 1 ? '' : 's'}`;

function Editor({ note, hand, disabled, onChange }: {
  note: SongNote; hand: SongNote['hand']; disabled: boolean;
  onChange: (values: NoteValues, add: boolean) => void;
}) {
  const [pitch, setPitch] = useState(note.midiNote);
  const [start, setStart] = useState(String(note.startBeat));
  const [length, setLength] = useState(String(note.durationBeats));
  const [part, setPart] = useState<NonNullable<SongNote['hand']> | 'track'>(note.hand ?? 'track');
  function apply(add: boolean) {
    onChange({
      midiNote: pitch, hand: part === 'track' ? undefined : part, startBeat: start.trim() ? Number(start) : NaN, durationBeats: Number(length),
    }, add);
  }
  return (
    <Reveal style={ui.stack}>
      <Stepper label={`Pitch · ${noteName(pitch)}`} value={pitch} min={0} max={127} disabled={disabled} onChange={setPitch} />
      <View style={ui.wrap}>
        <Button label="Octave down" disabled={disabled || pitch < 12} style={ui.cell} variant="secondary" onPress={() => setPitch(pitch - 12)} />
        <Button label="Octave up" disabled={disabled || pitch > 115} style={ui.cell} variant="secondary" onPress={() => setPitch(pitch + 12)} />
      </View>
      <Choices label="Hand" options={{ track: hand ? `Track · ${hands[hand]}` : 'Unassigned', ...hands }}
        value={part} disabled={disabled} onChange={setPart} />
      <View style={ui.group}>
        <Caption>Use quarter-note beats from the start of the piece. The first beat is 0.</Caption>
        <View style={[ui.wrap, { alignItems: 'flex-end' }]}>
          <View style={ui.cell}>
            <Field label="Start beat" value={start} editable={!disabled} keyboardType="decimal-pad" onChangeText={setStart} />
          </View>
          <View style={ui.cell}>
            <Field label="Duration in beats" value={length} editable={!disabled} keyboardType="decimal-pad" onChangeText={setLength} />
          </View>
        </View>
      </View>
      <Button label="Apply correction" disabled={disabled} onPress={() => apply(false)} />
      <Button label="Add as new note" variant="secondary" disabled={disabled} onPress={() => apply(true)} />
    </Reveal>
  );
}

export function ScoreReview({ initial, initialRights, pdf, print, onSave, discard, saving, linkTo, stopPreview, tab }: {
  tab?: boolean;
  initial: Song; pdf?: PickedDocument; print?: PrintSource;
  initialRights?: RightsDraft;
  stopPreview?: RefObject<(() => void) | null>;
  onSave: (song: Song, edits: string[]) => Promise<void>; discard: () => void; saving: boolean; linkTo?: string;
}) {
  const { colors, radii } = useTheme();
  const [draft, setDraft] = useState(() => startDraft(initial));
  const song = useMemo(() => selectedScore(draft), [draft]);
  const midi = song.sourceType === 'midi';
  const [rights, setRights] = useState(() => initialRights ?? rightsDraft(initial, linkTo));
  const suggestion = useMemo(() => linkTo ? undefined
    : suggestCatalogueSong(initial.metadata.sourceFileName ?? initial.title), [initial, linkTo]);
  const rightsIssue = rightsProblem(rights);
  const [shelves, setShelves] = useState(() => filedShelves(initial));
  const filing = useMemo(() => linkTo ? undefined : suggestedFiling(initial), [initial, linkTo]);
  const [edits, setEdits] = useState<Edit[]>([]);
  const [title, setTitle] = useState(song.title);
  const [tempo, setTempo] = useState(song.tempo);
  const [difficulty, setDifficulty] = useState<Difficulty | 'auto'>('auto');
  const timed = useMemo(() => atTempo(song, tempo), [song, tempo]);
  const inspection = useMemo(() => midi ? inspectMidi(timed) : undefined, [midi, timed]);
  const analysis = inspection?.analysis;
  const sheet = useMemo(() => makeScoreTimeline(timed, undefined, inspection), [timed, inspection]);
  const preview = useMemo<Song>(() => {
    if (!analysis) return timed;
    const auto = difficulty === 'auto';
    return {
      ...timed,
      metadata: {
        ...timed.metadata, difficulty: auto ? analysis.difficulty : difficulty,
        difficultyReview: { estimate: analysis.difficulty, source: auto ? 'auto' : 'learner' },
      },
    };
  }, [timed, analysis, difficulty]);
  const localStop = useRef<(() => void) | null>(null);
  const stop = stopPreview ?? localStop;
  const [selected, setSelected] = useState<string>();
  const [editing, setEditing] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [showSource, setShowSource] = useState(!!pdf);
  const { error, run, busy, setError } = useAction();
  const available = useDevice(s => s.available && !s.status.microphone && !(midi && s.status.error));
  const review = song.metadata.recognition === 'review';
  const info = useMemo(() => describeSong(song), [song]);
  const handMode = useMemo(() => statedHandMode(song), [song]);
  const clock = useMemo(() => tempoMap(preview), [preview]);
  const duration = timeLabel(clock.millisecondsAt(info.end));
  const notes = useMemo(() => song.tracks.flatMap(track => track.notes.map(note => ({ track, note })))
    .sort((a, b) => a.note.startBeat - b.note.startBeat || a.note.midiNote - b.note.midiNote), [song]);
  const { weakest, unscored } = useMemo(() => {
    let lowest: SongNote | undefined;
    const unknown: number[] = [];
    if (review) {
      for (const [i, { note }] of notes.entries()) {
        if (note.confidence === undefined) unknown.push(i);
        else if (note.confidence < (lowest?.confidence ?? Infinity)) lowest = note;
      }
    }
    return { weakest: lowest, unscored: unknown };
  }, [notes, review]);
  const index = Math.max(0, notes.findIndex(n => n.note.id === selected));
  const { note, track } = notes[index];
  const trackHand = track.hand === 'both' ? undefined : track.hand;
  const noteHand = note.hand ?? trackHand;
  const lengthMs = clock.millisecondsAt(note.startBeat + note.durationBeats) - clock.millisecondsAt(note.startBeat);
  const nextUnscored = unscored.find(i => i > index) ?? unscored[0];
  const timing = review && song.measures?.[note.measure - 1]?.meterMismatch;
  const timingTargets = useMemo(() => {
    const targets = new Map<number, string>();
    if (review) {
      for (const { note } of notes) {
        if (song.measures?.[note.measure - 1]?.meterMismatch && !targets.has(note.measure)) {
          targets.set(note.measure, note.id);
        }
      }
    }
    return [...targets];
  }, [notes, review, song.measures]);
  const nextTiming = timingTargets.find(([bar]) => bar > note.measure) ?? timingTargets[0];
  const page = note.sourcePage ?? note.region?.page;
  const scoreTitle = pdf ? 'Review printed score' : song.sourceType === 'audio' ? 'Review melody' : 'Review import';
  const source = print ? `${print.route === 'local' ? 'Paired desktop exports' : 'Recognition host results'} · ${print.pages.length === 1 ? 'page' : 'pages'} ${print.pages.join(', ')}`
    : sources[song.sourceType];
  function select(id?: string) {
    setSelected(id);
    setEditing(false);
    setError(null);
  }
  function change(edit: Edit, undo = false) {
    stop.current?.();
    if (!undo && edits.length >= 9_999) throw new Error('Correction limit reached. Undo an edit or use a shorter score.');
    const next = editDraft(draft, edit);
    setEdits(undo ? edits.slice(0, -1) : [...edits, edit]);
    setDraft(next);
    setConfirmed(false);
    select(edit.timing || edit.midi ? note.id : edit.after?.id ?? notes[index + 1]?.note.id ?? notes[index - 1]?.note.id);
  }
  const score = (
    <Card>
      <SectionHeader title={midi ? 'Estimated notation' : 'Interpreted notes'} subtitle={editing
        ? 'Edit the selected note or add a new one from its settings.'
        : 'Tap a note to inspect its pitch and timing.'} />
      {midi && <Caption>MIDI records a performance. This generated score estimates the notation, not the original published sheet music.</Caption>}
      <ScorePreview timeline={sheet} estimated={midi} selectedNoteId={note.id} onSelectNote={editing ? undefined : select} />
      <View style={[ui.label, { backgroundColor: colors.backdrop, borderRadius: radii.sm, padding: 12 }]}>
        <Caption>{track.name} · Measure {measureLabel(song, note.measure)} · Note {index + 1} of {notes.length}</Caption>
        <AppText variant="heading" color={colors.amber} accessibilityLiveRegion="polite">
          {noteName(note.midiNote)} · {noteHand ? hands[noteHand] : 'Hand unassigned'} · {count(note.durationBeats, 'beat')}
        </AppText>
        <Caption>Starts at beat {format(note.startBeat)}{note.staff ? ` · staff ${note.staff}` : ''}
          {page ? ` · page ${page}` : ''}</Caption>
        {midi && (
          <>
            <Caption>Practice · MIDI {note.midiNote} · {Math.round(lengthMs)} ms · velocity {note.velocity} · {track.id}</Caption>
            <Caption>{note.sourceMidiNote !== undefined
              ? `Original · ${noteName(note.sourceMidiNote)} · ticks ${note.startTick}–${note.endTick}`
              : song.metadata.midi ? 'Added during review · no source event' : 'Original event unavailable'}</Caption>
          </>
        )}
        {review && (
          <View style={ui.row}>
            {(note === weakest || note.confidence === undefined) && <TriangleAlert color={colors.amber} size={18} />}
            <AppText variant="caption" style={ui.grow} color={note === weakest || note.confidence === undefined ? colors.amber : colors.secondary}>
              {note.confidence === undefined
                ? 'Confidence unknown. Compare this note with the source.'
                : pdf ? `Notehead score ${format(note.confidence)} out of 1. Check pitch and rhythm separately.`
                : `Pitch confidence ${Math.round(note.confidence * 100)}% · check against your recording.`}
            </AppText>
          </View>
        )}
      </View>
      {timing && <Caption color={colors.amber}>
        At import, this measure had {format(timing.importedBeats)} quarter beats. The meter calls for {format(timing.expectedBeats)}. Check notes and rests against the print.
      </Caption>}
      {editing ? (
        <>
          <Editor note={note} hand={trackHand} disabled={busy}
            onChange={(values, add) => run(async () => change({
              track: track.id, before: add ? undefined : note, after: correctNote(song, note, values, add ? randomUUID() : undefined),
            }))} />
          <Button label="Remove note" variant="danger" disabled={busy || notes.length < 2}
            onPress={() => run(async () => change({ track: track.id, before: note }))} />
          <Button label="Cancel edit" variant="ghost" disabled={busy} onPress={() => select(note.id)} />
          <ErrorNotice error={error} />
        </>
      ) : (
        <>
          <View style={ui.wrap}>
            <Button label="Previous note" variant="secondary" style={ui.cell} icon={<ChevronLeft size={18} color={colors.text} />}
              disabled={!index || busy} onPress={() => select(notes[index - 1].note.id)} />
            <Button label="Next note" variant="secondary" style={ui.cell} icon={<ChevronRight size={18} color={colors.text} />}
              disabled={index + 1 >= notes.length || busy}
              onPress={() => select(notes[index + 1].note.id)} />
          </View>
          <View style={ui.wrap}>
            <Button label="Edit note" variant="ghost" style={ui.cell} disabled={busy} icon={<Pencil size={18} color={colors.primarySoft} />}
              onPress={() => { stop.current?.(); setEditing(true); }} />
            <Button label="Hear note" variant="ghost" style={ui.cell} disabled={!available || busy}
              icon={<Volume2 size={18} color={colors.primarySoft} />}
              onPress={() => run(async () => {
                stop.current?.();
                hardware.play(note.midiNote, note.velocity ?? 82, Math.min(3000, Math.max(120, lengthMs)));
              })} />
          </View>
          {review && (
            <View style={ui.group}>
              <AppText variant="label">Check against the source</AppText>
              <Caption>{count(unscored.length, 'note')} without a confidence score · {count(timingTargets.length, 'timing warning')}</Caption>
              {weakest && weakest !== note && <Button label={pdf ? 'Show lowest notehead score' : 'Show lowest pitch confidence'}
                variant="secondary" disabled={busy} onPress={() => select(weakest.id)} />}
              {weakest && nextUnscored !== undefined && nextUnscored !== index && <Button label="Next unscored note"
                variant="secondary" disabled={busy} onPress={() => select(notes[nextUnscored].note.id)} />}
              {nextTiming && nextTiming[0] !== note.measure && <Button label="Next timing warning" variant="secondary"
                disabled={busy} onPress={() => select(nextTiming[1])} />}
            </View>
          )}
          {timing && timing.importedBeats > timing.expectedBeats && (
            <>
              <Caption>Correct any notes crossing the barline first. Fitting removes the extra time and moves the following music earlier.</Caption>
              <Button label="Fit measure to meter" variant="secondary" disabled={busy}
                onPress={() => run(async () => change(measureEdit(song, note.measure)))} />
            </>
          )}
          {edits.length > 0 && <Button label="Undo correction" variant="ghost" disabled={busy} icon={<Undo2 size={18} color={colors.primarySoft} />}
            onPress={() => run(async () => change(inverseEdit(edits[edits.length - 1]), true))} />}
        </>
      )}
    </Card>
  );
  const details = (
    <View style={ui.stack}>
      <SectionHeader title="Lesson preview" subtitle={`${duration} ${midi ? 'including final measure' : 'at tempo'} · ${Number(tempo.toFixed(2))} BPM · ${song.timeSignature.numerator}/${song.timeSignature.denominator}`} />
      {handMode ? <Caption>Arrangement · {handModeLabels[handMode]}</Caption>
        : midi ? <Caption>Unassigned hands. Use the arrangement editor or correct individual notes. Suggestions do not assign hands.</Caption>
        : <Caption>Unmarked hands are estimated by pitch. Select a note to correct the hand.</Caption>}
      {!midi && info.outside && <Caption color={colors.amber}>Some pitches are outside C2 to C7. They have not been shifted.</Caption>}
      {!midi && song.metadata.warnings?.map((warning, i) => <Caption key={i} color={colors.amber}>{warning}</Caption>)}
      <Field label="Title" value={title} onChangeText={value => { stop.current?.(); setTitle(value); }} maxLength={512} editable={!busy} />
      {!title.trim() && <Caption color={colors.amber}>Give your piece a title to save it.</Caption>}
      <Stepper label="Opening tempo" suffix=" BPM" value={tempo} min={Math.min(song.tempo, 20)} max={Math.max(song.tempo, 260)}
        step={5} disabled={busy || editing} onChange={value => run(async () => {
          stop.current?.();
          atTempo(song, value);
          setTempo(value);
          setConfirmed(false);
        })} />
      {analysis && (
        <View style={ui.group}>
          <Choices label="Practice difficulty" options={difficulties} value={difficulty} disabled={editing || busy || saving}
            onChange={value => { stop.current?.(); setDifficulty(value); }} />
          <Caption>Auto uses the current {levels[analysis.difficulty]} estimate. Higher difficulty allows less timing leeway in Continuous mode. The notes stay the same.</Caption>
        </View>
      )}
      {review && <Toggle label="I reviewed the notes and timing" value={confirmed} onChange={setConfirmed}
        disabled={editing || busy} hint="Recognition can miss notes or invent them. Save only when the piece is playable." />}
      {!midi && song.sourceType !== 'manual' && (
        <Caption>On save, KeyFlow creates MIDI on this device from the notes you reviewed. If a rhythm cannot be saved exactly, you can correct it here and try again.</Caption>
      )}
      <ImportRights draft={rights} midi={midi} handMode={handMode} suggestion={suggestion} disabled={editing || busy}
        onChange={value => { stop.current?.(); setRights(value); }} />
      {!!rightsIssue && <Caption color={colors.amber}>{rightsIssue}</Caption>}
      <ShelfPicker value={shelves} suggestion={filing} disabled={editing || busy} onChange={setShelves} />
      {!editing && <ErrorNotice error={error} />}
      {saving && <Processing stage="Saving the lesson on this device…" />}
      <Button label={review ? 'Generate lesson' : 'Save to library'}
        disabled={editing || saving || !title.trim() || (review && !confirmed) || !!rightsIssue}
        busy={busy && !editing} onPress={() => run(async () => {
          stop.current?.();
          const history = editHistory(edits);
          if (tempo !== song.tempo) history.push(`Opening tempo: ${song.tempo} to ${tempo}`);
          const finished = finalizeScore(preview, title, tempo, confirmed);
          const format = pdf ? 'pdf' : song.sourceType === 'midi' || song.sourceType === 'audio' ? song.sourceType : 'musicxml';
          await onSave(withFiledShelves(withProvenance(finished, provenanceOf(rights, finished, format)), shelves), history);
        })} />
      <Button label="Discard import" variant="ghost" disabled={busy} onPress={discard} />
    </View>
  );
  return (
    <Page wide tab={tab}>
      <Heading title={scoreTitle} onBack={discard} subtitle={song.metadata.sourceFileName} />
      <ImportSteps current={saving ? 'Save' : 'Review'} />
      <Reveal style={ui.row}>
        <Phraseprint song={song} size={64} />
        <View style={[ui.grow, ui.label]}>
          <AppText variant="meta" color={colors.violetText}>{source}</AppText>
          <AppText variant="heading">{title.trim() || song.title}</AppText>
          {initialRights?.discovery && <Caption color={colors.cyan}>
            {initialRights.discovery.publisher} · MIDI checked · {initialRights.discovery.license} · {initialRights.discovery.verification === 'reviewed_hash'
              ? 'Matches the reviewed edition' : 'Source statement only'}
          </Caption>}
          <Caption>{count(info.measures, 'measure')} · {count(song.metadata.midi?.trackCount ?? song.tracks.length, 'track')} · {count(notes.length, 'note')} · {info.range}</Caption>
          {edits.length > 0 && <Caption color={colors.primarySoft}>{count(edits.length, 'correction')} in this draft</Caption>}
        </View>
      </Reveal>
      {inspection && <Columns tab={tab}
        first={<MidiValidation initial={initial} preview={preview} inspection={inspection} notationWarnings={sheet.notationWarnings} />}
        second={<MidiPreview song={preview} available={available} disabled={busy || saving || editing} ref={stop} />} />}
      {analysis && <MidiArrangement draft={draft} initial={initial} analysis={analysis} disabled={busy || editing || saving}
        onChange={action => change({ midi: action })} />}
      {pdf && page && (
        <Toggle label="Compare original page" value={showSource} onChange={setShowSource} disabled={editing || busy}
          hint={note.region ? 'The recognized region is enlarged.' : 'No exact note location was reported. Inspect the original manually.'} />
      )}
      {pdf && page && showSource ? (
        <>
          <Columns first={<PdfPreview key={page} document={pdf} page={page} region={note.region} />} second={score} />
          {details}
        </>
      ) : <Columns tab={tab} first={score} second={details} />}
    </Page>
  );
}
