import { ChevronLeft, ChevronRight, Minus, Plus, Scan, X, ZoomIn } from 'lucide-react-native';
import { useState } from 'react';
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { AppText, PressTarget, useTheme } from '../design';
import { naturalCount, type KeyWindow } from './piano';
import { zoomNames, type FrameAction, type KeyboardZoom } from './viewport';

export function OctaveButton({ low, up, onChange }: {
  low: number; up?: boolean; onChange: (low: number) => void;
}) {
  const { colors } = useTheme();
  const Icon = up ? ChevronRight : ChevronLeft;
  return (
    <PressTarget accessibilityLabel={up ? 'Higher octave' : 'Lower octave'} style={styles.button}
      disabled={up ? low >= 108 : low <= 0} onPress={() => onChange(low + (up ? 12 : -12))}>
      <Icon color={colors.primarySoft} />
    </PressTarget>
  );
}

export function ZoomBar({ width, frame, rangeLabel, zoom, manual, delayed, adjust, onZoom, low, onOctave }: {
  width: number; frame: KeyWindow; rangeLabel: string; zoom: KeyboardZoom; manual: boolean; delayed: boolean;
  adjust: (action?: FrameAction) => void; onZoom: (zoom: KeyboardZoom) => void;
  low: number; onOctave?: (low: number) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const mode = delayed ? 'Follow paused' : manual ? 'Manual' : onOctave ? 'Two octaves' : zoomNames[zoom];
  const room = (width - (onOctave ? 96 : 0)) / fontScale;
  function select(next: KeyboardZoom) {
    if (next === zoom && !onOctave) adjust();
    else onZoom(next);
  }
  if (!expanded) {
    return (
      <View style={styles.row}>
        {onOctave && !manual && <OctaveButton low={low} onChange={onOctave} />}
        <PressTarget accessibilityLabel="Keyboard zoom" accessibilityValue={{ text: `${mode}, ${rangeLabel}` }}
          accessibilityHint={delayed ? 'Waiting for a clear runway. Reset to song range to follow now.'
            : 'Zoom, move the keyboard or reset to the song. Playback continues.'}
          onPress={() => setExpanded(true)}
          style={[styles.button, styles.row, { backgroundColor: manual ? colors.selection : colors.raised }]}>
          <ZoomIn size={20} color={colors.primarySoft} />
          {delayed ? <AppText variant="caption" maxFontSizeMultiplier={1.25} color={colors.amber}>{mode}</AppText>
            : room >= 340 && <AppText variant="caption" color={colors.primarySoft}>{rangeLabel}</AppText>}
          {!delayed && room >= 680 && <AppText variant="caption" color={colors.secondary}>· {mode}</AppText>}
        </PressTarget>
        {onOctave && !manual && <OctaveButton low={low} up onChange={onOctave} />}
      </View>
    );
  }
  return (
    <View style={[styles.row, styles.tools, { backgroundColor: colors.raised, maxWidth: width * 0.66 }]}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        <PressTarget accessibilityLabel="Pan lower" disabled={!frame.first} style={styles.button} onPress={() => adjust('lower')}>
          <ChevronLeft color={colors.primarySoft} />
        </PressTarget>
        <PressTarget accessibilityLabel="Zoom out" disabled={frame.count === naturalCount} style={styles.button} onPress={() => adjust('out')}>
          <Minus color={colors.text} size={21} />
        </PressTarget>
        <PressTarget accessibilityLabel="Reset to song range" style={styles.button} onPress={() => select('fit')}>
          <Scan color={colors.primarySoft} size={21} />
        </PressTarget>
        <PressTarget accessibilityLabel="Zoom in" disabled={frame.count <= 5} style={styles.button} onPress={() => adjust('in')}>
          <Plus color={colors.text} size={21} />
        </PressTarget>
        <PressTarget accessibilityLabel="Pan higher" disabled={frame.first + frame.count >= naturalCount}
          style={styles.button} onPress={() => adjust('higher')}>
          <ChevronRight color={colors.primarySoft} />
        </PressTarget>
        {(Object.keys(zoomNames) as KeyboardZoom[]).map(key => {
          const selected = !manual && !onOctave && zoom === key;
          return (
            <PressTarget key={key} accessibilityLabel={zoomNames[key]} accessibilityState={{ selected }}
              onPress={() => select(key)} style={[styles.button, selected && { backgroundColor: colors.selection }]}>
              <AppText variant="caption" maxFontSizeMultiplier={1.6} color={selected ? colors.primarySoft : colors.text}>
                {zoomNames[key]}
              </AppText>
            </PressTarget>
          );
        })}
      </ScrollView>
      <PressTarget accessibilityLabel="Close keyboard zoom" style={styles.button} onPress={() => setExpanded(false)}>
        <X size={20} color={colors.text} />
      </PressTarget>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  button: { height: 48, paddingHorizontal: 10, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  tools: { height: 48, borderRadius: 16 },
});
