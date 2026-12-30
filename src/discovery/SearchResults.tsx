import { useMemo, useState } from 'react';
import { View } from 'react-native';
import type { LibraryPiece } from '../contracts';
import { AppText, Button, Chip, useTheme } from '../design';
import { Caption, Section, SectionHeader, ui, useSplit } from '../screens/ui';
import type { DownloadState, ReadyMidi } from './downloads';
import type { SearchSnapshot } from './orchestrator';
import { browserOnly } from './providers';
import { versionLabels, type RankedResult } from './rank';
import { ResultCard } from './ResultCard';
import type { MidiCategory } from './types';

const categoryLabels: Record<MidiCategory, string> = {
  anime: 'Anime', classical: 'Classical', movie: 'Movie soundtracks', game: 'Games', pop: 'Pop', bollywood: 'Bollywood',
};
type Filter = { source: string; category?: MidiCategory; piano?: boolean; hands?: 'one' | 'two' };

function isPiano(result: RankedResult, file?: ReadyMidi) {
  return file ? file.facts.piano !== 'none' : /\bpiano\b/i.test(result.arrangement ?? '');
}

export interface ResultActions {
  state: (id: string) => DownloadState | undefined;
  owned: (result: RankedResult) => LibraryPiece | undefined;
  favourite: (id: string) => boolean;
  download: (result: RankedResult) => void;
  cancel: (id: string) => void;
  import: (result: RankedResult, file: ReadyMidi) => void;
  open: (url: string, result?: RankedResult) => void;
  toggleFavourite: (result: RankedResult) => void;
}

