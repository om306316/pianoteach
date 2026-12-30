import { useState } from 'react';
import { View } from 'react-native';
import { noteName, type Song } from '../contracts';
import { AppText, Button, Card, Chip, useTheme } from '../design';
import { tempoMap } from '../engine/timeline';
import type { MidiAnalysis, MidiInspection, MidiTrackAnalysis } from '../music/midiAnalysis';
import { sourceWarnings } from '../music/midiNotation';
import { levels } from '../screens/model';
import { Caption, ErrorNotice, SectionHeader, Toggle, ui, useAction } from '../screens/ui';
import { NotationNotices } from '../visuals/ScoreView';
import type { ArrangementDraft, MidiEdit } from './review';

const pianoLabels = {
  piano: 'Piano', possible: 'Possible piano', mixed: 'Mixed instruments', 'non-piano': 'Non-piano',
  percussion: 'Percussion', silent: 'No notes',
};
const rounded = (n: number) => Number(n.toFixed(2));

export function MidiValidation({ initial, preview, inspection, notationWarnings }: {
  initial: Song; preview: Song; inspection: MidiInspection; notationWarnings: readonly string[];
}) {
  const { colors } = useTheme();
  const source = initial.metadata.midi;
  const detected = source?.tempos.some(t => t.tick === 0);
  return (
    <Card>
      <SectionHeader title="MIDI validation report" subtitle={source
        ? `Format ${source.format} · ${source.ticksPerQuarterNote} ticks per quarter · ${source.trackCount} source tracks`
        : 'Original timing unavailable'} />
      {source && <Caption>
        File · {rounded(tempoMap(initial).millisecondsAt(source.durationTicks / source.ticksPerQuarterNote) / 1000)} s
        {` · ${rounded(initial.tempo)} BPM ${detected ? 'detected' : 'default (no opening tempo)'}`}
        {` · ${source.tempos.length} tempo events · ${source.timeSignatures.length} meter events`}
      </Caption>}
      {inspection.analysis ? <ArrangementSummary preview={preview} analysis={inspection.analysis} />
        : <ErrorNotice error={inspection.error} />}
      <NotationNotices warnings={notationWarnings} />
      {sourceWarnings(initial).map((warning, i) => <Caption key={i} color={colors.amber}>{warning}</Caption>)}
    </Card>
  );
}

function ArrangementSummary({ preview, analysis }: { preview: Song; analysis: MidiAnalysis }) {
  const { colors } = useTheme();
  const { metrics: m, difficulty } = analysis;
  const changes = (preview.tempoChanges ?? []).filter(c => c.startBeat > 0);
  const outside = m.pitchMin < 36 || m.pitchMax > 96;
  return (
    <>
      <AppText variant="label">Current arrangement · {levels[difficulty]} estimate</AppText>
      <Caption>
        {rounded(m.durationMs / 1000)} s · {rounded(preview.tempo)} BPM
        {m.tempoMin !== m.tempoMax ? ` (${rounded(m.tempoMin)}–${rounded(m.tempoMax)} BPM)` : ''}
        {` · ${m.activeTracks} active ${m.activeTracks === 1 ? 'track' : 'tracks'} · ${m.noteCount} note events · ${m.onsetCount} onsets`}
      </Caption>
      {!!changes.length && <Caption>
        Tempo map · {changes.slice(0, 4).map(c => `${rounded(c.tempo)} BPM at beat ${rounded(c.startBeat)}`).join(' · ')}
        {changes.length > 4 ? ` · ${changes.length - 4} more` : ''}
      </Caption>}
      <Caption color={outside ? colors.amber : colors.secondary}>
        {noteName(m.pitchMin)}–{noteName(m.pitchMax)} · {outside ? 'Outside C2–C7' : 'Fits C2–C7'} · {m.uniquePitches} pitches
      </Caption>
      <Caption>
        {m.chordCount} chords ({Math.round(m.chordDensity * 100)}% of onsets) · {m.maxSimultaneous} max simultaneous attacks
        {` · ${m.maxOverlap} overlapping · ${rounded(m.notesPerSecond)} notes/s`}
        {` · ${Math.round(m.averageNoteMs)} ms average length`}
      </Caption>
      <Caption>Left {m.leftNoteCount} · Right {m.rightNoteCount} · Unassigned {m.unassignedNoteCount}</Caption>
    </>
  );
}

