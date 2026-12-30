import type { ProviderHttp } from './http';
import type { QueryPlan } from './query';

export type AccessMethod =
  | 'documented_api'
  | 'public_direct_url'
  | 'permitted_web_integration'
  | 'external_page_only'
  | 'manual_download_required'
  | 'restricted'
  | 'unknown';

export type MidiCategory = 'anime' | 'classical' | 'movie' | 'game' | 'pop' | 'bollywood';

// One real file or page reported by a provider. Values come from the provider response, never from the query.
export interface MidiSearchResult {
  id: string;
  providerId: string;
  providerName: string;

  title: string;
  artist?: string;
  composer?: string;
  description?: string;
  // Series, album, collection or folder the provider files this under.
  context?: string;
  collection?: string;
  fileName?: string;

  durationMs?: number;
  trackCount?: number;
  fileSizeBytes?: number;

  format: 'midi' | 'musicxml' | 'unknown';

  sourcePageUrl?: string;
  directDownloadUrl?: string;

  downloadable: boolean;
  previewAvailable: boolean;

  accessMethod: AccessMethod;

  licence?: string;
  attribution?: string;
  usageRestrictions?: string[];

  metadataConfidence: 'high' | 'medium' | 'low';

  categories?: MidiCategory[];
  // Provider wording such as "Piano" or "Practice take". Never inferred from a title alone.
  arrangement?: string;
  rating?: number;
  checksums?: { sha1?: string; md5?: string; sha256?: string; gitBlob?: string };
}

export interface SearchPaging {
  readonly page: number;
  // Provider-owned continuation state, e.g. an Internet Archive scrape cursor.
  cursor?: unknown;
  hasMore: boolean;
}

export interface MidiSearchOptions {
  signal: AbortSignal;
  http: ProviderHttp;
  plan: QueryPlan;
  paging: SearchPaging;
  // A completed part of a long index, with all matches so far (including an empty list).
  progress?: (completed: number, total: number, matches: readonly MidiSearchResult[]) => void;
  // A partial problem (one item's file list failed) that should stay visible next to the provider's results.
  warn?: (message: string) => void;
}

export interface MidiDownloadInfo {
  url: string;
  fileName: string;
  expectedBytes?: number;
  checksums?: MidiSearchResult['checksums'];
  // Exact storage routes (host + decoded path) a provider reported for this file. Without one, any redirect fails.
  redirectRoutes?: readonly RedirectRoute[];
  // Rights read from the selected file's own page while resolving it. They replace the search-time summary.
  rights?: ConfirmedRights;
}

export interface ConfirmedRights { licence?: string; restrictions?: string[]; attribution?: string }

export interface RedirectRoute { host: string; path: string }

export interface MidiSearchProvider {
  id: string;
  name: string;
  // Hosts this provider may contact for metadata and files.
  hosts: readonly string[];
  // Exact URL shapes this provider may request first. Redirects are checked separately.
  paths: readonly RegExp[];
  // Minimum gap between requests to one host from this device.
  spacingMs: number;
  pagination: 'none' | 'page' | 'cursor';
  search(query: string, options: MidiSearchOptions): Promise<MidiSearchResult[]>;
  getDownloadInfo?(result: MidiSearchResult, options: { signal: AbortSignal; http: ProviderHttp }): Promise<MidiDownloadInfo | null>;
}

export function external(result: Pick<MidiSearchResult, 'downloadable' | 'sourcePageUrl'>) {
  return !result.downloadable && !!result.sourcePageUrl;
}
