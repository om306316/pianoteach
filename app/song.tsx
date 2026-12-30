import { randomUUID } from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { AudioLines, ChevronRight, Play, Trash2 } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { noteName, type Provenance, type Selection, type Song } from '@/contracts';
import { AppText, Button, Chip, PressTarget, Reveal, useTheme } from '@/design';
import { compile, requiresPolyphony } from '@/engine/timeline';
import { sourceWarnings } from '@/music/midiNotation';
import {
  barLabel, eligibleProvenance, findArrangement, findCatalogueSong, levelAndHands, linkedSongId, partName, practiceParts,
  tempoNote, type PracticeHand,
} from '@/repertoire';
import { studio, useStudio } from '@/runtime';
import { transposedPracticeCopy } from '@/repertoire/transpose';
import { AcademyLinks } from '@/screens/AcademySongs';
import { FileInLibrary, PrivateSuggestions } from '@/screens/filing';
import { bpm, describeSong, levels, measureLabel, timeLabel, views } from '@/screens/model';
import { recentPartPractice } from '@/screens/partPractice';
import { DeviceLink, Favorite, isBundledSong, PieceHeading, practice, openSong, sourceLabel, usePath } from '@/screens/pieces';
import { isUserImport, openCatalogueSong, useLibrarySong, useOnDevice } from '@/screens/repertoire';
import {
  back, Caption, Choices, Columns, confirm, ErrorNotice, Heading, messageOf, Meter, Page, Section, SectionHeader,
  Stepper, ui, useAction,
} from '@/screens/ui';
import { ScoreView } from '@/visuals';

const parts: Record<PracticeHand, string> = { both: 'All notes', right: 'Right', left: 'Left', melody: 'Melody' };
const modes = { wait: 'Wait for Me', continuous: 'Continuous' };
const rights: Record<Provenance['rights'], string> = {
  own_arrangement: 'My own arrangement', purchased_or_licensed: 'Purchased or licensed by me',
  permission: 'Used with the arranger’s permission', public_domain: 'Public domain', unknown: 'Not recorded',
};
const answers = { yes: 'Allowed', no: 'Not allowed', unknown: 'Unknown' };

function partLabel(hand: PracticeHand = 'both') {
  return hand === 'left' || hand === 'right' ? `${parts[hand]} hand` : parts[hand];
}

function bars(song: Song, from: number, to: number) {
  const first = measureLabel(song, from);
  return from === to ? `bar ${first}` : `bars ${first}–${measureLabel(song, to)}`;
}

