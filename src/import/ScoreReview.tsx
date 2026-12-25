import { randomUUID } from 'expo-crypto';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { noteName, type Song, type SongNote } from '../contracts';
import { AppText, Button, Card, useTheme } from '../design';
import { resolveHand, tempoMap } from '../engine/timeline';
import { hardware, useDevice } from '../runtime';
import type { PickedDocument } from '../runtime/documents';
import { describeSong, measureLabel } from '../screens/model';
import { Caption, Choices, Columns, ErrorNotice, Field, Heading, Page, Stepper, Toggle, ui, useAction } from '../screens/ui';
import { ScoreView } from '../visuals';
import { PdfPreview } from './PdfPreview';
import { correctNote, editHistory, editScore, finalizeScore, inverseEdit, measureEdit, type Edit, type NoteValues } from './review';

const hands = { left: 'Left', right: 'Right' };
const format = (n: number) => String(Number(n.toFixed(6)));

function Editor({ note, hand, disabled, onChange }: {
  note: SongNote; hand: NonNullable<SongNote['hand']>; disabled: boolean;
  onChange: (values: NoteValues, add: boolean) => void;
}) {
  const [pitch, setPitch] = useState(note.midiNote);
  const [start, setStart] = useState(String(note.startBeat));
  const [length, setLength] = useState(String(note.durationBeats));
  const [part, setPart] = useState(hand);
  function apply(add: boolean) {
    onChange({
      midiNote: pitch, hand: part, startBeat: start.trim() ? Number(start) : NaN, durationBeats: Number(length),
    }, add);
  }
  return (
    <View style={ui.stack}>
      <Stepper label={`Pitch · ${noteName(pitch)}`} value={pitch} min={0} max={127} onChange={setPitch} />
      <View style={ui.wrap}>
        <Button label="Octave down" disabled={pitch < 12} variant="secondary" onPress={() => setPitch(pitch - 12)} />
        <Button label="Octave up" disabled={pitch > 115} variant="secondary" onPress={() => setPitch(pitch + 12)} />
      </View>
      <Choices label="Hand" options={hands} value={part} onChange={setPart} />
      <Caption>Quarter-note beats from the start of the piece. The first beat is 0.</Caption>
      <Field label="Start beat" value={start} keyboardType="decimal-pad" onChangeText={setStart} />
      <Field label="Duration in beats" value={length} keyboardType="decimal-pad" onChangeText={setLength} />
      <Button label="Apply correction" disabled={disabled} onPress={() => apply(false)} />
      <Button label="Add as new note" variant="secondary" disabled={disabled} onPress={() => apply(true)} />
    </View>
  );
}

