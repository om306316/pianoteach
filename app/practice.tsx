import { randomUUID } from 'expo-crypto';
import { useKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { ArrowLeft, PanelsTopLeft, Pause, Play, RotateCcw, SlidersHorizontal } from 'lucide-react-native';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { audio } from '../modules/keyflow-audio';
import { noteName, type PracticeSession, type Song } from '@/contracts';
import { AppText, Button, Card, useTheme } from '@/design';
import { Controls, modes, visibleRange, type Display } from '@/practice/Controls';
import { lessonOptions, newRun, type PlayOptions, type Run } from '@/practice/session';
import { PracticeTransport } from '@/practice/transport';
import { usePractice } from '@/practice/usePractice';
import { useStudio } from '@/runtime';
import { attempts, measureLabel, timeLabel, views } from '@/screens/model';
import { DeviceLink, SkillBar, usePath } from '@/screens/pieces';
import { back, Caption, ErrorNotice, Heading, IconAction, messageOf, Meter, Page, ui, useAction } from '@/screens/ui';
import { PracticeStage } from '@/visuals';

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

function PlayingField({ song, transport, run, display }: Attempt & { song: Song; display: Display }) {
  const frame = useSyncExternalStore(transport.subscribe, transport.snapshot);
  const source = useStudio(s => s.preferences.source);
  const { colors } = useTheme();
  const range = useMemo(() => visibleRange(display), [display]);
  const bar = useMemo(() => measureLabel(song, frame.measure), [song, frame.measure]);
  const demo = run.options.mode === 'demo';
  const mic = transport.microphoneReading;
  return (
    <View style={ui.grow}>
      <View style={[ui.wrap, { paddingHorizontal: 12, paddingBottom: 5 }]}>
        <AppText variant="caption" color={colors.secondary} style={ui.numbers}>
          Bar {bar} · Beat {transport.beatInBar(frame)} · {Math.round(frame.tempo)} BPM
        </AppText>
        <AppText variant="caption" color={colors.teal} style={ui.numbers}>
          {Math.round(frame.progress * 100)}% through
          {!demo && attempts(frame.metrics) > 0 && ` · ${Math.round(frame.metrics.accuracy)}% accurate`}
        </AppText>
        {run.options.loop && <Caption>Loop {frame.iteration}</Caption>}
        {mic && transport.running() && (
          <Caption>{noteName(mic.pitch)} · {Math.round(100 * mic.confidence)}% confidence</Caption>
        )}
      </View>
      <Meter label="Practice progress" value={frame.progress} />
      <PracticeStage
        song={song} events={transport.lesson.events} snapshot={frame} range={range}
        view={display.view} labels={display.labels}
        onKey={!demo && source === 'touch' ? transport.touch : undefined}
      />
    </View>
  );
}

const nextView = { tiles: 'score', score: 'both', both: 'keyboard', keyboard: 'tiles' } as const;

function Player({ song, run, transport, replace, display: previousDisplay }: Attempt & {
  song: Song; replace: (attempt: Attempt) => void;
}) {
  const preferences = useStudio(s => s.preferences);
  const { source } = preferences;
  const { colors } = useTheme();
  const { width, height, fontScale } = useWindowDimensions();
  const compact = height < 440 && width >= 600 && fontScale < 1.5;
  const [display, setDisplay] = useState<Display>(previousDisplay ?? {
    labels: 'octaves', range: 'fit', low: 48, view: preferences.style,
    sound: run.options.mode === 'demo' && preferences.sound === 'external' ? 'app' : preferences.sound,
    metronome: preferences.metronome,
  });
  const [controls, setControls] = useState(false);
  const session = usePractice(song, run, transport, source);
  const action = useAction();
  const { active, finished, busy, pause, leave } = session;
  const demo = run.options.mode === 'demo';
  const restart = async (options: PlayOptions, settings = display) => {
    const next = prepare(song, { id: randomUUID(), options: { ...options, startIndex: 0 } });
    if (!await pause()) throw new Error('Save the current run before starting again.');
    replace({ ...next, display: settings });
  };
  const retrySave = session.saveError && (
    <View style={[ui.row, { paddingHorizontal: 12 }]}>
      <AppText style={ui.grow} variant="label" color={colors.coral}>Progress not saved.</AppText>
      <Button label="Retry save" variant="secondary" onPress={() => void session.save()} />
    </View>
  );
  const problem = <ErrorNotice error={session.error ?? action.error} />;
  if (finished) {
    const { metrics, elapsedMs } = transport.snapshot();
    const firstIssue = metrics.mistakes[0];
    return (
      <Page>
        <Heading title={demo ? 'Demo complete' : 'Practice complete'} subtitle={song.title} onBack={leave} />
        {demo ? <Caption>Listen only · no score or practice time recorded.</Caption> : (
          <Card>
            <Caption>{modes[run.options.mode]} · {timeLabel(elapsedMs)}</Caption>
            <AppText variant="display" color={colors.teal}>{Math.round(metrics.accuracy)}% accuracy</AppText>
            <AppText>{metrics.correct} correct · {metrics.wrong} wrong · {metrics.missed} missed · {metrics.extras} extra</AppText>
            {metrics.earlyReleases > 0 && <Caption>{metrics.earlyReleases} early releases · try holding until the bar clears.</Caption>}
            <SkillBar label="Left hand" hits={metrics.left} color={colors.violet} />
            <SkillBar label="Right hand" hits={metrics.right} />
            {metrics.chords.attempts > 0 && <SkillBar label="Chords" hits={metrics.chords} />}
            <SkillBar label="Timing" hits={metrics.timing} />
          </Card>
        )}
        {retrySave}
        {problem}
        {firstIssue && <Button label={`Repeat measure ${measureLabel(song, firstIssue.measure)}`}
          disabled={action.busy} onPress={() => action.run(() => restart({
            ...run.options, fromMeasure: firstIssue.measure, toMeasure: firstIssue.measure, mode: 'wait',
          }))} />}
        <Button label={demo ? 'Practice this part' : 'Play again'} disabled={action.busy}
          variant={firstIssue ? 'secondary' : 'primary'}
          onPress={() => action.run(() => restart({ ...run.options, mode: demo ? 'wait' : run.options.mode }))} />
        {!demo && <Button label="View progress" variant="secondary" busy={action.busy} onPress={() => action.run(async () => {
          if (await session.save()) router.dismissTo('/progress');
        })} />}
      </Page>
    );
  }
  const header = (
    <View style={[ui.row, compact && ui.grow]}>
      <IconAction label="Back" onPress={leave} icon={<ArrowLeft color={colors.text} />} />
      <View style={ui.grow}>
        <AppText accessibilityRole="header" variant="label" numberOfLines={1}>{song.title}</AppText>
        <AppText variant="caption" numberOfLines={1} color={colors.secondary}>
          {demo ? 'Demo · not graded' : modes[run.options.mode]}
        </AppText>
      </View>
      {!demo && <DeviceLink />}
    </View>
  );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      {active && <KeepAwake />}
      <View style={[{ paddingHorizontal: 8, paddingBottom: 6 }, compact && ui.row]}>
        {header}
        <View style={[ui.row, { justifyContent: 'space-between' }]}>
          <Button style={!compact && ui.grow} disabled={action.busy}
            label={active ? 'Pause' : run.checkpoint || transport.phase() === 'PAUSED' ? 'Resume' : 'Play'}
            busy={busy} icon={active ? <Pause size={18} color={colors.bg} /> : <Play size={18} color={colors.bg} />}
            onPress={() => active ? pause() : session.play(display.sound, display.metronome)} />
          <IconAction label="Restart" disabled={busy || action.busy} icon={<RotateCcw color={colors.text} />}
            onPress={() => action.run(() => restart(run.options))} />
          <IconAction label={`Switch to ${views[nextView[display.view]]}`} icon={<PanelsTopLeft color={colors.text} />}
            onPress={() => setDisplay({ ...display, view: nextView[display.view] })} />
          <IconAction label="Practice controls" disabled={busy || action.busy} icon={<SlidersHorizontal color={colors.text} />}
            onPress={() => { void pause(); setControls(true); }} />
        </View>
        {problem}
      </View>
      {retrySave}
      <PlayingField song={song} run={run} transport={transport} display={display} />
      {controls && (
        <Controls initial={run.options} display={display} song={song} mic={source === 'microphone'}
          onClose={() => setControls(false)}
          onApply={async (settings, options) => {
            if (options) await restart(options, settings);
            else setDisplay(settings);
            setControls(false);
          }} />
      )}
    </SafeAreaView>
  );
}

function Selection({ song, params, last }: { song: Song; params: unknown; last?: PracticeSession }) {
  const [state, setState] = useState<Attempt | string>(() => {
    try {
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
