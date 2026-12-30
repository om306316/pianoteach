import { router } from 'expo-router';
import { ChevronRight, CircleCheck, Download, FolderInput, Play, Sparkles } from 'lucide-react-native';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { FlatList, View, useWindowDimensions } from 'react-native';

import type { LibraryPiece, PracticeSession, Song } from '@/contracts';
import { AppText, Button, CoverArt, Phraseprint, PressTarget, useTheme } from '@/design';
import { tempoMap } from '@/engine/timeline';
import { applyPrivateSettings, libraryHands, primaryLabel } from '@/import/privateMidi';
import {
  arrangementVersion, barLabel, catalogue, eligibleProvenance, filedIn, findArrangement, findCatalogueSong, findShelf, handModeLabels, kindLabels, ladderState,
  levelAndHands, licence, linkedSongId, motifFor, rangeLabel, recommendRepertoire, rightsLabels, shelfSongs, tempoNote, versionMatches,
  type Availability, type CatalogueArrangement, type CatalogueSong, type Motif, type RepertoireRecommendation, type Version, type VersionQuery,
} from '@/repertoire';
import { passed } from '@/engine/recommend';
import { studio, useStudio } from '@/runtime';
import { arrangementAvailability } from '@/runtime/repertoire';
import { bpm, describeSong, levels, measureLabel, timeLabel } from './model';
import { isBundledSong, openSong, practice, usePath } from './pieces';
import { Caption, Meter, SectionHeader, ui } from './ui';

export function openCatalogueSong(id: string, edition?: string) {
  router.push({ pathname: '/repertoire', params: edition ? { id, edition } : { id } });
}

export function openShelf(id: string) {
  router.push({ pathname: '/collection', params: { id } });
}

export function importFor(songId?: string) {
  router.push({ pathname: '/import', params: songId ? { for: songId } : {} });
}

// The learner's own saved music: imports and reviewed scores, not lessons, drills or bundled repertoire.
export function isUserImport(song: LibraryPiece) {
  return !isBundledSong(song) && !song.id.startsWith('drill:');
}

export function useLibraryPieces(): readonly LibraryPiece[] {
  const songs = useStudio(s => s.songs);
  const cards = useStudio(s => s.privateMidi);
  return useMemo(() => cards?.length ? [...songs, ...cards] : songs, [cards, songs]);
}

export function useImports() {
  const songs = useLibraryPieces();
  return useMemo(() => songs.filter(isUserImport), [songs]);
}

export function useLinkedImports() {
  const imports = useImports();
  return useMemo(() => {
    const linked = new Map<string, LibraryPiece[]>();
    for (const song of imports) {
      const id = linkedSongId(song);
      if (id) linked.set(id, [...linked.get(id) ?? [], song]);
    }
    return linked;
  }, [imports]);
}

// The learner's own reviewed saved piece, filed in this category (or a collection that opens it).
export function filedHere(song: LibraryPiece, shelfId: string) {
  return isUserImport(song) && song.metadata.recognition !== 'review' && filedIn([song], shelfId).length > 0;
}

// Replace a metadata-only card with its real files, without hiding a separately linked manual import.
export function shelfCatalogue(songs: readonly CatalogueSong[], own: readonly LibraryPiece[], linked: ReadonlyMap<string, LibraryPiece[]>) {
  if (!own.length) return songs;
  const ids = new Set(own.map(item => item.id));
  return songs.filter(song => {
    const versions = linked.get(song.id);
    return song.arrangements.length || !versions?.length || versions.some(v => !ids.has(v.id));
  });
}

// The learner's playable saved pieces they filed in a category (or the collection a Home rail opens).
export function useFiledImports(shelfId: string) {
  const imports = useImports();
  return useMemo(() => imports.filter(song => filedHere(song, shelfId)), [imports, shelfId]);
}

// Share one local check between cards, action buttons and filters. Neither the bundle index nor a previous
// revision (before a download or erase) is sufficient evidence of readiness.
type Check = { state: Availability | 'error'; error?: string };
type Checks = ReadonlyMap<string, Check>;
const unchecked: Checks = new Map();
let checking: { revision: number; results: Checks } | undefined;
const onDeviceListeners = new Set<() => void>();

