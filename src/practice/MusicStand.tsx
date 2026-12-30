import {
  ArrowLeft, BookOpen, FastForward, Gauge, Hand, LockKeyhole, LockKeyholeOpen, Metronome, PanelsTopLeft, Pause, Play, Repeat,
  Rewind, RotateCcw, SlidersHorizontal, Sparkles,
} from 'lucide-react-native';
import { memo, useEffect, useMemo } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { defaultVisualizer, type Song, type VisualizerPreferences } from '@/contracts';
import { AppText, PressTarget, motionTokens, useTheme } from '@/design';
import { practiceParts } from '@/repertoire';
import { measureLabel, views } from '@/screens/model';
import { DeviceLink } from '@/screens/pieces';
import { IconAction, Meter, ui } from '@/screens/ui';
import { clickRestriction, hands, modes, usePracticeSize, type ControlPage, type Display } from './Controls';
import { VisualizerModes } from './VisualizerSettings';
import type { PlayOptions, Run } from './session';

const nextView = { tiles: 'score', score: 'both', both: 'keyboard', keyboard: 'tiles' } as const;

function sectionName(song: Song, { fromMeasure = 1, toMeasure }: PlayOptions) {
  const from = measureLabel(song, fromMeasure);
  if (toMeasure === fromMeasure) return `Bar ${from}`;
  if (toMeasure) return `Bars ${from}–${measureLabel(song, toMeasure)}`;
  return fromMeasure > 1 ? `From bar ${from}` : 'All bars';
}

interface StandProps {
  song: Song;
  options: PlayOptions;
  display: Display;
  study?: Run['study'];
  mic: boolean;
  playLabel: 'Play' | 'Pause' | 'Resume';
  busy: boolean;
  onBack: () => void;
  onPlay: () => void;
  onRestart: () => void;
  onSeek?: (seconds: -10 | 10) => void;
  keyboardLocked?: boolean;
  onKeyboardLock?: (locked: boolean) => void;
  onView: (view: Display['view']) => void;
  onVisualizerModeChange?: (mode: VisualizerPreferences['mode']) => void;
  onMetronome: (enabled: boolean) => void;
  onControls: (page: ControlPage) => void;
}