function TrackEvidence({ report }: { report: MidiTrackAnalysis }) {
  const hand = report.suggestedHand;
  const status = hand ? `${hand} (${report.handSource === 'estimated' ? 'suggested' : 'assigned'})` : 'unknown';
  return (
    <View style={ui.label}>
      <Caption>
        {pianoLabels[report.piano]}{report.instrument ? ` · ${report.instrument}` : ''}
        {report.channels.length ? ` · Ch ${report.channels.map(c => c + 1).join(', ')}` : ''}
        {report.programs.length ? ` · Program ${report.programs.join(', ')}` : ''}
      </Caption>
      {report.noteCount > 0 && <Caption>Estimated role: {report.role} · Hand: {status}</Caption>}
      {report.evidence.length > 0 && <Caption>{report.evidence.join(' ')}</Caption>}
    </View>
  );
}

export function MidiArrangement({ draft, initial, analysis, disabled, onChange }: {
  draft: ArrangementDraft; initial: Song; analysis: MidiAnalysis; disabled: boolean;
  onChange: (action: MidiEdit) => void;
}) {
  const { colors } = useTheme();
  const [visible, setVisible] = useState(6);
  const { music, excluded, shifts } = draft;
  const { run, error } = useAction();
  const change = (action: MidiEdit) => run(async () => onChange(action));
  return (
    <Card>
      <SectionHeader title="Arrangement editor"
        subtitle="Choose the tracks to play. Pedal and tempo events stay in the piece. Individual note corrections take priority over the track hand." />
      {analysis.tracks.slice(0, visible).map((report, index) => {
        const track = music.tracks.find(t => t.id === report.trackId);
        const source = initial.tracks.find(t => t.id === report.trackId);
        const name = `${index + 1}. ${report.name}`;
        if (!track || !track.notes.length) return (
          <View key={report.trackId} style={ui.label}>
            <AppText variant="label">{name} · {report.trackId}</AppText>
            <TrackEvidence report={report} />
          </View>
        );
        const included = !excluded.has(track.id);
        const shift = shifts.get(track.id) ?? 0;
        return (
          <View key={track.id} style={[ui.group, { padding: 12, borderRadius: 16, backgroundColor: colors.backdrop }]}>
            <Toggle label={name} value={included} disabled={disabled}
              onChange={include => change({ kind: 'include', track: track.id, include })} />
            <Caption>
              {track.id} · {track.notes.length} notes · {track.pedals?.length ?? 0} pedal events
              {!included && ' · Notes excluded'}
            </Caption>
            {included && <TrackEvidence report={report} />}
            <Caption>
              {track.notes.slice(0, 8).map(note => noteName(note.midiNote)).join('  ')}
              {track.notes.length > 8 ? ' …' : ''}{shift ? ` · ${shift > 0 ? '+' : ''}${shift} semitones` : ''}
            </Caption>
            <View style={ui.wrap}>
              {(['left', 'right'] as const).map(hand => (
                <Chip key={hand} label={`${hand === 'left' ? 'Left' : 'Right'} · ${track.id}`}
                  selected={track.hand === hand} disabled={disabled || !included || track.hand === hand}
                  onPress={() => change({ kind: 'hand', track: track.id, before: track.hand, after: hand })} />
              ))}
              {source?.hand !== track.hand && <Chip label={`Reset hand · ${track.id}`} disabled={disabled || !included}
                onPress={() => change({ kind: 'hand', track: track.id, before: track.hand, after: source?.hand })} />}
            </View>
          </View>
        );
      })}
      {visible < analysis.tracks.length && <Button label="Show more tracks" variant="ghost" onPress={() => setVisible(visible + 6)} />}
      <AppText variant="label">Transpose included tracks</AppText>
      <View style={ui.wrap}>
        {([-12, -1, 1, 12]).map(semitones => (
          <Button key={semitones} label={`${semitones < 0 ? 'Down' : 'Up'} ${Math.abs(semitones) === 12 ? 'one octave' : 'one semitone'}`}
            variant="secondary" style={ui.cell} disabled={disabled} onPress={() => change({ kind: 'transpose', semitones })} />
        ))}
      </View>
      <Caption>Notes never move automatically to fit a keyboard. Undo correction reverses the last change.</Caption>
      <ErrorNotice error={error} />
    </Card>
  );
}