async function checkScore(id: string): Promise<Check> {
  try {
    return { state: await arrangementAvailability(id) };
  } catch (cause) {
    return { state: 'error', error: cause instanceof Error ? cause.message : String(cause) };
  }
}

async function checkOnDevice(revision: number) {
  if (checking?.revision === revision) return;
  const request = { revision, results: unchecked };
  checking = request;
  const results = new Map<string, Check>();
  await Promise.all(catalogue.songs.flatMap(song => song.arrangements.map(async ({ id }) => {
    results.set(id, await checkScore(id));
  })));
  if (checking !== request) return;
  request.results = results;
  onDeviceListeners.forEach(listener => listener());
}

function subscribeOnDevice(listener: () => void) {
  onDeviceListeners.add(listener);
  return () => {
    onDeviceListeners.delete(listener);
    if (!onDeviceListeners.size) checking = undefined;
  };
}

function useChecks() {
  const revision = useStudio(s => s.scoreRevision) ?? 0;
  useEffect(() => { void checkOnDevice(revision); }, [revision]);
  return useSyncExternalStore(subscribeOnDevice, () => checking?.revision === revision ? checking.results : unchecked);
}

function ready(state: Check['state'] | undefined) {
  return state === 'bundled' || state === 'cached';
}

export function useScoreCheck(id: string) {
  return useChecks().get(id);
}

export function useOnDevice() {
  const checks = useChecks();
  return useMemo(() => (item: CatalogueArrangement) => ready(checks.get(item.id)?.state), [checks]);
}

const browseOrder = [...new Set([...shelfSongs(findShelf('popular-piano-pieces')!), ...catalogue.songs])];

export function usePlayableCatalogue() {
  const checks = useChecks();
  return useMemo(() => {
    let count = 0;
    const songs: CatalogueSong[] = [];
    for (const song of browseOrder) {
      if (!song.discoverable) continue;
      const local = song.arrangements.filter(a => ready(checks.get(a.id)?.state)).length;
      count += local;
      if (local) songs.push(song);
    }
    return { songs, count, checking: checks === unchecked };
  }, [checks]);
}

// Playable without importing or downloading anything: an arrangement on the device or the learner's linked import.
export function playableNow(song: CatalogueSong, onDevice: (arrangement: CatalogueArrangement) => boolean, imported = 0) {
  return imported > 0 || song.arrangements.some(onDevice);
}

// How a saved piece answers the library filters. Catalogue arrangements keep their catalogue hand rules.
export function localVersion(song: LibraryPiece): Version {
  if ('sha256' in song) return {
    difficulty: song.metadata.difficulty, hands: new Set(song.hands),
    oneHand: !song.unassigned && song.hands.length === 1, twoHands: !song.unassigned && song.hands.length === 2,
    durationMs: song.durationMs, tempo: song.tempo, engraved: false, onDevice: true,
  };
  const arrangement = findArrangement(song.id)?.arrangement;
  if (arrangement) return arrangementVersion(arrangement, true);
  const info = describeSong(song);
  const hands = info.inferred && isUserImport(song) ? new Set<'left' | 'right'>() : info.hands;
  return {
    difficulty: song.metadata.difficulty, level: eligibleProvenance(song)?.level, hands,
    oneHand: !info.unassigned && !info.inferred && hands.size === 1, twoHands: !info.unassigned && hands.size === 2,
    durationMs: tempoMap(song).millisecondsAt(info.end), tempo: song.tempo, engraved: song.sourceType === 'musicxml', onDevice: true,
  };
}

export function byline(song: CatalogueSong) {
  const people = [song.composer, song.artist && song.artist !== song.composer ? song.artist : undefined].filter(Boolean);
  return [people.join(' · '), song.movie ?? song.album].filter(Boolean).join(' — ');
}

export function levelSpan(song: CatalogueSong) {
  const { arrangements } = song;
  if (!arrangements.length) return '';
  const first = arrangements[0];
  const last = arrangements[arrangements.length - 1];
  const modes = new Set(arrangements.map(item => item.handsStatus === 'unknown' ? undefined : item.handMode));
  if (first.level === last.level && modes.size === 1) return levelAndHands(first);
  const levels = first.level === last.level ? `Level ${first.level}` : `Levels ${first.level}–${last.level}`;
  const hands = [...modes].map(mode => mode ? handModeLabels[mode] : 'Hands unmarked').join(' / ');
  return `${levels} · ${hands}`;
}

