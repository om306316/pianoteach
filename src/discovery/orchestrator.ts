import { errorOf, ProviderError, type ErrorCode, type HttpClient } from './http';
import { planQuery, type QueryPlan } from './query';
import { rank, type RankedResult } from './rank';
import type { MidiSearchProvider, MidiSearchResult, SearchPaging } from './types';

export interface ProviderStatus {
  id: string;
  name: string;
  state: 'searching' | 'done' | 'failed';
  count: number;
  hasMore: boolean;
  progress?: { completed: number; total: number };
  error?: string;
  code?: ErrorCode;
  // Partial problems that did not stop this provider, e.g. one item's file list failed.
  warnings?: string[];
}

export interface SearchSnapshot {
  plan: QueryPlan;
  status: 'searching' | 'done' | 'cancelled';
  providers: ProviderStatus[];
  results: RankedResult[];
  page: number;
}

export interface SearchSession {
  readonly plan: QueryPlan;
  snapshot(): SearchSnapshot;
  cancel(): void;
  loadMore(): Promise<SearchSnapshot>;
  done: Promise<SearchSnapshot>;
}

interface Cached { results: MidiSearchResult[]; cursor?: unknown; hasMore: boolean; expires: number }

const friendly: Partial<Record<ErrorCode, (name: string) => string>> = {
  network: name => `Couldn’t reach ${name}.`,
  timeout: name => `${name} took too long to answer.`,
  blocked: name => `${name} declined the request.`,
};

function describe(error: ProviderError, name: string) {
  if (error.message.startsWith(name)) return error.message;
  return error.code === 'rate_limited' || error.code === 'not_found' || error.code === 'http'
    ? `${name}: ${error.message}` : friendly[error.code]?.(name) ?? `${name}: ${error.message}`;
}

export interface OrchestratorOptions {
  http: HttpClient;
  providers: readonly MidiSearchProvider[];
  timeoutMs?: number;
  cacheMs?: number;
  clock?: { now(): number };
}

