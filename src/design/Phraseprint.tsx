import { memo } from 'react';
import { View } from 'react-native';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import type { Song } from '../contracts';
import { resolveHand } from '../engine/timeline';
import { useTheme } from './theme';

const signature = [60, 64, 62, 67, 71, 69, 72].map((pitch, i) => ({
  pitch, left: i < 2, length: i === 3 ? 2 : 1,
}));

// Album art, not notation. Keep even a large imported arrangement cheap in a scrolling list.
function opening(song: Song) {
  return song.tracks.flatMap(track => track.notes.slice(0, 9).map(note => ({
    pitch: note.midiNote, left: resolveHand(note, track) === 'left',
    length: note.durationBeats, start: note.startBeat,
  }))).sort((a, b) => a.start - b.start || a.pitch - b.pitch).slice(0, 9);
}

export const Phraseprint = memo(function Phraseprint({ song, size = 64 }: { song?: Song; size?: number }) {
  const { colors } = useTheme();
  const notes = song ? opening(song) : signature;
  const peak = Math.max(...notes.map(n => n.pitch));
  const floor = Math.min(...notes.map(n => n.pitch));
  const step = Math.min(20, 82 / notes.length);
  const width = step * 0.72;
  const lead = notes[0].left ? colors.violet : colors.teal;
  const harmony = notes[0].left ? colors.teal : colors.violet;
  return (
    <View
      pointerEvents="none" importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, overflow: 'hidden', borderRadius: size * 0.22, backgroundColor: colors.backdrop }}
    >
      <Svg width={size} height={size} viewBox="0 0 120 120" accessible={false}>
        <Circle cx="86" cy="29" r="66" fill={lead} opacity={0.09} />
        <Circle cx="16" cy="103" r="62" fill={harmony} opacity={0.14} />
        <G stroke={lead} strokeWidth={1} fill="none" opacity={0.33}>
          {[0, 7, 14, 21, 28].map(y => (
            <Path key={y} d={`M-12 ${54 + y}C28 ${-1 + y} 79 ${98 + y} 134 ${10 + y}`} />
          ))}
        </G>
        <G transform="rotate(-13 60 60)">
          {notes.map(({ pitch, left, length }, i) => {
            const x = 60 + (i - (notes.length - 1) / 2) * step - width / 2;
            const top = 47 - (pitch - floor) / Math.max(peak - floor, 1) * 30;
            const height = 18 + Math.min(16, 10 * length);
            const ink = left ? colors.violet : colors.teal;
            return (
              <G key={i}>
                <Rect x={x} y={top + 4} width={width} height={height} rx={width / 2} fill={colors.bg} />
                <Rect x={x} y={top} width={width} height={height} rx={width / 2} fill={ink} />
                <Circle cx={x + width / 2} cy={top + height - width / 2} r={width * 0.24} fill={colors.text} />
              </G>
            );
          })}
          <Path d="M9 90H111" stroke={colors.text} strokeWidth={2} strokeLinecap="round" />
          <Path d="M19 94h82v30H19z" fill={lead} opacity={0.25} />
          <Path d="M30 94v12m12-12v12m23-12v12m12-12v12m12-12v12" stroke={colors.backdrop} strokeWidth={6} />
        </G>
      </Svg>
    </View>
  );
});
