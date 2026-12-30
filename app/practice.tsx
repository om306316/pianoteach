import { randomUUID } from 'expo-crypto';
import { useKeepAwake } from 'expo-keep-awake';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useShallow } from 'zustand/react/shallow';
import { audio } from '../modules/keyflow-audio';
import { academyExercise, academyLesson, isAcademyId, resolveExercise, type ResolvedExercise } from '@/academy/content';
import { courseProgress } from '@/academy/progress';
import { noteName, type PracticeSession, type Song } from '@/contracts';
import { AppText, Button, useTheme } from '@/design';
import { usbTools } from '@/dev/diagnostics';
import { Controls, octaveWindow, type ControlPage, type Display } from '@/practice/Controls';
import { MusicStand, PositionStrip } from '@/practice/MusicStand';
import { Results } from '@/practice/Results';
import { academyRun, lessonOptions, newRun, restartRun, type PlayOptions, type Run } from '@/practice/session';
import { PracticeTransport } from '@/practice/transport';
import { usePractice } from '@/practice/usePractice';
import { studio, useDevice, useStudio } from '@/runtime';
import { practiceParts } from '@/repertoire';
import { lockReason } from '@/screens/academy';
import { attempts, measureLabel } from '@/screens/model';
import { usePath } from '@/screens/pieces';
import { useLibrarySong } from '@/screens/repertoire';
import { back, Caption, ErrorNotice, Heading, messageOf, Page, ui, useAction } from '@/screens/ui';
import { PracticeStage } from '@/visuals';
import { VisualizerPreview } from '@/visuals/VisualizerPreview';
import { concertSettings, remainingContactMs } from '@/visuals/scene';
import type { KeyboardZoom } from '@/visuals/viewport';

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

function PlayingField({ song, transport, run, display, onZoom, onOctave, finishing }: Attempt & {
  song: Song; display: Display; onOctave: (low: number) => void; finishing: boolean;
  onZoom?: (zoom: KeyboardZoom) => void;
}) {
  const frame = useSyncExternalStore(transport.subscribe, transport.displaySnapshot);
  const source = useStudio(s => s.preferences.source);
  const bar = useMemo(() => measureLabel(song, frame.measure), [song, frame.measure]);
  const demo = run.options.mode === 'demo';
  const playAlong = demo && display.visualizer?.mode === 'concert' && !transport.keyboardLocked();
  const onKey = (pitch: number, down: boolean) => {
    if (frame.seekCount === transport.snapshot().seekCount) transport.touch(pitch, down, display.sound);
  };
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
      />
      <PracticeStage
        song={song} events={transport.lesson.events} snapshot={frame} range={octaveWindow(display)}
        view={display.view} labels={display.labels} keyboardSize={display.keyboardSize} feedback={transport.feedback}
        keyboardZoom={display.range === 'window' ? 'fit' : display.range} onZoom={onZoom}
        transport={transport} visualizer={display.visualizer} finishing={finishing}
        fingers={run.academy && academyLesson(run.academy.exercise.lesson)?.demo.fingers}
        onOctave={display.range === 'window' ? onOctave : undefined}
        onKey={playAlong || (!demo && source === 'touch') ? onKey : undefined}
      />
    </View>
  );
}

function useFinalImpact(transport: PracticeTransport, display: Display, finished: boolean) {
  const { motion, name } = useTheme();
  const settings = concertSettings(display.visualizer, motion, name);
  const [ended, setEnded] = useState(false);
  // Saving and detaching the input happen at completion. Only the original surface lingers.
  let remaining = 0;
  if (finished && !ended && motion !== 'reduced' && (display.view === 'tiles' || display.view === 'both')) {
    remaining = remainingContactMs(transport, settings);
  }
  useEffect(() => {
    if (remaining <= 0) return;
    const timer = setTimeout(() => setEnded(true), remaining);
    return () => clearTimeout(timer);
  }, [remaining]);
  return remaining > 0;
}

