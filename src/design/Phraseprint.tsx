import { memo } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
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

// A cut-paper keyboard in perspective, not a second playable pitch map.
const seams = Array.from({ length: 20 }, (_, i) => {
  const x = (i + 1) * 20;
  return `M${x} 98l${(x - 210) * 0.16} 42`;
}).join('');
const cutouts = [0, 140, 280].flatMap(octave => [20, 40, 80, 100, 120].map(offset => {
  const x = octave + offset;
  return `M${x - 5} 98h10l${(x - 210) * 0.08 + 1} 22h-12Z`;
})).join('');

function Panorama({ notes }: { notes: typeof signature }) {
  const { colors, name, motion } = useTheme();
  const light = name !== 'contrast' && motion === 'full';
  const lead = notes[0].left ? colors.violet : colors.teal;
  const harmony = notes[0].left ? colors.teal : colors.violet;
  const low = Math.min(...notes.map(n => n.pitch));
  const range = Math.max(...notes.map(n => n.pitch)) - low;
  const step = Math.min(68, 304 / Math.max(1, notes.length - 1));
  const width = Math.min(24, step * 0.52);
  const bars = notes.map(({ pitch, length, left }, i) => ({
    x: 210 + (i - (notes.length - 1) / 2) * step,
    y: range ? 98 - (pitch - low) / range * 40 : 80,
    height: 20 + Math.min(26, length * 15),
    ink: left ? colors.violet : colors.teal,
  }));
  // A single flowing contour passes through the bright tip of each note.
  let curve = 'M-8 30';
  for (const [i, bar] of bars.entries()) {
    const previous = bars[i - 1];
    const middle = ((previous?.x ?? -8) + bar.x) / 2;
    curve += `C${middle} ${previous ? previous.y - 9 : 30} ${middle} ${bar.y - 9} ${bar.x} ${bar.y - 9}`;
  }
  const last = bars[bars.length - 1];
  curve += `C${last.x + 36} ${last.y - 9} 380 80 428 22`;
  return (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={{ width: '100%', aspectRatio: 3 }}>
      <Svg width="100%" height="100%" viewBox="0 0 420 140" accessible={false}>
        <Defs>
          <LinearGradient id="phraseSky" x2="0%" y2="100%">
            <Stop offset="0%" stopColor={colors.bg} stopOpacity={0.75} />
            <Stop offset="100%" stopColor={colors.bg} stopOpacity={0} />
          </LinearGradient>
          <RadialGradient id="phraseLight">
            <Stop offset="0%" stopColor={lead} stopOpacity={0.26} />
            <Stop offset="100%" stopColor={lead} stopOpacity={0} />
          </RadialGradient>
          <LinearGradient id="phraseRail">
            <Stop offset="0%" stopColor={harmony} stopOpacity={0} />
            <Stop offset="24%" stopColor={harmony} />
            <Stop offset="50%" stopColor={colors.text} />
            <Stop offset="76%" stopColor={lead} />
            <Stop offset="100%" stopColor={lead} stopOpacity={0} />
          </LinearGradient>
          <LinearGradient id="phraseFade" x2="0%" y2="100%">
            <Stop offset="0%" stopColor={colors.surface} stopOpacity={0} />
            <Stop offset="100%" stopColor={colors.surface} />
          </LinearGradient>
        </Defs>
        <Rect width={420} height={140} fill="url(#phraseSky)" />
        {light && <Ellipse cx={244} cy={98} rx={210} ry={96} fill="url(#phraseLight)" />}
        <G fill="none" stroke={lead} strokeWidth={1}>
          {[-18, -9, 0, 9].map(dy => (
            <Path key={dy} d={curve} transform={`translate(0 ${dy})`} opacity={dy ? 0.16 : 0.48} />
          ))}
        </G>
        <Rect y={98} width={420} height={42} fill={colors.text} opacity={0.26} />
        <Path d={seams} stroke={colors.bg} strokeWidth={1.5} />
        <Path d={cutouts} fill={colors.bg} />
        {bars.map(({ x, y, height, ink }, i) => (
          <G key={i}>
            {light && <Rect x={x - width / 2} y={y - 8} width={width} height={148 - y} fill={ink} opacity={0.12} />}
            <Rect x={x - width / 2} y={y - height} width={width} height={height} rx={8} fill={ink} />
            <Path d={`M${x - width / 2 + 3} ${y - 9}v${17 - height}`} stroke={colors.text} opacity={0.5} strokeWidth={1.5} />
            <Circle cx={x} cy={y - 9} r={3.5} fill={colors.text} />
          </G>
        ))}
        <Rect y={97} width={420} height={2} fill="url(#phraseRail)" />
        <Rect y={99} width={420} height={41} fill="url(#phraseFade)" />
      </Svg>
    </View>
  );
}

export const Phraseprint = memo(function Phraseprint({ song, size = 64, variant = 'cover' }: {
  song?: Song; size?: number; variant?: 'cover' | 'hero';
}) {
  const { colors } = useTheme();
  const notes = song ? opening(song) : signature;
  if (variant === 'hero') return <Panorama notes={notes} />;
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
