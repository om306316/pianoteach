import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import { ChevronRight, Heart, LockKeyhole, Mic, Piano, ScanLine, Touchpad, type LucideIcon } from 'lucide-react-native';
import { useMemo } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { type LibraryPiece, type Mistake, type PracticeSession, type Song, type SkillMetrics } from '@/contracts';
import { AppText, Button, CoverArt, Phraseprint, PressTarget, useTheme } from '@/design';
import { curriculum, makeDrill } from '@/engine';
import { tempoMap } from '@/engine/timeline';
import { libraryHands, primaryLabel } from '@/import/privateMidi';
import { eligibleProvenance, findArrangement, findShelf, levelAndHands } from '@/repertoire';
import { studio, useDevice, useStudio } from '@/runtime';
import { bpm, describeSong, levels, measureLabel, pathState, percent, recognition, sources, timeLabel, weakPassages } from './model';
import { Caption, ErrorNotice, IconAction, Meter, Section, ui, useAction } from './ui';

const bundled = new Set(curriculum.map(song => song.id));

export function isLesson(song: Pick<Song, 'id'>) {
  return bundled.has(song.id);
}

// Lessons and catalogue arrangements ship with KeyFlow and cannot be deleted or overwritten.
export function isBundledSong(song: Pick<Song, 'id'>) {
  return bundled.has(song.id) || !!findArrangement(song.id);
}

export function sourceLabel(song: LibraryPiece, showReview = true) {
  const arrangement = findArrangement(song.id)?.arrangement;
  const { difficulty, difficultyReview, recognition: status, provenance } = song.metadata;
  const level = eligibleProvenance(song)?.level;
  let source = sources[song.sourceType];
  if (isLesson(song)) source = 'KeyFlow lesson';
  else if (arrangement) source = `Repertoire · ${levelAndHands(arrangement)}`;
  else if (song.id.startsWith('drill:')) source = `Exercise · ${levelAndHands({ handMode: libraryHands(song) })}`;
  else if (provenance || song.sourceType !== 'manual') {
    source = `Your import · ${source} · ${levelAndHands({ level, handMode: libraryHands(song) })}`;
  }
  const review = status && (showReview || status !== 'review') && recognition[status];
  const band = !arrangement && difficulty && (difficultyReview
    ? `Practice: ${levels[difficulty]} (${difficultyReview.source === 'auto' ? 'estimate' : 'your choice'})`
    : !level && levels[difficulty]);
  return [primaryLabel(song), source, review, band].filter(Boolean).join(' · ');
}

export function usePath() {
  const sessions = useStudio(s => s.sessions);
  const recommended = useStudio(s => s.recommended);
  return useMemo(() => pathState(curriculum, recommended, sessions), [recommended, sessions]);
}

export function openSong(id: string, hand?: 'left' | 'right') {
  router.push({ pathname: '/song', params: hand ? { id, hand } : { id } });
}

export function practice(id: string, params: Record<string, string> = {}) {
  router.push({ pathname: '/practice', params: { ...params, id } });
}

export function DeviceLink({ prominent = false }: { prominent?: boolean }) {
  const source = useStudio(s => s.preferences.source);
  const status = useDevice(s => s.status);
  const { colors } = useTheme();
  const Icon: LucideIcon = source === 'touch' ? Touchpad : source === 'midi' ? Piano : Mic;
  const transport = status.connected?.transport;
  const midi = !prominent ? 'MIDI' : transport === 'usb' ? 'USB MIDI' : transport === 'bluetooth' ? 'Bluetooth MIDI' : 'MIDI';
  const label = source === 'touch' ? 'Touch' : source === 'midi'
    ? status.connected ? `${midi} connected` : 'Connect MIDI'
    : status.microphone ? 'Mic listening' : 'Mic off';
  const ready = source === 'touch' || (source === 'midi' ? !!status.connected : status.microphone);
  const color = !ready ? colors.amber : source === 'touch' ? colors.cyan : colors.success;
  return (
    <PressTarget
      accessibilityLabel={`${label}. Input settings`} onPress={() => router.push('/devices')}
      style={[ui.row, { paddingHorizontal: 13, maxWidth: '60%', borderRadius: 24, backgroundColor: `${color}14` }]}
    >
      <Icon size={prominent ? 22 : 19} color={color} />
      <AppText variant={prominent ? 'label' : 'caption'} color={color} style={{ flexShrink: 1 }}>{label}</AppText>
    </PressTarget>
  );
}

export function Favorite({ song }: { song: Pick<Song, 'id' | 'title'> }) {
  const selected = useStudio(s => s.favorites.includes(song.id));
  const { colors } = useTheme();
  const { busy, run, error } = useAction();
  return (
    <View style={{ maxWidth: error ? '50%' : 48 }}>
      <IconAction
        label={selected ? `Remove ${song.title} from favorites` : `Favorite ${song.title}`}
        icon={<Heart color={selected ? colors.coral : colors.secondary} fill={selected ? colors.coral : 'none'} size={22} />}
        selected={selected} disabled={busy} onPress={() => run(() => studio.favorite(song.id, !selected))}
      />
      <ErrorNotice error={error} />
    </View>
  );
}

export function PieceHeading({ song, eyebrow, byline, artwork = true }: {
  song: Song; eyebrow: string; byline?: string; artwork?: boolean;
}) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const { left, right } = useSafeAreaInsets();
  const usable = width - left - right;
  const size = usable < 360 || fontScale > 1.3 ? 72 : usable >= 960 ? 140 : 96;
  return (
    <View style={[ui.wrap, { gap: 16 }]}>
      {artwork && (
        <View style={{ borderRadius: size * 0.26, boxShadow: '0 8px 16px #03041950' }}>
          <Phraseprint song={song} size={size} />
        </View>
      )}
      <View style={[ui.cell, ui.group, { flexBasis: 190 * fontScale, maxWidth: '100%' }]}>
        <AppText variant="meta" color={colors.violetText}>{eyebrow}</AppText>
        <AppText accessibilityRole="header" variant="display">{song.title}</AppText>
        {!!byline && <AppText color={colors.secondary}>{byline}</AppText>}
      </View>
    </View>
  );
}