export function useSongStatus(song: CatalogueSong, imported: number) {
  const checks = useChecks();
  const states = song.arrangements.map(item => checks.get(item.id)?.state);
  const local = states.filter(ready).length;
  const total = states.length + imported;
  if (local) {
    const label = local < states.length ? `${local + imported} of ${total} ready`
      : total === 1 ? '1 arrangement' : `${total} arrangements`;
    return { label, tone: 'play' as const };
  }
  if (imported) return {
    label: states.length ? `${imported} of ${total} ready` : imported === 1 ? 'Your import' : `${imported} of your imports`,
    tone: 'mine' as const,
  };
  if (states.includes(undefined)) return { label: 'Checking…', tone: 'pending' as const };
  if (states.includes('download')) return { label: 'Download', tone: 'download' as const };
  if (states.includes('error')) return { label: 'Check failed', tone: 'error' as const };
  if (states.includes('corrupt')) return { label: 'Damaged copy', tone: 'error' as const };
  if (states.length) return { label: 'Unavailable', tone: 'error' as const };
  return { label: 'Import to play', tone: 'import' as const };
}

type Latest = ReadonlyMap<string, PracticeSession>;
type CardProps = { song: CatalogueSong; imports?: readonly LibraryPiece[]; latest?: Latest };

function lastPractice(run?: PracticeSession) {
  if (!run) return 'Not started';
  if (!run.completed) return `Last run · ${Math.round(run.progress * 100)}%`;
  if (run.fullSong === false) return 'Section complete';
  return passed(run) ? 'Full run passed' : `Finished · ${Math.round(run.metrics.accuracy)}% accuracy`;
}

function timing(item: CatalogueArrangement | LibraryPiece) {
  const published = 'sourceFormat' in item;
  const duration = published ? item.durationMs : localVersion(item).durationMs;
  const fallback = published ? !!tempoNote(item) : 'sha256' in item ? item.defaultTempo : item.sourceType === 'midi' && item.metadata.midi?.tempos.length === 0;
  return `${timeLabel(duration)} · ${bpm(item.tempo)} BPM${fallback ? ' default' : ''}`;
}

function importDetail(item: LibraryPiece) {
  const level = eligibleProvenance(item)?.level;
  const band = !level && item.metadata.difficulty && levels[item.metadata.difficulty];
  return [primaryLabel(item), band, levelAndHands({ level, handMode: libraryHands(item) })].filter(Boolean).join(' · ');
}

// Keep the duration, opening tempo, hands and last run together on one identifiable edition.
function useCardDetails({ song, imports, latest }: CardProps, criteria?: VersionQuery) {
  const { colors } = useTheme();
  const state = useSongStatus(song, imports?.length ?? 0);
  const onDevice = useOnDevice();
  const item = useMemo(() => {
    const versions = [...song.arrangements.filter(onDevice), ...imports ?? []];
    versions.sort((a, b) => (latest?.get(b.id)?.updatedAt ?? 0) - (latest?.get(a.id)?.updatedAt ?? 0));
    if (!criteria) return versions[0];
    return versions.find(version => versionMatches(
      'sourceFormat' in version ? arrangementVersion(version, true) : localVersion(version), criteria,
    ));
  }, [song, onDevice, imports, latest, criteria]);
  const otherVersion = !item && (state.tone === 'play' || state.tone === 'mine');
  const ink = otherVersion ? colors.amber : state.tone === 'play' ? colors.cyan : state.tone === 'mine' ? colors.violetText
    : state.tone === 'download' ? colors.secondary : colors.amber;
  const by = byline(song);
  const detail = useMemo(() => !item ? '' : 'sourceFormat' in item ? levelAndHands(item) : importDetail(item), [item]);
  const facts = useMemo(() => item && timing(item), [item]);
  const version = item && song.arrangements.length + (imports?.length ?? 0) > 1 ? item.title : '';
  const run = item && latest?.get(item.id);
  const progress = item && lastPractice(run);
  const badge = item ? 'Playable' : otherVersion ? 'Matching version not on device' : state.tone === 'import' ? 'Import required' : state.label;
  const label = [song.title, by, version, detail, facts, progress, badge !== state.label && badge].filter(Boolean).join(', ');
  return { edition: item?.id, state, ink, by, detail, facts, version, run, progress, badge, label: `${label}. ${state.label}` };
}

