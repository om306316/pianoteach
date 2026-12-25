import { randomUUID } from 'expo-crypto';
import { useKeepAwake } from 'expo-keep-awake';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { audio } from '../modules/keyflow-audio';
import { noteName, type PracticeSession, type Song } from '@/contracts';
import { AppText, Button, useTheme } from '@/design';
import { usbTools } from '@/dev/diagnostics';
import { Controls, visibleRange, type ControlPage, type Display } from '@/practice/Controls';
import { MusicStand, PositionStrip } from '@/practice/MusicStand';
import { Results } from '@/practice/Results';
import { lessonOptions, newRun, type PlayOptions, type Run } from '@/practice/session';
import { PracticeTransport } from '@/practice/transport';
import { usePractice } from '@/practice/usePractice';
import { useDevice, useStudio } from '@/runtime';
import { attempts, measureLabel } from '@/screens/model';
import { usePath } from '@/screens/pieces';
import { back, Caption, ErrorNotice, Heading, messageOf, Page, ui, useAction } from '@/screens/ui';
import { PracticeStage } from '@/visuals';

const checks = usbTools?.studies ?? [];

interface Attempt {
  run: Run;
  transport: PracticeTransport;
  display?: Display;
}

function prepare(song: Song, run: Run): Attempt {
  const { latencyMs } = useStudio.getState().preferences;
  return { run, transport: new PracticeTransport(song, lessonOptions(run, latencyMs), audio) };
}

function KeepAwake() {
  useKeepAwake();
  return null;
}

function PlayingField({ song, transport, run, display, onOctave }: Attempt & {
  song: Song; display: Display; onOctave: (low: number) => void;
}) {
  const frame = useSyncExternalStore(transport.subscribe, transport.snapshot);
  const source = useStudio(s => s.preferences.source);
  const range = useMemo(() => visibleRange(display), [display]);
  const bar = useMemo(() => measureLabel(song, frame.measure), [song, frame.measure]);
  const demo = run.options.mode === 'demo';
  const mic = !demo && source === 'microphone';
  const reading = mic && transport.running() && transport.microphoneReading;
  return (
    <View style={ui.grow}>
      <PositionStrip
        bar={bar} beat={transport.beatInBar(frame)} tempo={Math.round(frame.tempo)}
        active={transport.running()} progress={frame.progress}
        accuracy={!demo && attempts(frame.metrics) > 0 ? Math.round(frame.metrics.accuracy) : undefined}
        loop={run.options.loop ? frame.iteration : undefined}
        mic={mic} reading={reading ? `${noteName(reading.pitch)} · ${Math.round(100 * reading.confidence)}% confidence` : undefined}
        low={display.range === 'window' ? display.low : undefined} onOctave={onOctave}
      />
      <PracticeStage
        song={song} events={transport.lesson.events} snapshot={frame} range={range}
        view={display.view} labels={display.labels} feedback={transport.feedback}
        onKey={!demo && source === 'touch' ? transport.touch : undefined}
      />
    </View>
  );
}

