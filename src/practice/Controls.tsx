import { X } from 'lucide-react-native';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { defaultVisualizer, noteName, type Preferences, type Song, type VisualizerPreferences } from '@/contracts';
import { AppText, Button, Chip, PressTarget, useTheme } from '@/design';
import { otherHand } from '@/engine/timeline';
import { findArrangement, practiceParts, tempoNote } from '@/repertoire';
import { describeSong, measureLabel, views } from '@/screens/model';
import { Caption, Choices, ErrorNotice, IconAction, Stepper, Toggle, ui, useAction } from '@/screens/ui';
import type { KeyLabels, PianoRange } from '@/visuals';
import { fullPiano } from '@/visuals/piano';
import { zoomNames } from '@/visuals/viewport';
import { OctaveButton } from '@/visuals/ZoomBar';
import { VisualizerSettings } from './VisualizerSettings';
import type { PlayOptions } from './session';

export const modes = { wait: 'Wait for Me', continuous: 'Continuous Play', demo: 'Demo' };
export const hands = { both: 'Both hands', right: 'Right', left: 'Left', melody: 'Melody' };
const layouts = { auto: 'Automatic', portrait: 'Portrait', immersive: 'Immersive' };
const keyboardSizes = { small: 'Small', medium: 'Medium', large: 'Large' };
const ranges = { ...zoomNames, window: 'Two octaves' };
const labels = {
  all: ['Beginner', 'All notes', 'Show every note name that fits.'],
  octaves: ['Normal', 'Octaves', 'Mark each C and highlight the notes to play.'],
  off: ['Minimal', 'Off', 'Hide key labels. The target cue stays visible.'],
};
const sounds = { app: 'App piano', external: 'Keyboard sound', silent: 'Silent' };
const pages = { display: 'Display', visualizer: 'Visualizer', playback: 'Playback', section: 'Section' };
const sheetWidth = 520;
export type ControlPage = keyof typeof pages | 'loop';

export interface Display {
  view: Preferences['style'];
  layout: keyof typeof layouts;
  labels: KeyLabels;
  keyboardSize: Preferences['keyboardSize'];
  range: keyof typeof ranges;
  low: number;
  metronome: boolean;
  sound: Preferences['sound'];
  sustain: boolean;
  hearOtherHand?: boolean;
  visualizer?: VisualizerPreferences;
}

export function octaveWindow(display: Display): PianoRange | undefined {
  if (display.range === 'window') return [display.low, Math.min(127, display.low + 24)];
  return undefined;
}

export function clickRestriction(mic: boolean, mode: PlayOptions['mode'], sound: Display['sound']) {
  if (mic && mode !== 'demo') return 'App sounds and clicks stay off while listening.';
  if (sound === 'silent') return 'Choose a sound to hear the metronome.';
  return undefined;
}

export function usePracticeSize() {
  const { width, height, fontScale } = useWindowDimensions();
  const { top, bottom, left, right } = useSafeAreaInsets();
  return { width: width - left - right, height: height - top - bottom, scale: Math.max(1, fontScale) };
}

interface Props {
  page: ControlPage;
  song: Song;
  initial: PlayOptions;
  graded?: boolean;
  display: Display;
  mic: boolean;
  measure?: number;
  onClose: () => void;
  onInput: () => void;
  onApply: (display: Display, options?: PlayOptions, measure?: number) => Promise<void>;
  renderPreview?: (settings: VisualizerPreferences) => ReactNode;
}