export function SongCard({ song, width = 156, reason, imports, latest }: CardProps & { width?: number; reason?: string }) {
  const { colors } = useTheme();
  const { state, ink, by, detail, facts, version, progress, run, badge, label } = useCardDetails({ song, imports, latest });
  return (
    <PressTarget
      accessibilityLabel={label}
      accessibilityHint={reason ?? 'Open song'} onPress={() => openCatalogueSong(song.id)}
      style={[ui.label, { width, borderRadius: 22, paddingBottom: 6 }]}
    >
      <View style={{ boxShadow: '0 10px 22px #03041955', borderRadius: width * 0.22 }}>
        <CoverArt motif={motifFor(song)} seed={song.id} size={width} />
        <View style={[ui.row, {
          position: 'absolute', left: 8, bottom: 8, maxWidth: width - 16, paddingHorizontal: 9, paddingVertical: 4, gap: 5,
          borderRadius: 999, backgroundColor: '#080A14CC',
        }]}>
          {state.tone === 'play' ? <Play size={12} color={ink} fill={ink} /> : state.tone === 'mine'
            ? <CircleCheck size={12} color={ink} /> : state.tone === 'download' ? <Download size={12} color={ink} />
              : state.tone === 'import' && <FolderInput size={12} color={ink} />}
          <AppText variant="meta" color={ink} style={{ flexShrink: 1 }}>{badge}</AppText>
        </View>
      </View>
      <AppText variant="heading" numberOfLines={2} style={{ marginTop: 6 }}>{song.title}</AppText>
      {!!by && <AppText variant="caption" color={colors.secondary} numberOfLines={1}>{by}</AppText>}
      {!!detail && (
        <>
          <AppText variant="meta" color={colors.violetText}>{state.label}</AppText>
          {!!version && <AppText variant="caption" numberOfLines={2}>{version}</AppText>}
          <AppText variant="caption" color={colors.secondary}>{detail}</AppText>
          <AppText variant="caption" color={colors.secondary} style={ui.numbers}>{facts}</AppText>
          <AppText variant="meta" color={run ? colors.cyan : colors.muted}>{progress}</AppText>
          {run && !run.completed && <Meter label={`${song.title} last run`} value={run.progress} />}
        </>
      )}
      {!!reason && <AppText variant="caption" color={colors.violetText} numberOfLines={3}>{reason}</AppText>}
    </PressTarget>
  );
}

// One of the learner's own saved pieces, shown alongside catalogue songs. It opens the piece itself.
export function ImportCard({ song, width = 156, session }: { song: LibraryPiece; width?: number; session?: PracticeSession }) {
  const { colors } = useTheme();
  const detail = useMemo(() => importDetail(song), [song]);
  const facts = useMemo(() => timing(song), [song]);
  const progress = lastPractice(session);
  return (
    <PressTarget
      accessibilityLabel={`${[song.title, song.composer, detail, facts, progress].filter(Boolean).join(', ')}. Your file`}
      accessibilityHint="Open your piece" onPress={() => openSong(song.id)}
      style={[ui.label, { width, borderRadius: 22, paddingBottom: 6 }]}
    >
      <View style={{ boxShadow: '0 10px 22px #03041955', borderRadius: width * 0.22, overflow: 'hidden' }}>
        {'sha256' in song ? <CoverArt motif={findShelf(song.metadata.libraryShelves?.[0])?.motif ?? 'leaf'} seed={song.id} size={width} />
          : <Phraseprint song={song} size={width} />}
        <View style={[ui.row, {
          position: 'absolute', left: 8, bottom: 8, maxWidth: width - 16, paddingHorizontal: 9, paddingVertical: 4, gap: 5,
          borderRadius: 999, backgroundColor: '#080A14CC',
        }]}>
          <CircleCheck size={12} color={colors.violetText} />
          <AppText variant="meta" color={colors.violetText} style={{ flexShrink: 1 }}>Your file</AppText>
        </View>
      </View>
      <AppText variant="heading" numberOfLines={2} style={{ marginTop: 6 }}>{song.title}</AppText>
      {!!song.composer && <AppText variant="caption" color={colors.secondary} numberOfLines={1}>{song.composer}</AppText>}
      <AppText variant="caption" color={colors.secondary}>{detail}</AppText>
      <AppText variant="caption" color={colors.secondary} style={ui.numbers}>{facts}</AppText>
      <AppText variant="meta" color={session ? colors.cyan : colors.muted}>{progress}</AppText>
      {session && !session.completed && <Meter label={`${song.title} last run`} value={session.progress} />}
    </PressTarget>
  );
}