function ImportRights({ song }: { song: Song }) {
  const { colors } = useTheme();
  const provenance = song.metadata.provenance;
  if (!provenance) return null;
  const linked = findCatalogueSong(linkedSongId(song));
  const confirmed = !!eligibleProvenance(song);
  const people = [provenance.composer && `Composer: ${provenance.composer}`, provenance.arranger && `Arranger: ${provenance.arranger}`];
  return (
    <Section>
      <AppText variant="title">Source and rights</AppText>
      <Caption>{song.id.startsWith('import:private:') ? 'Imported from your private collection.' : 'Recorded by you.'} This information stays with your local score and any backup you create.</Caption>
      {linked && (
        <PressTarget accessibilityLabel={`Open ${linked.title}`} onPress={() => openCatalogueSong(linked.id)} style={ui.row}>
          <AppText variant="label" color={colors.primarySoft}>Linked to {linked.title}</AppText>
          <ChevronRight size={16} color={colors.primarySoft} />
        </PressTarget>
      )}
      {!!provenance.arrangementTitle && <Caption>Arrangement: {provenance.arrangementTitle}</Caption>}
      {people.filter(Boolean).map(line => <Caption key={line as string}>{line}</Caption>)}
      {!!provenance.originalWork && <Caption>Original work: {provenance.originalWork}</Caption>}
      {provenance.discovery && <Caption>
        Original MIDI · {provenance.discovery.publisher} · {provenance.discovery.license} · {provenance.discovery.verification === 'reviewed_hash'
          ? 'Matches the reviewed edition' : 'Source statement, not independently verified'}
      </Caption>}
      {provenance.discovery?.retrievedAt !== undefined && <Caption>
        Downloaded in KeyFlow {new Date(provenance.discovery.retrievedAt).toLocaleDateString()}
        {provenance.discovery.fileName ? ` · ${provenance.discovery.fileName}` : ''}
        {provenance.discovery.sha256 ? ` · SHA-256 ${provenance.discovery.sha256.slice(0, 12)}…` : ''}
      </Caption>}
      {provenance.discovery?.restrictions?.map(line => <Caption key={line}>{line}</Caption>)}
      <Caption>Rights: {rights[provenance.rights]}{provenance.license ? ` · ${provenance.license}` : ''}</Caption>
      <Caption>
        Commercial use: {answers[provenance.commercialUse]} · Redistribution: {answers[provenance.redistribution]} · Modification: {answers[provenance.modification]}
      </Caption>
      {!!provenance.sourceUrl && <Caption>Source: {provenance.sourceUrl}</Caption>}
      {!!provenance.repository && <Caption>Repository: {provenance.repository}</Caption>}
      {!!provenance.attribution && <Caption>{provenance.attribution}</Caption>}
      {!song.id.startsWith('import:private:') && (
        <Caption color={confirmed ? colors.success : colors.amber}>
          {confirmed ? 'You confirmed you may use this for personal practice.' : 'Rights or note review not confirmed.'}
        </Caption>
      )}
    </Section>
  );
}

function ArrangementContext({ song }: { song: Song }) {
  const { colors } = useTheme();
  const onDevice = useOnDevice();
  const found = findArrangement(song.id);
  if (!found) return null;
  const { song: entry, arrangement } = found;
  const index = entry.arrangements.findIndex(item => item.id === arrangement.id);
  const next = entry.arrangements[index + 1];
  const fallback = tempoNote(arrangement);
  return (
    <View style={ui.group}>
      <PressTarget accessibilityLabel={`Open all arrangements of ${entry.title}`} onPress={() => openCatalogueSong(entry.id, arrangement.id)}
        style={[ui.row, { minHeight: 40 }]}>
        <AppText variant="label" color={colors.primarySoft} style={{ flexShrink: 1 }}>
          Step {index + 1} of {entry.arrangements.length} in the {entry.title} learning path
        </AppText>
        <ChevronRight size={16} color={colors.primarySoft} />
      </PressTarget>
      {!!arrangement.scope && <Caption>{arrangement.scope}</Caption>}
      {!!fallback && <Caption>{fallback}</Caption>}
      {arrangement.pickupBeats > 0 && <Caption>{barLabel(arrangement)}. The pickup is the first practice measure.</Caption>}
      {next && onDevice(next) && (
        <Button label={`Next step: ${next.title}`} variant="ghost" accessibilityHint={levelAndHands(next)}
          onPress={() => openSong(next.id)} />
      )}
    </View>
  );
}

function Transpose({ song, low, high }: { song: Song; low: number; high: number }) {
  const { colors } = useTheme();
  const [shift, setShift] = useState(0);
  const { busy, run, error, setError } = useAction();
  const onDevice = useOnDevice();
  const edition = findArrangement(song.id)?.arrangement;
  if (edition ? !onDevice(edition) : !isUserImport(song)) return null;
  const min = Math.max(-12, -low);
  const max = Math.min(12, 127 - high);
  const create = () => run(async () => {
    const id = `drill:${randomUUID()}`;
    if (useStudio.getState().songs.some(item => item.id === id)) throw new Error('Could not create a new exercise. Try again.');
    await studio.saveSong(transposedPracticeCopy(song, shift, id));
    openSong(id);
  });
  return (
    <Section>
      <AppText variant="heading">Transpose for practice</AppText>
      <Caption>Save the entire piece in a new key, then choose your practice settings. Your original and its progress stay unchanged.</Caption>
      <Stepper label="Semitones" min={min} max={max} value={shift} displayValue={shift > 0 ? `+${shift}` : String(shift)}
        disabled={busy} onChange={next => { setShift(next); setError(null); }} />
      <Caption color={low + shift < 36 || high + shift > 96 ? colors.amber : colors.cyan}>
        {noteName(low + shift)}–{noteName(high + shift)} · {low + shift < 36 || high + shift > 96 ? 'Outside C2–C7' : 'Fits C2–C7'}
      </Caption>
      <Button label="Save practice copy" variant="secondary" disabled={!shift} busy={busy} onPress={create} />
      <ErrorNotice error={error} />
    </Section>
  );
}

