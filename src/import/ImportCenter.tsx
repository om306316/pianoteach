import { router, useFocusEffect } from 'expo-router';
import { AudioLines, ChevronRight, FileMusic, FileText, Piano } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, View } from 'react-native';
import { DuplicateMidiError, type Song } from '@/contracts';
import { AppText, Button, ChoiceCard, Phraseprint, Reveal, useTheme } from '@/design';
import { MidiDiscovery } from '@/discovery/MidiDiscovery';
import { ImportSteps, Processing } from '@/import/ImportProgress';
import type { RightsDraft } from '@/import/provenance';
import { PdfSource, type PrintSource } from '@/import/PdfSource';
import { ScoreReview } from '@/import/ScoreReview';
import { parseMusicFile } from '@/music';
import { findCatalogueSong } from '@/repertoire';
import { hardware, studio } from '@/runtime';
import { pickDocument, type PickedDocument } from '@/runtime/documents';
import { diagnostic, displayError } from '@/runtime/errors';
import { back, Caption, Columns, confirm, ErrorNotice, Heading, Page, Section, SectionHeader, ui, useAction } from '@/screens/ui';

const formats = [
  {
    kind: 'midi', label: 'MIDI file', icon: Piano, color: 'cyan', status: 'MID or MIDI · 8 MiB max',
    description: 'Keep the timing, velocity and sustain of a performance. Choose tracks and hands before practice.',
  },
  {
    kind: 'musicxml', label: 'MusicXML score', icon: FileMusic, color: 'violetText', status: 'MusicXML, XML or MXL · 8 MiB max',
    description: 'Bring in written parts, measures and notation. Check any notes recognized from print.',
  },
  {
    kind: 'pdf', label: 'PDF sheet music', icon: FileText, color: 'blue', status: 'Printed PDF · 32 MiB max',
    description: 'Preview the pages and pair desktop exports or use your own recognition host. No handwriting.',
  },
  {
    kind: 'audio', label: 'Audio recording', icon: AudioLines, color: 'amber', status: '16-bit PCM WAV · 8–48 kHz · 8 MiB max',
    description: 'Experimental. Choose up to 30 seconds of one clear melody. No chords, MP3 or M4A.',
  },
] as const;