function Player({ song, run, transport, replace, display: previousDisplay }: Attempt & {
  song: Song; replace: (attempt: Attempt) => void;
}) {
  const preferences = useStudio(s => s.preferences);
  const { source } = preferences;
  const { colors } = useTheme();
  const focused = useIsFocused();
  const [display, setDisplay] = useState<Display>(previousDisplay ?? {
    labels: 'octaves', range: 'fit', low: 48, layout: 'auto', view: run.view ?? preferences.style,
    sound: run.options.mode === 'demo' && preferences.sound === 'external' ? 'app' : preferences.sound,
    metronome: preferences.metronome,
  });
  const [controls, setControls] = useState<ControlPage | null>(null);
  const diagnostic = checks.some(check => check.song === song);
  const session = usePractice(song, run, transport, source, !diagnostic);
  useEffect(() => {
    if (diagnostic && focused && source === 'midi') return usbTools?.observe(song, transport);
    return undefined;
  }, [diagnostic, focused, song, source, transport]);
  const action = useAction();
  const { active, finished, busy, pause, leave } = session;
  const restart = async (options: PlayOptions, settings = display) => {
    const next = prepare(song, { id: randomUUID(), options: { ...options, startIndex: 0 } });
    if (!await pause()) throw new Error('Save the current run before starting again.');
    replace({ ...next, display: settings });
  };
  const retrySave = session.saveError && (
    <View style={[ui.wrap, { paddingHorizontal: 12 }]}>
      <AppText style={ui.cell} variant="label" color={colors.coral}>Progress not saved.</AppText>
      <Button label="Retry save" variant="secondary" onPress={() => void session.save()} />
    </View>
  );
  const problem = <ErrorNotice error={session.error ?? action.error} />;
  function openControls(page: ControlPage) {
    void pause();
    setControls(page);
  }
  if (finished) {
    return (
      <Results
        song={song} run={run} snapshot={transport.snapshot()} diagnostic={diagnostic}
        busy={action.busy} onBack={leave} onRestart={options => action.run(() => restart(options))}
        onProgress={() => action.run(async () => { if (await session.save()) router.dismissTo('/progress'); })}
      >
        {retrySave}
        {problem}
      </Results>
    );
  }
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      {focused && <KeepAwake />}
      <MusicStand
        song={song} options={run.options} display={display} mic={source === 'microphone'}
        playLabel={active ? 'Pause' : run.checkpoint || transport.phase() === 'PAUSED' ? 'Resume' : 'Play'}
        busy={busy || action.busy} onBack={leave}
        onPlay={() => active ? pause() : session.play(display.sound, display.metronome)}
        onRestart={() => action.run(() => restart(run.options))}
        onView={view => setDisplay({ ...display, view })}
        onMetronome={metronome => {
          transport.setClick(metronome);
          setDisplay({ ...display, metronome });
        }}
        onControls={openControls}
      />
      {(session.error || action.error || retrySave) && (
        <ScrollView style={{ flexGrow: 0, maxHeight: '25%' }}>{problem}{retrySave}</ScrollView>
      )}
      <PlayingField song={song} run={run} transport={transport} display={display}
        onOctave={low => setDisplay({ ...display, low })} />
      {controls && (
        <Controls page={controls} initial={run.options} display={display} song={song} mic={source === 'microphone'}
          onClose={() => setControls(null)}
          onInput={() => {
            setControls(null);
            router.push('/devices');
          }}
          onApply={async (settings, options) => {
            if (options) await restart(options, settings);
            else setDisplay(settings);
            setControls(null);
          }} />
      )}
    </SafeAreaView>
  );
}

function Selection({ song, params, last }: { song: Song; params: unknown; last?: PracticeSession }) {
  const [state, setState] = useState<Attempt | string>(() => {
    try {
      const check = checks.find(item => item.song === song);
      if (check) {
        const status = useDevice.getState().status;
        if (useStudio.getState().preferences.source !== 'midi' || status.connected?.transport !== 'usb' ||
          status.microphone || status.simulation) throw new Error('Connect a USB MIDI port to start this check.');
        return { ...prepare(song, { id: randomUUID(), options: check.options }),
          display: { labels: 'octaves', range: 'full', low: 36, layout: 'auto', view: 'tiles', sound: 'silent', metronome: false } };
      }
      return prepare(song, newRun(randomUUID(), params, useStudio.getState().preferences, last));
    } catch (cause) {
      return messageOf(cause);
    }
  });
  if (typeof state === 'string') return <Page><Heading title="Check selection" onBack={back} /><ErrorNotice error={state} /></Page>;
  return <Player key={state.run.id} {...state} song={song} replace={setState} />;
}

export default function Practice() {
  const params = useLocalSearchParams();
  const song = useStudio(s => s.songs.find(item => item.id === params.id));
  const { latest, locked } = usePath();
  if (__DEV__) {
    const check = checks.find(item => item.id === params.usbCheck);
    if (check) return <Selection key={check.song.id} song={check.song} params={params} />;
  }
  if (!song || song.metadata.recognition === 'review' || (params.mode !== 'demo' && locked.has(song.id))) {
    return (
      <Page>
        <Heading title="Practice unavailable" onBack={back} />
        <Caption>{!song ? 'Select a piece in your library.' : locked.has(song.id)
          ? 'Finish the previous lesson first.' : 'Review the interpreted notes before practicing.'}</Caption>
        <Button label="Open library" onPress={() => router.dismissTo('/library')} />
      </Page>
    );
  }
  return <Selection key={song.id} song={song} params={params} last={latest.get(song.id)} />;
}