function DisplaySettings({ settings, outside, change }: {
  settings: Display; outside: number; change: (setting: Partial<Display>) => void;
}) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const { low } = settings;
  const move = (low: number) => change({ low });
  return (
    <>
      <Choices label="View" options={views} value={settings.view} onChange={view => change({ view })} />
      <View style={ui.group}>
        <AppText variant="label">Key labels</AppText>
        <View style={ui.wrap}>
          {(Object.keys(labels) as KeyLabels[]).map(key => {
            const [title, label, hint] = labels[key];
            const selected = settings.labels === key;
            return (
              <PressTarget
                key={key} accessibilityLabel={label} accessibilityHint={`${title}. ${hint}`}
                accessibilityState={{ selected }} onPress={() => change({ labels: key })}
                style={[styles.level, {
                  flexBasis: 88 * Math.max(1, fontScale), backgroundColor: selected ? colors.selection : colors.raised,
                }]}
              >
                <AppText variant="label" color={selected ? colors.primarySoft : colors.text}>{title}</AppText>
                <AppText variant="caption" color={selected ? colors.primary : colors.secondary}>{label}</AppText>
                {selected && <View style={[styles.indicator, { backgroundColor: colors.primary }]} />}
              </PressTarget>
            );
          })}
        </View>
        <Caption>{labels[settings.labels][2]}</Caption>
      </View>
      <View style={ui.group}>
        <Choices label="Keyboard size" options={keyboardSizes} value={settings.keyboardSize}
          onChange={keyboardSize => change({ keyboardSize })} />
        <Caption>Small leaves room for the music. Large brings the keys closer.</Caption>
      </View>
      <View style={ui.group}>
        <Choices label="Keyboard zoom" options={ranges} value={settings.range} onChange={range => change({ range })} />
        {settings.range === 'window' ? (
          <>
            <View style={[ui.row, styles.window, { backgroundColor: colors.raised }]}>
              <OctaveButton low={low} onChange={move} />
              <AppText variant="label" style={[ui.grow, styles.center]}>{noteName(low)}–{noteName(Math.min(low + 24, 127))}</AppText>
              <OctaveButton low={low} up onChange={move} />
            </View>
            <Caption>Swipe the falling notes or the target cue, or use the arrows to move by an octave.</Caption>
          </>
        ) : (
          <Caption>
            {settings.range === 'fit' ? 'Auto Fit follows your selected notes and hands.'
              : settings.range === 'focused' ? 'Focused favors wider keys for close practice.'
              : settings.range === 'balanced' ? 'Balanced favors a wider range for larger leaps.'
              : `A0–C8 · 88 keys.${outside ? ` ${outside} ${outside === 1 ? 'note' : 'notes'} outside this range in the piece.` : ''}`}
            {settings.range !== 'full' && ' The view expands when needed to keep falling notes in sight.'}
            {' '}Arrows flag notes beyond the edges. Swipe the cue or falling notes to move. Tap the zoom icon to adjust or reset without pausing.
          </Caption>
        )}
      </View>
      <View style={ui.group}>
        <Choices label="Layout" options={layouts} value={settings.layout} onChange={layout => change({ layout })} />
        <Caption>Automatic follows the window. Portrait stacks the toolbar. Immersive and short windows keep it in one row.</Caption>
      </View>
    </>
  );
}

