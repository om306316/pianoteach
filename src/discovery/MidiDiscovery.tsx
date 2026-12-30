import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Keyboard, Linking, View } from 'react-native';
import { Button, Card, AppText, Chip, useTheme } from '../design';
import { studio, useStudio } from '../runtime';
import { useImports } from '../screens/repertoire';
import { Caption, ErrorNotice, SectionHeader, ui, useAction, useSplit } from '../screens/ui';
import { createDeviceEngine, favourites } from './device';
import { CatalogueMatches, DiscoverLayout, Suggestions } from './DiscoverLayout';
import type { ReadyMidi } from './downloads';
import { importDraft, ownedPiece } from './draft';
import { safeUrl } from './http';
import type { SearchSession, SearchSnapshot } from './orchestrator';
import { normalize, suggestions } from './query';
import type { RankedResult } from './rank';
import { ResultCard } from './ResultCard';
import { SearchResults, type ResultActions } from './SearchResults';
import type { MidiSearchResult } from './types';

type Draft = ReturnType<typeof importDraft>;

export function MidiDiscovery({ children, onReady, choose, picking, pickerError }: {
  children: ReactNode; onReady: (draft: Draft) => void;
  choose: () => void; picking: boolean; pickerError: string | null;
}) {
  const { colors } = useTheme();
  const split = useSplit(true);
  const library = useImports();
  const history = useStudio(s => s.recentSearches);
  // One engine per mounted Discover tab. A tab change isn't a cancellation: jobs and the search cache persist,
  // and host rate limits are shared by the whole app session.
  const engine = useMemo(() => createDeviceEngine(), []);
  const [session, setSession] = useState<SearchSession>();
  const [snapshot, setSnapshot] = useState<SearchSnapshot>();
  const [loadingMore, setLoadingMore] = useState(false);
  const [viewed, setViewed] = useState<MidiSearchResult[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [term, setTerm] = useState('');
  const current = useRef<object | undefined>(undefined);
  const { busy, error, setError, run } = useAction();
  useSyncExternalStore(engine.downloads.subscribe, engine.downloads.version);
  const saved = useSyncExternalStore(favourites.subscribe, favourites.list);
  useEffect(() => { void favourites.load(); }, []);
  useEffect(() => () => {
    session?.cancel();
  }, [session]);
  useEffect(() => engine.attach(), [engine]);

  const owned = useCallback((result: MidiSearchResult) => {
    const state = engine.downloads.get(result.id);
    const sha = state?.phase === 'ready' ? state.file.sha256 : result.checksums?.sha256;
    return sha ? ownedPiece(library, sha) : undefined;
  }, [engine, library]);
  // Once a download is saved, the Library holds its original bytes. Remove the temporary copy.
  useEffect(() => {
    for (const result of [...snapshot?.results ?? [], ...viewed]) {
      if (owned(result)) engine.downloads.drop(result.id);
    }
  }, [engine, owned, snapshot, viewed]);

  function remember(item: MidiSearchResult) {
    setViewed(previous => [item, ...previous.filter(row => row.id !== item.id)].slice(0, 3));
  }

  function updateHistory(value: string | null) {
    setHistoryError(null);
    void studio.updateSearches(value).catch(() => setHistoryError('Could not update recent searches on this device.'));
  }

  function change(value: string) {
    setTerm(value);
    current.current = undefined;
    session?.cancel();
    setSession(undefined);
    setSnapshot(undefined);
    setError(null);
  }

  function submit() {
    if (!term.trim() || busy || picking || snapshot?.status === 'searching') return;
    Keyboard.dismiss();
    setError(null);
    try {
      const token = {};
      current.current = token;
      // Only the latest search may update the screen; a replaced one can still report its cancellation.
      const next = engine.search.search(term, update => { if (current.current === token) setSnapshot(update); });
      setSession(next);
      setSnapshot(next.snapshot());
      updateHistory(term);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Check the song title.');
    }
  }

  function download(result: MidiSearchResult) {
    remember(result);
    engine.downloads.start(result).catch(() => undefined);
  }

  function open(url: string, item?: MidiSearchResult) {
    void run(async () => {
      if (!safeUrl(url)) throw new Error('This address cannot be opened safely.');
      await Linking.openURL(url);
      if (item) remember(item);
    });
  }

  function importFile(result: MidiSearchResult, file: ReadyMidi) {
    void run(async () => {
      remember(result);
      onReady(importDraft(result, file, library));
    });
  }

  const actions: ResultActions = {
    state: id => engine.downloads.get(id),
    owned,
    favourite: id => saved.some(item => item.id === id),
    download,
    cancel: id => engine.downloads.cancel(id),
    import: importFile,
    open,
    toggleFavourite: result => void run(() => favourites.toggle(result)),
  };

  function card(result: MidiSearchResult) {
    return (
      <ResultCard key={result.id} result={result} state={engine.downloads.get(result.id)} owned={owned(result)}
        favourite={actions.favourite(result.id)} disabled={busy || picking}
        onDownload={() => download(result)} onCancel={() => engine.downloads.cancel(result.id)}
        onImport={file => importFile(result, file)} onOpen={url => open(url, result)}
        onFavourite={() => actions.toggleFavourite(result as RankedResult)} />
    );
  }

  if (children) return children;
  const disabled = busy || picking;
  const searching = snapshot?.status === 'searching';
  const stopSearch = () => session?.cancel();
  const typed = term.trim() ? suggestions(term, history ?? []).filter(value => normalize(value) !== normalize(term)) : [];
  return (
    <DiscoverLayout term={term} change={change} submit={submit} cancel={searching ? stopSearch : undefined}
      disabled={disabled} error={pickerError ?? error}>
      <ErrorNotice error={historyError} />
      {!snapshot && (
        <>
          {!!typed.length && <View style={ui.wrap} accessibilityLabel="Search suggestions">
            {typed.map(value => <Chip key={value} label={value} accessibilityLabel={`Suggestion: ${value}`} disabled={disabled}
              onPress={() => change(value)} />)}
          </View>}
          {!!term.trim() && <CatalogueMatches term={term} />}
          <Suggestions change={change} disabled={disabled}
            clearHistory={() => { setViewed([]); updateHistory(null); }} />
          {!!viewed.length && <View style={ui.group}>
            <SectionHeader title="Recently Discovered" subtitle="Viewed this session" />
            {viewed.map(card)}
          </View>}
          {!!saved.length && <View style={ui.group}>
            <SectionHeader title="Favourite MIDI" subtitle="Saved on this device" />
            <View style={split ? ui.wrap : ui.group}>
              {saved.slice(0, 12).map(item => <View key={item.id} style={split && { flexBasis: '48%', flexGrow: 1, maxWidth: 680 }}>{card(item)}</View>)}
            </View>
          </View>}
        </>
      )}
      {snapshot && (
        <>
          <SearchResults snapshot={snapshot} actions={actions} disabled={disabled} loadingMore={loadingMore}
            loadMore={() => {
              if (!session || loadingMore) return;
              setLoadingMore(true);
              void session.loadMore().finally(() => setLoadingMore(false));
            }} />
          <CatalogueMatches term={term} />
        </>
      )}
      <Card style={{ padding: 14, gap: 8 }}>
        <AppText variant="label" color={colors.primarySoft}>Have a MIDI file already?</AppText>
        <Button label="Import downloaded MIDI" variant="secondary" disabled={disabled} busy={picking}
          onPress={() => { if (searching) stopSearch(); setError(null); choose(); }} />
        <Caption>Use music you have permission to practise. Imports stay on this device.</Caption>
      </Card>
    </DiscoverLayout>
  );
}
