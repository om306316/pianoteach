import { router, useFocusEffect } from 'expo-router';
import { AudioLines, FileMusic, FileText, Piano } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, View } from 'react-native';
import type { Song } from '@/contracts';
import { AppText, Button, Card, useTheme } from '@/design';
import { PdfSource } from '@/import/PdfSource';
import { ScoreReview } from '@/import/ScoreReview';
import { parseMusicFile } from '@/music';
import { hardware, studio } from '@/runtime';
import { pickDocument, type PickedDocument } from '@/runtime/documents';
import { diagnostic, displayError } from '@/runtime/errors';
import { back, Caption, Columns, confirm, ErrorNotice, Heading, Page, ui, useAction } from '@/screens/ui';

const formats = [
  { kind: 'midi', label: 'MIDI file', icon: Piano, description: 'MID or MIDI · notes, tracks, timing, velocity and sustain. Select hands and tracks before playing.' },
  { kind: 'musicxml', label: 'MusicXML score', icon: FileMusic, description: 'MusicXML, XML or MXL · written parts, measures and notation. Review recognized exports.' },
  { kind: 'pdf', label: 'PDF sheet music', icon: FileText, description: 'Preview up to 32 MiB of printed music locally. Pair desktop exports or opt into your own recognition host. No handwriting.' },
  { kind: 'audio', label: 'Audio recording', icon: AudioLines, description: 'Experimental · up to 30 seconds of 16-bit PCM WAV, 8–48 kHz. One clear melody only. No chords, MP3 or M4A.' },
] as const;

export default function ImportCenter() {
  const { colors } = useTheme();
  const [draft, setDraft] = useState<Song>();
  const [pdf, setPdf] = useState<PickedDocument>();
  const [stage, setStage] = useState('');
  const [saving, setSaving] = useState(false);
  const { busy, run, error, setError } = useAction();
  const job = useRef(0);
  const file = useRef<PickedDocument | null>(null);
  const release = useCallback(() => {
    ++job.current;
    const picked = file.current;
    file.current = null;
    picked?.cancel();
    hardware.silence();
    return picked?.close().catch(cause => {
      diagnostic('Clearing staged document', cause);
      setError('Temporary score cleanup failed. Reopen KeyFlow to clear its cache.');
    });
  }, [setError]);
  useEffect(() => () => { void release(); }, [release]);

  const discard = useCallback(() => {
    if (saving) return;
    function clear() {
      setDraft(undefined);
      setPdf(undefined);
      setStage('');
      setError(null);
      void release();
    }
    if (draft) confirm('Discard this import?', 'The draft and its corrections will be lost. Your original stays intact.', 'Discard', clear, true);
    else if (pdf || busy) clear();
    else back();
  }, [busy, draft, pdf, release, saving, setError]);
  useFocusEffect(useCallback(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { discard(); return true; });
    return () => listener.remove();
  }, [discard]));

  function choose(kind: typeof formats[number]['kind']) {
    void run(async () => {
      const ticket = ++job.current;
      setStage('Choose a file on this device.');
      try {
        const picked = await pickDocument(kind);
        if (!picked) return;
        if (job.current !== ticket) return picked.close();
        if (kind === 'pdf') {
          file.current = picked;
          setPdf(picked);
          return;
        }
        setStage(`Reading ${picked.name}...`);
        let bytes: Uint8Array;
        try {
          bytes = await picked.bytes();
        } finally {
          await picked.close();
        }
        if (ticket !== job.current) return;
        setStage(kind === 'audio' ? 'Listening for a melody...' : 'Validating notes and measures...');
        const song = parseMusicFile({ id: picked.id, name: picked.name, bytes });
        if (ticket === job.current) setDraft(song);
      } finally {
        if (ticket === job.current) setStage('');
      }
    });
  }
  async function save(song: Song, edits: string[]) {
    setSaving(true);
    try {
      await studio.saveSong(song, edits);
    } catch (cause) {
      setSaving(false);
      throw displayError(cause, 'Could not save the piece. Check free space or try a shorter score. Your draft is still here.');
    }
    await release();
    router.replace({ pathname: '/song', params: { id: song.id } });
  }
  if (draft) return <ScoreReview initial={draft} pdf={pdf} onSave={save} discard={discard} saving={saving} />;
  if (pdf) return <PdfSource document={pdf} onReady={setDraft} discard={discard} />;
  const sources = formats.map(({ kind, label, icon: Icon, description }) => (
    <Card key={kind}>
      <Button label={label} icon={<Icon color={colors.teal} size={22} />} variant="secondary"
        disabled={busy} onPress={() => choose(kind)} />
      <Caption>{description}</Caption>
    </Card>
  ));
  return (
    <Page wide>
      <Heading title="Import your own song" onBack={discard} subtitle="Choose music you own or have permission to use." />
      <Caption>Music and audio up to 8 MiB. Files are read locally. Nothing is uploaded unless you approve PDF recognition for selected pages.</Caption>
      <ErrorNotice error={error} />
      {busy && (
        <View style={ui.group}>
          <ActivityIndicator color={colors.teal} />
          <AppText variant="label" accessibilityLiveRegion="polite">{stage}</AppText>
          <Button label="Cancel import" variant="secondary" onPress={discard} />
        </View>
      )}
      <Columns first={sources.slice(0, 2)} second={sources.slice(2)} />
    </Page>
  );
}