function Details({ song, initialHand }: { song: Song; initialHand?: 'left' | 'right' }) {
  const { colors } = useTheme();
  const source = useStudio(s => s.preferences.source);
  const sessions = useStudio(s => s.sessions);
  const strictHold = useStudio(s => s.preferences.strictHold);
  const defaultView = useStudio(s => s.preferences.style);
  const [view, setView] = useState(defaultView);
  const { latest, locked } = usePath();
  const session = latest.get(song.id);
  const needsReview = song.metadata.recognition === 'review';
  const isLocked = locked.has(song.id);
  const { busy, run, error } = useAction();
  const info = useMemo(() => describeSong(song), [song]);
  const [tracks, setTracks] = useState(() => song.tracks.filter(t => t.notes.length).map(t => t.id));
  const { parts: allowed, handInfo } = useMemo(() => practiceParts(song), [song]);
  const eyebrow = useMemo(() => sourceLabel(song), [song]);
  const partOptions = useMemo(() => Object.fromEntries(allowed.map(key => [key, parts[key]])) as Record<PracticeHand, string>, [allowed]);
  const sole = partName(song.id);
  const handLabel = sole ?? (info.unassigned ? (info.hands.size ? 'Some hands unassigned' : 'Hands unassigned')
    : info.inferred ? 'Hands estimated' : info.hands.size > 1 ? 'Both hands' : info.hands.has('left') ? 'Left hand' : 'Right hand');
  const [selectedHand, setHand] = useState<NonNullable<Selection['hand']>>(initialHand ?? 'both');
  const hand = allowed.includes(selectedHand) ? selectedHand : 'both';
  const [mode, setMode] = useState<NonNullable<Selection['mode']>>('wait');
  const [tempo, setTempo] = useState(song.tempo);
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(info.measures);
  const selection = useMemo(() => {
    try {
      const part = { hand, trackIds: tracks, fromMeasure: from, toMeasure: to, mode, strictHold };
      const lesson = compile(song, {
        ...part, tempo: tempo === song.tempo ? undefined : tempo,
      });
      return {
        part, events: lesson.events, polyphonic: requiresPolyphony(lesson.events, part),
        duration: timeLabel(lesson.endMs - lesson.startMs), error: null,
      };
    } catch (reason) {
      return { polyphonic: false, duration: null, error: messageOf(reason) };
    }
  }, [song, hand, tracks, from, to, tempo, mode, strictHold]);
  const { recent, historyError } = useMemo(() => {
    if (!selection.events || needsReview || isLocked) return {};
    try {
      return { recent: recentPartPractice(song, sessions, selection.part, info.measures, selection.events) };
    } catch (reason) {
      return { historyError: messageOf(reason) };
    }
  }, [song, sessions, selection, info.measures, needsReview, isLocked]);
  const polyphonicMic = source === 'microphone' && selection.polyphonic;
  const metadata = song.metadata;
  const warnings = sourceWarnings(song);
  const midiScore = song.sourceType === 'midi' && !!metadata.midi;
  const time = song.timeSignature;
  const trackCount = metadata.midi?.trackCount ?? song.tracks.length;
  const track = song.tracks[0];
  const voice = track.instrument ?? track.name;
  const instrument = trackCount > 1 ? `${trackCount} tracks`
    : voice.trim() === song.title.trim() ? '1 track' : `1 track · ${voice}`;
  function start(demo = false, range?: { fromMeasure: number; toMeasure: number }) {
    const params: Record<string, string> = { mode: demo ? 'demo' : mode, hand };
    if (view !== defaultView) params.view = view;
    if (tracks.length !== song.tracks.length) params.tracks = JSON.stringify(tracks);
    if (tempo !== song.tempo) params.tempo = String(tempo);
    if (range || from > 1) params.fromMeasure = String(range?.fromMeasure ?? from);
    if (range || to < info.measures) params.toMeasure = String(range?.toMeasure ?? to);
    practice(song.id, params);
  }
  function remove() {
    confirm(
      'Delete this piece?',
      `Delete “${song.title}”, its favorite and its practice history from this device? Your original file is not affected.`,
      'Delete', () => run(async () => { await studio.deleteSong(song.id); back(); }), true,
    );
  }
  return (
    <Page wide>
      <Heading title="Piece details" onBack={back} action={<Favorite song={song} />} />
      <Columns first={(
        <>
          <Reveal style={ui.stack}>
            <PieceHeading song={song} byline={song.composer ?? metadata.provenance?.composer} eyebrow={eyebrow} />
            {!!findArrangement(song.id) && <ArrangementContext song={song} />}
            <View style={ui.group}>
              <AppText variant="label" style={ui.numbers}>
                {info.measures} {info.measures === 1 ? 'measure' : 'measures'} · {bpm(tempo)} BPM
                {selection.duration && ` · ${selection.duration} selected`}
              </AppText>
              <Caption>
                {time.numerator}/{time.denominator}{song.keySignature && ` · ${song.keySignature}`} · {info.range}
                {` · ${handLabel}`}
              </Caption>
              <Caption>{instrument}{metadata.skills?.length ? ` · ${metadata.skills.join(' · ')}` : ''}</Caption>
              {metadata.difficultyReview?.source === 'learner' && (
                <Caption>Automatic difficulty estimate: {levels[metadata.difficultyReview.estimate]}.</Caption>
              )}
              {info.outside && <Caption color={colors.amber}>Some notes are outside a 61-key piano (C2–C7). No notes are moved automatically.</Caption>}
            </View>
            {needsReview ? (
              <Section>
                <AppText variant="heading" color={colors.amber}>Review needed before playing</AppText>
                <Caption>Open your source in Import and confirm the interpreted notes before saving.</Caption>
                <Button label="Open import" onPress={() => router.push('/import')} />
              </Section>
            ) : (
              <>
                {session && !session.completed && !isLocked && (
                  <View style={ui.group}>
                    <AppText variant="heading">Measure {measureLabel(song, session.measure)} · {Math.round(session.progress * 100)}%</AppText>
                    <Meter animated label="Saved position" value={session.progress} />
                    <Caption>
                      {session.selection
                        ? `${partLabel(session.selection.hand)} · ${modes[session.selection.mode ?? 'wait']} · ${bpm(session.selection.tempo ?? song.tempo)} BPM`
                        : 'Continue with the saved tempo, selection and playing mode.'}
                    </Caption>
                    <Button label="Resume" onPress={() => practice(song.id, { resume: '1' })} />
                  </View>
                )}
                <ErrorNotice error={selection.error} />
                {polyphonicMic && <Caption color={colors.amber}>Microphone detects one note at a time. Choose Melody, Touch or MIDI for this section.</Caption>}
                {isLocked && <Caption color={colors.amber}>Finish the previous lesson to unlock practice.</Caption>}
                {allowed.length > 1 && <Choices label="Part" options={partOptions} value={hand} onChange={setHand} />}
                {!!handInfo && <Caption>{handInfo}</Caption>}
                {hand === 'melody' && <Caption>Plays the highest selected note at each onset.</Caption>}
                <View style={ui.wrap}>
                  {isLocked ? (
                    <Button label="View learning path" style={ui.cell} onPress={() => router.dismissTo('/learn')} />
                  ) : (
                    <Button label="Learn Song" style={[ui.cell, { flexBasis: 162 }]}
                      variant={session && !session.completed ? 'secondary' : 'primary'}
                      icon={<Play size={18} color={session && !session.completed ? colors.primary : colors.bg} />}
                      disabled={!!selection.error || polyphonicMic} onPress={() => start()} />
                  )}
                  <Button label="Play Song" variant="secondary" icon={<AudioLines size={18} color={colors.primary} />}
                    onPress={() => start(true)} disabled={!!selection.error} />
                </View>
              </>
            )}
          </Reveal>
          <View style={ui.group}>
            <SectionHeader title="Score preview" />
            {midiScore && !selection.events ? <Caption>Select a playable part to preview its notes.</Caption> : (
              <ScoreView song={song} events={midiScore ? selection.events : undefined} beat={midiScore ? undefined : info.first} />
            )}
            {song.id.startsWith('drill:') ? <Caption>Practice notation from the exercise notes, not the original engraving.</Caption>
              : midiScore ? <Caption>{findArrangement(song.id) ? 'Publisher MIDI' : 'Your MIDI arrangement'} · Notation is estimated from the selected notes, not the original engraving.</Caption>
              : metadata.midi ? <Caption>Playback uses MIDI created on this device from {song.sourceType === 'audio' ? 'your reviewed melody' : 'the score'}, not publisher MIDI.</Caption>
              : song.sourceType !== 'musicxml' && <Caption>Based on saved notes, not the original engraving.</Caption>}
            {info.inferred && !sole && <Caption color={colors.amber}>Unmarked hands are estimated: below C4 left, C4 or higher right.</Caption>}
          </View>
        </>
      )} second={(
        <>
          {!needsReview && (
            <Reveal delay={60} style={ui.stack}>
                <SectionHeader title="New run" action={<DeviceLink />} />
                <Choices label="Mode" options={modes} value={mode} onChange={setMode} />
                <Choices label="Learning view" options={views} value={view} onChange={setView} />
                {song.tracks.length > 1 && (
                  <>
                    <AppText variant="label">Tracks</AppText>
                    <View style={ui.wrap}>
                      {song.tracks.map((track, i) => (
                        <Chip
                          key={track.id} label={`${i + 1}. ${track.name}`} disabled={!track.notes.length}
                          selected={tracks.includes(track.id)} onPress={() => setTracks(previous =>
                            previous.includes(track.id) ? previous.filter(id => id !== track.id) : [...previous, track.id],
                          )}
                        />
                      ))}
                    </View>
                  </>
                )}
                {info.measures > 1 && (
                  <>
                    <Stepper label="From measure" min={1} max={to} value={from} displayValue={measureLabel(song, from)} onChange={setFrom} />
                    <Stepper label="Through measure" min={from} max={info.measures} value={to} displayValue={measureLabel(song, to)} onChange={setTo} />
                  </>
                )}
                <Stepper label="Tempo" suffix=" BPM" min={Math.min(20, song.tempo)} max={Math.max(song.tempo, 260)}
                  step={5} value={tempo} displayValue={bpm(tempo)} onChange={setTempo} />
                {(from !== 1 || to !== info.measures || tempo !== song.tempo) && (
                  <Button label="Reset measures and tempo" variant="ghost"
                    onPress={() => { setFrom(1); setTo(info.measures); setTempo(song.tempo); }} />
                )}
                <ErrorNotice error={historyError ?? null} />
                {recent && (
                  <Section>
                    <AppText variant="heading">Last practice · {sole ?? partLabel(hand)}</AppText>
                    <Caption>
                      Bar {measureLabel(song, recent.run.measure)} · {Math.round(recent.run.progress * 100)}% of run · {recent.run.metrics.correct} correct
                    </Caption>
                    {(recent.review || recent.restart) && (
                      <Caption>Start a separate run with the settings above. Your previous attempt stays saved.</Caption>
                    )}
                    {recent.review && (
                      <Button variant="secondary" label={`Review ${bars(song, recent.review.fromMeasure, recent.review.toMeasure)}`}
                        disabled={source === 'microphone' && recent.review.polyphonic} onPress={() => start(false, recent.review)} />
                    )}
                    {recent.restart && (
                      <Button variant="ghost" label={`Start one bar earlier · ${bars(song, recent.restart.fromMeasure, recent.restart.toMeasure)}`}
                        disabled={source === 'microphone' && recent.restart.polyphonic} onPress={() => start(false, recent.restart)} />
                    )}
                  </Section>
                )}
            </Reveal>
          )}
          {!needsReview && !isLocked && (findArrangement(song.id) || isUserImport(song)) && <AcademyLinks id={song.id} />}
          {!needsReview && !isLocked && <Transpose song={song} low={info.low} high={info.high} />}
          {song.id.startsWith('import:private:') && <PrivateSuggestions song={song} />}
          {!needsReview && isUserImport(song) && <FileInLibrary song={song} />}
          {(metadata.objective || metadata.explanation) && (
            <Section>
              <AppText variant="title">What to practice</AppText>
              {!!metadata.objective && <AppText variant="heading">{metadata.objective}</AppText>}
              {!!metadata.explanation && <AppText color={colors.secondary}>{metadata.explanation}</AppText>}
            </Section>
          )}
          {!!metadata.sourceFileName && <Caption>{metadata.sourceFileName}</Caption>}
          {!!warnings.length && (
            <View style={ui.group}>
              <AppText variant="heading" color={colors.amber}>Source notes</AppText>
              {warnings.map((warning, i) => <Caption key={i}>{warning}</Caption>)}
            </View>
          )}
          {!!metadata.attribution && <Caption>{metadata.attribution}</Caption>}
          {!!metadata.license && <Caption>{metadata.license}</Caption>}
          {metadata.provenance && <ImportRights song={song} />}
          {!isBundledSong(song) && (
            <View style={ui.group}>
              <Button label="Delete piece" variant="danger" icon={<Trash2 size={18} color={colors.bg} />} busy={busy} onPress={remove} />
              <ErrorNotice error={error} />
            </View>
          )}
        </>
      )} />
    </Page>
  );
}