function Player({ song, run, transport, replace, display: previousDisplay }: Attempt & {
  song: Song; replace: (attempt: Attempt) => void;
}) {
  const preferences = useStudio(s => s.preferences);
  const { source } = preferences;
  const { colors } = useTheme();
  const focused = useIsFocused();
  const example = run.academy && academyLesson(run.academy.exercise.lesson)?.demo;
  const [currentDisplay, setDisplay] = useState<Display>(previousDisplay ?? {
    labels: example?.noteNames ? 'all' : 'octaves', range: preferences.keyboardZoom, low: 48, layout: 'auto',
    view: example ? (example.score ? 'both' : 'tiles') : run.view ?? preferences.style,
    keyboardSize: preferences.keyboardSize,
    sound: run.options.mode === 'demo' && preferences.sound === 'external' ? 'app' : preferences.sound,
    metronome: preferences.metronome, sustain: preferences.sustain,
  });
  const { keyboardSize, keyboardZoom, sustain } = preferences;
  // Parsing a preference update also copies the look. A zoom-only save must
  // not replace the scene and re-admit Demo contacts during a held note.
  const visualizer = useStudio(useShallow(state => state.preferences.visualizer));
  const display = { ...currentDisplay, keyboardSize, visualizer, sustain };
  useEffect(() => transport.setSustain(sustain), [transport, sustain]);
  const [controls, setControls] = useState<ControlPage | null>(null);
  const diagnostic = checks.some(check => check.song === song);
  const session = usePractice(song, run, transport, source, !diagnostic);
  const locked = useSyncExternalStore(transport.subscribe, transport.keyboardLocked);
  useEffect(() => {
    if (diagnostic && focused && source === 'midi') return usbTools?.observe(song, transport);
    return undefined;
  }, [diagnostic, focused, song, source, transport]);
  const action = useAction();
  const { active, finished, busy, pause, leave } = session;
  const finishing = useFinalImpact(transport, display, finished && focused);
  const restart = async (options: PlayOptions, settings: Display = display) => {
    const next = prepare(song, restartRun(randomUUID(), run, options));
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
  if (finished && !finishing) {
    return (
      <Results
        song={song} run={run} snapshot={transport.snapshot()} diagnostic={diagnostic}
        busy={action.busy} onBack={leave} onRestart={options => action.run(() => restart(options))}
        onProgress={() => action.run(async () => { if (await session.save()) router.dismissTo('/progress'); })}
        onCourse={destination => action.run(async () => {
          if (!await session.save()) return;
          if (destination === 'path') router.dismissTo('/learn');
          else if ('lesson' in destination) router.replace({ pathname: '/lesson', params: { id: destination.lesson } });
          else if ('edition' in destination) router.replace({ pathname: '/song', params: { id: destination.edition } });
          else router.replace({ pathname: '/practice', params: { id: destination.exercise } });
        })}
      >
        {retrySave}
        {problem}
      </Results>
    );
  }
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} pointerEvents={finishing ? 'none' : 'auto'}
      importantForAccessibility={finishing ? 'no-hide-descendants' : 'auto'}>
      {focused && <KeepAwake />}
      <MusicStand
        song={song} options={run.options} display={display} study={run.study} mic={source === 'microphone'}
        playLabel={active || finishing ? 'Pause' : run.checkpoint || transport.phase() === 'PAUSED' ? 'Resume' : 'Play'}
        busy={busy || action.busy} onBack={leave}
        onPlay={() => active ? pause() : session.play(display.sound, display.metronome, display.hearOtherHand)}
        onRestart={() => action.run(() => restart(run.options))}
        onSeek={diagnostic ? undefined : seconds => transport.seekBy(seconds)}
        keyboardLocked={locked} onKeyboardLock={value => transport.setKeyboardLocked(value)}
        onView={view => setDisplay({ ...display, view })}
        onVisualizerModeChange={mode => {
          if (mode !== display.visualizer.mode) {
            void action.run(() => studio.preferences({ visualizer: { ...display.visualizer, mode } }));
          }
        }}
        onMetronome={metronome => {
          transport.setClick(metronome);
          setDisplay({ ...display, metronome });
        }}
        onControls={openControls}
      />
      {(session.error || action.error || retrySave) && (
        <ScrollView style={{ flexGrow: 0, maxHeight: '25%' }}>{problem}{retrySave}</ScrollView>
      )}
      <PlayingField song={song} run={run} transport={transport} display={display} finishing={finishing}
        onZoom={diagnostic ? undefined : range => void action.run(async () => {
          if (range !== keyboardZoom) await studio.preferences({ keyboardZoom: range });
          setDisplay(previous => ({ ...previous, range }));
        })}
        onOctave={low => setDisplay({ ...display, low })} />
      {controls && (
        <Controls page={controls} initial={run.options} display={display} song={song} mic={source === 'microphone'}
          graded={run.study === 'graded'}
          measure={diagnostic ? undefined : transport.snapshot().measure}
          renderPreview={settings => <VisualizerPreview settings={settings} />}
          onClose={() => setControls(null)}
          onInput={() => {
            setControls(null);
            router.push('/devices');
          }}
          onApply={async (settings, options, measure) => {
            if (run.study === 'graded' && (options || measure !== undefined)) {
              throw new Error('Use Free practice to change the exercise or jump to a different measure.');
            }
            const saveLook = settings.visualizer && settings.visualizer !== display.visualizer;
            const saveZoom = settings.range !== 'window' && settings.range !== keyboardZoom && !diagnostic
              ? settings.range : undefined;
            if (saveLook || saveZoom || settings.keyboardSize !== keyboardSize || settings.sustain !== sustain) {
              await studio.preferences({
                ...(saveLook && { visualizer: settings.visualizer }),
                ...(saveZoom && { keyboardZoom: saveZoom }),
                ...(settings.keyboardSize !== keyboardSize && { keyboardSize: settings.keyboardSize }),
                ...(settings.sustain !== sustain && { sustain: settings.sustain }),
              });
            }
            if (options) await restart(options, settings);
            else {
              if (measure !== undefined) {
                if (!await pause()) throw new Error('Save the current run before moving.');
                transport.seekMeasure(measure);
              }
              setDisplay(settings);
            }
            setControls(null);
          }} />
      )}
    </SafeAreaView>
  );
}