export function ScoreReview({ initial, pdf, onSave, discard, saving }: {
  initial: Song; pdf?: PickedDocument;
  onSave: (song: Song, edits: string[]) => Promise<void>; discard: () => void; saving: boolean;
}) {
  const { colors } = useTheme();
  const [song, setSong] = useState(initial);
  const [edits, setEdits] = useState<Edit[]>([]);
  const [title, setTitle] = useState(song.title);
  const [tempo, setTempo] = useState(song.tempo);
  const [selected, setSelected] = useState<string>();
  const [editing, setEditing] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [showSource, setShowSource] = useState(!!pdf);
  const { error, run, busy, setError } = useAction();
  const available = useDevice(s => s.available && !s.status.microphone);
  const review = song.metadata.recognition === 'review';
  const info = useMemo(() => describeSong(song), [song]);
  const notes = useMemo(() => song.tracks.flatMap(track => track.notes.map(note => ({ track, note })))
    .sort((a, b) => a.note.startBeat - b.note.startBeat || a.note.midiNote - b.note.midiNote), [song]);
  const weakest = useMemo(() => {
    if (!pdf) return;
    let lowest: SongNote | undefined;
    for (const { note } of notes) {
      if (note.confidence !== undefined && note.confidence < (lowest?.confidence ?? Infinity)) lowest = note;
    }
    return lowest;
  }, [notes, pdf]);
  const index = Math.max(0, notes.findIndex(n => n.note.id === selected));
  const { note, track } = notes[index];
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
  function select(id?: string) {
    setSelected(id);
    setEditing(false);
    setError(null);
  }
  function change(edit: Edit, undo = false) {
    if (!undo && edits.length >= 10_000) throw new Error('Correction limit reached. Undo an edit or use a shorter score.');
    const next = editScore(song, edit);
    setEdits(undo ? edits.slice(0, -1) : [...edits, edit]);
    setSong(next);
    setConfirmed(false);
    select(edit.timing ? note.id : edit.after?.id ?? notes[index + 1]?.note.id ?? notes[index - 1]?.note.id);
  }
  const score = (
    <Card>
      <AppText variant="heading">Interpreted notes</AppText>
      <ScoreView song={song} selectedNoteId={note.id} onSelectNote={editing ? undefined : select} />
      <Caption>{track.name} · Measure {measureLabel(song, note.measure)} · Note {index + 1} of {notes.length}</Caption>
      <AppText variant="heading" color={colors.amber}>
        {noteName(note.midiNote)} · {hands[resolveHand(note, track)]} · {format(note.durationBeats)} beats
      </AppText>
      <Caption>Starts at beat {format(note.startBeat)}{note.staff ? ` · staff ${note.staff}` : ''}
        {page ? ` · page ${page}` : ''}</Caption>
      {review && <Caption color={colors.amber}>{note.confidence === undefined
        ? 'Confidence unknown. Compare this note with the source.'
        : pdf ? `Notehead score ${format(note.confidence)} out of 1. Check pitch and rhythm separately.`
        : `Pitch confidence ${Math.round(note.confidence * 100)}% · check against your recording.`}</Caption>}
      {timing && <Caption color={colors.amber}>
        At import, this measure had {format(timing.importedBeats)} quarter beats. The meter calls for {format(timing.expectedBeats)}. Check notes and rests against the print.
      </Caption>}
      {editing ? (
        <>
          <Editor note={note} hand={resolveHand(note, track)} disabled={busy}
            onChange={(values, add) => run(async () => change({
              track: track.id, before: add ? undefined : note, after: correctNote(song, note, values, add ? randomUUID() : undefined),
            }))} />
          <Button label="Remove note" variant="danger" disabled={busy || notes.length < 2}
            onPress={() => run(async () => change({ track: track.id, before: note }))} />
          <Button label="Cancel edit" variant="ghost" onPress={() => select(note.id)} />
          <ErrorNotice error={error} />
        </>
      ) : (
        <>
          <View style={ui.wrap}>
            <Button label="Previous note" variant="secondary" disabled={!index || busy} onPress={() => select(notes[index - 1].note.id)} />
            <Button label="Next note" variant="secondary" disabled={index + 1 >= notes.length || busy}
              onPress={() => select(notes[index + 1].note.id)} />
            {weakest && weakest !== note && <Button label="Show lowest notehead score" variant="ghost"
              disabled={busy} onPress={() => select(weakest.id)} />}
            {nextTiming && nextTiming[0] !== note.measure && <Button label="Next timing warning" variant="ghost"
              disabled={busy} onPress={() => select(nextTiming[1])} />}
            <Button label="Hear note" variant="ghost" disabled={!available || busy}
              onPress={() => run(async () => {
                const clock = tempoMap(song, tempo);
                const ms = clock.millisecondsAt(note.startBeat + note.durationBeats) - clock.millisecondsAt(note.startBeat);
                hardware.play(note.midiNote, note.velocity ?? 82, Math.min(3000, Math.max(120, ms)));
              })} />
          </View>
          <Button label="Edit note" variant="secondary" disabled={busy} onPress={() => setEditing(true)} />
          {timing && timing.importedBeats > timing.expectedBeats && (
            <>
              <Caption>Correct any notes crossing the barline first. Fitting removes the extra time and moves the following music earlier.</Caption>
              <Button label="Fit measure to meter" variant="secondary" disabled={busy}
                onPress={() => run(async () => change(measureEdit(song, note.measure)))} />
            </>
          )}
          {edits.length > 0 && <Button label="Undo correction" variant="ghost" disabled={busy}
            onPress={() => run(async () => change(inverseEdit(edits[edits.length - 1]), true))} />}
        </>
      )}
    </Card>
  );
  const details = (
    <View style={ui.stack}>
      {info.inferred && <Caption>Unmarked hands are estimated by pitch. Select a note to correct the hand.</Caption>}
      {info.outside && <Caption color={colors.amber}>Some pitches are outside C2 to C7. They have not been shifted.</Caption>}
      {song.metadata.warnings?.map((warning, i) => <Caption key={i} color={colors.amber}>{warning}</Caption>)}
      <Field label="Title" value={title} onChangeText={setTitle} maxLength={512} editable={!busy} />
      <Stepper label="Opening tempo" suffix=" BPM" value={tempo} min={Math.min(song.tempo, 20)} max={Math.max(song.tempo, 260)}
        step={5} disabled={busy} onChange={value => { setTempo(value); setConfirmed(false); }} />
      {review && <Toggle label="I reviewed the notes and timing" value={confirmed} onChange={setConfirmed}
        disabled={editing || busy} hint="Recognition can miss notes or invent them. Save only when the piece is playable." />}
      {!editing && <ErrorNotice error={error} />}
      <Button label={review ? 'Generate lesson' : 'Save to library'} disabled={editing || saving || !title.trim() || (review && !confirmed)}
        busy={busy && !editing} onPress={() => run(async () => {
          const history = editHistory(edits);
          if (tempo !== song.tempo) history.push(`Opening tempo: ${song.tempo} to ${tempo}`);
          await onSave(finalizeScore(song, title, tempo, confirmed), history);
        })} />
      <Button label="Discard import" variant="ghost" disabled={busy} onPress={discard} />
    </View>
  );
  return (
    <Page wide>
      <Heading title={scoreTitle} onBack={discard} subtitle={song.metadata.sourceFileName} />
      <Caption>{info.measures} measures · {song.tracks.length} tracks · {notes.length} notes · {info.range}</Caption>
      {pdf && page && (
        <Toggle label="Compare original page" value={showSource} onChange={setShowSource} disabled={editing || busy}
          hint={note.region ? 'The recognized region is enlarged.' : 'No exact note location was reported. Inspect the original manually.'} />
      )}
      {pdf && page && showSource ? (
        <>
          <Columns first={<PdfPreview key={page} document={pdf} page={page} region={note.region} />} second={score} />
          {details}
        </>
      ) : <Columns first={score} second={details} />}
    </Page>
  );
}
