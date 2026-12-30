import { useLayoutEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { noteName } from '../contracts/music';
import { AppText, motionTokens, useTheme } from '../design';
import { noteSide, pitchColumn, type KeyWindow } from './piano';
import { handColor } from './useStrike';
import { outsideNotes, type PitchCue } from './viewport';

const status = { held: 'Held', now: 'Now', next: 'Next' };

function Edge({ notes, lower, boundary, side }: {
  notes: PitchCue[]; lower?: boolean; boundary: number; side: number;
}) {
  const { colors, motion } = useTheme();
  const first = notes[0];
  const next = notes.find(n => n.state === 'next' && n !== first);
  const second = side ? next ?? notes[1] : undefined;
  const remaining = notes.length - (second ? 2 : 1);
  const octaves = Math.floor(Math.abs(pitchColumn(first.pitch) - boundary) / 7);
  const glow = useSharedValue(1);
  useLayoutEffect(() => {
    if (motion !== 'full') return;
    glow.set(0);
    glow.set(withTiming(1, { duration: motionTokens.normal }));
  }, [motion, glow, first.pitch, first.state]);
  const arrow = useAnimatedStyle(() => ({ transform: [{ translateX: (lower ? -1 : 1) * glow.get() * 3 }] }));
  const direction = lower ? 'Lower' : 'Higher';
  const spoken = notes.map(n => {
    const hand = n.hand ? `${n.hand} hand ` : '';
    return `${status[n.state]} ${hand}${noteName(n.pitch).replace('#', ' sharp ')}`;
  }).join('. ');
  const ink = handColor(colors, first.hand);
  const label = (n: PitchCue) => `${n.hand ? n.hand === 'left' ? 'L ' : 'R ' : ''}${noteName(n.pitch)}`;
  return (
    <View accessible accessibilityLabel={`${direction} notes. ${spoken}`} testID={lower ? 'lower-notes' : 'higher-notes'}
      style={[styles.badge, { flexDirection: lower ? 'row' : 'row-reverse', backgroundColor: colors.backdrop,
        maxWidth: side ? side - 12 : '49%',
        borderColor: ink, shadowColor: ink }]}>
      <Animated.View style={arrow}>
        <AppText variant={side ? 'heading' : 'caption'} maxFontSizeMultiplier={1.25} color={ink}>{lower ? '←' : '→'}</AppText>
      </Animated.View>
      <View style={styles.text}>
        <AppText variant={side ? 'label' : 'caption'} numberOfLines={1} adjustsFontSizeToFit color={ink}>
          {label(first)} · {status[first.state]}{side && octaves > 0 ? ` · ${octaves} oct` : ''}
          {!second && remaining > 0 ? ` +${remaining}` : ''}
        </AppText>
        {second && (
          <AppText variant="caption" numberOfLines={1} adjustsFontSizeToFit color={handColor(colors, second.hand)}>
            {label(second)} · {status[second.state]}{remaining > 0 ? ` +${remaining}` : ''}
          </AppText>
        )}
      </View>
    </View>
  );
}

interface Signals {
  cues: readonly PitchCue[];
  frame: KeyWindow;
  side: number;
}

function SignalsAt({ cues, frame, side }: Signals) {
  const { lower, higher } = outsideNotes(cues, frame);
  return (
    <>
      {!!lower.length && <Edge notes={lower} lower boundary={frame.first} side={side} />}
      <View style={styles.spacer} />
      {!!higher.length && <Edge notes={higher} boundary={frame.first + frame.count} side={side} />}
    </>
  );
}

function MovingSignals({ cues, frame, side, pose }: Signals & { pose: SharedValue<KeyWindow> }) {
  const [live, setLive] = useState(frame);
  const notes = useMemo(() => cues.map(n => n.pitch), [cues]);
  const pitches = notes.join(',');
  // Only the direction labels need a JS update when a pitch crosses the glass.
  useAnimatedReaction(() => {
    const window = pose.get();
    let left = 0, right = 0;
    for (const pitch of notes) {
      const side = noteSide(pitch, window);
      if (side === 'lower') left++;
      if (side === 'higher') right++;
    }
    return { first: window.first, count: window.count, left, right, pitches };
  }, (now, prior) => {
    if (now.pitches !== prior?.pitches || now.left !== prior.left || now.right !== prior.right) {
      scheduleOnRN(setLive, { first: now.first, count: now.count });
    }
  });
  return <SignalsAt cues={cues} frame={live} side={side} />;
}

export function EdgeCues({ cues, frame, from, pose, side, height }: Signals & {
  from?: KeyWindow; pose: SharedValue<KeyWindow>; height: number;
}) {
  return (
    <View testID="edge-cues" pointerEvents="none" style={[styles.row, side > 0 && styles.sides, { height }]}>
      {from ? <MovingSignals cues={cues} frame={from} side={side} pose={pose} />
        : <SignalsAt cues={cues} frame={frame} side={side} />}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
  sides: { position: 'absolute', left: 0, right: 0, top: 0 },
  badge: {
    gap: 6, paddingHorizontal: 9, paddingVertical: 3, alignItems: 'center',
    borderWidth: 1, borderRadius: 12, shadowOpacity: 0.65, shadowRadius: 6,
  },
  spacer: { flex: 1 },
  text: { flexShrink: 1 },
});
