import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import { noteName } from '@/contracts';
import { AppText, useTheme } from '@/design';
import { Keyboard } from '@/visuals/Keyboard';
import { pianoGeometry, type OnKey, type PianoKey } from '@/visuals/piano';

export function NoteButton({ pitch, active, onKey, latch, face }: {
  pitch: number; active: boolean; onKey: OnKey; latch?: boolean; face?: PianoKey;
}) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const name = noteName(pitch);
  const extra = face?.black ? Math.max(0, (48 - face.width) / 2) : 0;
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ selected: active }}
      accessibilityHint={face || latch ? 'Activate to hold or release this note.' : undefined}
      android_disableSound hitSlop={{ left: extra, right: extra }}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      onPressIn={latch ? undefined : () => onKey(pitch, true)}
      onPressOut={latch ? undefined : () => onKey(pitch, false)}
      onPress={event => {
        // TalkBack and hardware keyboard clicks have no touch sequence.
        if (latch) onKey(pitch, !active);
        else if (event?.nativeEvent?.identifier == null) {
          if (face) onKey(pitch, !active);
          else { onKey(pitch, true); onKey(pitch, false); }
        }
      }}
      style={[
        face ? {
          position: 'absolute', left: face.x, top: 0, width: face.width, height: face.height,
          zIndex: face.black ? 1 : 0,
        } : {
          minWidth: 48, minHeight: 80, flexGrow: 1, justifyContent: 'flex-end', alignItems: 'center',
          paddingVertical: 12, borderRadius: 8, backgroundColor: active ? colors.primary : colors.text,
        },
        focused && { outlineColor: face?.black ? colors.amber : colors.bg, outlineWidth: 3, outlineOffset: -4 },
      ]}
    >
      {!face && <AppText variant="label" color={colors.bg}>{name}</AppText>}
    </Pressable>
  );
}

export function InputPiano({ low, high, held, onKey }: {
  low: number; high: number; held: readonly number[]; onKey?: OnKey;
}) {
  const [width, setWidth] = useState(0);
  const { fontScale } = useWindowDimensions();
  const playable = !!onKey;
  const height = playable ? Math.max(160, 96 * fontScale) : 112;
  const geometry = useMemo(() => {
    const fit = pianoGeometry([low, high], width, height);
    const keyWidth = Math.max(48, 40 * fontScale);
    return playable && fit.whiteWidth < keyWidth
      ? pianoGeometry([low, high], fit.whites.length * keyWidth, height) : fit;
  }, [low, high, width, height, playable, fontScale]);
  const faces = (
    <View style={StyleSheet.absoluteFill} importantForAccessibility="no-hide-descendants" pointerEvents="none">
      {geometry.width > 0 && (
        <Keyboard geometry={geometry} labels={playable ? 'all' : 'octaves'} active={held}
          targets={[]} matched={[]} wrong={[]} waiting={false} />
      )}
    </View>
  );
  return (
    <View testID="input-piano" style={{ height }} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
      {onKey ? (
        <ScrollView horizontal scrollEnabled={geometry.width > width}>
          <View style={{ width: geometry.width, height }}>
            {faces}
            {[...geometry.byPitch.values()].map(key => (
              <NoteButton key={key.pitch} pitch={key.pitch} active={held.includes(key.pitch)} face={key} onKey={onKey} />
            ))}
          </View>
        </ScrollView>
      ) : faces}
    </View>
  );
}