export default function SongDetails() {
  const { id, hand } = useLocalSearchParams<{ id?: string | string[]; hand?: string }>();
  const { song, loading, error } = useLibrarySong(typeof id === 'string' ? id : undefined);
  if (!song) {
    const arrangement = findArrangement(typeof id === 'string' ? id : undefined);
    if (arrangement || loading || error) {
      return (
        <Page>
          <Heading title={loading ? 'Opening arrangement' : 'Arrangement unavailable'} onBack={back} />
          {arrangement && <AppText variant="heading">{arrangement.song.title} — {arrangement.arrangement.title}</AppText>}
          {loading ? <Caption>{arrangement ? 'Preparing the notes. Downloads are checked against the catalogue before they are used.' : 'Preparing your MIDI on this device.'}</Caption>
            : <ErrorNotice error={error} />}
          {!loading && arrangement && <Button label="Open song" variant="secondary" onPress={() => openCatalogueSong(arrangement.song.id)} />}
        </Page>
      );
    }
    return (
      <Page>
        <Heading title="Piece not found" onBack={back} />
        <Caption>This piece is no longer in your library, or the link is incomplete.</Caption>
        <Button label="Open library" onPress={() => router.dismissTo('/library')} />
      </Page>
    );
  }
  return <Details key={song.id} song={song} initialHand={hand === 'left' || hand === 'right' ? hand : undefined} />;
}