type ShelfItem = { own: LibraryPiece } | { song: CatalogueSong };

export function Shelf({ title, subtitle, songs, own = [], onSeeAll, reasons, testID, publishedOnly }: {
  title: string; subtitle?: string; songs: readonly CatalogueSong[]; own?: readonly LibraryPiece[]; onSeeAll?: () => void;
  reasons?: ReadonlyMap<string, string>; testID?: string; publishedOnly?: boolean;
}) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const linked = useLinkedImports();
  const { latest } = usePath();
  const items = useMemo<ShelfItem[]>(() => [
    ...own.map(song => ({ own: song })), ...shelfCatalogue(songs, own, linked).map(song => ({ song })),
  ], [own, songs, linked]);
  const card = Math.round(Math.min(192, Math.max(156, width / 2.4)) * Math.min(1.4, Math.max(1, fontScale)));
  if (!items.length) return null;
  return (
    <View style={ui.group} testID={testID}>
      <SectionHeader title={title} subtitle={subtitle} action={onSeeAll && (
        <PressTarget accessibilityLabel={`See all ${title}`} onPress={onSeeAll} style={[ui.row, { paddingHorizontal: 8 }]}>
          <AppText variant="label" color={colors.primarySoft}>See all</AppText>
          <ChevronRight size={16} color={colors.primarySoft} />
        </PressTarget>
      )} />
      <FlatList
        horizontal showsHorizontalScrollIndicator={false} data={items}
        keyExtractor={item => 'own' in item ? `own:${item.own.id}` : item.song.id}
        initialNumToRender={4} windowSize={5} contentContainerStyle={{ gap: 14, paddingRight: 16 }}
        renderItem={({ item }) => 'own' in item ? (
          <ImportCard song={item.own} width={card} session={latest.get(item.own.id)} />
        ) : (
          <SongCard song={item.song} width={card} reason={reasons?.get(item.song.id)}
            imports={publishedOnly ? undefined : linked.get(item.song.id)} latest={latest} />
        )}
      />
    </View>
  );
}

// Catalogue songs the learner has started, with the arrangement to return to or the next rung of the ladder.
// Only a passed full-song run completes a rung; section runs and unpassed attempts keep it open.
export function useContinueLearning() {
  const sessions = useStudio(s => s.sessions);
  const onDevice = useOnDevice();
  const linked = useLinkedImports();
  const { latest } = usePath();
  return useMemo(() => {
    const touched = new Map<string, number>();
    const activeImports = new Map<string, PracticeSession>();
    for (const [id, imports] of linked) {
      for (const own of imports) {
        const run = latest.get(own.id);
        if (!run || run.completed || run.updatedAt <= (touched.get(id) ?? -1)) continue;
        activeImports.set(id, run);
        touched.set(id, run.updatedAt);
      }
    }
    for (const session of sessions) {
      const song = findArrangement(session.songId)?.song;
      if (song) touched.set(song.id, Math.max(touched.get(song.id) ?? 0, session.updatedAt));
    }
    const songs: CatalogueSong[] = [];
    const reasons = new Map<string, string>();
    for (const [id] of [...touched].sort((a, b) => b[1] - a[1])) {
      const song = findCatalogueSong(id)!;
      const { open, next, latest: byEdition } = ladderState(song, sessions);
      const target = open ?? next;
      const own = activeImports.get(id);
      if (own && (own.updatedAt === touched.get(id) || !target || !onDevice(target))) {
        reasons.set(id, `Continue your import · ${Math.round(own.progress * 100)}%`);
        songs.push(song);
        continue;
      }
      if (!byEdition.size) continue;
      if (!target || !onDevice(target)) continue;
      const run = open && byEdition.get(open.id);
      if (open && run) {
        reasons.set(song.id, !run.completed ? `Continue ${open.title} · ${Math.round(run.progress * 100)}%`
          : run.fullSong === false ? `Play all of ${open.title} to finish this step`
            : `Keep practising ${open.title}: 85% accuracy finishes this step`);
      } else if (next) reasons.set(song.id, `Next step: ${next.title} (${levelAndHands(next)})`);
      else continue;
      songs.push(song);
    }
    return { songs, reasons };
  }, [sessions, onDevice, latest, linked]);
}

