import { Laptop, Server } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, PermissionsAndroid, Platform, View } from 'react-native';
import { URL } from 'react-native-url-polyfill';
import type { Song } from '../contracts';
import { AppText, Button, Card, Chip, ChoiceCard, Reveal, useTheme } from '../design';
import { parseOmrPages } from '../music';
import { MAX_BYTES } from '../music/common';
import { pickDocument, type PickedDocument } from '../runtime/documents';
import { Caption, Columns, confirm, ErrorNotice, Field, Heading, Page, SectionHeader, Stepper, Toggle, ui, useAction } from '../screens/ui';
import { ImportSteps, Processing } from './ImportProgress';
import { PdfPreview } from './PdfPreview';

export type PrintSource = { route: 'local' | 'https'; pages: readonly number[] };

async function readExport() {
  const file = await pickDocument('musicxml');
  if (!file) return null;
  try {
    return await file.bytes();
  } finally {
    await file.close();
  }
}

function endpoint(raw: string) {
  const text = raw.trim();
  if (!/^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?\/?$/i.test(text)) return null;
  try {
    return new URL(text);
  } catch {
    return null;
  }
}

// Suggest LAN access for ordinary private addresses without resolving a host before consent.
function localAddress(host: string) {
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) return /\.local\.?$/.test(host);
  const [first, second] = host.split('.').map(Number);
  return first === 10 || (first === 172 && second >= 16 && second <= 31)
    || (first === 192 && second === 168) || (first === 169 && second === 254);
}