// Runs every provider concurrently with its own deadline. One failure never hides another provider's results.
export function createOrchestrator({ http, providers, timeoutMs = 20_000, cacheMs = 10 * 60_000, clock = Date }: OrchestratorOptions) {
  const cache = new Map<string, Cached>();
  const running = new Map<string, SearchSession>();
  const clients = new Map(providers.map(p => [p.id, http.forProvider(p)]));

  function remember(key: string, value: Omit<Cached, 'expires'>) {
    if (cache.size >= 96) cache.delete(cache.keys().next().value!);
    cache.set(key, { ...value, expires: clock.now() + cacheMs });
  }

  function search(value: string, onUpdate: (snapshot: SearchSnapshot) => void = () => {}): SearchSession {
    const plan = planQuery(value);
    // A repeated submit of the same search joins the one in flight instead of sending duplicate requests.
    const joined = running.get(plan.phrase);
    if (joined) {
      onUpdate(joined.snapshot());
      void joined.done.then(onUpdate);
      return joined;
    }
    const root = new AbortController();
    const found = new Map<string, MidiSearchResult[]>(providers.map(p => [p.id, []]));
    const paging = new Map<string, SearchPaging>(providers.map(p => [p.id, { page: 1, hasMore: false }]));
    let status: SearchSnapshot['status'] = 'searching';
    let page = 1;
    let states: ProviderStatus[] = providers.map(p => ({ id: p.id, name: p.name, state: 'searching', count: 0, hasMore: false }));
    let results: RankedResult[] = [];

    const snapshot = (): SearchSnapshot => ({ plan, status, providers: states, results, page });
    const emit = () => {
      if (root.signal.aborted && status !== 'cancelled') return;
      results = rank(plan, [...found.values()].flat());
      onUpdate(snapshot());
    };
    const setState = (id: string, change: Partial<ProviderStatus>) => {
      states = states.map(s => s.id === id ? { ...s, ...change } : s);
    };

    async function run(provider: MidiSearchProvider, number: number) {
      const key = `${provider.id}|${number}|${plan.phrase}`;
      const previous = paging.get(provider.id)!;
      const pager: SearchPaging = { page: number, cursor: previous.cursor, hasMore: false };
      const before = found.get(provider.id)!;
      const cached = cache.get(key);
      if (cached && cached.expires > clock.now()) {
        found.set(provider.id, [...before, ...cached.results]);
        paging.set(provider.id, { page: number, cursor: cached.cursor, hasMore: cached.hasMore });
        setState(provider.id, { state: 'done', count: found.get(provider.id)!.length, hasMore: cached.hasMore, error: undefined, code: undefined });
        emit();
        return;
      }
      const controller = new AbortController();
      const stop = () => controller.abort();
      root.signal.addEventListener('abort', stop, { once: true });
      let timedOut = false;
      const expire = () => { timedOut = true; controller.abort(); };
      const deadline = clock.now() + 3 * timeoutMs;
      let timer = setTimeout(expire, timeoutMs);
      let lastProgress: ProviderStatus['progress'];
      let partial = false;
      try {
        const progress = (done: number, total: number, matches: readonly MidiSearchResult[]) => {
          if (controller.signal.aborted || done <= (lastProgress?.completed ?? 0) || done >= total) return;
          lastProgress = { completed: done, total };
          // Renew only this provider's idle budget, and never beyond the absolute cold-index limit.
          clearTimeout(timer);
          timer = setTimeout(expire, Math.min(timeoutMs, Math.max(0, deadline - clock.now())));
          const count = before.length + matches.length;
          setState(provider.id, { count, progress: lastProgress });
          if (count === found.get(provider.id)!.length) onUpdate(snapshot());
          else {
            found.set(provider.id, [...before, ...matches]);
            emit();
          }
        };
        const warn = (message: string) => {
          if (root.signal.aborted) return;
          if (lastProgress) partial = true;
          const current = states.find(s => s.id === provider.id)?.warnings ?? [];
          setState(provider.id, { warnings: [...current, message].slice(-3) });
        };
        const items = await Promise.race([
          provider.search(plan.phrase, { signal: controller.signal, http: clients.get(provider.id)!, plan, paging: pager, warn, progress }),
          new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () =>
            reject(new ProviderError(timedOut ? 'timeout' : 'cancelled', timedOut ? 'Timed out.' : 'Cancelled.')), { once: true })),
        ]);
        if (root.signal.aborted) return;
        const unique = items.filter((item, i) => items.findIndex(other => other.id === item.id) === i);
        if (!partial) remember(key, { results: unique, cursor: pager.cursor, hasMore: pager.hasMore });
        found.set(provider.id, [...before, ...unique.filter(item => !before.some(old => old.id === item.id))]);
        paging.set(provider.id, { page: number, cursor: pager.cursor, hasMore: pager.hasMore });
        setState(provider.id, { state: 'done', count: found.get(provider.id)!.length, hasMore: pager.hasMore, error: undefined, code: undefined, progress: undefined });
      } catch (cause) {
        if (root.signal.aborted) return;
        const error = timedOut ? new ProviderError('timeout', 'Timed out.') : errorOf(cause);
        if (lastProgress && timedOut) {
          const { completed, total } = lastProgress;
          setState(provider.id, { state: 'done', hasMore: false, warnings: [`Searched ${completed} of ${total} lists. Results may be incomplete.`] });
        } else {
          setState(provider.id, { state: before.length ? 'done' : 'failed', error: describe(error, provider.name), code: error.code, hasMore: false });
        }
      } finally {
        clearTimeout(timer);
        root.signal.removeEventListener('abort', stop);
      }
      emit();
    }

    async function round(targets: readonly MidiSearchProvider[], next: boolean) {
      status = 'searching';
      for (const target of targets) setState(target.id, { state: 'searching' });
      onUpdate(snapshot());
      await Promise.all(targets.map(provider => run(provider, next ? paging.get(provider.id)!.page + 1 : 1)));
      if (!root.signal.aborted) {
        status = 'done';
        onUpdate(snapshot());
      }
      return snapshot();
    }

    const done = round(providers, false);
    let more: Promise<SearchSnapshot> | undefined;
    const session: SearchSession = {
      plan,
      snapshot,
      done,
      cancel() {
        if (root.signal.aborted) return;
        root.abort();
        if (running.get(plan.phrase) === session) running.delete(plan.phrase);
        if (status !== 'searching') return;
        status = 'cancelled';
        states = states.map(s => s.state === 'searching' ? { ...s, state: 'failed', error: 'Cancelled.', code: 'cancelled' } : s);
        onUpdate(snapshot());
      },
      loadMore() {
        if (more) return more;
        more = done.then(() => {
          const targets = providers.filter(p => p.pagination !== 'none' && paging.get(p.id)!.hasMore);
          if (!targets.length || root.signal.aborted) return snapshot();
          page += 1;
          return round(targets, true);
        }).finally(() => { more = undefined; });
        return more;
      },
    };
    running.set(plan.phrase, session);
    void done.finally(() => { if (running.get(plan.phrase) === session) running.delete(plan.phrase); });
    return session;
  }

  return { search, clear: () => cache.clear() };
}
