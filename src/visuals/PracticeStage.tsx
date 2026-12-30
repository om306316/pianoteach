import { useLayoutEffect, useMemo, useState } from 'react';
import { PanResponder, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import type { LessonEvent, LessonSnapshot, Preferences, Song, SongNote, VisualizerPreferences } from '../contracts';
import { noteName } from '../contracts/music';
import { AppText, useTheme } from '../design';
import type { PracticeFeedback, PracticeTransport } from '../practice/transport';
import { EdgeCues } from './EdgeCues';
import { Keyboard } from './Keyboard';
import { NotationNotices, ScorePane } from './ScoreView';
import { Tiles } from './Tiles';
import { naturalCount, pianoCamera, pianoGeometry, stageLayout, type KeyLabels, type OnKey, type PianoRange } from './piano';
import { concertSettings, learnContact } from './scene';
import { makeScoreTimeline, makeTimeline, measureLabel } from './timeline';
import { usePlayhead } from './usePlayhead';
import { useStrike } from './useStrike';
import { useViewport } from './useViewport';
import type { KeyboardZoom } from './viewport';
import { ZoomBar } from './ZoomBar';

// The score owns lever/impact history across every MIDI pitch. The camera
// projects that history into the current picture, never back into the clock.
const scoreKeys = pianoGeometry([0, 127], naturalCount, 1);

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
  keyboardSize?: Preferences['keyboardSize'];
  keyboardZoom?: KeyboardZoom;
  onZoom?: (zoom: KeyboardZoom) => void;
  range?: PianoRange;
  onOctave?: (low: number) => void;
  labels?: KeyLabels;
  fingers?: boolean;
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
  if (snapshot.releaseDue?.length) return `Release ${snapshot.releaseDue.map(noteName).join(' ')}`;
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
  view, keyboardSize = 'medium', keyboardZoom = 'fit', onZoom, range, onOctave,
  labels = 'octaves', fingers, onKey, active = [], embeddedPreview,
}: PracticeStageProps) {
  const { colors, motion, type, name } = useTheme();
  const { fontScale } = useWindowDimensions();
  const [field, setField] = useState({ width: 0, height: 0 });
  const { keyboard, tiles, score } = stageLayout(view, field.width, field.height, keyboardSize);
  const timeline = useMemo(() => makeTimeline(song, events), [song, events]);
  const estimate = !!score && song.sourceType === 'midi' && !!song.metadata.midi;
  const sheet = useMemo(() => estimate ? makeScoreTimeline(song, events) : undefined, [estimate, song, events]);
  const touch = !!onKey && !transport?.demo;
  const settings = concertSettings(visualizer, motion, name);
  const contactSettings = useMemo(() => settings ?? (transport && motion === 'full' && name === 'midnight'
    ? learnContact(visualizer) : undefined), [settings, visualizer, transport, motion, name]);
  const { width, height } = keyboard;
  const camera = useMemo(() => motion === 'full' && name === 'midnight' && width && height
    ? pianoCamera({ width, height }) : undefined, [motion, name, width, height]);
  const ambient = !settings && motion === 'full' && name === 'midnight' &&
    visualizer?.intensity !== 0 && visualizer?.quality !== 'low';
  const { playhead, positionMs, windowPosition, rate, voices, muted, scene: source, sceneMs, travel } = usePlayhead(
    snapshot, motion, timeline, scoreKeys, tiles?.height ?? 0, contactSettings, transport, finishing,
    ambient,
  );
  const viewport = useViewport({
    song, timeline, snapshot, position: windowPosition, positionMs, rate, demo: !!transport?.demo,
    keyboard, runway: tiles?.height ?? 0, zoom: keyboardZoom,
    size: keyboardSize, touch, held: active.length > 0, motion, range, contact: source,
  });
  const { geometry, projection, scene: contact, range: [low, high], adjust, manual } = viewport;
  const pan = useMemo(() => (onOctave || onZoom) && PanResponder.create({
    onMoveShouldSetPanResponder: (_, { dx, dy }) => Math.abs(dx) > 16 && Math.abs(dx) > 2 * Math.abs(dy),
    onPanResponderRelease: (_, { dx }) => {
      if (Math.abs(dx) < 36) return;
      if (onOctave && !manual) {
        const next = Math.min(108, Math.max(0, low - Math.sign(dx) * 12));
        if (next !== low) onOctave(next);
      } else adjust(dx > 0 ? 'lower' : 'higher');
    },
  }).panHandlers, [low, onOctave, onZoom, manual, adjust]);
  const scene = settings ? contact : undefined;
  const { phase, current, pressed = snapshot.held, wrong, matched, holdProgress } = snapshot;
  const stopped = phase === 'PAUSED' || phase === 'COMPLETED';
  const waiting = !snapshot.moving && !stopped;
  const strike = useStrike(stopped && !finishing ? undefined : feedback, sceneMs);
  const holding = !stopped && phase !== 'CORRECT' && holdProgress !== undefined;
  const fraction = holding ? Math.max(0, Math.min(1, holdProgress)) : 0;
  const sustain = useSharedValue(0);
  useLayoutEffect(() => { sustain.set(fraction); }, [sustain, fraction]);
  const target = phase === 'COMPLETED' ? null : current;
  const targets = useMemo(() => (target?.notes ?? []).map(note => timeline.byId.get(note.id) ?? note), [target, timeline]);
  const next = view === 'keyboard' && events[snapshot.index + 1]?.notes.map(note => timeline.byId.get(note.id) ?? note);
  const fingering = fingers && !stopped && !snapshot.releaseDue && target?.notes.every(n => n.fingering)
    ? target.notes.map(n => n.fingering).join(' ') : undefined;
  const cue = prompt(snapshot, targets, low, high) + (fingering ? ` · Finger ${fingering}` : '');
  const spokenCue = cue.replace(/\bL /g, 'Left ').replace(/\bR /g, 'Right ').replaceAll('#', ' sharp ');
  const rangeLabel = `${noteName(low)}–${noteName(high)}`;
  const wide = !embeddedPreview && field.width >= 720 && fontScale < 1.5;
  const variant = wide ? 'title' : 'label';
  const lines = wide ? 1 : 2;
  // Reserve both edges even when empty. A cue changing size must never
  // uncover a falling note or resize the keyboard under a held finger.
  const side = wide ? Math.min(204, Math.floor(field.width * 0.22)) : 0;
  const controlsWidth = field.width - 2 * side;
  const edgeLines = type.caption.lineHeight + (wide ? type.label.lineHeight : 0);
  const edgeHeight = Math.ceil(edgeLines * fontScale) + 8;
  const cueHeight = Math.max(onZoom ? 56 : 44, Math.ceil(type[variant].lineHeight * lines * fontScale) + 8,
    wide ? edgeHeight + 8 : 0);
  const ink = wrong.length ? colors.coral : holding || matched.length ? colors.blue :
    phase === 'CORRECT' ? colors.primary : waiting ? colors.amber : colors.text;
  const hasSpace = field.width > 0 && field.height > 0;
  return (
    <View style={[styles.stage, { backgroundColor: colors.bg }]}>
      {(!embeddedPreview || transport?.demo) && <View testID="practice-cue" style={[styles.header, { backgroundColor: colors.surface }]}>
        {!embeddedPreview && (
          <View style={[styles.cue, { height: cueHeight, paddingHorizontal: side || 16 }]}>
            <View style={[styles.signal, { backgroundColor: ink }]} />
            <View {...pan} style={styles.cueText}>
              <AppText
                variant={variant}
                accessibilityLiveRegion="polite"
                accessibilityLabel={`Measure ${measureLabel(song, snapshot.measure)}. ${spokenCue}. Keyboard ${rangeLabel}`}
                numberOfLines={lines}
                color={ink}
                style={styles.range}
              >
                {cue}
              </AppText>
            </View>
            {onZoom ? (
              <ZoomBar width={controlsWidth} frame={viewport.frame} rangeLabel={rangeLabel} zoom={keyboardZoom}
                manual={manual} delayed={viewport.delayed} adjust={adjust} onZoom={onZoom} low={low} onOctave={onOctave} />
            ) : controlsWidth >= 284 * fontScale && (
              <AppText variant={wide ? 'label' : 'caption'} color={colors.secondary} style={styles.range}>
                {rangeLabel}{wide && ` · ${high - low + 1} keys`}
              </AppText>
            )}
          </View>
        )}
        <EdgeCues cues={viewport.cues} frame={viewport.frame} from={viewport.from} pose={viewport.pose}
          side={side} height={wide ? cueHeight : edgeHeight} />
        {!embeddedPreview && holding && (
          <View
            testID="hold-progress"
            style={[styles.hold, { backgroundColor: colors.blue, width: `${fraction * 100}%` }]}
          />
        )}
      </View>}
      {sheet && <NotationNotices warnings={sheet.notationWarnings} compact />}
      <View
        testID="practice-stage"
        style={styles.stage}
        onLayout={({ nativeEvent: { layout: { width, height } } }) => setField({ width, height })}
      >
        {hasSpace && score && (
          <View style={[styles.panel, score]}>
            <ScorePane
              timeline={sheet ?? timeline} width={score.width} height={score.height} estimated={song.sourceType === 'midi'}
              beat={snapshot.beat} playhead={playhead} targetBeat={current?.startBeat}
            />
          </View>
        )}
        {hasSpace && tiles && (phase !== 'COMPLETED' || finishing) && (
          <View {...pan} testID="tile-runway" accessible accessibilityLabel="Falling notes" style={[styles.panel, tiles]}>
            <Tiles
              geometry={geometry} camera={camera} projection={projection} timeline={timeline} height={tiles.height}
              playhead={playhead} positionMs={positionMs} muted={muted} contact={contact} voices={voices}
              learnClock={ambient ? sceneMs : undefined}
              current={target} waiting={waiting} matched={matched} strike={strike} scene={scene}
              sustain={holding && matched.length ? sustain : undefined}
            />
          </View>
        )}
        {hasSpace && view === 'keyboard' && keyboard.top >= type[wide ? 'display' : 'title'].lineHeight * fontScale && (
          <View style={[styles.chord, { height: keyboard.top }]}>
            <AppText variant={wide ? 'display' : 'title'} numberOfLines={1}>
              {describe(targets, low, high) || cue}
            </AppText>
            {next && keyboard.top >= (type[wide ? 'display' : 'title'].lineHeight + type[wide ? 'heading' : 'caption'].lineHeight) * fontScale + 6 &&
              <AppText variant={wide ? 'heading' : 'caption'} numberOfLines={1} color={colors.secondary}>Next · {describe(next, low, high)}</AppText>}
          </View>
        )}
        {hasSpace && (
          <View testID="keyboard-panel" style={[styles.panel, keyboard]}>
            <Keyboard
              key={`${song.id}:${view}:${snapshot.seekCount ?? 0}`}
              geometry={geometry} camera={camera} projection={projection} onTouching={viewport.onTouching}
              labels={labels} targets={targets} waiting={waiting}
              active={stopped && !transport?.demo ? [] : [...pressed, ...active]} strokes={transport?.keyStrokes} travel={travel}
              matched={stopped ? [] : matched} wrong={stopped ? [] : wrong}
              strike={strike} scene={scene}
              paused={phase === 'PAUSED'}
              onKey={transport?.demo ? phase === 'IDLE' || phase === 'COMPLETED' ? undefined : onKey
                : stopped ? undefined : onKey}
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
  header: { overflow: 'hidden' },
  cue: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  signal: { width: 4, height: 20, borderRadius: 2 },
  cueText: { flex: 1 },
  range: { fontVariant: ['tabular-nums'] },
  hold: { position: 'absolute', bottom: 0, left: 0, height: 4 },
  chord: { alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 12, overflow: 'hidden' },
});
