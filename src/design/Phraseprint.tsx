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

const covers = [
  ['#47308D', '#1A1642', '#BCA9FF', '#91DEFF'],
  ['#194972', '#161942', '#88BBFF', '#9EEBFF'],
  ['#803C55', '#331939', '#FF9B88', '#FFDA97'],
  ['#652E88', '#211542', '#D8ABFF', '#FFADCE'],
  ['#2F3389', '#151739', '#7BBDFF', '#D8CBFF'],
] as const;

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
  const lead = notes[0].left ? colors.primary : colors.cyan;
  const harmony = notes[0].left ? colors.cyan : colors.primary;
  const low = Math.min(...notes.map(n => n.pitch));
  const range = Math.max(...notes.map(n => n.pitch)) - low;
  const step = Math.min(68, 304 / Math.max(1, notes.length - 1));
  const width = Math.min(24, step * 0.52);
  const bars = notes.map(({ pitch, length, left }, i) => ({
    x: 210 + (i - (notes.length - 1) / 2) * step,
    y: range ? 98 - (pitch - low) / range * 40 : 80,
    height: 20 + Math.min(26, length * 15),
    ink: left ? colors.primarySoft : colors.cyan,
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
          <LinearGradient id="phraseSky" x2="95%" y2="65%">
            <Stop offset="0%" stopColor="#211A54" />
            <Stop offset="52%" stopColor="#5E45AB" />
            <Stop offset="100%" stopColor="#1E2453" />
          </LinearGradient>
          <RadialGradient id="phraseLight">
            <Stop offset="0%" stopColor={lead} stopOpacity={0.52} />
            <Stop offset="100%" stopColor={lead} stopOpacity={0} />
          </RadialGradient>
          <LinearGradient id="water" x2="100%" y2="10%">
            <Stop offset="0%" stopColor="#A589FF" />
            <Stop offset="46%" stopColor="#FFBFEF" />
            <Stop offset="100%" stopColor="#61C8FF" />
          </LinearGradient>
          <LinearGradient id="glass" x2="100%" y2="70%">
            <Stop offset="0%" stopColor={colors.text} />
            <Stop offset="35%" stopColor={harmony} />
            <Stop offset="100%" stopColor={lead} />
          </LinearGradient>
          <LinearGradient id="phraseRail">
            <Stop offset="0%" stopColor={harmony} stopOpacity={0} />
            <Stop offset="24%" stopColor={harmony} />
            <Stop offset="50%" stopColor={colors.text} />
            <Stop offset="76%" stopColor={lead} />
            <Stop offset="100%" stopColor={lead} stopOpacity={0} />
          </LinearGradient>
          <LinearGradient id="phraseFade" x2="0%" y2="100%">
            <Stop offset="0%" stopColor="#201E41" stopOpacity={0} />
            <Stop offset="100%" stopColor="#201E41" />
          </LinearGradient>
        </Defs>
        <Rect width={420} height={140} fill={name === 'contrast' ? colors.surface : 'url(#phraseSky)'} />
        {light && (
          <G>
            <Ellipse cx={305} cy={108} rx={180} ry={98} fill="url(#phraseLight)" />
            <Circle cx={364} cy={27} r={13} fill="#FFDBB0" opacity={0.95} />
            <Circle cx={364} cy={27} r={21} fill="#FFE5C4" opacity={0.1} />
            <Path d="M-10 79Q64 -8 178 60T430 47V110H-10Z" fill="url(#water)" opacity={0.28} />
            <Path d="M-10 37Q123 117 249 64T430 79V110H-10Z" fill="#292258" opacity={0.68} />
            {Array.from({ length: 30 }, (_, i) => (
              <Circle key={i} cx={10 + (i * 83) % 398} cy={6 + (i * i * 7) % 62} r={i % 6 ? 0.8 : 1.4}
                fill={colors.text} opacity={0.26 + i % 4 * 0.14} />
            ))}
          </G>
        )}
        <G fill="none" stroke="url(#water)" strokeWidth={1}>
          {[-12, -6, 0, 6, 12].map(dy => (
            <Path key={dy} d={curve} transform={`translate(0 ${dy})`} opacity={dy ? 0.3 : 0.84} />
          ))}
        </G>
        <Rect y={98} width={420} height={42} fill={colors.text} opacity={0.6} />
        <Path d={seams} stroke={colors.bg} strokeWidth={1.5} />
        <Path d={cutouts} fill={colors.bg} />
        {bars.map(({ x, y, height, ink }, i) => (
          <G key={i}>
            {light && <Rect x={x - width / 2} y={y - 8} width={width} height={148 - y} fill={ink} opacity={0.12} />}
            <Rect x={x - width / 2} y={y - height} width={width} height={height} rx={8}
              fill={light ? 'url(#glass)' : ink} stroke={colors.text} strokeOpacity={0.67} />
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
  const signatureIndex = notes.reduce((value, n, i) => value + (n.pitch + Math.round(n.length * 4)) * (i + 1), 0);
  const [sky, ground, harmony, lead] = covers[signatureIndex % covers.length];
  return (
    <View
      pointerEvents="none" importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, overflow: 'hidden', borderRadius: size * 0.26, backgroundColor: ground }}
    >
      <Svg width={size} height={size} viewBox="0 0 120 120" accessible={false}>
        <Defs>
          <LinearGradient id="dusk" x2="65%" y2="100%">
            <Stop offset="0%" stopColor={sky} />
            <Stop offset="100%" stopColor={ground} />
          </LinearGradient>
        </Defs>
        <Rect width="120" height="120" fill="url(#dusk)" />
        <Circle cx={28 + signatureIndex % 68} cy={20} r={10} fill={lead} opacity={0.77} />
        <Path d="M0 41Q42 89 91 36T128 49V124H0Z" fill={harmony} opacity={0.22} />
        <Path d="M0 46Q35 16 85 61T130 50V124H0Z" fill={ground} opacity={0.62} />
        <G transform={`rotate(${signatureIndex % 2 ? -12 : 9} 60 60)`}>
          {notes.map(({ pitch, left, length }, i) => {
            const x = 60 + (i - (notes.length - 1) / 2) * step - width / 2;
            const top = 55 - (pitch - floor) / Math.max(peak - floor, 1) * 26;
            const height = 18 + Math.min(16, 10 * length);
            const ink = left ? harmony : lead;
            return (
              <G key={i}>
                <Rect x={x} y={top + 4} width={width} height={height} rx={width / 2} fill={colors.bg} />
                <Rect x={x} y={top} width={width} height={height} rx={width / 2} fill={ink} />
                <Circle cx={x + width / 2} cy={top + height - width / 2} r={width * 0.24} fill={colors.text} />
              </G>
            );
          })}
          <Path d="M-6 91H126" stroke={colors.text} strokeWidth={2} strokeLinecap="round" />
          <Path d="M-6 94h136v40H-6z" fill={lead} opacity={0.5} />
          <Path d="M14 94v14m14-14v14m28-14v14m14-14v14m14-14v14m28-14v14" stroke={ground} strokeWidth={8} />
        </G>
      </Svg>
    </View>
  );
});