export function MusicStand({
  song, options, display, study, mic, playLabel, busy, onBack, onPlay, onRestart, onView, onVisualizerModeChange,
  onMetronome, onControls, keyboardLocked, onKeyboardLock, onSeek,
}: StandProps) {
  const { colors, radii, name } = useTheme();
  const { width, height, scale } = usePracticeSize();
  const demo = options.mode === 'demo';
  const wide = width >= 732 && height >= 440 && scale < 1.5;
  const short = height < 420;
  const compactTitle = short && scale > 1.25;
  const seek = !demo && study !== 'graded' ? onSeek : undefined;
  const reserved = seek ? 104 : demo && onKeyboardLock ? 52 : 0;
  const inline = width >= 312 + reserved &&
    (short || display.layout === 'immersive' || (display.layout === 'auto' && width > height));
  const input = !demo && (!inline || width >= 520 + reserved + (scale - 1) * 160);
  const padding = wide ? 12 : 4;
  // Reserve the same width in both modes: a live switch must not resize the field under held fingers.
  const segmented = wide && (!inline || width >= 1100 * scale);
  const modeWidth = !onVisualizerModeChange ? 0 : segmented ? 136 * scale
    : width >= (inline ? 520 : 336) * scale ? 40 + 52 * scale : 48;
  const visualMode = (display.visualizer ?? defaultVisualizer).mode;
  const concert = visualMode === 'concert';
  const destination = concert ? 'Learn' : 'Concert';
  const ModeIcon = concert ? BookOpen : Sparkles;
  const modeInk = concert ? colors.primarySoft : colors.violetText;
  const heading = inline ? Math.max(144, 100 + modeWidth) + (input ? (wide ? 248 : 160) * scale : 0) : 0;
  const room = width - padding * 2 - heading - reserved;
  const showPlay = room >= 300 * scale;
  const playWidth = showPlay ? 48 + 54 * scale : 48;
  const showSettings = wide && room >= 340 * scale;
  const controlsWidth = showSettings ? 64 + 60 * scale : 48;
  const slots = Math.floor((room - playWidth - controlsWidth - 56) / 52);
  const captions = wide && room >= 720 * scale;
  const PlayIcon = playLabel === 'Pause' ? Pause : Play;
  const LockIcon = keyboardLocked ? LockKeyhole : LockKeyholeOpen;
  const next = nextView[display.view];
  const restricted = clickRestriction(mic, options.mode, display.sound);
  const click = !restricted && display.metronome;
  const { fullPart } = useMemo(() => practiceParts(song), [song]);
  const hand = options.hand && options.hand !== 'both' ? hands[options.hand] : fullPart;
  const mode = demo ? 'Demo · not graded' : study === 'rehearsal' ? 'Free practice · not graded' : modes[options.mode];
  const section = sectionName(song, options);
  function jump(seconds: -10 | 10) {
    if (!seek) return null;
    const Icon = seconds < 0 ? Rewind : FastForward;
    return (
      <PressTarget accessibilityLabel={seconds < 0 ? 'Back 10 seconds' : 'Forward 10 seconds'}
        accessibilityHint="Moves in the selected music at your practice tempo."
        disabled={busy || playLabel === 'Play'} onPress={() => seek(seconds)} style={ui.icon}>
        <Icon size={18} color={colors.text} />
        <AppText variant="meta" maxFontSizeMultiplier={1.4} style={ui.numbers}>10 s</AppText>
      </PressTarget>
    );
  }
  return (
    <View testID="player-toolbar" style={[
      styles.toolbar, { backgroundColor: colors.backdrop, paddingHorizontal: padding, paddingVertical: short ? 0 : wide ? 8 : 4 },
      inline && styles.row,
    ]}>
      <View style={[styles.row, inline && ui.grow]}>
        <IconAction label="Back" onPress={onBack} icon={<ArrowLeft color={colors.text} />} />
        <View style={ui.grow}>
          <AppText accessibilityRole="header" accessibilityLabel={song.title}
            accessibilityHint={compactTitle ? `${mode} · ${section}` : undefined}
            variant={wide ? 'heading' : 'label'} numberOfLines={1}>{song.title}</AppText>
          {!compactTitle && (
            <View style={styles.row}>
              <AppText numberOfLines={1} variant="caption" color={colors.violetText} style={styles.shrink}>
                {mode}
              </AppText>
              {(wide || !inline || options.fromMeasure || options.toMeasure) && (
                <AppText variant="caption" color={colors.secondary} numberOfLines={1} style={ui.grow}>
                  · {section}
                </AppText>
              )}
            </View>
          )}
        </View>
        {input && <DeviceLink prominent={wide} />}
        {onVisualizerModeChange && (segmented ? (
          <View style={{ width: modeWidth, height: 48 }}>
            <VisualizerModes live mode={visualMode} onChange={onVisualizerModeChange} disabled={busy} />
          </View>
        ) : (
          <PressTarget accessibilityLabel={`Switch to ${destination}`} disabled={busy}
            onPress={() => onVisualizerModeChange(concert ? 'learn' : 'concert')}
            style={[styles.tool, {
              width: modeWidth, height: 48, backgroundColor: colors.raised, borderRadius: radii.pill,
              borderWidth: 1, borderColor: name === 'contrast' ? colors.outline : colors.divider,
            }]}>
            <ModeIcon size={18} color={modeInk} />
            {modeWidth > 48 && (
              <View style={styles.destination}>
                {scale <= 1.25 && <AppText variant="meta" color={colors.secondary}>Switch to</AppText>}
                <AppText variant="caption" color={modeInk}>{destination}</AppText>
              </View>
            )}
          </PressTarget>
        ))}
      </View>
      <View style={[styles.row, styles.actions, { backgroundColor: colors.surface, borderRadius: radii.pill }]}>
        {jump(-10)}
        <PressTarget
          accessibilityLabel={playLabel} accessibilityState={{ busy, disabled: busy }} disabled={busy}
          onPress={onPlay} style={[styles.play, { width: playWidth, backgroundColor: colors.primary, borderRadius: radii.pill }]}
        >
          {busy ? <ActivityIndicator color={colors.bg} /> : <PlayIcon color={colors.bg} fill={colors.bg} size={18} />}
          {showPlay && <AppText variant="label" color={colors.bg}>{playLabel}</AppText>}
        </PressTarget>
        {jump(10)}
        {demo && concert && onKeyboardLock && (
          <PressTarget accessibilityLabel={keyboardLocked ? 'Unlock keyboard' : 'Lock keyboard'}
            accessibilityState={{ selected: keyboardLocked, disabled: busy }} disabled={busy}
            accessibilityHint="Only affects your touches, not the notes in the demo."
            onPress={() => onKeyboardLock(!keyboardLocked)}
            style={[styles.tool, captions && styles.captioned, keyboardLocked && { backgroundColor: colors.selection }]}>
            <LockIcon size={21} color={keyboardLocked ? colors.primary : colors.text} />
            {captions && <AppText variant="label">{keyboardLocked ? 'Unlock keys' : 'Lock keys'}</AppText>}
          </PressTarget>
        )}
        <IconAction label="Restart" disabled={busy} icon={<RotateCcw size={21} color={colors.text} />} onPress={onRestart} />
        {slots >= 1 && (
          <IconAction label={`Switch to ${views[next]}`} icon={<PanelsTopLeft size={22} color={colors.text} />}
            disabled={busy} onPress={() => onView(next)} />
        )}
        {slots >= 2 && (
          <PressTarget
            accessibilityRole="switch" accessibilityLabel="Metronome" accessibilityHint={restricted}
            accessibilityState={{ checked: click, disabled: !!restricted || busy }} disabled={!!restricted || busy}
            style={[ui.icon, click && { backgroundColor: colors.selection }]} onPress={() => onMetronome(!click)}
          >
            <Metronome size={22} color={click ? colors.primary : colors.text} />
            {click && <View style={[styles.on, { backgroundColor: colors.primary }]} />}
          </PressTarget>
        )}
        {slots >= 3 && study !== 'graded' && (
          <PressTarget accessibilityLabel="Tempo" onPress={() => onControls('playback')} disabled={busy}
            style={[styles.tool, captions && styles.captioned]}>
            <Gauge size={21} color={colors.text} />
            {captions && <AppText variant="label">Tempo</AppText>}
          </PressTarget>
        )}
        {slots >= 4 && study !== 'graded' && (
          <PressTarget accessibilityLabel={`Part · ${hand}`} onPress={() => onControls('section')} disabled={busy}
            style={[styles.tool, captions && styles.captioned]}>
            <Hand size={20} color={colors.text} />
            {captions && <AppText variant="label">{hand}</AppText>}
          </PressTarget>
        )}
        {slots >= 5 && study !== 'graded' && (
          <PressTarget
            accessibilityLabel="Repeat section" accessibilityState={{ selected: !!options.loop }}
            accessibilityHint={options.loop ? 'Confirm a new run without repetition.' : 'Choose measures and confirm a new loop.'}
            disabled={busy} onPress={() => onControls('loop')}
            style={[styles.tool, captions && styles.captioned, options.loop && { backgroundColor: colors.selection }]}
          >
            <Repeat size={21} color={options.loop ? colors.primary : colors.text} />
            {captions && <AppText variant="label">Loop</AppText>}
          </PressTarget>
        )}
        <PressTarget accessibilityLabel="Practice controls" disabled={busy} onPress={() => onControls('display')}
          style={[styles.tool, showSettings && styles.captioned, { backgroundColor: colors.raised, borderRadius: radii.pill }]}>
          <SlidersHorizontal size={20} color={colors.text} />
          {showSettings && <AppText variant="label">Controls</AppText>}
        </PressTarget>
      </View>
    </View>
  );
}