export function PdfSource({ document, onReady, discard }: {
  document: PickedDocument; onReady: (song: Song, source: PrintSource) => void; discard: () => void;
}) {
  const { colors } = useTheme();
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState([1]);
  const [route, setRoute] = useState<PrintSource['route']>('local');
  const [address, setAddress] = useState('');
  const [lan, setLan] = useState<boolean>();
  const [token, setToken] = useState('');
  const [stage, setStage] = useState('');
  const [received, setReceived] = useState<number>();
  const { run, busy, error, setError } = useAction();
  const job = useRef(0);
  const uploading = useRef(false);
  const selected = pages.includes(page);
  const destination = endpoint(address);
  const protectedLan = Platform.OS === 'android' && Platform.Version >= 37;
  const localNetwork = protectedLan && (lan ?? localAddress(destination?.hostname ?? ''));

  const invalidate = useCallback(() => {
    ++job.current;
    document.cancel();
  }, [document]);
  function cancel() {
    invalidate();
    setReceived(undefined);
    setStage(route === 'https' ? 'Cancelled. Already sent pages cannot be recalled.' : 'Export selection cancelled. No files saved.');
    setToken('');
  }
  function selectRoute(next: PrintSource['route']) {
    if (route === next) return;
    setToken('');
    setStage('');
    setError(null);
    setRoute(next);
  }
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'background') return;
      setToken('');
      if (route === 'https') invalidate();
      if (uploading.current) {
        setReceived(undefined);
        setStage('Recognition stopped while KeyFlow was in the background.');
      }
    });
    return () => {
      subscription.remove();
      invalidate();
    };
  }, [invalidate, route]);

  function processPages(host?: string) {
    void run(async () => {
      const ticket = ++job.current;
      const recognized: { page: number; bytes: Uint8Array }[] = [];
      let remaining = MAX_BYTES;
      if (host) {
        if (AppState.currentState === 'background') throw new Error('Return to KeyFlow to process pages.');
        uploading.current = true;
        setToken('');
      }
      setReceived(0);
      try {
        if (host && localNetwork) {
          setStage('Checking local network access...');
          const permission = PermissionsAndroid.PERMISSIONS.ACCESS_LOCAL_NETWORK;
          const allowed = await PermissionsAndroid.check(permission);
          if (ticket !== job.current) return;
          if (!allowed) {
            const result = await PermissionsAndroid.request(permission);
            if (ticket !== job.current) return;
            if (result !== PermissionsAndroid.RESULTS.GRANTED) {
              throw new Error('No pages sent. Allow Nearby devices in Android app settings or pair desktop exports.');
            }
          }
        }
        if (host) document.beginRecognition();
        for (const sheet of pages) {
          if (ticket !== job.current) return;
          setStage(host ? `Recognizing page ${sheet} at ${host}` : `Choose the MusicXML export for page ${sheet}.`);
          if (remaining < 1) throw new Error('Results exceed 8 MiB. Choose fewer pages.');
          const bytes = host ? await document.recognize(sheet, host, token, remaining) : await readExport();
          if (ticket !== job.current) return;
          if (!bytes) {
            setStage('Export selection cancelled. No files saved.');
            return;
          }
          remaining -= bytes.length;
          recognized.push({ page: sheet, bytes });
          setReceived(recognized.length);
        }
        setStage('Validating the interpreted score...');
        const result = parseOmrPages(document, recognized);
        if (ticket === job.current) onReady(result, { route, pages });
      } catch (cause) {
        if (ticket !== job.current) return;
        setStage(`Could not finish ${recognized.length === pages.length ? 'score validation' : `page ${pages[recognized.length]}`}.`);
        throw cause;
      } finally {
        if (ticket === job.current) setReceived(undefined);
        uploading.current = false;
        if (host) document.cancel();
      }
    });
  }
  function request() {
    if (!destination || !/^[!-~]{32,512}$/.test(token)) {
      setError('Enter an HTTPS origin without a path, and a 32 to 512 character host token.');
      return;
    }
    const current = job.current;
    confirm('Send these pages?',
      `Send only page images ${pages.join(', ')} to ${destination.origin} for recognition now? ` +
      'The host can see the printed content. Only use a service you control. Your original PDF stays here.' +
      (localNetwork ? ' Android may ask for Nearby devices to reach this local host.' : ''),
      'Send selected pages', () => {
        if (job.current === current) processPages(destination.origin);
      });
  }
  return (
    <Page wide>
      <Heading title="Printed score" subtitle={document.name} onBack={discard} />
      <ImportSteps current="Prepare" />
      <Columns first={(
        <View style={ui.stack}>
          <Stepper label="Page" min={1} max={document.pages} value={page} onChange={setPage} disabled={busy} />
          <PdfPreview document={document} page={page} />
          <View style={ui.wrap}>
            <Chip label={selected ? `Remove page ${page}` : `Include page ${page}`} selected={selected}
              disabled={busy || (!selected && pages.length >= 8)}
              onPress={() => setPages(selected ? pages.filter(p => p !== page) : [...pages, page].sort((a, b) => a - b))} />
            {document.pages <= 8 && <Button label="Select all pages" variant="secondary" disabled={busy}
              onPress={() => setPages(Array.from({ length: document.pages }, (_, i) => i + 1))} />}
          </View>
          <View style={ui.label}>
            <AppText variant="label" color={pages.length ? colors.primarySoft : colors.amber} accessibilityLiveRegion="polite">
              Pages: {pages.join(', ') || 'None selected'}
            </AppText>
            <Caption>{pages.length === 8
              ? 'Eight-page limit reached. Remove a page to include another.'
              : 'Choose up to eight pages of one movement. KeyFlow reads them in page order.'}</Caption>
          </View>
        </View>
      )} second={(
        <View style={ui.stack}>
          <SectionHeader title="How to read the print"
            subtitle="Compare the draft with the original before saving. Scans can miss octaves, rhythms or entire measures." />
          <ChoiceCard label="Desktop exports" icon={<Laptop color={colors.primary} size={22} />}
            description="Pair MusicXML files on this device. No upload or recognition here."
            selected={route === 'local'} disabled={busy} onPress={() => selectRoute('local')} />
          <ChoiceCard label="My recognition host" icon={<Server color={colors.blue} size={22} />}
            description="Send selected page images to a server you control, only after confirmation."
            selected={route === 'https'} disabled={busy} onPress={() => selectRoute('https')} />
          <Reveal key={route} style={ui.stack}>
            {route === 'local' ? (
              <>
                <Caption>On a computer, export one MusicXML or MXL file per page from Audiveris. Choose one file at each prompt{pages.length ? ` for pages ${pages.join(', ')}` : ''}.</Caption>
                <Button label="Pair page exports" disabled={!pages.length || busy} onPress={() => processPages()} />
              </>
            ) : (
              <>
                <Caption>Use your own KeyFlow worker with Audiveris over HTTPS. Pages are sent one at a time. Your PDF stays here and the token is not saved.</Caption>
                <Field label="Recognition host" value={address} editable={!busy} autoCorrect={false}
                  autoCapitalize="none" keyboardType="url" placeholder="https://your-host"
                  onChangeText={value => { setAddress(value); setLan(undefined); }} />
                {protectedLan && (
                  <Toggle label="Host is on my local network" value={localNetwork} onChange={setLan} disabled={busy}
                    hint="Turn on for a computer on your Wi-Fi, including one with a custom hostname. Internet hosts do not need this permission." />
                )}
                <Field label="Host token" value={token} editable={!busy} secureTextEntry autoComplete="off"
                  importantForAutofill="no" autoCapitalize="none" autoCorrect={false} onChangeText={setToken} />
                <Button label="Start recognition" disabled={!pages.length || busy} onPress={request} />
              </>
            )}
          </Reveal>
          {received !== undefined ? (
            <Card>
              <Processing stage={stage} progress={{
                completed: received, total: pages.length, label: route === 'https' ? 'page results received' : 'exports opened',
              }} />
              <Button label="Cancel processing" variant="secondary" onPress={cancel} />
            </Card>
          ) : !!stage && <AppText variant="label" accessibilityLiveRegion="polite">{stage}</AppText>}
          <ErrorNotice error={error} />
          <Button label="Choose another file" variant="ghost" disabled={busy} onPress={discard} />
        </View>
      )} />
    </Page>
  );
}