// Progressive, filterable results from every provider. Mounted by MidiDiscovery inside the Discover tab.
export function SearchResults({ snapshot, actions, disabled, loadMore, loadingMore }: {
  snapshot: SearchSnapshot; actions: ResultActions; disabled: boolean; loadMore: () => void; loadingMore: boolean;
}) {
  const { colors } = useTheme();
  const split = useSplit(true);
  const [filter, setFilter] = useState<Filter>({ source: 'all' });
  const [limit, setLimit] = useState(12);
  const [showLeads, setShowLeads] = useState(false);
  const { results, providers, status } = snapshot;
  const ready = (result: RankedResult) => {
    const state = actions.state(result.id);
    return state?.phase === 'ready' ? state.file : undefined;
  };
  const versions = useMemo(() => versionLabels(results), [results]);
  // Offer a filter only when at least one result carries that metadata.
  const sources = providers.filter(p => results.some(r => r.providerId === p.id));
  const categories = (Object.keys(categoryLabels) as MidiCategory[]).filter(c => results.some(r => r.categories?.includes(c)));
  const piano = results.some(r => isPiano(r, ready(r)));
  const hands = new Set(results.flatMap(r => ready(r)?.facts.hands ?? []));
  const shown = results.filter(r => (filter.source === 'all' || r.providerId === filter.source)
    && (!filter.category || r.categories?.includes(filter.category))
    && (!filter.piano || isPiano(r, ready(r)))
    && (!filter.hands || ready(r)?.facts.hands === filter.hands));
  const responded = providers.filter(p => p.state !== 'searching');
  const failed = providers.filter(p => p.state === 'failed' && p.code !== 'cancelled');
  const searching = status === 'searching';
  const more = providers.some(p => p.hasMore);
  // Files KeyFlow can fetch come first; listings that only open a web page are kept apart as optional leads.
  const files = shown.filter(r => r.downloadable);
  const leads = shown.filter(r => !r.downloadable);
  const direct = results.filter(r => r.downloadable).length;
  const pages = results.length - direct;
  const toggle = (change: Partial<Filter>) => { setFilter(current => ({ ...current, ...change })); setLimit(12); };
  return (
    <View style={ui.stack}>
      <View style={ui.label}>
        <SectionHeader title={direct ? `${direct} MIDI ${direct === 1 ? 'file' : 'files'} to download` : searching ? 'Searching…' : results.length ? 'No in-app downloads' : 'No results yet'}
          subtitle={searching ? `Searching ${providers.length} sources · ${responded.length} responded`
            : status === 'cancelled' ? 'Search cancelled'
              : `${responded.length - failed.length} of ${providers.length} sources responded${pages ? ` · ${pages} source ${pages === 1 ? 'page' : 'pages'} without a file` : ''}`} />
        {providers.map(p => p.state === 'searching' && p.progress && (
          <Caption key={p.id}>{p.name}: searched {p.progress.completed} of {p.progress.total} lists</Caption>
        ))}
        {failed.map(p => <Caption key={p.id} color={colors.amber}>{p.error ?? `${p.name} is unavailable.`}</Caption>)}
        {providers.flatMap(p => (p.warnings ?? []).map(w => <Caption key={`${p.id}:${w}`} color={colors.amber}>{p.name}: {w}</Caption>))}
      </View>
      {(sources.length > 1 || categories.length > 0 || piano || hands.size > 0) && (
        <View style={ui.wrap} accessibilityLabel="Result filters">
          <Chip label="All sources" selected={filter.source === 'all'} onPress={() => toggle({ source: 'all' })} />
          {sources.length > 1 && sources.map(p => (
            <Chip key={p.id} label={`${p.name} ${results.filter(r => r.providerId === p.id).length}`} selected={filter.source === p.id}
              onPress={() => toggle({ source: filter.source === p.id ? 'all' : p.id })} />
          ))}
          {categories.map(c => <Chip key={c} label={categoryLabels[c]} selected={filter.category === c}
            onPress={() => toggle({ category: filter.category === c ? undefined : c })} />)}
          {piano && <Chip label="Piano arrangements" selected={!!filter.piano} onPress={() => toggle({ piano: !filter.piano })} />}
          {hands.has('one') && <Chip label="One-hand" selected={filter.hands === 'one'} onPress={() => toggle({ hands: filter.hands === 'one' ? undefined : 'one' })} />}
          {hands.has('two') && <Chip label="Two-hand" selected={filter.hands === 'two'} onPress={() => toggle({ hands: filter.hands === 'two' ? undefined : 'two' })} />}
        </View>
      )}
      {!searching && !results.length && (
        <Caption>No MIDI files found for “{snapshot.plan.raw}”. Try another spelling, the series or film name, or the composer.</Caption>
      )}
      {!searching && results.length > 0 && !direct && (
        <Caption>No in-app download for these results. Open a source page, then use Import downloaded MIDI.</Caption>
      )}
      {results.length > 0 && !shown.length && <Caption>No results match these filters.</Caption>}
      <View style={split ? ui.wrap : ui.group}>
        {files.slice(0, limit).map(result => (
          <View key={result.id} style={split && { flexBasis: '48%', flexGrow: 1, maxWidth: 680 }}>
            <ResultCard result={result} state={actions.state(result.id)} owned={actions.owned(result)} favourite={actions.favourite(result.id)}
              version={versions.get(result.id)} disabled={disabled}
              onDownload={() => actions.download(result)} onCancel={() => actions.cancel(result.id)}
              onImport={file => actions.import(result, file)} onOpen={url => actions.open(url, result)}
              onFavourite={() => actions.toggleFavourite(result)} />
          </View>
        ))}
      </View>
      {(files.length > limit || (more && !searching)) && (
        <Button label="More results" variant="secondary" busy={loadingMore} disabled={disabled}
          onPress={() => { if (files.length > limit) setLimit(limit + 12); else loadMore(); }} />
      )}
      {leads.length > 0 && (
        <Section>
          <SectionHeader title="Source pages" subtitle="Listings with no file KeyFlow can fetch. They open the site in your browser." />
          <Button label={showLeads ? 'Hide source pages' : `Show ${leads.length} source ${leads.length === 1 ? 'page' : 'pages'}`} variant="ghost"
            onPress={() => setShowLeads(!showLeads)} />
          {showLeads && (
            <View style={split ? ui.wrap : ui.group}>
              {leads.slice(0, 24).map(result => (
                <View key={result.id} style={split && { flexBasis: '48%', flexGrow: 1, maxWidth: 680 }}>
                  <ResultCard result={result} state={actions.state(result.id)} owned={actions.owned(result)} favourite={actions.favourite(result.id)}
                    version={versions.get(result.id)} disabled={disabled}
                    onDownload={() => actions.download(result)} onCancel={() => actions.cancel(result.id)}
                    onImport={file => actions.import(result, file)} onOpen={url => actions.open(url, result)}
                    onFavourite={() => actions.toggleFavourite(result)} />
                </View>
              ))}
            </View>
          )}
        </Section>
      )}
      {!searching && (
        <Section>
          <SectionHeader title="Search elsewhere" subtitle="These sites don’t allow in-app search or download. They open in your browser." />
          <View style={ui.wrap}>
            {browserOnly.map(site => <Button key={site.id} label={site.name} variant="ghost" disabled={disabled}
              accessibilityHint={site.reason} onPress={() => actions.open(site.url())} />)}
          </View>
          <AppText variant="caption" color={colors.secondary}>After downloading a file you may use, choose Import downloaded MIDI.</AppText>
        </Section>
      )}
    </View>
  );
}