export function useRecommendations(limit = 8) {
  const preferences = useStudio(s => s.preferences);
  const sessions = useStudio(s => s.sessions);
  const favorites = useStudio(s => s.favorites);
  const songs = useStudio(s => s.songs);
  const imports = useMemo(() => songs.filter(isUserImport), [songs]);
  const onDevice = useOnDevice();
  // Never recommend a file that still needs a download.
  const available = useMemo(() => (id: string) => {
    const found = findArrangement(id);
    return !!found && onDevice(found.arrangement);
  }, [onDevice]);
  return useMemo(() => recommendRepertoire({ preferences, sessions, favorites, imports, available, limit }),
    [preferences, sessions, favorites, imports, available, limit]);
}

export function RecommendationCard({ item }: { item: RepertoireRecommendation }) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const entry = findCatalogueSong(item.songId);
  const arrangement = findArrangement(item.arrangementId)?.arrangement;
  const own = useStudio(s => arrangement ? undefined : s.songs.find(song => song.id === item.arrangementId));
  const linked = useLinkedImports();
  const { latest } = usePath();
  const version = arrangement ?? own;
  const facts = useMemo(() => version && timing(version), [version]);
  if (!version) return null;
  const count = entry ? entry.arrangements.length + (linked.get(entry.id)?.length ?? 0) : 1;
  const by = entry ? byline(entry) : own?.composer;
  const summary = `${facts} · ${count} arrangement${count === 1 ? '' : 's'} · ${lastPractice(latest.get(version.id))}`;
  const cardWidth = Math.min(width - 48, Math.min(320, Math.max(248, width * 0.72)) * Math.min(1.2, fontScale));
  const detail = arrangement ? `${levelAndHands(arrangement)} · ${arrangement.title}` : `Your import · ${levelAndHands(item)}`;
  return (
    <PressTarget
      accessibilityLabel={`${[entry?.title ?? item.title, by, detail, summary].filter(Boolean).join('. ')}. Why: ${item.reasons.join('. ')}`}
      onPress={() => openSong(item.arrangementId)}
      style={[ui.group, { width: cardWidth, padding: 14, borderRadius: 24, backgroundColor: colors.surface,
        borderLeftWidth: 3, borderLeftColor: colors.indigo }]}
    >
      <View style={[ui.row, { gap: 12 }]}>
        {entry ? <CoverArt motif={motifFor(entry)} seed={entry.id} size={64} />
          : own ? <Phraseprint song={own} size={64} /> : <CoverArt motif="sprout" seed={item.arrangementId} size={64} />}
        <View style={[ui.grow, ui.label]}>
          <AppText variant="heading" numberOfLines={2}>{entry?.title ?? item.title}</AppText>
          {!!by && <AppText variant="caption" color={colors.secondary} numberOfLines={2}>{by}</AppText>}
          <AppText variant="caption" color={colors.cyan} numberOfLines={2}>{detail}</AppText>
        </View>
      </View>
      <Caption>{summary}</Caption>
      <View style={[ui.row, { alignItems: 'flex-start' }]}>
        <Sparkles size={15} color={colors.violetText} style={{ marginTop: 2 }} />
        <AppText variant="caption" color={colors.secondary} style={ui.grow} numberOfLines={4}>{item.reasons[0]}</AppText>
      </View>
      {item.reasons.length > 1 && <Caption>{item.reasons.slice(1).join(' · ')}</Caption>}
    </PressTarget>
  );
}

export function RecommendationShelf({ items, title = 'Recommended for You' }: {
  items: readonly RepertoireRecommendation[]; title?: string;
}) {
  if (!items.length) return null;
  return (
    <View style={ui.group}>
      <SectionHeader title={title} subtitle="Chosen from your practice, level and taste, never by popularity" />
      <FlatList horizontal showsHorizontalScrollIndicator={false} data={items} keyExtractor={item => item.arrangementId}
        initialNumToRender={3} contentContainerStyle={{ gap: 14, paddingRight: 16 }}
        renderItem={({ item }) => <RecommendationCard item={item} />} />
    </View>
  );
}

