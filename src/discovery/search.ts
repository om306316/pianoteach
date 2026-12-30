import { groupResults, queryFor, type MidiResult, type SearchQuery, type SongGroup } from './model';
import { metadataReader, SourceError, withDeadline, type RequestFile } from './network';
import { providers, type MidiSearchProvider } from './providers';

export interface SearchReport {
  query: SearchQuery;
  groups: SongGroup[];
  sources: { id: string; name: string; count: number; error?: string }[];
}

export function createSearch(request: RequestFile, adapters: readonly MidiSearchProvider[] = providers, timeout = 12_000) {
  const reader = metadataReader(request);
  const cooldown = new Map<string, number>();
  const cache = new Map<string, { items: MidiResult[]; expires: number }>();
  let running: { key: string; controller: AbortController; promise: Promise<SearchReport> } | undefined;
  const cancel = () => { running?.controller.abort(); running = undefined; };
  function search(value: string, update: (report: SearchReport) => void) {
    const query = queryFor(value);
    if (running?.key === query.phrase) return running.promise;
    cancel();
    const controller = new AbortController();
    const { signal } = controller;
    const report: SearchReport = { query, groups: [], sources: [] };
    update({ ...report });
    const promise = Promise.all(adapters.map(async adapter => {
      try {
        const key = adapter.staticIndex ? adapter.id : `${adapter.id}:${query.phrase}`;
        const cached = cache.get(key);
        let items: MidiResult[];
        if (cached && cached.expires > Date.now()) {
          items = cached.items;
        } else {
          if ((cooldown.get(adapter.id) ?? 0) > Date.now()) throw new SourceError('Source busy · try again later.');
          items = await withDeadline(signal, timeout, token => adapter.search(query, reader(token)));
          if (signal.aborted) return;
          if (!items.some(item => item.warning)) {
            if (cache.size >= 48) cache.delete(cache.keys().next().value!);
            cache.set(key, { items, expires: Date.now() + 5 * 60_000 });
          }
        }
        // Yield between batches of a large catalogue so touch and cancellation stay responsive.
        const matches: MidiResult[] = [];
        for (let i = 0; i < items.length; i += 160) {
          if (i) await new Promise(resolve => setTimeout(resolve, 0));
          if (signal.aborted) return;
          matches.push(...groupResults(query, items.slice(i, i + 160)).flatMap(group => group.versions));
        }
        const hits = items.length > 160 ? groupResults(query, matches).flatMap(group => group.versions) : matches;
        report.groups = groupResults(query, [...report.groups.flatMap(group => group.versions), ...hits]);
        report.sources = [...report.sources, { id: adapter.id, name: adapter.name, count: hits.length }];
      } catch (cause) {
        if (signal.aborted) return;
        if (cause instanceof SourceError && cause.retryMs) cooldown.set(adapter.id, Date.now() + cause.retryMs);
        const error = cause instanceof SourceError ? cause.message : cause instanceof TypeError ? 'Network unavailable.' : 'Unexpected response.';
        report.sources = [...report.sources, { id: adapter.id, name: adapter.name, count: 0, error }];
      }
      update({ ...report });
    })).then(() => report).finally(() => { if (running?.controller === controller) running = undefined; });
    running = { key: query.phrase, controller, promise };
    return promise;
  }
  return { search, cancel };
}