function Selection({ song, params, last, exercise }: {
  song: Song; params: unknown; last?: PracticeSession; exercise?: ResolvedExercise;
}) {
  const [state, setState] = useState<Attempt | string>(() => {
    try {
      if (exercise) return prepare(song, academyRun(randomUUID(), exercise, params, last));
      const check = checks.find(item => item.song === song);
      if (check) {
        const status = useDevice.getState().status;
        if (useStudio.getState().preferences.source !== 'midi' || status.connected?.transport !== 'usb' ||
          status.microphone || status.simulation) throw new Error('Connect a USB MIDI port to start this check.');
        return { ...prepare(song, { id: randomUUID(), options: check.options }),
          display: { labels: 'octaves', range: 'full', low: 36, layout: 'auto', view: 'tiles', sound: 'silent',
            keyboardSize: useStudio.getState().preferences.keyboardSize, metronome: false, sustain: false } };
      }
      const run = newRun(randomUUID(), params, useStudio.getState().preferences, last);
      const { parts, handInfo } = practiceParts(song);
      if (!parts.includes(run.options.hand ?? 'both')) {
        throw new Error(handInfo ?? 'This part is not available for this piece.');
      }
      return prepare(song, run);
    } catch (cause) {
      return messageOf(cause);
    }
  });
  if (typeof state === 'string') return <Page><Heading title="Check selection" onBack={back} /><ErrorNotice error={state} /></Page>;
  return <Player key={state.run.id} {...state} song={song} replace={setState} />;
}

function AcademySelection({ id, params }: { id: string; params: unknown }) {
  const [entry] = useState(() => {
    try {
      const exercise = academyExercise(id);
      if (!exercise) throw new Error('Select an exercise in the Academy.');
      const path = courseProgress(useStudio.getState().sessions);
      const lesson = academyLesson(exercise.lesson)!;
      if (!path.available.has(lesson.id)) throw new Error(lockReason(lesson, path));
      return { resolved: resolveExercise(id), last: path.latest.get(id) };
    } catch (cause) {
      return messageOf(cause);
    }
  });
  if (typeof entry === 'string') return (
    <Page>
      <Heading title="Exercise unavailable" onBack={back} />
      <ErrorNotice error={entry} />
      <Button label="Open Academy" onPress={() => router.dismissTo('/learn')} />
    </Page>
  );
  return <Selection song={entry.resolved.song} params={params} last={entry.last} exercise={entry.resolved} />;
}

function LibraryPractice() {
  const params = useLocalSearchParams();
  const { song, loading, error } = useLibrarySong(typeof params.id === 'string' ? params.id : undefined);
  const { latest, locked } = usePath();
  if (__DEV__) {
    const check = checks.find(item => item.id === params.usbCheck);
    if (check) return <Selection key={check.song.id} song={check.song} params={params} />;
  }
  if (!song && (loading || error)) {
    return (
      <Page>
        <Heading title={loading ? 'Opening arrangement' : 'Practice unavailable'} onBack={back} />
        {loading ? <Caption>Preparing the notes.</Caption> : <ErrorNotice error={error} />}
      </Page>
    );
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

export default function Practice() {
  const params = useLocalSearchParams();
  return typeof params.id === 'string' && isAcademyId(params.id)
    ? <AcademySelection key={JSON.stringify(params)} id={params.id} params={params} />
    : <LibraryPractice />;
}