export function Controls({ page, song, initial, display, mic, measure, graded, onClose, onInput, onApply, renderPreview }: Props) {
  const { colors, motion, radii } = useTheme();
  const { width, height, scale: fontScale } = usePracticeSize();
  const side = width >= 680 && width > height;
  const short = height < 480 * fontScale;
  const wrapTabs = Math.min(sheetWidth, width) < 328 * fontScale;
  const pinPreview = height >= (wrapTabs ? 640 : 560) * fontScale;
  const [tab, setTab] = useState<keyof typeof pages>(
    graded && (page === 'loop' || page === 'section') ? 'playback' : page === 'loop' ? 'section' : page,
  );
  const [options, setOptions] = useState(page === 'loop' && !graded ? { ...initial, loop: !initial.loop } : initial);
  const [settings, setSettings] = useState(display);
  const [destination, setDestination] = useState(graded ? undefined : measure);
  const seekWidth = useRef(0);
  const visualizer = settings.visualizer ?? defaultVisualizer;
  const [bars] = useState(() => describeSong(song).measures);
  const [outside] = useState(() => song.tracks.reduce((count, track) =>
    count + track.notes.filter(note => note.midiNote < fullPiano[0] || note.midiNote > fullPiano[1]).length, 0));
  const { run, busy, error, setError } = useAction();
  const from = options.fromMeasure ?? 1;
  const to = options.toMeasure ?? bars;
  const tracks = song.tracks.filter(t => t.notes.length).map(t => t.id);
  const ids = options.trackIds ?? tracks;
  const tempo = options.tempo ?? song.tempo;
  // Restoring defaults or reselecting the same tracks in another order must not lose the checkpoint.
  const selection = (o: PlayOptions) => JSON.stringify([
    o.mode, o.hand ?? 'both', [...(o.trackIds ?? tracks)].sort(), o.fromMeasure ?? 1, o.toMeasure ?? bars,
    o.tempo ?? song.tempo, o.countInBeats, !!o.loop, !!o.strictHold, !!o.tolerateOctave, o.penalizeExtras ?? true,
  ]);
  const changed = selection(initial) !== selection(options);
  const jump = !changed && destination !== undefined && destination !== measure;
  const jumpLabel = destination === undefined ? undefined : measureLabel(song, destination);
  function move(value: number) {
    setError(null);
    setDestination(Math.max(from, Math.min(to, value)));
  }
  const listening = mic && options.mode !== 'demo';
  const restricted = clickRestriction(mic, options.mode, settings.sound);
  const { parts, fullPart, handInfo } = useMemo(() => practiceParts(song), [song]);
  const backing = useMemo(() => otherHand(song, options), [song, options]);
  const backingHint = mic ? 'Use Touch or MIDI to hear the other hand.'
    : settings.sound !== 'app' ? 'Choose App piano under Playback to hear the other hand.'
    : !parts.includes('left') || !parts.includes('right') ? 'Choose a piece with assigned left and right parts.'
    : options.hand !== 'left' && options.hand !== 'right' ? 'Choose Left or Right under Section to practise one part.'
    : !backing ? 'Select tracks and measures with both hands assigned.'
    : undefined;
  const unavailable = options.mode === 'demo' || !!backingHint;
  const applied = unavailable && settings.hearOtherHand ? { ...settings, hearOtherHand: false } : settings;
  const accompaniment = options.mode !== 'demo' && (!graded || backing) && (
    <Toggle label="Hear other hand" disabled={unavailable} value={!unavailable && !!settings.hearOtherHand}
      hint={backingHint ?? `App piano plays the ${backing} hand. Only your ${options.hand} hand is scored.`}
      onChange={hearOtherHand => setSettings({ ...settings, hearOtherHand })} />
  );
  const partOptions = Object.fromEntries(parts.map(key => [
    key, key === 'both' && fullPart !== hands.both ? 'All notes' : hands[key],
  ])) as typeof hands;
  const fallback = tempoNote(findArrangement(song.id)?.arrangement);
  function change(patch: Partial<PlayOptions>) {
    setError(null);
    setOptions({ ...options, ...patch });
  }
  const adjust = (tempo: number) => change({ tempo: tempo === song.tempo ? undefined : tempo });
  const preview = tab === 'visualizer' && renderPreview && (
    <View style={[styles.preview, { backgroundColor: colors.bg, height: short ? 104 : 132 }]}>
      {renderPreview(visualizer)}
    </View>
  );
  const playback = tab === 'playback' && (
    <>
      {destination !== undefined && from < to && !changed && (
        <View style={ui.label}>
          <Stepper label="Jump to measure" value={destination} displayValue={jumpLabel} min={from} max={to} onChange={move} />
          <Pressable accessibilityRole="adjustable" accessibilityLabel="Practice position"
            accessibilityValue={{ min: from, max: to, now: destination, text: `Measure ${jumpLabel}` }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={e => move(destination + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
            style={{ minHeight: 48, justifyContent: 'center' }}
            onLayout={e => { seekWidth.current = e.nativeEvent.layout.width; }}
            onPress={e => {
              if (seekWidth.current) move(from + Math.round((to - from) * e.nativeEvent.locationX / seekWidth.current));
            }}>
            <View pointerEvents="none" style={[ui.meter, { backgroundColor: colors.divider }]}>
              <View style={{ height: '100%', backgroundColor: colors.cyan, width: `${(destination - from) / (to - from) * 100}%` }} />
            </View>
          </Pressable>
          <Caption>Tap the timeline to move within this section. Jumping keeps your attempts and pauses playback. It won’t count as a full song.</Caption>
        </View>
      )}
      {graded ? (
        <Caption>Academy · {modes[options.mode]} at {Math.round(tempo)} BPM · {options.countInBeats} count-in beats. Use Free practice on the lesson page to change tempo, section or hands without earning a grade.</Caption>
      ) : <View style={ui.group}>
        <Stepper label="Tempo" suffix=" BPM" min={Math.min(song.tempo / 2, 20)} max={Math.max(song.tempo, 260)}
          value={Number(tempo.toFixed(2)) || tempo} step={5} onChange={adjust} />
        <View style={ui.wrap}>
          {[50, 75, 100].map(speed => {
            const value = song.tempo * (speed / 100);
            return <Chip key={speed} label={speed === 100 ? (fallback ? 'Default' : 'Original') : `${speed}%`}
              selected={value === tempo} onPress={() => adjust(value)} />;
          })}
        </View>
        {!!fallback && <Caption>{fallback}</Caption>}
      </View>}
      {!graded && <Choices label="Mode" options={modes} value={options.mode} onChange={mode => change({ mode })} />}
      {!graded && <Stepper label="Count-in beats" min={0} max={8} value={options.countInBeats} onChange={countInBeats => change({ countInBeats })} />}
      <View style={ui.group}>
        <Choices label="Sound" options={sounds} disabled={listening} value={settings.sound} onChange={sound => setSettings({ ...settings, sound })} />
        <Toggle label="Sustain" value={settings.sustain} disabled={listening || settings.sound !== 'app'}
          hint={listening ? 'Use Touch or MIDI to sustain your notes.'
            : settings.sound !== 'app' ? 'Choose App piano to sustain your notes.'
            : 'Let up to 128 released notes ring out. This affects only your playing, not the demo or your grade.'}
          onChange={sustain => setSettings({ ...settings, sustain })} />
        {accompaniment}
        <Toggle label="Metronome" value={!restricted && settings.metronome} disabled={!!restricted}
          onChange={metronome => setSettings({ ...settings, metronome })} />
        <Caption>{restricted ?? (settings.sound === 'external'
          ? 'Use your keyboard’s own speakers. For a demo on this device, choose App piano.'
          : 'Sound and metronome changes keep your place.')}</Caption>
      </View>
      {initial.mode !== 'demo' && <Button label="Input settings" variant="secondary" onPress={onInput} disabled={busy} />}
    </>
  );
  const section = !graded && tab === 'section' && (
    <>
      <View style={ui.group}>
        {parts.length > 1
          ? <Choices label="Part" options={partOptions} value={options.hand ?? 'both'} onChange={hand => change({ hand })} />
          : <AppText variant="label">Part · {fullPart}</AppText>}
        {!!handInfo && <Caption>{handInfo}</Caption>}
        {accompaniment}
        {listening && <Caption>The microphone hears one note at a time. For chords, choose Melody or switch to MIDI or Touch.</Caption>}
      </View>
      <View style={[ui.group, styles.section, { backgroundColor: colors.raised }]}>
        <Toggle label="Repeat section" value={!!options.loop} hint="Loop until you pause. Loops don't count as a full song."
          onChange={loop => change({ loop })} />
        {bars > 1 && (
          <>
            <Stepper label="From measure" min={1} max={to} value={from} displayValue={measureLabel(song, from)}
              onChange={fromMeasure => change({ fromMeasure })} />
            <Stepper label="Through measure" min={from} max={bars} value={to} displayValue={measureLabel(song, to)}
              onChange={toMeasure => change({ toMeasure })} />
          </>
        )}
      </View>
      {song.tracks.length > 1 && (
        <View style={ui.group}>
          <AppText variant="label">Tracks</AppText>
          <View style={ui.wrap}>
            {song.tracks.map((t, i) => (
              <Chip key={t.id} disabled={!t.notes.length} selected={ids.includes(t.id)} label={`${i + 1}. ${t.name}`}
                onPress={() => change({ trackIds: ids.includes(t.id)
                  ? ids.filter(id => id !== t.id) : [...ids, t.id] })} />
            ))}
          </View>
        </View>
      )}
      {options.mode !== 'demo' && (
        <View style={ui.group}>
          <AppText variant="heading">Evaluation</AppText>
          <Toggle label="Strict holds" value={!!options.strictHold} onChange={strictHold => change({ strictHold })} />
          <Toggle label="Accept other octaves" value={!!options.tolerateOctave} onChange={tolerateOctave => change({ tolerateOctave })} />
          <Toggle label="Penalize extra keys" value={options.penalizeExtras ?? true} onChange={penalizeExtras => change({ penalizeExtras })} />
        </View>
      )}
    </>
  );
  const actions = (
    <View style={ui.group}>
      <ErrorNotice error={ids.length ? error : 'Select a track to practice.'} />
      {changed && <Caption color={colors.amber}>This starts a new run from the selected section.</Caption>}
      <View style={fontScale > 1.3 ? ui.group : ui.row}>
        <Button label="Cancel" variant="ghost" disabled={busy} onPress={onClose} />
        <Button label={changed ? 'Apply and restart' : jump ? `Jump to bar ${jumpLabel}` : 'Apply controls'}
          style={fontScale <= 1.3 && ui.grow} busy={busy} disabled={!ids.length}
          onPress={() => run(() => jump ? onApply(applied, undefined, destination) : onApply(applied, changed ? options : undefined))} />
      </View>
    </View>
  );
  return (
    <Modal visible transparent statusBarTranslucent navigationBarTranslucent
      onRequestClose={() => { if (!busy) onClose(); }} animationType={motion === 'full' ? 'fade' : 'none'}>
      <SafeAreaView style={[styles.overlay, { backgroundColor: `${colors.bg}B8` }]}>
        <Pressable style={StyleSheet.absoluteFill} accessible={false} disabled={busy} onPress={onClose} />
        <View accessibilityViewIsModal style={[
          styles.sheet, { backgroundColor: colors.surface, borderTopLeftRadius: radii.lg },
          side ? { alignSelf: 'flex-end', borderBottomLeftRadius: radii.lg }
            : { borderTopRightRadius: radii.lg, height: short ? '100%' : '94%' },
        ]}>
          <View style={[ui.row, styles.heading]}>
            <View style={ui.grow}>
              <AppText variant={short ? 'heading' : 'title'} accessibilityRole="header" numberOfLines={1}>Practice controls</AppText>
              {!short && <AppText numberOfLines={1} variant="caption" color={colors.secondary}>{song.title}</AppText>}
            </View>
            <IconAction label="Close practice controls" icon={<X color={colors.text} />} disabled={busy} onPress={onClose} />
          </View>
          <View style={[styles.tabRow, { backgroundColor: colors.backdrop }]}>
            {(Object.keys(pages) as (keyof typeof pages)[]).filter(key => !graded || key !== 'section').map(key => (
              <PressTarget key={key} accessibilityRole="tab" accessibilityLabel={pages[key]}
                accessibilityState={{ selected: tab === key }} onPress={() => setTab(key)}
                style={[styles.tab, { width: wrapTabs ? '50%' : '25%' }, tab === key && { backgroundColor: colors.selection }]}>
                <AppText variant="label" color={tab === key ? colors.primarySoft : colors.secondary}>{pages[key]}</AppText>
                {tab === key && <View style={[styles.indicator, { backgroundColor: colors.primary }]} />}
              </PressTarget>
            ))}
          </View>
          {pinPreview && preview && <View style={styles.previewInset}>{preview}</View>}
          <ScrollView key={tab} style={ui.grow} contentContainerStyle={styles.body}>
            {!pinPreview && preview}
            {tab === 'display' && <DisplaySettings settings={settings} outside={outside} change={patch => setSettings({ ...settings, ...patch })} />}
            {tab === 'visualizer' && (
              <VisualizerSettings value={visualizer} onChange={visualizer => setSettings({ ...settings, visualizer })} />
            )}
            {playback}
            {section}
            {short && actions}
          </ScrollView>
          {!short && <View style={[styles.actions, { backgroundColor: colors.backdrop }]}>{actions}</View>}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  sheet: { width: '100%', maxWidth: sheetWidth, height: '100%', alignSelf: 'center', overflow: 'hidden' },
  heading: { paddingHorizontal: 16, paddingTop: 8 },
  tabRow: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: 8, borderRadius: 20 },
  tab: { justifyContent: 'center', alignItems: 'center', paddingHorizontal: 4, paddingVertical: 6, borderRadius: 20 },
  indicator: { position: 'absolute', bottom: 5, width: 20, height: 2, borderRadius: 2 },
  previewInset: { paddingHorizontal: 16, paddingTop: 12 },
  preview: { borderRadius: 16, overflow: 'hidden' },
  body: { padding: 16, gap: 20 },
  actions: { padding: 16 },
  level: { flexGrow: 1, flexShrink: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 12, padding: 8 },
  window: { borderRadius: 12 },
  center: { textAlign: 'center' },
  section: { padding: 12, borderRadius: 16 },
});
