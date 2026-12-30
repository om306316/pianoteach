import { router } from 'expo-router';
import { Heart } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import type { LibraryPiece } from '../contracts';
import { AppText, Button, Card, CoverArt, useTheme, type CoverMotif } from '../design';
import { MidiPreview } from '../import/MidiPreview';
import { analyzeMidi } from '../music';
import { useDevice } from '../runtime';
import { Caption, IconAction, ui } from '../screens/ui';
import type { DownloadState, ReadyMidi } from './downloads';
import { duration } from './facts';
import type { RankedResult } from './rank';
import type { MidiCategory, MidiSearchResult } from './types';

const motifs: Record<MidiCategory, CoverMotif> = {
  anime: 'sakura', classical: 'column', movie: 'film', game: 'pixel', pop: 'wave', bollywood: 'lotus',
};
const access: Record<MidiSearchResult['accessMethod'], string> = {
  documented_api: 'Official API', public_direct_url: 'Direct file', permitted_web_integration: 'Site download',
  external_page_only: 'Source page only', manual_download_required: 'Manual download', restricted: 'Restricted', unknown: 'Unconfirmed',
};

export function size(bytes?: number) {
  if (!bytes) return undefined;
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function percent(state: Extract<DownloadState, { phase: 'downloading' }>) {
  return state.total ? `${Math.min(99, Math.floor(state.received / state.total * 100))}%` : size(state.received) ?? '';
}

export function factsLine(file: ReadyMidi) {
  const { facts } = file;
  return [duration(facts.durationMs), `${facts.tracks} ${facts.tracks === 1 ? 'track' : 'tracks'}`, `${facts.notes} notes`,
    facts.piano === 'solo' ? 'Solo piano' : facts.piano === 'includes' ? 'Includes piano' : 'No piano track',
    facts.hands === 'two' ? 'Two hands' : 'One hand', `${facts.difficulty} estimate`].join(' · ');
}

const pianoLabel = { piano: 'Piano', possible: 'Possible piano', mixed: 'Mixed', 'non-piano': 'Other instrument', percussion: 'Drums', silent: 'No notes' } as const;

function Tracks({ file }: { file: ReadyMidi }) {
  const { colors } = useTheme();
  const tracks = useMemo(() => analyzeMidi(file.song).tracks.filter(track => track.noteCount > 0), [file.song]);
  return (
    <View style={ui.label}>
      <AppText variant="label">Tracks</AppText>
      {tracks.slice(0, 8).map(track => (
        <Caption key={track.trackId} color={track.piano === 'piano' || track.piano === 'possible' ? colors.cyan : undefined}>
          {[track.name || track.instrument || 'Untitled track', pianoLabel[track.piano], `${track.noteCount} notes`].join(' · ')}
        </Caption>
      ))}
      {tracks.length > 8 && <Caption>+{tracks.length - 8} more tracks. Choose parts during import.</Caption>}
    </View>
  );
}

function Preview({ file, disabled }: { file: ReadyMidi; disabled: boolean }) {
  const available = useDevice(s => s.available && !s.status.microphone && !s.status.error);
  return (
    <View style={ui.group}>
      <Tracks file={file} />
      <MidiPreview song={file.song} available={available} disabled={disabled} />
    </View>
  );
}

export function ResultCard({
  result, state, owned, favourite, version, disabled, onDownload, onCancel, onImport, onOpen, onFavourite,
}: {
  result: RankedResult | MidiSearchResult; state?: DownloadState; owned?: LibraryPiece; favourite: boolean; version?: string;
  disabled: boolean; onDownload: () => void; onCancel: () => void; onImport: (file: ReadyMidi) => void;
  onOpen: (url: string) => void; onFavourite: () => void;
}) {
  const { colors } = useTheme();
  const [details, setDetails] = useState(false);
  const [preview, setPreview] = useState(false);
  const ready = state?.phase === 'ready' ? state.file : undefined;
  const busy = state?.phase === 'queued' || state?.phase === 'downloading' || state?.phase === 'checking';
  const creator = result.artist ?? result.composer;
  const alsoAt = 'alsoAt' in result ? result.alsoAt : undefined;
  const known = [result.arrangement, ready ? undefined : result.durationMs && duration(result.durationMs),
    size(ready?.bytes.length ?? result.fileSizeBytes), result.rating ? `★ ${result.rating.toFixed(1)}` : undefined, version].filter(Boolean);
  const status = owned ? 'Imported' : ready ? 'Downloaded' : busy ? (state.phase === 'downloading' ? `Downloading ${percent(state)}`
    : state.phase === 'checking' ? 'Checking file…' : 'Waiting…') : undefined;
  return (
    <Card tone={result.downloadable ? 'raised' : 'surface'} style={{ padding: 14, gap: 8 }}>
      <View style={ui.row}>
        <CoverArt motif={motifs[result.categories?.[0] ?? 'pop'] ?? 'wave'} seed={result.id} size={48} />
        <View style={[ui.grow, ui.label]}>
          <AppText variant="heading" numberOfLines={2}>{result.title}</AppText>
          {(creator || result.context) && <Caption>{[creator, result.context].filter(Boolean).join(' · ')}</Caption>}
          <AppText variant="meta" color={colors.violetText}>{result.providerName}{result.downloadable ? '' : ' · Source page'}</AppText>
        </View>
        <IconAction label={favourite ? `Remove ${result.title} from favourites` : `Favourite ${result.title}`}
          icon={<Heart color={favourite ? colors.coral : colors.secondary} fill={favourite ? colors.coral : 'none'} size={20} />}
          selected={favourite} onPress={onFavourite} />
      </View>
      {known.length > 0 && <Caption>{known.join(' · ')}</Caption>}
      {ready && <AppText variant="label" color={colors.cyan}>{factsLine(ready)}</AppText>}
      {status && <AppText variant="label" accessibilityLiveRegion="polite" color={owned ? colors.success : colors.primarySoft}>{status}</AppText>}
      {ready?.sameAs && <Caption>Same file as another result you downloaded.</Caption>}
      {state?.phase === 'failed' && <Caption color={colors.amber}>{state.message}</Caption>}
      <View style={ui.wrap}>
        {owned ? <Button label="Open in Library" onPress={() => router.push({ pathname: '/song', params: { id: owned.id } })} />
          : ready ? <Button label="Import" disabled={disabled} onPress={() => onImport(ready)} />
            : busy ? <Button label="Cancel download" variant="secondary" onPress={onCancel} />
              : result.downloadable ? <Button label={state?.phase === 'failed' && state.retryable ? 'Retry' : 'Download'}
                disabled={disabled || (state?.phase === 'failed' && !state.retryable)} onPress={onDownload} />
                : result.sourcePageUrl ? <Button label="Open source" variant="secondary" disabled={disabled} onPress={() => onOpen(result.sourcePageUrl!)} />
                  : null}
        {result.previewAvailable && !owned && !busy && (
          <Button label={preview && ready ? 'Hide preview' : 'Preview'} variant="secondary" disabled={disabled}
            onPress={() => { if (!ready) onDownload(); setPreview(!(preview && ready)); }} />
        )}
        <Button label={details ? 'Hide source & usage' : 'Source & usage'} variant="ghost" onPress={() => setDetails(!details)} />
      </View>
      {preview && ready && !owned && <Preview file={ready} disabled={disabled} />}
      {details && (
        <View style={ui.label}>
          {/* Rights read from the file's own page at download time replace the search listing's summary. */}
          <Caption>{access[result.accessMethod]} · {ready?.rights?.licence ?? result.licence ?? 'No licence stated'}</Caption>
          {(ready?.rights?.restrictions ?? result.usageRestrictions)?.map(line => <Caption key={line}>{line}</Caption>)}
          {!!(ready?.rights?.attribution ?? result.attribution) && <Caption>{ready?.rights?.attribution ?? result.attribution}</Caption>}
          {!!(ready?.fileName ?? result.fileName) && <Caption>File: {ready?.fileName ?? result.fileName}</Caption>}
          {ready && <Caption>SHA-256 {ready.sha256.slice(0, 16)}…{ready.verified ? ` · matches the source’s ${ready.verified === 'gitBlob' ? 'Git' : ready.verified.toUpperCase()} checksum` : ''}</Caption>}
          {alsoAt?.map(other => <Caption key={`${other.providerName}${other.sourcePageUrl}`}>Same file also on {other.providerName}</Caption>)}
          <Caption>Importing keeps a copy on this device. It does not grant permission to use, share or publish the file.</Caption>
          {!!result.sourcePageUrl && result.downloadable && (
            <Button label="Open source page" variant="ghost" disabled={disabled} onPress={() => onOpen(result.sourcePageUrl!)} />
          )}
        </View>
      )}
    </Card>
  );
}