interface PositionProps {
  bar: string;
  beat: number;
  tempo: number;
  active: boolean;
  progress: number;
  accuracy?: number;
  loop?: number;
  mic: boolean;
  reading?: string;
}

// Only a new transport beat pulses. A wait gate, hold, or repeated note never starts a second clock.
export const PositionStrip = memo(function PositionStrip({
  bar, beat, tempo, active, progress, accuracy, loop, mic, reading,
}: PositionProps) {
  const { colors, motion } = useTheme();
  const { width, height, scale } = usePracticeSize();
  // Allocate space before the first pitch arrives so listening never moves the keyboard.
  const stacked = height >= 400 && width < (370 + (loop ? 64 : 0) + (mic ? 144 : 0)) * scale;
  const type = width >= 732 && height >= 440 ? 'label' : 'caption';
  const pulse = useSharedValue(0);
  useEffect(() => {
    if (!active || motion !== 'full') {
      pulse.set(0);
      return;
    }
    pulse.set(1);
    pulse.set(withTiming(0, { duration: motionTokens.normal }));
  }, [active, bar, beat, loop, motion, pulse]);
  const halo = useAnimatedStyle(() => ({ opacity: pulse.get() * 0.4, transform: [{ scale: 2 - pulse.get() }] }));
  const ink = !active ? colors.muted : beat < 0 ? colors.amber : beat === 1 ? colors.primary : colors.blue;
  return (
    <View style={{ backgroundColor: colors.backdrop }}>
      <View style={[styles.row, styles.inset]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.track, { paddingVertical: height < 360 ? 0 : 4 }]}>
          <View style={[styles.readout, !stacked && styles.row]}>
            <View style={ui.row}>
              <View style={[styles.dot, { backgroundColor: ink }]}>
                <Animated.View style={[styles.dot, { backgroundColor: ink }, halo]} />
              </View>
              <AppText variant={type} color={colors.secondary} style={ui.numbers}>
                Bar {bar} · {beat < 0 ? `Count in ${-beat}` : `Beat ${beat}`} · {tempo} BPM
              </AppText>
              {loop !== undefined && <AppText variant={type} color={colors.violetText}>Loop {loop}</AppText>}
            </View>
            <AppText variant={type} color={colors.primarySoft} style={ui.numbers}>
              {Math.round(progress * 100)}% through{accuracy !== undefined && ` · ${accuracy}% accurate`}
            </AppText>
          </View>
          {reading && <AppText variant={type} color={colors.secondary} style={ui.numbers}>{reading}</AppText>}
        </ScrollView>
      </View>
      <Meter label="Practice progress" value={progress} />
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  toolbar: { gap: 4 },
  destination: { alignItems: 'center' },
  shrink: { flexShrink: 1 },
  actions: { justifyContent: 'space-between' },
  tool: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 12, gap: 8 },
  captioned: { paddingHorizontal: 12 },
  play: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  on: { position: 'absolute', bottom: 4, width: 12, height: 3, borderRadius: 2 },
  inset: { paddingHorizontal: 16 },
  track: { flexGrow: 1, alignItems: 'center', paddingHorizontal: 4, gap: 16 },
  readout: { flexGrow: 1, justifyContent: 'space-between' },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
