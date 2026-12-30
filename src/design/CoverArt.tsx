import { memo, type ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from './theme';

export type CoverMotif = 'sakura' | 'rose' | 'tear' | 'wave' | 'column' | 'film' | 'lotus' | 'pixel' | 'sprout' | 'crown' | 'leaf';

// sky, ground, accent, light. Every palette stays inside the indigo/violet family with one warm or cool accent.
const palettes: Record<CoverMotif, readonly [string, string, string, string]> = {
  sakura: ['#5B2C7A', '#19143D', '#FF9FCB', '#FFE1EE'],
  rose: ['#6A2652', '#1C1236', '#FF8FA8', '#FFD0DA'],
  tear: ['#2B3F82', '#111533', '#8FB8FF', '#D7E6FF'],
  wave: ['#3B2F8F', '#14143A', '#A38FFF', '#86E6FF'],
  column: ['#3B3478', '#15153A', '#D8C8FF', '#FFE0A3'],
  film: ['#2B306F', '#0F1230', '#FFC879', '#B7CBFF'],
  lotus: ['#69296B', '#21113A', '#FFB86B', '#FF9CBC'],
  pixel: ['#24447D', '#101532', '#7CF2C8', '#A7BCFF'],
  sprout: ['#2D5670', '#111C33', '#8EF0C0', '#DDFFEC'],
  crown: ['#4A2E88', '#150F38', '#FFD27A', '#ECDDFF'],
  leaf: ['#304A60', '#121A30', '#A6E3B8', '#EEDDAE'],
};

function hash(text: string) {
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  return value >>> 0;
}

function Glyph({ motif, accent, light, ink }: { motif: CoverMotif; accent: string; light: string; ink: string }): ReactNode {
  switch (motif) {
    case 'sakura':
      return (
        <G>
          {[0, 72, 144, 216, 288].map(angle => (
            <Ellipse key={angle} cx={60} cy={44} rx={9} ry={17} fill={accent} opacity={0.92}
              transform={`rotate(${angle} 60 58)`} />
          ))}
          <Circle cx={60} cy={58} r={6} fill={light} />
          {[[24, 30, 4], [94, 24, 3], [98, 70, 3.5], [20, 76, 3]].map(([x, y, r], i) => (
            <Ellipse key={i} cx={x} cy={y} rx={r} ry={r * 1.7} fill={accent} opacity={0.55} transform={`rotate(${i * 40} ${x} ${y})`} />
          ))}
        </G>
      );
    case 'rose':
      return (
        <G>
          <Path d="M60 90C31 70 25 47 40 37c10-7 17-1 20 7c3-8 10-14 20-7c15 10 9 33-20 53Z" fill={accent} />
          <Path d="M60 90C44 76 40 60 47 50" stroke={light} strokeWidth={2.5} fill="none" strokeLinecap="round" opacity={0.7} />
        </G>
      );
    case 'tear':
      return (
        <G>
          {[[42, 30, 1], [72, 22, 0.8], [62, 56, 1.25], [34, 66, 0.75], [88, 60, 0.9]].map(([x, y, s], i) => (
            <Path key={i} d={`M${x} ${y}c${-7 * s} ${11 * s} ${-11 * s} ${17 * s} ${-11 * s} ${22 * s}a${11 * s} ${11 * s} 0 0 0 ${22 * s} 0c0 ${-5 * s} ${-4 * s} ${-11 * s} ${-11 * s} ${-22 * s}Z`}
              fill={i === 2 ? accent : light} opacity={i === 2 ? 0.95 : 0.55} />
          ))}
        </G>
      );
    case 'wave':
      return (
        <G>
          {[18, 34, 26, 46, 30, 52, 38, 24, 42, 20, 30].map((height, i) => (
            <Rect key={i} x={17 + i * 8} y={62 - height} width={5} height={height * 2 - 30} rx={2.5}
              fill={i % 3 ? accent : light} opacity={0.9} />
          ))}
        </G>
      );
    case 'column':
      return (
        <G>
          {[30, 38, 46, 54, 62].map(y => <Path key={y} d={`M14 ${y}H106`} stroke={light} strokeWidth={1.4} opacity={0.6} />)}
          <Ellipse cx={46} cy={58} rx={7.5} ry={5.5} fill={accent} transform="rotate(-20 46 58)" />
          <Path d="M53 57V22" stroke={accent} strokeWidth={2.6} />
          <Ellipse cx={74} cy={50} rx={7.5} ry={5.5} fill={accent} transform="rotate(-20 74 50)" />
          <Path d="M81 49V16L53 22" stroke={accent} strokeWidth={2.6} fill="none" />
        </G>
      );
    case 'film':
      return (
        <G>
          <Rect x={14} y={28} width={92} height={40} rx={6} fill={ink} opacity={0.85} transform="rotate(-8 60 48)" />
          {[0, 1, 2, 3, 4, 5, 6].map(i => (
            <G key={i} transform="rotate(-8 60 48)">
              <Rect x={19 + i * 12.5} y={31} width={6} height={5} rx={1.2} fill={light} opacity={0.75} />
              <Rect x={19 + i * 12.5} y={60} width={6} height={5} rx={1.2} fill={light} opacity={0.75} />
            </G>
          ))}
          <Path d="M60 37l3.2 6.6 7.3 1-5.3 5.1 1.3 7.2-6.5-3.4-6.5 3.4 1.3-7.2-5.3-5.1 7.3-1Z" fill={accent} transform="rotate(-8 60 48)" />
        </G>
      );
    case 'lotus':
      return (
        <G>
          <Path d="M60 26c10 12 12 28 0 46c-12-18-10-34 0-46Z" fill={accent} />
          <Path d="M60 72c-4-16-14-28-30-32c0 18 12 30 30 32Z" fill={light} opacity={0.85} />
          <Path d="M60 72c4-16 14-28 30-32c0 18-12 30-30 32Z" fill={light} opacity={0.85} />
          <Path d="M60 72c-10-8-26-10-38-4c10 10 24 11 38 4Zm0 0c10-8 26-10 38-4c-10 10-24 11-38 4Z" fill={accent} opacity={0.6} />
        </G>
      );
    case 'pixel': {
      const heart = ['01100110', '11111111', '11111111', '01111110', '00111100', '00011000'];
      return (
        <G>
          {heart.flatMap((row, y) => [...row].map((cell, x) => cell === '1' && (
            <Rect key={`${x}:${y}`} x={36 + x * 6} y={30 + y * 6} width={5.4} height={5.4} fill={(x + y) % 3 ? accent : light} />
          )))}
          <Rect x={20} y={20} width={4} height={4} fill={light} opacity={0.7} />
          <Rect x={96} y={28} width={4} height={4} fill={accent} opacity={0.7} />
        </G>
      );
    }
    case 'sprout':
      return (
        <G>
          <Path d="M60 76V44" stroke={accent} strokeWidth={3} strokeLinecap="round" />
          <Path d="M60 52c-4-14-16-20-28-18c2 12 14 20 28 18Z" fill={accent} />
          <Path d="M60 46c4-14 16-20 28-18c-2 12-14 20-28 18Z" fill={light} opacity={0.9} />
        </G>
      );
    case 'crown':
      return (
        <G>
          <Path d="M28 66l-4-34 20 16 16-24 16 24 20-16-4 34Z" fill={accent} />
          <Rect x={28} y={66} width={64} height={7} rx={2} fill={light} />
          {[44, 60, 76].map(x => <Circle key={x} cx={x} cy={58} r={3} fill={light} opacity={0.85} />)}
        </G>
      );
    default:
      return (
        <G>
          <Path d="M30 74C30 42 54 26 90 24c-2 34-22 52-60 50Z" fill={accent} />
          <Path d="M30 74C48 58 62 46 82 32" stroke={light} strokeWidth={2} fill="none" opacity={0.8} />
        </G>
      );
  }
}

export const CoverArt = memo(function CoverArt({ motif, seed, size = 120, variant = 'cover' }: {
  motif: CoverMotif; seed: string; size?: number; variant?: 'cover' | 'hero';
}) {
  const { colors, name, motion } = useTheme();
  const [sky, ground, accent, light] = palettes[motif];
  const n = hash(seed);
  const id = `c${n.toString(36)}${variant}`;
  const glow = name !== 'contrast';
  const stars = Array.from({ length: 14 }, (_, i) => ({
    x: (n >>> (i % 16)) % 116 + 2, y: ((n * (i + 3)) >>> 7) % 56 + 3, r: i % 5 ? 0.7 : 1.3,
  }));
  const tilt = (n % 15) - 7;
  const art = (
    <Svg width="100%" height="100%" viewBox={variant === 'hero' ? '-90 0 300 100' : '0 0 120 120'} accessible={false}
      preserveAspectRatio="xMidYMid slice">
      <Defs>
        <LinearGradient id={`${id}s`} x1="0" y1="0" x2="0.7" y2="1">
          <Stop offset="0" stopColor={sky} />
          <Stop offset="1" stopColor={ground} />
        </LinearGradient>
        <RadialGradient id={`${id}g`}>
          <Stop offset="0" stopColor={accent} stopOpacity={0.55} />
          <Stop offset="1" stopColor={accent} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect x={-90} width={300} height={120} fill={name === 'contrast' ? colors.surface : `url(#${id}s)`} />
      {glow && <Ellipse cx={60} cy={52} rx={62} ry={46} fill={`url(#${id}g)`} />}
      {glow && motion !== 'low' && stars.map((star, i) => (
        <Circle key={i} cx={star.x} cy={star.y} r={star.r} fill={colors.text} opacity={0.2 + (i % 4) * 0.12} />
      ))}
      <Path d="M-90 82Q0 60 60 80T210 74V124H-90Z" fill={ground} opacity={0.75} />
      <G transform={`rotate(${tilt * 0.6} 60 52)`}>
        <Glyph motif={motif} accent={accent} light={light} ink={colors.bg} />
      </G>
      <Rect x={-90} y={96} width={300} height={24} fill={colors.text} opacity={0.55} />
      {Array.from({ length: 30 }, (_, i) => -90 + i * 10).map(x => (
        <Path key={x} d={`M${x} 96v24`} stroke={ground} strokeWidth={1.2} opacity={0.8} />
      ))}
      {Array.from({ length: 30 }, (_, i) => -90 + i * 10).filter((_, i) => i % 7 !== 2 && i % 7 !== 6).map(x => (
        <Rect key={x} x={x + 6.5} y={96} width={6} height={14} fill={ground} />
      ))}
      <Rect x={-90} y={95} width={300} height={1.6} fill={accent} opacity={0.9} />
    </Svg>
  );
  if (variant === 'hero') {
    return (
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={{ width: '100%', aspectRatio: 3 }}>
        {art}
      </View>
    );
  }
  return (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: size * 0.22, overflow: 'hidden', backgroundColor: ground }}>
      {art}
    </View>
  );
});