export function ImportCenter({ discover = false, forSong }: { discover?: boolean; forSong?: string }) {
  const { colors } = useTheme();
  const focused = useRef(false);
  const target = findCatalogueSong(forSong);
  const [draft, setDraft] = useState<{ song: Song; print?: PrintSource; originalMidi?: Uint8Array; rights?: RightsDraft }>();
  const [pdf, setPdf] = useState<PickedDocument>();
  const [stage, setStage] = useState<{ step: 'Choose' | 'Prepare'; text: string }>();
  const [saving, setSaving] = useState(false);
  const { busy, run, error, setError } = useAction();
  const job = useRef(0);
  const stopPreview = useRef<(() => void) | null>(null);
  const file = useRef<PickedDocument | null>(null);
  const release = useCallback(() => {
    ++job.current;
    stopPreview.current?.();
    const picked = file.current;
    file.current = null;
    try { picked?.cancel(); } catch (cause) { diagnostic('Cancelling import', cause); }
    if (!discover) {
      try { hardware.silence(); } catch (cause) { diagnostic('Silencing import', cause); }
    }
    return picked?.close().catch(cause => {
      diagnostic('Clearing staged document', cause);
      setError('Temporary score cleanup failed. Reopen KeyFlow to clear its cache.');
    });
  }, [discover, setError]);
  useEffect(() => () => { void release(); }, [release]);
  useFocusEffect(useCallback(() => {
    focused.current = true;
    return () => { focused.current = false; };
  }, []));

  const discard = useCallback(() => {
    if (saving) return;
    stopPreview.current?.();
    function clear() {
      setDraft(undefined);
      setPdf(undefined);
      setStage(undefined);
      setError(null);
      void release();
    }
    if (draft) confirm('Discard this import?', 'The draft and its corrections will be lost. Your original stays intact.', 'Discard', clear, true);
    else if (pdf || busy) clear();
    else back();
  }, [busy, draft, pdf, release, saving, setError]);
  useFocusEffect(useCallback(() => {
    if (discover && !draft && !busy) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { discard(); return true; });
    return () => listener.remove();
  }, [busy, discard, discover, draft]));

  function choose({ kind, label }: typeof formats[number]) {
    void run(async () => {
      const ticket = ++job.current;
      setStage({ step: 'Choose', text: `Choose a file on this device: ${label}` });
      try {
        const picked = await pickDocument(kind);
        if (!picked) return;
        if (job.current !== ticket) return picked.close();
        if (kind === 'pdf') {
          file.current = picked;
          setPdf(picked);
          return;
        }
        setStage({ step: 'Prepare', text: `Reading ${picked.name}…` });
        file.current = picked;
        let bytes: Uint8Array;
        try {
          bytes = await picked.bytes();
        } catch (cause) {
          if (ticket !== job.current) return;
          throw displayError(cause, 'Could not read the selected file. Try a local copy.');
        } finally {
          if (file.current === picked) {
            file.current = null;
            await picked.close().catch(cause => {
              throw displayError(cause, 'Temporary score cleanup failed. Reopen KeyFlow to clear its cache.');
            });
          }
        }
        if (ticket !== job.current) return;
        setStage({ step: 'Prepare', text: kind === 'audio' ? 'Finding the melody in your recording…' : 'Checking notes and measures…' });
        const song = parseMusicFile({ id: picked.id, name: picked.name, bytes });
        if (kind === 'midi' && song.sourceType !== 'midi') throw new Error('Choose a valid MIDI file.');
        if (ticket === job.current) setDraft({ song, originalMidi: kind === 'midi' ? bytes : undefined });
      } finally {
        if (ticket === job.current) setStage(undefined);
      }
    });
  }
  async function save(song: Song, edits: string[]) {
    setSaving(true);
    try {
      if (song.sourceType === 'midi' && !draft?.originalMidi) throw new Error('Missing original MIDI.');
      await studio.saveSong(song, edits, draft?.originalMidi);
    } catch (cause) {
      setSaving(false);
      if (cause instanceof DuplicateMidiError) throw cause;
      throw displayError(cause, 'Could not save the piece. Check free space or try a shorter score. Your draft is still here.');
    }
    await release();
    const destination = { pathname: '/song', params: { id: song.id } } as const;
    if (discover) {
      setDraft(undefined);
      setSaving(false);
      if (focused.current) router.push(destination);
    } else router.replace(destination);
  }
  const review = draft && <ScoreReview tab={discover} initial={draft.song} initialRights={draft.rights} pdf={pdf} print={draft.print}
    onSave={save} discard={discard} saving={saving} stopPreview={stopPreview} linkTo={target?.id} />;
  if (discover) return (
    <MidiDiscovery onReady={setDraft} choose={() => choose(formats[0])} picking={busy} pickerError={error}>
      {review}
    </MidiDiscovery>
  );
  if (review) return review;
  if (pdf) return <PdfSource document={pdf} onReady={(song, print) => setDraft({ song, print })} discard={discard} />;
  const sources = formats.map((format, i) => {
    const { icon: Icon, kind, label, description, status, color } = format;
    return (
      <Reveal key={kind} delay={i * 40}>
        <ChoiceCard label={label} description={description} status={status} icon={<Icon color={colors[color]} size={24} />}
          trailing={<ChevronRight size={18} color={colors.secondary} />} disabled={busy} onPress={() => choose(format)} />
      </Reveal>
    );
  });
  return (
    <Page wide>
      <Heading title="Import your own song" onBack={discard} subtitle={target
        ? `Add an arrangement of ${target.title} that you own or have permission to use. It stays on this device.`
        : 'Choose music you own or have permission to use.'} />
      <ImportSteps current={stage?.step ?? 'Choose'} />
      <ErrorNotice error={error} />
      {stage && (
        <Section>
          <Processing stage={stage.text} />
          <Caption>You’ll be able to review and correct the notes before saving.</Caption>
          <Button label="Cancel import" variant="secondary" onPress={discard} />
        </Section>
      )}
      <Columns first={(
        <View style={ui.label}>
          <SectionHeader title="Note files" />
          {sources.slice(0, 2)}
        </View>
      )} second={(
        <View style={ui.label}>
          <SectionHeader title="Print & audio" />
          {sources.slice(2)}
        </View>
      )} />
      <View style={[ui.row, { backgroundColor: colors.surface, borderRadius: 22, padding: 14, gap: 14 }]}>
        <Phraseprint size={56} />
        <View style={[ui.grow, ui.label]}>
          <AppText variant="label" color={colors.primarySoft}>Local by default</AppText>
          <Caption>Saving a MIDI keeps a private original alongside your edited piece. Only the edited piece goes into your JSON backup. KeyFlow only uploads selected PDF page images if you approve a recognition host.</Caption>
        </View>
      </View>
    </Page>
  );
}
