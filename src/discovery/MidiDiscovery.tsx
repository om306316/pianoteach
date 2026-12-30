import { randomUUID } from 'expo-crypto';
import { fetch as request } from 'expo/fetch';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Linking, View } from 'react-native';
import { AppText, Button, Card, CoverArt, useTheme } from '../design';
import { studio } from '../runtime';
import { useImports } from '../screens/repertoire';
import { Caption, ErrorNotice, Section, SectionHeader, ui, useAction, useSplit } from '../screens/ui';
import { CatalogueMatches, DiscoverLayout, Suggestions } from './DiscoverLayout';
import { canCheck, checkMidi, comparison } from './download';
import { availability, browserSearches, browserUrl, groupResults, type MidiResult } from './model';
import { providers } from './providers';
import { createSearch, type SearchReport } from './search';

type Facts = ReturnType<typeof comparison>;

function Edition({ item, facts, open, select, disabled }: {
  item: MidiResult; facts?: Facts; open: (url: string) => void; select: () => void; disabled: boolean;
}) {
  const { colors } = useTheme();
  const [details, setDetails] = useState(false);
  const check = canCheck(item);
  return (
    <Card tone={check ? 'hero' : 'surface'} style={{ padding: 14, gap: 8 }}>
      <View style={ui.row}>
        <CoverArt motif={check ? 'column' : item.format === 'midi' ? 'wave' : 'leaf'} seed={item.id} size={52} />
        <View style={[ui.grow, ui.label]}>
          <AppText variant="meta" color={colors.violetText}>{item.sourceName} · {item.sourceUrl.split('/')[2]}</AppText>
          <AppText variant="heading">{item.title}</AppText>
          {!!item.context && <Caption>{item.context}</Caption>}
        </View>
      </View>
      {!!item.composer && <Caption>Composer: {item.composer}</Caption>}
      {!!item.arranger && <Caption>Arranger: {item.arranger}</Caption>}
      <AppText variant="label" color={check ? colors.cyan : colors.primarySoft}>
        {[availability[item.access], item.instrument, item.fileSize && `${item.fileSize.toLocaleString()} bytes`].filter(Boolean).join(' · ')}
      </AppText>
      {facts && <View style={ui.label}>
        <AppText variant="label">Checked MIDI · {facts.summary}</AppText>
        <Caption>{facts.range}</Caption>
        <Caption>{facts.arrangement}</Caption>
      </View>}
      <Caption>{item.format === 'unknown' ? 'Unknown format' : item.format === 'musicxml' ? 'MusicXML' : item.format.toUpperCase()} · Licence: {item.licenceStatus === 'verified' && !facts ? 'reviewed edition · file check pending' : item.licenceStatus}</Caption>
      {item.warning && <Caption color={colors.amber}>{item.warning}</Caption>}
      {details && (
        <View style={ui.label}>
          <AppText variant="label">{item.licence || 'No licence supplied'}</AppText>
          {!!item.attribution && <Caption>{item.attribution}</Caption>}
          <Caption>{item.sourceUrl}</Caption>
          <Caption>Check rights for this arrangement. Free access alone does not grant permission to copy, publish or sell it.</Caption>
        </View>
      )}
      {check && <Button label="Check MIDI & preview" onPress={select} disabled={disabled} />}
      <View style={ui.wrap}>
        <Button label="Open source" variant="secondary" disabled={disabled} onPress={() => open(item.sourceUrl)} />
        <Button label={details ? 'Hide licence' : 'Licence details'} variant="ghost" onPress={() => setDetails(!details)} />
      </View>
    </Card>
  );
}