export function SongRow({ song, session, locked, featured }: {
  song: LibraryPiece; session?: PracticeSession; locked?: boolean; featured?: boolean;
}) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 360 || fontScale > 1.3;
  const large = featured && !compact && width >= 1000;
  const size = compact ? 48 : large ? 120 : 68;
  const details = useMemo(() => {
    if ('sha256' in song) return { range: song.range, duration: timeLabel(song.durationMs), label: sourceLabel(song, false) };
    const { end, range } = describeSong(song);
    return { range, duration: timeLabel(tempoMap(song).millisecondsAt(end)), label: sourceLabel(song, false) };
  }, [song]);
  const review = song.metadata.recognition === 'review';
  const position = review ? 'Needs review' : locked ? 'Locked on the path'
    : !session ? details.range : session.completed
      ? session.fullSong === false ? 'Section complete' : 'Finished'
      : `Measure ${'sha256' in song ? session.measure : measureLabel(song, session.measure)} · ${Math.round(session.progress * 100)}%`;
  return (
    <View style={[ui.row, { paddingVertical: 4 }]}>
      <PressTarget
        accessibilityHint="Open song details" onPress={() => openSong(song.id)}
        style={[ui.grow, ui.row, { paddingVertical: 8, gap: large ? 20 : 12 }]}
      >
        {'sha256' in song ? <CoverArt motif={findShelf(song.metadata.libraryShelves?.[0])?.motif ?? 'leaf'} seed={song.id} size={size} />
          : <Phraseprint song={song} size={size} />}
        <View style={[ui.grow, ui.label]}>
          <AppText variant={large ? 'display' : 'heading'}>{song.title}</AppText>
          <Caption color={isLesson(song) ? colors.violetText : colors.cyan}>
            {details.label}
          </Caption>
          {!!song.composer && !isLesson(song) && <Caption>{song.composer}</Caption>}
          <View style={ui.row}>
            {locked && <LockKeyhole color={colors.muted} size={14} />}
            <AppText variant="caption" color={review ? colors.amber : colors.secondary} style={ui.grow}>
              {details.duration} · {bpm(song.tempo)} BPM · {position}
            </AppText>
          </View>
          {session && !session.completed && !review && (
            <Meter label={`${song.title} progress`} value={session.progress} />
          )}
        </View>
      </PressTarget>
      <Favorite song={song} />
    </View>
  );
}

export function SkillBar({ label, hits, color, animated = true }: {
  label: string; hits: SkillMetrics['left']; color?: string; animated?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={ui.group}>
      <View style={ui.wrap}>
        <AppText variant="label" style={ui.cell}>{label}</AppText>
        <AppText variant="caption" color={colors.secondary} style={ui.numbers}>
          {hits.attempts > 0 && `${hits.correct} / ${hits.attempts}  ·  `}{percent(hits)}
        </AppText>
      </View>
      {hits.attempts > 0 && <Meter animated={animated} label={label} value={hits.correct / hits.attempts} color={color} />}
    </View>
  );
}

const mistakeLabels: Record<Mistake['kind'], string> = {
  pitch: 'Wrong pitch', octave: 'Wrong octave', timing: 'Timing', miss: 'Missed note',
  extra: 'Extra note', hold: 'Early release', overhold: 'Late release', chord: 'Chord',
};

export function FocusPractice({ lessonsOnly = false }: { lessonsOnly?: boolean }) {
  const songs = useStudio(s => s.songs);
  const sessions = useStudio(s => s.sessions);
  const source = useStudio(s => s.preferences.source);
  const { colors } = useTheme();
  const { busy, run, error } = useAction();
  const passages = useMemo(() => weakPassages(
    lessonsOnly ? curriculum : songs, sessions, lessonsOnly ? 1 : 3,
  ), [lessonsOnly, songs, sessions]);
  if (!passages.length) return null;
  return (
    <View style={ui.stack}>
      <AppText variant="title">Focus practice</AppText>
      {passages.map(({ song, measure, metrics }) => {
        const reasons = new Map<string, number>();
        for (const { kind } of metrics.mistakes) {
          const reason = mistakeLabels[kind];
          reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
        }
        return (
          <Section key={song.id}>
            <View style={ui.row}>
              <ScanLine size={18} color={colors.amber} />
              <AppText variant="label" color={colors.amber}>Measure {measureLabel(song, measure)}</AppText>
            </View>
            <AppText variant="heading">{song.title}</AppText>
            <Caption>{[...reasons].map(([name, count]) => `${name} × ${count}`).join(' · ')}</Caption>
            <Button
              label="Practice these measures" variant="ghost" icon={<ChevronRight size={18} color={colors.primarySoft} />}
              style={{ alignSelf: 'flex-start', paddingHorizontal: 4 }}
              disabled={busy} onPress={() => run(async () => {
                const drill = makeDrill(song, metrics);
                if (!drill) throw new Error('No matching passage in this score. Open the song to try it again.');
                const id = `drill:${randomUUID()}`;
                if (songs.some(s => s.id === id)) throw new Error('Could not create a new exercise. Try again.');
                await studio.saveSong({ ...drill, id });
                if (source === 'microphone') openSong(id);
                else practice(id);
              })}
            />
          </Section>
        );
      })}
      <ErrorNotice error={error} />
    </View>
  );
}
