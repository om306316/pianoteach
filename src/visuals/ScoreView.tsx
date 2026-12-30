import { memo, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Ellipse, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import type { LessonEvent } from '../contracts/lesson';
import { noteName, type Song } from '../contracts/music';
import { AppText, useTheme } from '../design';
import { HAND_ANALYSIS_FAILED, MIXED_TRANSPOSITION, NOTATION_DETAIL_LIMITED } from '../music/midiNotation';
import { layoutScore, nearestNote, scoreWindow, type ScoreLayout } from './scoreLayout';
import { makeScoreTimeline, measureLabel, type Staff, type Timeline } from './timeline';

export interface ScoreViewProps {
  song: Song;
  events?: readonly LessonEvent[];
  beat?: number;
  selectedNoteId?: string;
  onSelectNote?: (id: string) => void;
}

export const ESTIMATED_LABEL = 'Estimated from MIDI';
export const ESTIMATED_SHORT_LABEL = 'Estimated';

const practiceNotices = new Map([
  [MIXED_TRANSPOSITION, 'Mixed transpositions: key estimated'],
  [NOTATION_DETAIL_LIMITED, 'Some rests or clefs omitted'],
  [HAND_ANALYSIS_FAILED, 'Track analysis failed: staves by register'],
]);

export const NotationNotices = memo(function NotationNotices({ warnings, compact }: {
  warnings: readonly string[]; compact?: boolean;
}) {
  const { colors } = useTheme();
  if (compact) {
    const limits = warnings.filter(warning => practiceNotices.has(warning));
    if (!limits.length) return null;
    return (
      <AppText variant="caption" color={colors.amber} style={styles.notice} accessibilityLabel={limits.join(' ')}>
        {limits.map(warning => practiceNotices.get(warning)).join(' · ')}
      </AppText>
    );
  }
  return warnings.map(warning => (
    <AppText key={warning} variant="caption" color={colors.amber} accessibilityLabel={warning} accessibilityLiveRegion="polite">
      {warning}
    </AppText>
  ));
});

function Clef({ stave, color }: { stave: Staff; color: string }) {
  return stave === 'treble' ? (
    <G>
      <Path
        d="M2.2 6.8C.7 5.4 3.1 4 3.9 5.6C5.3 8.6.3 9 .3 6C.3 3.2 4.7 1.4 3 -2C1.3 -.5 2.7 3.1 2.9 5.1L3.6 9.3C3.9 11.2 1 11 1.3 9.5"
        fill="none" stroke={color} strokeWidth={0.5} strokeLinecap="round"
      />
      <Circle cx={1.5} cy={9.4} r={0.55} fill={color} />
    </G>
  ) : (
    <G fill={color}>
      <Path d="M.3 2C.4 -.6 4.2 -.7 4.2 2C4.2 4.1 1.9 6 .1 6.7C1.3 5.7 3.2 4.3 3.2 1.9C3.2 -.2 .8 .1 .6 2Z" />
      <Circle cx={0.95} cy={2.1} r={0.72} />
      <Circle cx={5.1} cy={1} r={0.35} /><Circle cx={5.1} cy={3} r={0.35} />
    </G>
  );
}

function Head({ head, color, paper }: {
  head: ScoreLayout['heads'][number]; color: string; paper: string;
}) {
  const { note, alteration, row, doubled, length } = head;
  const dots = note.dots ?? 0;
  const sign = row >= 4 ? 1 : -1;
  const stemX = sign * 1.07;
  const stemY = -sign * 5.5;
  const flags = Math.max(0, Math.min(4, Math.ceil(-Math.log2(length))));
  return (
    <G>
      {alteration !== '' && (
        <SvgText x={-1.55} y={1.1} fontSize={3.8} fill={color} textAnchor="end">
          {doubled ? alteration + alteration : alteration}
        </SvgText>
      )}
      <Ellipse
        rx={1.18} ry={0.82} rotation={-18}
        strokeWidth={0.36} stroke={color} fill={length >= 2 ? paper : color}
      />
      {length < 4 && (
        <Line x1={stemX} y1={0} x2={stemX} y2={stemY} strokeWidth={0.33} stroke={color} />
      )}
      {Array.from({ length: flags }, (_, i) => (
        <Path
          key={i}
          d={`M${stemX} ${stemY + i * sign}q2 ${sign * 1.6} 1.2 ${sign * 3.1}q.1 ${-sign * 1.5} -1.2 ${-sign * 2.1}Z`}
          fill={color}
        />
      ))}
      {Array.from({ length: dots }, (_, i) => (
        <Circle key={i} cx={2 + i * 0.9} cy={row % 2 ? 0 : -1} r={0.27} fill={color} />
      ))}
      {note.tuplet && (
        <SvgText x={0} y={sign > 0 ? -6 : 7.5} fontSize={2} fill={color}>{note.tuplet.actual}</SvgText>
      )}
    </G>
  );
}

const Notation = memo(function Notation({ page, targetBeat, selectedNoteId }: {
  page: ScoreLayout; targetBeat?: number; selectedNoteId?: string;
}) {
  const { colors } = useTheme();
  const { width, height, unit, signature, systems, header } = page;
  return (
    <Svg width={width} height={height} accessible={false}>
      {systems.map(({ stave, y }) => (
        <G key={stave}>
          {Array.from({ length: 5 }, (_, i) => (
            <Line
              key={i} x1={5} x2={width - 5} y1={y + 2 * unit * i} y2={y + 2 * unit * i}
              stroke={colors.outline} strokeWidth={0.8}
            />
          ))}
          <G transform={`translate(8 ${y}) scale(${Math.min(unit, page.inset / 8)})`}>
            <Clef stave={stave} color={colors.text} />
          </G>
          {page.inset >= 8 + 13 * unit && [signature.numerator, signature.denominator].map((value, i) => (
            <SvgText
              key={i} x={page.inset - unit * 5.9} y={y + unit * (3.4 + 4 * i)}
              fontSize={unit * 3} fill={colors.text} textAnchor="middle" fontWeight="bold"
            >
              {value}
            </SvgText>
          ))}
          {page.measures.map((m, i) => (
            <Line key={i} x1={m.x} x2={m.x} y1={y} y2={y + 8 * unit} stroke={colors.secondary} />
          ))}
        </G>
      ))}
      {header > 0 && page.measures.map((m, i) => (
        <SvgText key={i} x={m.x + 2} y={11} fill={colors.muted} fontSize={11}>{m.label}</SvgText>
      ))}
      {page.estimated && header > 0 && (
        <SvgText x={width - 5} y={height - 3} fill={colors.muted} fontSize={9} textAnchor="end">
          {ESTIMATED_LABEL}
        </SvgText>
      )}
      {page.rests.map(({ x, y, length }, i) => (
        <G key={i} transform={`translate(${x} ${y}) scale(${unit})`}>
          {length >= 2 ? <Rect x={-1.3} y={length >= 4 ? -2 : -1} width={2.6} height={1} fill={colors.secondary} />
            : <Path d={length < 1 ? 'M-1 -1q1.5 1.4 2 -.9L-.4 3' : 'M-.8 -3L.8 -1.3L-.5 .5L.6 1.5Q-1 1 -.6 2.8'} stroke={colors.secondary} strokeWidth={0.55} fill="none" />}
        </G>
      ))}
      {page.heads.map(head => {
        const { note, x, y, ledgers } = head;
        const selected = selectedNoteId === note.id;
        const target = targetBeat === note.startBeat;
        const hand = note.hand === 'left' ? colors.violetText : note.hand === 'right' ? colors.cyan : colors.text;
        const color = selected ? colors.amber : target ? hand : colors.text;
        const tie = Math.min(width - x, note.durationBeats * page.step);
        return (
          <G key={note.id}>
            {ledgers.map(lineY => (
              <Line key={lineY} x1={x - 2 * unit} y1={lineY} x2={x + 2 * unit} y2={lineY} stroke={colors.secondary} />
            ))}
            {(target || selected) && (
              <Circle cx={x} cy={y} r={2 * unit} stroke={color} fill={color} fillOpacity={0.15} />
            )}
            <G transform={`translate(${x} ${y}) scale(${note.grace ? unit * 0.7 : unit})`}>
              <Head head={head} color={color} paper={colors.surface} />
            </G>
            {note.tied && (
              <Path d={`M${x} ${y + unit}q${tie / 2} ${unit * 3} ${tie} 0`} stroke={color} fill="none" />
            )}
          </G>
        );
      })}
      {page.estimated && header === 0 && (
        // Too short for the footer label: a compact corner mark, drawn over the notes, keeps the
        // generated estimate visible at any height.
        <G>
          <Rect x={width - 47} y={1} width={45} height={10} rx={2} fill={colors.surface} opacity={0.85} />
          <SvgText x={width - 4} y={9} fill={colors.muted} fontSize={8} textAnchor="end">
            {ESTIMATED_SHORT_LABEL}
          </SvgText>
        </G>
      )}
    </Svg>
  );
});

interface ScorePaneProps extends Omit<ScoreViewProps, 'song' | 'events'> {
  timeline: Timeline;
  width: number;
  height: number;
  playhead?: SharedValue<number>;
  targetBeat?: number;
  /** Notation estimated from a MIDI performance, not a printed score; labelled as such. */
  estimated?: boolean;
}

export function ScorePane({
  timeline, width, height, beat = 0, playhead, targetBeat, selectedNoteId, onSelectNote, estimated = false,
}: ScorePaneProps) {
  const { colors } = useTheme();
  const selection = selectedNoteId && timeline.byId.get(selectedNoteId);
  const at = selection ? selection.startBeat : beat;
  const { start, span } = scoreWindow(timeline, at, width);
  const page = useMemo(
    () => layoutScore(timeline, start, span, width, height, estimated),
    [timeline, start, span, width, height, estimated],
  );
  const { inset, step } = page;
  const fixed = playhead ? 0 : at;
  const cursor = useAnimatedStyle(() => {
    const delta = (playhead?.get() ?? fixed) - start;
    return { transform: [{ translateX: inset + Math.min(span, Math.max(0, delta)) * step }] };
  });
  const focus = selection || timeline.noteAt(targetBeat ?? at);
  const prefix = estimated ? `${ESTIMATED_LABEL}. ` : '';
  return (
    <Pressable
      testID="score-page"
      style={{ width, height, backgroundColor: colors.surface, overflow: 'hidden' }}
      accessible
      accessibilityRole={onSelectNote ? 'adjustable' : 'image'}
      accessibilityLabel={prefix + (focus ? `Measure ${measureLabel(timeline, focus.measure)}, ${noteName(focus.midiNote)}` : 'Score')}
      accessibilityHint={onSelectNote ? 'Select the next or previous note to review.' : undefined}
      accessibilityActions={onSelectNote ? [{ name: 'increment' }, { name: 'decrement' }] : undefined}
      onAccessibilityAction={({ nativeEvent }) => {
        if (!onSelectNote || !focus) return;
        const index = timeline.notes.indexOf(focus);
        const next = timeline.notes[index + (nativeEvent.actionName === 'increment' ? 1 : -1)];
        if (next) onSelectNote(next.id);
      }}
      onPress={onSelectNote && (e => {
        const id = nearestNote(page, e.nativeEvent.locationX, e.nativeEvent.locationY);
        if (id) onSelectNote(id);
      })}
    >
      <View pointerEvents="none">
        <Notation page={page} targetBeat={targetBeat} selectedNoteId={selectedNoteId} />
        <Animated.View style={[styles.cursor, { backgroundColor: colors.primary }, cursor]} />
      </View>
    </Pressable>
  );
}

export function ScorePreview({ timeline, beat, ...props }: Omit<ScorePaneProps, 'width' | 'height' | 'playhead' | 'targetBeat'>) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  return (
    <View
      style={styles.preview}
      testID="score-preview"
      onLayout={({ nativeEvent: { layout } }) => setSize({ width: layout.width, height: layout.height })}
    >
      {size.width > 0 && size.height > 0 && (
        <ScorePane
          {...props} {...size} timeline={timeline}
          beat={beat ?? timeline.notes[0]?.startBeat} targetBeat={beat}
        />
      )}
    </View>
  );
}

export function ScoreView({ song, events, ...props }: ScoreViewProps) {
  const timeline = useMemo(() => makeScoreTimeline(song, events), [song, events]);
  return (
    <>
      <ScorePreview {...props} timeline={timeline} estimated={song.sourceType === 'midi'} />
      <NotationNotices warnings={timeline.notationWarnings} />
    </>
  );
}

const styles = StyleSheet.create({
  preview: { width: '100%', height: 180, flexShrink: 1, borderRadius: 12, overflow: 'hidden' },
  notice: { paddingHorizontal: 16, paddingVertical: 4 },
  cursor: { left: -1, top: 0, bottom: 0, position: 'absolute', width: 2, opacity: 0.68 },
});