export function CatalogueRow({ criteria, ...props }: CardProps & { criteria?: VersionQuery }) {
  const { colors } = useTheme();
  const { song } = props;
  const { edition, state, ink, by, detail, facts, version, progress, badge, label } = useCardDetails(props, criteria);
  return (
    <PressTarget
      accessibilityLabel={label} accessibilityHint="Open song"
      onPress={() => openCatalogueSong(song.id, criteria && edition)} style={[ui.row, { paddingVertical: 8, gap: 12 }]}
    >
      <CoverArt motif={motifFor(song)} seed={song.id} size={56} />
      <View style={[ui.grow, ui.label]}>
        <AppText variant="heading" numberOfLines={2}>{song.title}</AppText>
        {!!by && <Caption>{by}</Caption>}
        <AppText variant="caption" color={ink}>{badge}{detail ? ` · ${state.label}` : ''}</AppText>
        {!!detail && <Caption>{[version, detail, facts, progress].filter(Boolean).join(' · ')}</Caption>}
      </View>
      <ChevronRight size={18} color={colors.muted} />
    </PressTarget>
  );
}

export function CategoryTile({ id, title, motif, songs }: {
  id: string; title: string; motif: Motif; songs: readonly CatalogueSong[];
}) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const onDevice = useOnDevice();
  const linked = useLinkedImports();
  const own = useFiledImports(id);
  const shown = shelfCatalogue(songs, own, linked);
  const playable = shown.filter(song => playableNow(song, onDevice, linked.get(song.id)?.length)).length + own.length;
  const total = shown.length + own.length;
  const size = Math.round(112 * Math.min(1.3, fontScale));
  const detail = `${total} ${total === 1 ? 'song' : 'songs'}${playable ? ` · ${playable} playable now` : ''}`;
  return (
    <PressTarget accessibilityLabel={`${title}. ${detail}`} accessibilityHint="Open category" onPress={() => openShelf(id)}
      style={[ui.label, { width: size }]}>
      <CoverArt motif={motif} seed={id} size={size} />
      <AppText variant="label" numberOfLines={2}>{title}</AppText>
      <AppText variant="meta" color={colors.muted}>{detail}</AppText>
    </PressTarget>
  );
}

export function useLibrarySong(id: string | undefined) {
  const saved = useStudio(s => s.songs.find(item => item.id === id));
  const card = useStudio(s => s.privateMidi?.find(item => item.id === id));
  const [opened, setOpened] = useState<Song>();
  const song = useMemo(() => card && opened?.id === card.id ? applyPrivateSettings(card, opened) : saved, [card, opened, saved]);
  const personal = !!card;
  const catalogued = !!findArrangement(id) || personal;
  const [failure, setFailure] = useState<{ id: string; message: string } | null>(null);
  const error = !song && failure && failure.id === id ? failure.message : null;
  useEffect(() => {
    if (song || !catalogued || !id) return;
    let live = true;
    const inventory = checking;
    studio.openArrangement(id).then(result => {
      if (live && personal) setOpened(result);
    }).catch(async (cause: unknown) => {
      if (!live) return;
      const message = cause instanceof Error ? cause.message : 'Could not open this arrangement.';
      setFailure({ id, message });
      // A lost cached file may allow a new download. A file that fails to decode is not playable.
      const previous = inventory?.results.get(id)?.state;
      if (!inventory || !ready(previous)) return;
      const checked = previous === 'cached' ? await checkScore(id) : undefined;
      if (inventory !== checking) return;
      const next: Check = checked && !ready(checked.state) ? checked : { state: 'error', error: message };
      inventory.results = new Map(inventory.results).set(id, next);
      onDeviceListeners.forEach(listener => listener());
    });
    return () => { live = false; };
  }, [song, catalogued, personal, id]);
  return { song, loading: !song && catalogued && !error, error };
}

function progressLabel(session: PracticeSession | undefined, song: Song | undefined, done: boolean) {
  if (done) return 'Passed';
  if (!session) return 'Not started';
  if (session.completed) return session.fullSong === false ? 'Section complete' : `Finished · ${Math.round(session.metrics.accuracy)}%, 85% passes`;
  const bar = song ? measureLabel(song, session.measure) : String(session.measure);
  return `Measure ${bar} · ${Math.round(session.progress * 100)}%`;
}

