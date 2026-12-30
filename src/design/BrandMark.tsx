import Svg, { Path, Rect } from 'react-native-svg';
import { useTheme } from './theme';

export function BrandMark({ size = 48 }: { size?: number }) {
  const { colors } = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40" accessible={false}>
      <Path fill={colors.violet} d="M3 25h10v7H3zm12 0h10v12H15zm12 0h10v7H27z" />
      <Path
        fill={colors.text}
        d="M3 11Q3 7 7 7h3v13h3v10H7q-4 0-4-4zM37 11q0-4-4-4h-3v13h-3v10h6q4 0 4-4zM15 24h10v11H15z"
      />
      <Rect x={16} y={2} width={8} height={15} rx={3} fill={colors.primary} />
      <Rect x={13} y={19} width={14} height={2} rx={1} fill={colors.cyan} />
    </Svg>
  );
}