export function MidiDiscovery({ children, onReady, choose, picking, pickerError }: {
  children: ReactNode; onReady: (draft: Awaited<ReturnType<typeof checkMidi>>) => void;
  choose: () => void; picking: boolean; pickerError: string | null;
}) {
  const { colors } = useTheme();
  const split = useSplit(true);
  const library = useImports();
  const [viewed, setViewed] = useState<MidiResult[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const client = useMemo(() => createSearch(request), []);
  const [term, setTerm] = useState('');
  const [report, setReport] = useState<SearchReport>();
  const [facts, setFacts] = useState<Record<string, Facts>>({});
  const [searching, setSearching] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [limit, setLimit] = useState(8);
  const [selection, setSelection] = useState<MidiResult>();
  const file = useRef<AbortController | null>(null);
  const { busy, error, setError, run } = useAction();
  const stopSearch = useCallback(() => {
    client.cancel();
    setSearching(false);
    setCancelled(true);
  }, [client]);
  // A tab change isn't a cancellation. Keep the same job, cache and rate limits on return.
  useEffect(() => () => {
    client.cancel();
    file.current?.abort();
  }, [client]);

  function remember(item: MidiResult) {
    setViewed(previous => [item, ...previous.filter(row => row.id !== item.id)].slice(0, 3));
  }

  function updateHistory(value: string | null) {
    setHistoryError(null);
    void studio.updateSearches(value).catch(() => setHistoryError('Could not update recent searches on this device.'));
  }

  function change(value: string) {
    setTerm(value);
    setReport(undefined);
    setFacts({});
    setError(null);
  }

  function submit() {
    if (!term.trim() || busy || picking || searching) return;
    Keyboard.dismiss();
    setError(null);
    setFacts({});
    setReport(undefined);
    setCancelled(false);
    setLimit(8);
    try {
      setSearching(true);
      void client.search(term, next => {
        setReport(next);
        if (next.sources.length === providers.length) setSearching(false);
      });
      updateHistory(term);
    } catch (reason) {
      setSearching(false);
      setError(reason instanceof Error ? reason.message : 'Check the song title.');
    }
  }

  function select(item: MidiResult) {
    if (searching) stopSearch();
    void run(async () => {
      const controller = new AbortController();
      file.current = controller;
      setSelection(item);
      try {
        const draft = await checkMidi(item, request, controller.signal, `import:${randomUUID()}`, library);
        if (controller.signal.aborted) return;
        const original = comparison(draft.song);
        remember(item);
        setFacts(previous => ({ ...previous, [item.id]: original }));
        setReport(current => {
          if (!current) return current;
          const results = current.groups.flatMap(group => group.versions).map(row =>
            row.id === item.id ? { ...row, sha256: original.sha256 } : row);
          return { ...current, groups: groupResults(current.query, results) };
        });
        onReady(draft);
      } finally {
        file.current = null;
        setSelection(undefined);
      }
    });
  }

  function open(url: string, item?: MidiResult) {
    void run(async () => {
      if (!browserUrl(url)) throw new Error('This address cannot be opened safely.');
      await Linking.openURL(url);
      if (item) remember(item);
    });
  }

  if (children) return children;
  const all = report?.groups.flatMap(group => group.versions) ?? [];
  const count = all.length;
  const shown = new Set(all.slice(0, limit));
  const disabled = busy || picking;
  const result = (item: MidiResult) => (
    <Edition item={item} key={item.id} facts={facts[item.id]} open={url => open(url, item)}
      select={() => select(item)} disabled={disabled} />
  );
  return (
    <DiscoverLayout term={term} change={change} submit={submit} cancel={searching ? stopSearch : undefined}
      disabled={disabled} error={pickerError ?? error}>
      <ErrorNotice error={historyError} />
      {selection && <Card>
        <AppText accessibilityLiveRegion="polite">Checking {selection.title}…</AppText>
        <Button label="Cancel file check" variant="secondary" onPress={() => file.current?.abort()} />
      </Card>}
      {!report && (
        <>
          {!!term.trim() && <CatalogueMatches term={term} />}
          <Suggestions change={change} disabled={disabled || searching}
            clearHistory={() => { setViewed([]); updateHistory(null); }} />
          {!!viewed.length && <View style={ui.group}>
            <SectionHeader title="Recently Discovered" subtitle="Viewed this session" />
            {viewed.map(result)}
            <Button label="Web results by Wiby" variant="ghost" onPress={() => open('https://wiby.me/')} disabled={disabled} />
          </View>}
        </>
      )}
      {report && (
        <>
          <Section>
            <SectionHeader title={`Search Results · ${count}`}
              subtitle={`${report.sources.length}/${providers.length} sources finished${searching ? ' · Searching…' : cancelled ? ' · Cancelled' : ''}`} />
            <Caption>{report.sources.filter(s => !s.error).map(s => `${s.name} ${s.count}`).join(' · ')}</Caption>
            {report.sources.filter(s => s.error).map(s => <Caption key={s.id} color={colors.amber}>{s.name}: {s.error}</Caption>)}
            <Button label="Web results by Wiby" variant="ghost" onPress={() => open('https://wiby.me/')} disabled={disabled} />
            {!searching && !all.some(canCheck) && <Caption>No direct MIDI to check here. Visit a source or try a browser search, then import an authorised file.</Caption>}
          </Section>
          {report.groups.map(group => {
            const rows = group.versions.filter(item => shown.has(item));
            if (!rows.length) return null;
            return (
              <View style={ui.stack} key={group.versions[0].id}>
                {group.versions.length > 1 && <SectionHeader title={group.title} subtitle={`${group.versions.length} listings`} />}
                <View style={split ? ui.wrap : ui.group}>
                  {rows.map(item => <View key={item.id} style={split && { flexBasis: '48%', flexGrow: 1, maxWidth: 680 }}>{result(item)}</View>)}
                </View>
              </View>
            );
          })}
          {count > limit && <Button label="More results" variant="secondary" onPress={() => setLimit(limit + 8)} />}
          <CatalogueMatches term={term} />
          <Section>
            <SectionHeader title="Continue in your browser" subtitle="Search shortcuts, not matches. Follow each site’s licence, payment and sign-in rules." />
            <Caption>{report.query.web}</Caption>
            {browserSearches(report.query).map(link => <Button key={link.name} label={link.name} variant="secondary"
              onPress={() => open(link.url)} disabled={disabled} />)}
          </Section>
        </>
      )}
      <View style={ui.group}>
        <Button label="Import downloaded MIDI" variant="secondary" disabled={disabled} busy={picking}
          onPress={() => { if (searching) stopSearch(); setError(null); choose(); }} />
        <Caption>Use music you have permission to practise. Imports stay on this device.</Caption>
      </View>
    </DiscoverLayout>
  );
}