export function ArrangementRow({ arrangement, session, step, passedRun = false }: {
  arrangement: CatalogueArrangement; session?: PracticeSession; step: number; passedRun?: boolean;
}) {
  const { colors } = useTheme();
  const loaded = useStudio(s => s.songs.find(song => song.id === arrangement.id));
  const check = useScoreCheck(arrangement.id);
  const availability = check?.state;
  const [download, setDownload] = useState<{ busy: boolean; error?: string }>({ busy: false });
  // Only files read and verified on this device are practised or played; a download is offered, never assumed.
  const playable = ready(availability);
  const done = passedRun || (!!session && passed(session));
  const { name } = licence(arrangement);
  const fallback = tempoNote(arrangement);
  const fetchScore = () => {
    setDownload({ busy: true });
    studio.openArrangement(arrangement.id, { download: true }).then(() => setDownload({ busy: false }), (cause: unknown) =>
      setDownload({ busy: false, error: cause instanceof Error ? cause.message : 'Could not download this arrangement.' }));
  };
  const where = availability === 'download' ? ' · Download to practise' : playable ? ' · Available offline' : '';
  return (
    <View style={[ui.group, { padding: 14, borderRadius: 22, backgroundColor: colors.surface }]}>
      <View style={[ui.row, { alignItems: 'flex-start', gap: 12 }]}>
        <View style={{
          width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
          backgroundColor: done ? `${colors.success}22` : colors.selection,
        }}>
          {done ? <CircleCheck size={20} color={colors.success} />
            : <AppText variant="heading" color={colors.primarySoft}>{step}</AppText>}
        </View>
        <View style={[ui.grow, ui.label]}>
          <AppText variant="meta" color={colors.violetText}>
            {levelAndHands(arrangement).toUpperCase()}
          </AppText>
          <AppText variant="heading">{arrangement.title}</AppText>
          <Caption>
            {timeLabel(arrangement.durationMs)} · {barLabel(arrangement)} · {bpm(arrangement.tempo)} BPM · {rangeLabel(arrangement.noteRange)}
            {arrangement.handsStatus === 'unknown' ? ' · Hands together only' : ''}
          </Caption>
          {!!fallback && <Caption>{fallback}</Caption>}
          {!!arrangement.scope && <Caption>{arrangement.scope}</Caption>}
          <Caption color={colors.muted}>
            {kindLabels[arrangement.kind] ?? arrangement.kind} · {rightsLabels[arrangement.rightsStatus] ?? arrangement.rightsStatus} · {name}
          </Caption>
          <AppText variant="caption" color={done ? colors.success : session ? colors.cyan : colors.secondary}>
            {progressLabel(session, loaded, done)}{where}
          </AppText>
          {session && !session.completed && <Meter label={`${arrangement.title} progress`} value={session.progress} />}
        </View>
      </View>
      {playable ? (
        <View style={ui.wrap}>
          <Button label={session && !done ? 'Continue' : 'Practice'} style={ui.cell}
            accessibilityLabel={`Practice ${arrangement.title}`}
            icon={<Play size={17} color={colors.bg} fill={colors.bg} />}
            onPress={() => openSong(arrangement.id)} />
          <Button label="Listen" variant="ghost" accessibilityLabel={`Listen to ${arrangement.title}`}
            onPress={() => practice(arrangement.id, { mode: 'demo' })} />
        </View>
      ) : availability === 'download' ? (
        <View style={ui.label}>
          <Button label={download.busy ? 'Downloading' : 'Download'} busy={download.busy} style={ui.cell}
            accessibilityLabel={`Download ${arrangement.title}`}
            icon={<Download size={17} color={colors.bg} />} onPress={fetchScore} />
          {download.error && <Caption color={colors.coral}>{download.error}</Caption>}
        </View>
      ) : availability === 'error' ? (
        <Caption color={colors.coral}>{check?.error}</Caption>
      ) : availability === 'corrupt' ? (
        <Caption color={colors.coral}>This copy does not match the catalogue. KeyFlow cannot play it.</Caption>
      ) : availability === 'unavailable' ? (
        <Caption color={colors.amber}>Not on this device, and no content server is configured to download it.</Caption>
      ) : <Caption color={colors.muted}>Checking this device…</Caption>}
    </View>
  );
}
