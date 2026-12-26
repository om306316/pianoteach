import { useLayoutEffect, useMemo, useState } from 'react';
import { PanResponder, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import type { LessonEvent, LessonSnapshot, Preferences, Song, SongNote, VisualizerPreferences } from '../contracts';
import { noteName } from '../contracts/music';
import { AppText, useTheme } from '../design';
import type { PracticeFeedback, PracticeTransport } from '../practice/transport';
import { Keyboard } from './Keyboard';
import { ScorePane } from './ScoreView';
import { Tiles } from './Tiles';
import { fitRange, pianoCamera, pianoGeometry, stageLayout, type KeyLabels, type OnKey, type PianoRange } from './piano';
import { concertSettings, runwayStride } from './scene';
import { makeTimeline } from './timeline';
import { usePlayhead } from './usePlayhead';
import { useStrike } from './useStrike';

export interface PracticeStageProps {
  song: Song;
  events: readonly LessonEvent[];
  snapshot: LessonSnapshot;
  feedback?: PracticeFeedback;
  transport?: PracticeTransport;
  visualizer?: VisualizerPreferences;
  finishing?: boolean;
  embeddedPreview?: boolean;
  view: Preferences['style'];
  range?: PianoRange;
  onOctave?: (low: number) => void;
  labels?: KeyLabels;
  onKey?: OnKey;
  active?: readonly number[];
}

function describe(notes: readonly SongNote[], low: number, high: number) {
  return (['left', 'right', undefined] as const).flatMap(hand => {
    const pitches = notes.filter(n => n.hand === hand).map(n => n.midiNote);
    if (!pitches.length) return [];
    const names = [...new Set(pitches)].map(n => `${n < low ? '←' : n > high ? '→' : ''}${noteName(n)}`);
    return `${hand === 'left' ? 'L ' : hand === 'right' ? 'R ' : ''}${names.join(' ')}`;
  }).join(' · ');
}

function prompt(snapshot: LessonSnapshot, targets: readonly SongNote[], low: number, high: number) {
  const names = describe(targets, low, high);
  const { phase, matched, wrong, holdProgress } = snapshot;
  if (phase === 'COMPLETED') return 'Complete';
  if (phase === 'PAUSED') return names ? `Paused · ${names}` : 'Paused';
  if (phase === 'COUNTDOWN') return `Count in ${Math.ceil(snapshot.boundaryBeat - snapshot.beat)} · ${names}`;
  if (wrong.length) return `Played ${wrong.map(noteName).join(' ')} · try ${names}`;
  const missing = targets.filter(n => !matched.includes(n.midiNote));
  if (matched.length && missing.length) {
    const count = new Set(targets.map(n => n.midiNote)).size;
    return `${matched.length} of ${count} · add ${describe(missing, low, high)}`;
  }
  if (phase === 'CORRECT') return names ? `Next · ${names}` : 'Correct';
  if (holdProgress !== undefined && matched.length) return `Hold ${names}`;
  return names ? `Play ${names}` : 'Ready';
}

export function PracticeStage({
  song, events, snapshot, feedback, transport, visualizer, finishing = false,
  view, range, onOctave, labels = 'octaves', onKey, active = [], embeddedPreview,
}: PracticeStageProps) {
  const { colors, motion, type, name } = useTheme();
  const { fontScale } = useWindowDimensions();
  const [field, setField] = useState({ width: 0, height: 0 });
  const layout = stageLayout(view, field.width, field.height);
  const { keyboard, tiles, score } = layout;
  const timeline = useMemo(() => makeTimeline(song, events), [song, events]);
  const touch = !!onKey;
  const [first, last] = useMemo(
    () => range ?? fitRange(timeline.notes, keyboard.width, touch),
    [range, timeline, keyboard.width, touch],
  );
  const geometry = useMemo(
    () => pianoGeometry([first, last], keyboard.width, keyboard.height),
    [first, last, keyboard.width, keyboard.height],
  );
  const { low, high } = geometry;
  const pan = useMemo(() => onOctave && PanResponder.create({
    onMoveShouldSetPanResponder: (_, { dx, dy }) => Math.abs(dx) > 16 && Math.abs(dx) > 2 * Math.abs(dy),
    onPanResponderRelease: (_, { dx }) => {
      if (Math.abs(dx) < 36) return;
      const next = Math.min(108, Math.max(0, low - Math.sign(dx) * 12));
      if (next !== low) onOctave(next);
    },
  }).panHandlers, [low, onOctave]);
  const settings = concertSettings(visualizer, motion, name);
  const camera = useMemo(() => motion === 'full' && name === 'midnight' && geometry.width && geometry.height
    ? pianoCamera(geometry, tiles?.height ?? 0, settings) : undefined,
  [motion, name, geometry, tiles?.height, settings]);
  const ambient = !settings && motion === 'full' && name === 'midnight' &&
    visualizer?.intensity !== 0 && visualizer?.quality !== 'low';
  const { playhead, scene, sceneMs } = usePlayhead(
    snapshot, view === 'keyboard' ? 'reduced' : motion, timeline, geometry, tiles?.height ?? 0, settings, transport, finishing,
    ambient,
  );
  const { phase, current, pressed = snapshot.held, wrong, matched, holdProgress } = snapshot;
  const stopped = phase === 'PAUSED' || phase === 'COMPLETED';
  const waiting = !snapshot.moving && !stopped;
  const strike = useStrike(stopped && !finishing ? undefined : feedback);
  const holding = !stopped && phase !== 'CORRECT' && holdProgress !== undefined;
  const fraction = holding ? Math.max(0, Math.min(1, holdProgress)) : 0;
  const sustain = useSharedValue(0);
  useLayoutEffect(() => { sustain.set(fraction); }, [sustain, fraction]);
  const target = phase === 'COMPLETED' ? null : current;
  const targets = useMemo(() => (target?.notes ?? []).map(note => timeline.byId.get(note.id) ?? note), [target, timeline]);
  const next = view === 'keyboard' && events[snapshot.index + 1]?.notes.map(note => timeline.byId.get(note.id) ?? note);
  const cue = prompt(snapshot, targets, low, high);
  const spokenCue = cue.replace(/\bL /g, 'Left ').replace(/\bR /g, 'Right ').replaceAll('#', ' sharp ');
  const rangeLabel = `${noteName(low)}–${noteName(high)}`;
  const wide = field.width >= 720 && fontScale < 1.5;
  const variant = wide ? 'title' : 'label';
  const lines = wide ? 1 : 2;
  // A longer error or chord prompt must not resize the piano under held touches.
  const cueHeight = Math.max(wide ? 52 : 44, Math.ceil(type[variant].lineHeight * lines * fontScale) + 8);
  const ink = wrong.length ? colors.coral : holding || matched.length ? colors.blue :
    phase === 'CORRECT' ? colors.primary : waiting ? colors.amber : colors.text;
  const hasSpace = field.width > 0 && field.height > 0;
  return (
    <View style={[styles.stage, { backgroundColor: colors.bg }]}>
      {!embeddedPreview && <View {...pan} style={[styles.cue, { backgroundColor: colors.surface, minHeight: cueHeight }]}>
        <View style={[styles.signal, { backgroundColor: ink }]} />
        <AppText
          variant={variant}
          accessibilityLiveRegion="polite"
          accessibilityLabel={`Measure ${snapshot.measure}. ${spokenCue}. Keyboard ${rangeLabel}`}
          numberOfLines={lines}
          color={ink}
          style={styles.cueText}
        >
          {cue}
        </AppText>
        {field.width >= 284 * fontScale && (
          <AppText variant={wide ? 'label' : 'caption'} color={colors.secondary} style={styles.range}>
            {rangeLabel}{wide && ` · ${high - low + 1} keys`}
          </AppText>
        )}
        {holding && (
          <View
            testID="hold-progress"
            style={[styles.hold, { backgroundColor: colors.blue, width: `${fraction * 100}%` }]}
          />
        )}
      </View>}
      <View
        testID="practice-stage"
        style={styles.stage}
        onLayout={({ nativeEvent: { layout: { width, height } } }) => setField({ width, height })}
      >
        {hasSpace && score && (
          <View style={[styles.panel, score]}>
            <ScorePane
              timeline={timeline} width={score.width} height={score.height}
              beat={snapshot.beat} playhead={playhead} targetBeat={current?.startBeat}
            />
          </View>
        )}
        {hasSpace && tiles && (phase !== 'COMPLETED' || finishing) && (
          <View {...pan} testID="tile-runway" accessible accessibilityLabel="Falling notes" style={[styles.panel, tiles]}>
            <Tiles
              geometry={geometry} camera={camera} timeline={timeline} height={tiles.height}
              windowBeat={Math.floor(snapshot.beat / runwayStride) * runwayStride}
              fixedBeat={snapshot.moving ? undefined : snapshot.beat} playhead={playhead}
              learnClock={ambient ? sceneMs : undefined}
              current={target} waiting={waiting} matched={matched} strike={strike} scene={scene}
              sustain={holding && matched.length ? sustain : undefined}
            />
          </View>
        )}
        {hasSpace && view === 'keyboard' && keyboard.top > 0 && (
          <View style={[styles.chord, { height: keyboard.top }]}>
            <AppText variant={wide ? 'display' : 'title'} numberOfLines={1}>
              {describe(targets, low, high) || cue}
            </AppText>
            {next && <AppText variant={wide ? 'heading' : 'caption'} numberOfLines={1} color={colors.secondary}>Next · {describe(next, low, high)}</AppText>}
          </View>
        )}
        {hasSpace && (
          <View testID="keyboard-panel" style={[styles.panel, keyboard]}>
            <Keyboard
              key={`${song.id}:${view}`}
              geometry={geometry} camera={camera} labels={labels} targets={targets} waiting={waiting}
              active={stopped ? [] : [...pressed, ...active]} strokes={transport?.keyStrokes}
              matched={stopped ? [] : matched} wrong={stopped ? [] : wrong}
              strike={strike} scene={scene}
              onKey={stopped ? undefined : onKey}
            />
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, overflow: 'hidden' },
  panel: { position: 'absolute', overflow: 'hidden' },
  cue: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 4 },
  signal: { width: 4, height: 20, borderRadius: 2 },
  cueText: { flex: 1, fontVariant: ['tabular-nums'] },
  range: { fontVariant: ['tabular-nums'] },
  hold: { position: 'absolute', bottom: 0, left: 0, height: 4 },
  chord: { alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 12, overflow: 'hidden' },
});
