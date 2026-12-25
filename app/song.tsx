import { router, useLocalSearchParams } from 'expo-router';
import { AudioLines, Play, Trash2 } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';

import { type Selection, type Song } from '@/contracts';
import { AppText, Button, Card, Chip, Phraseprint, Reveal, useTheme } from '@/design';
import { compile, requiresPolyphony } from '@/engine/timeline';
import { studio, useStudio } from '@/runtime';
import { describeSong, levels, measureLabel, recognition, timeLabel, views } from '@/screens/model';
import { DeviceLink, Favorite, isLesson, practice, sourceLabel, usePath } from '@/screens/pieces';
import {
  back, Caption, Choices, Columns, confirm, ErrorNotice, Heading, messageOf, Page, SectionHeader, Stepper, ui, useAction,
} from '@/screens/ui';
import { ScoreView } from '@/visuals';

const parts = { both: 'All notes', right: 'Right', left: 'Left', melody: 'Melody' };
const modes = { wait: 'Wait for Me', continuous: 'Continuous' };

function Details({ song }: { song: Song }) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const source = useStudio(s => s.preferences.source);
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
  const [hand, setHand] = useState<NonNullable<Selection['hand']>>('both');
  const [mode, setMode] = useState<NonNullable<Selection['mode']>>('wait');
  const [tempo, setTempo] = useState(song.tempo);
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(info.measures);
  const selection = useMemo(() => {
    try {
      const lesson = compile(song, {
        hand, trackIds: tracks, fromMeasure: from, toMeasure: to, tempo: tempo === song.tempo ? undefined : tempo,
      });
      return {
        polyphonic: requiresPolyphony(lesson.events, { mode, strictHold }),
        duration: timeLabel(lesson.endMs - lesson.startMs), error: null,
      };
    } catch (reason) {
      return { polyphonic: false, duration: null, error: messageOf(reason) };
    }
  }, [song, hand, tracks, from, to, tempo, mode, strictHold]);
  const polyphonicMic = source === 'microphone' && selection.polyphonic;
  const metadata = song.metadata;
  const time = song.timeSignature;
  const track = song.tracks[0];
  const voice = track.instrument ?? track.name;
  const instrument = song.tracks.length > 1 ? `${song.tracks.length} tracks`
    : voice.trim() === song.title.trim() ? '1 track' : voice;
  const compact = width < 380 || fontScale > 1.3;
  function start(demo = false) {
    const params: Record<string, string> = { mode: demo ? 'demo' : mode, hand };
    if (view !== defaultView) params.view = view;
    if (tracks.length !== song.tracks.length) params.tracks = JSON.stringify(tracks);
    if (tempo !== song.tempo) params.tempo = String(tempo);
    if (from > 1) params.fromMeasure = String(from);
    if (to < info.measures) params.toMeasure = String(to);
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
            <View style={[ui.row, { gap: 16 }, compact && { flexDirection: 'column', alignItems: 'flex-start' }]}>
              <Phraseprint song={song} size={compact ? 80 : width > 640 ? 140 : 104} />
              <View style={[ui.group, !compact && ui.grow]}>
                <AppText variant="meta" color={colors.violetText}>
                  {sourceLabel(song)}{metadata.recognition && ` · ${recognition[metadata.recognition]}`}
                  {metadata.difficulty && ` · ${levels[metadata.difficulty]}`}
                </AppText>
                <AppText accessibilityRole="header" variant="display">{song.title}</AppText>
                {!!song.composer && <AppText color={colors.secondary}>{song.composer}</AppText>}
              </View>
            </View>
            <View style={ui.group}>
              <AppText variant="label" style={ui.numbers}>
                {info.measures} {info.measures === 1 ? 'measure' : 'measures'} · {tempo} BPM
                {selection.duration && ` · ${selection.duration} selected`}
              </AppText>
              <Caption>
                {time.numerator}/{time.denominator}{song.keySignature && ` · ${song.keySignature}`} · {info.range}
                {` · ${info.hands.size > 1 ? 'Both hands' : info.hands.has('left') ? 'Left hand' : 'Right hand'}`}
              </Caption>
              <Caption>{instrument}{metadata.skills?.length ? ` · ${metadata.skills.join(' · ')}` : ''}</Caption>
              {info.outside && <Caption color={colors.amber}>Some notes are outside a 61-key piano (C2–C7). No notes have been transposed.</Caption>}
            </View>
            {needsReview ? (
              <Card>
                <AppText variant="heading">Review needed before playing</AppText>
                <Caption>Open your source in Import and confirm the interpreted notes before saving.</Caption>
                <Button label="Open import" onPress={() => router.push('/import')} />
              </Card>
            ) : (
              <>
                {session && !session.completed && !isLocked && (
                  <Card>
                    <AppText variant="heading">Measure {measureLabel(song, session.measure)} · {Math.round(session.progress * 100)}%</AppText>
                    <Caption>Continue with the saved tempo, selection and playing mode.</Caption>
                    <Button label="Resume" onPress={() => practice(song.id, { resume: '1' })} />
                  </Card>
                )}
                <ErrorNotice error={selection.error} />
                {polyphonicMic && <Caption color={colors.amber}>Microphone detects one note at a time. Choose Melody, Touch or MIDI for this section.</Caption>}
                {isLocked && <Caption color={colors.amber}>Finish the previous lesson to unlock practice.</Caption>}
                <View style={ui.wrap}>
                  {isLocked ? (
                    <Button label="View learning path" style={ui.cell} onPress={() => router.dismissTo('/learn')} />
                  ) : (
                    <Button label="Start practice" style={[ui.cell, { flexBasis: 162 }]}
                      variant={session && !session.completed ? 'secondary' : 'primary'}
                      icon={<Play size={18} color={session && !session.completed ? colors.teal : colors.bg} />}
                      disabled={!!selection.error || polyphonicMic} onPress={() => start()} />
                  )}
                  <Button label="Hear demo" variant="ghost" icon={<AudioLines size={18} color={colors.teal} />}
                    onPress={() => start(true)} disabled={!!selection.error} />
                </View>
              </>
            )}
          </Reveal>
          <View style={ui.group}>
            <SectionHeader title="Score preview" />
            <View style={{ height: 192, borderRadius: 16, overflow: 'hidden' }}>
              <ScoreView song={song} beat={info.first} />
            </View>
            {song.sourceType !== 'musicxml' && <Caption>Based on saved notes, not the original engraving.</Caption>}
            {info.inferred && <Caption color={colors.amber}>Unmarked hands are estimated: below C4 left, C4 or higher right.</Caption>}
          </View>
        </>
      )} second={(
        <>
          {!needsReview && (
            <Reveal delay={60} style={ui.stack}>
                <SectionHeader title="New run" action={<DeviceLink />} />
                <Choices label="Mode" options={modes} value={mode} onChange={setMode} />
                <Choices label="Part" options={parts} value={hand} onChange={setHand} />
                {hand === 'melody' && <Caption>Plays the highest selected note at each onset.</Caption>}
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
                    <Stepper label="From measure" min={1} max={to} value={from} onChange={setFrom} />
                    <Stepper label="Through measure" min={from} max={info.measures} value={to} onChange={setTo} />
                  </>
                )}
                <Stepper label="Tempo" suffix=" BPM" min={Math.min(20, song.tempo)} max={Math.max(song.tempo, 260)}
                  step={5} value={tempo} onChange={setTempo} />
                {(from !== 1 || to !== info.measures || tempo !== song.tempo) && (
                  <Button label="Reset measures and tempo" variant="ghost"
                    onPress={() => { setFrom(1); setTo(info.measures); setTempo(song.tempo); }} />
                )}
            </Reveal>
          )}
          {(metadata.objective || metadata.explanation) && (
            <Card>
              <AppText variant="title">What to practice</AppText>
              {!!metadata.objective && <AppText variant="heading">{metadata.objective}</AppText>}
              {!!metadata.explanation && <AppText color={colors.secondary}>{metadata.explanation}</AppText>}
            </Card>
          )}
          {!!metadata.sourceFileName && <Caption>{metadata.sourceFileName}</Caption>}
          {!!metadata.warnings?.length && (
            <View style={ui.group}>
              <AppText variant="heading" color={colors.amber}>Source notes</AppText>
              {metadata.warnings.map((warning, i) => <Caption key={i}>{warning}</Caption>)}
            </View>
          )}
          {!!metadata.attribution && <Caption>{metadata.attribution}</Caption>}
          {!!metadata.license && <Caption>{metadata.license}</Caption>}
          {!isLesson(song) && (
            <View style={ui.group}>
              <Button label="Delete piece" variant="ghost" icon={<Trash2 size={18} color={colors.coral} />} busy={busy} onPress={remove} />
              <ErrorNotice error={error} />
            </View>
          )}
        </>
      )} />
    </Page>
  );
}

export default function SongDetails() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const song = useStudio(s => s.songs.find(item => item.id === id));
  if (!song) {
    return (
      <Page>
        <Heading title="Piece not found" onBack={back} />
        <Caption>This piece is no longer in your library, or the link is incomplete.</Caption>
        <Button label="Open library" onPress={() => router.dismissTo('/library')} />
      </Page>
    );
  }
  return <Details key={song.id} song={song} />;
}
