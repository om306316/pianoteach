import type { MidiSearchResult } from './types';

export interface TextStore {
  read(): Promise<string | undefined>;
  write(text: string): Promise<void>;
}

// Results the learner starred, kept as the provider reported them so they can be reopened later.
export type Favourite = Pick<MidiSearchResult, 'id' | 'providerId' | 'providerName' | 'title' | 'artist' | 'composer' | 'context'
  | 'fileName' | 'fileSizeBytes' | 'format' | 'sourcePageUrl' | 'directDownloadUrl' | 'downloadable' | 'previewAvailable'
  | 'accessMethod' | 'licence' | 'attribution' | 'usageRestrictions' | 'metadataConfidence' | 'categories' | 'arrangement' | 'checksums'>
  & { savedAt: number };

const LIMIT = 100;
const text = (value: unknown, max = 2048) => typeof value === 'string' ? value.slice(0, max) : undefined;

function clean(value: unknown): Favourite | undefined {
  const row = value as Record<string, unknown> | null;
  if (!row || typeof row !== 'object' || typeof row.id !== 'string' || typeof row.title !== 'string' || typeof row.providerId !== 'string') return;
  return {
    id: row.id.slice(0, 600), providerId: row.providerId.slice(0, 40), providerName: text(row.providerName, 80) ?? row.providerId,
    title: row.title.slice(0, 200), artist: text(row.artist, 160), composer: text(row.composer, 160), context: text(row.context, 200),
    fileName: text(row.fileName, 200), fileSizeBytes: typeof row.fileSizeBytes === 'number' ? row.fileSizeBytes : undefined,
    format: row.format === 'midi' || row.format === 'musicxml' ? row.format : 'unknown',
    sourcePageUrl: text(row.sourcePageUrl), directDownloadUrl: text(row.directDownloadUrl),
    downloadable: row.downloadable === true, previewAvailable: row.previewAvailable === true,
    accessMethod: (['documented_api', 'public_direct_url', 'permitted_web_integration', 'external_page_only', 'manual_download_required', 'restricted']
      .includes(row.accessMethod as string) ? row.accessMethod : 'unknown') as Favourite['accessMethod'],
    licence: text(row.licence, 200), attribution: text(row.attribution, 512),
    usageRestrictions: Array.isArray(row.usageRestrictions) ? row.usageRestrictions.filter(v => typeof v === 'string').slice(0, 8) : undefined,
    metadataConfidence: row.metadataConfidence === 'high' || row.metadataConfidence === 'medium' ? row.metadataConfidence : 'low',
    categories: Array.isArray(row.categories) ? row.categories.filter(v => typeof v === 'string').slice(0, 6) as Favourite['categories'] : undefined,
    arrangement: text(row.arrangement, 120),
    checksums: row.checksums && typeof row.checksums === 'object' ? row.checksums as Favourite['checksums'] : undefined,
    savedAt: typeof row.savedAt === 'number' ? row.savedAt : 0,
  };
}

export function createFavourites(store: TextStore | undefined, clock: { now(): number } = Date) {
  let items: Favourite[] = [];
  let loaded: Promise<void> | undefined;
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach(listener => listener());

  function load() {
    loaded ??= (async () => {
      try {
        const raw = await store?.read();
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        items = (Array.isArray(parsed) ? parsed : []).map(clean).filter((v): v is Favourite => !!v).slice(0, LIMIT);
      } catch {
        items = [];
      }
      notify();
    })();
    return loaded;
  }

  return {
    load,
    list: () => items,
    has: (id: string) => items.some(item => item.id === id),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    async toggle(result: MidiSearchResult) {
      await load();
      const next = items.some(item => item.id === result.id) ? items.filter(item => item.id !== result.id)
        : [clean({ ...result, savedAt: clock.now() })!, ...items].slice(0, LIMIT);
      await store?.write(JSON.stringify(next));
      items = next;
      notify();
    },
    // After the stored file was erased, drop the list so a later change can't write old favourites back.
    forget() {
      items = [];
      loaded = undefined;
      notify();
    },
  };
}

export type Favourites = ReturnType<typeof createFavourites>;
