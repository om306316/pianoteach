import { useMemo, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import type { LessonEvent, LessonSnapshot, Preferences, Song, SongNote } from '../contracts';
import { noteName } from '../contracts/music';
import { AppText, useTheme } from '../design';
import { Keyboard } from './Keyboard';
import { ScorePane } from './ScoreView';
import { Tiles } from './Tiles';
import { fitRange, pianoGeometry, stageLayout, type KeyLabels, type OnKey, type PianoRange } from './piano';
import { makeTimeline } from './timeline';
import { usePlayhead } from './usePlayhead';

export interface PracticeStageProps {
  song: Song;
  events: readonly LessonEvent[];
  snapshot: LessonSnapshot;
  view: Preferences['style'];
  range?: PianoRange;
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
  song, events, snapshot, view, range, labels = 'octaves', onKey, active = [],
}: PracticeStageProps) {
  const { colors, motion } = useTheme();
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
  const playhead = usePlayhead(snapshot, view === 'keyboard' ? 'low' : motion);
  const { phase, current, held, wrong, matched, holdProgress } = snapshot;
  const stopped = phase === 'PAUSED' || phase === 'COMPLETED';
  const waiting = !snapshot.moving && !stopped;
  const targets = phase === 'COMPLETED' ? [] : (current?.notes ?? []).map(note => timeline.byId.get(note.id) ?? note);
  const next = events[snapshot.index + 1]?.notes.map(note => timeline.byId.get(note.id) ?? note);
  const cue = prompt(snapshot, targets, low, high);
  const spokenCue = cue.replace(/\bL /g, 'Left ').replace(/\bR /g, 'Right ').replaceAll('#', ' sharp ');
  const rangeLabel = `${noteName(low)}–${noteName(high)}`;
  const wide = field.width >= 720 && fontScale < 1.5;
  const hasSpace = field.width > 0 && field.height > 0;
  return (
    <View style={[styles.stage, { backgroundColor: colors.bg }]}>
      <View style={[styles.cue, { backgroundColor: colors.raised, minHeight: 12 + (wide ? 56 : 40) * fontScale }]}>
        <AppText
          variant={wide ? 'title' : 'label'}
          accessibilityLiveRegion="polite"
          accessibilityLabel={`Measure ${snapshot.measure}. ${spokenCue}. Keyboard ${rangeLabel}`}
          numberOfLines={2}
          color={wrong.length ? colors.coral : waiting ? colors.amber : colors.text}
          style={styles.cueText}
        >
          {cue}
        </AppText>
        {field.width >= 300 && (
          <AppText variant={wide ? 'heading' : 'caption'} color={colors.secondary}>
            {rangeLabel}{wide && ` · ${high - low + 1} keys`}
          </AppText>
        )}
        {!stopped && phase !== 'CORRECT' && holdProgress !== undefined && matched.length > 0 && (
          <View
            testID="hold-progress"
            style={[styles.hold, { backgroundColor: colors.teal, width: `${Math.max(0, Math.min(1, holdProgress)) * 100}%` }]}
          />
        )}
      </View>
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
        {hasSpace && tiles && phase !== 'COMPLETED' && (
          <View testID="tile-runway" accessible accessibilityLabel="Falling notes" style={[styles.panel, tiles]}>
            <Tiles
              geometry={geometry} timeline={timeline} height={tiles.height}
              startBeat={Math.floor(snapshot.beat)} playhead={playhead}
            />
          </View>
        )}
        {hasSpace && view === 'keyboard' && keyboard.top > 0 && (
          <View style={[styles.chord, { height: keyboard.top }]}>
            <AppText variant="title" numberOfLines={1}>
              {describe(targets, low, high) || cue}
            </AppText>
            {next && <AppText variant="caption" numberOfLines={1} color={colors.secondary}>Next · {describe(next, low, high)}</AppText>}
          </View>
        )}
        {hasSpace && (
          <View testID="keyboard-panel" style={[styles.panel, keyboard]}>
            <Keyboard
              key={`${song.id}:${view}`}
              geometry={geometry} labels={labels} targets={targets} waiting={waiting}
              active={stopped ? [] : [...held, ...active]}
              matched={stopped ? [] : matched} wrong={stopped ? [] : wrong}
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
  cue: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 6 },
  cueText: { flex: 1, fontVariant: ['tabular-nums'] },
  hold: { position: 'absolute', bottom: 0, left: 0, height: 3 },
  chord: { alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 12, overflow: 'hidden' },
});
