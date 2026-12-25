import { useState } from 'react';
import { Modal, View } from 'react-native';
import { noteName, type Preferences, type Song } from '@/contracts';
import { AppText, Button, Chip, useTheme } from '@/design';
import { describeSong, views } from '@/screens/model';
import { Caption, Choices, Columns, ErrorNotice, Heading, Page, Stepper, Toggle, ui, useAction } from '@/screens/ui';
import type { KeyLabels, PianoRange } from '@/visuals';
import type { PlayOptions } from './session';

export const modes = { wait: 'Wait for Me', continuous: 'Continuous Play', demo: 'Demo' };
const hands = { both: 'Both hands', right: 'Right', left: 'Left', melody: 'Melody' };
const ranges = { fit: 'Fit notes', full: '61 keys', window: 'Two octaves' };
const labels = { off: 'Off', octaves: 'Octaves', all: 'All notes' };
const sounds = { app: 'App piano', external: 'Keyboard sound', silent: 'Silent' };

export interface Display {
  view: Preferences['style'];
  labels: KeyLabels;
  range: keyof typeof ranges;
  low: number;
  metronome: boolean;
  sound: Preferences['sound'];
}

export function visibleRange(display: Display): PianoRange | undefined {
  if (display.range === 'full') return [36, 96];
  if (display.range === 'window') return [display.low, Math.min(127, display.low + 24)];
  return undefined;
}

interface Props {
  song: Song;
  initial: PlayOptions;
  display: Display;
  mic: boolean;
  onClose: () => void;
  onApply: (display: Display, options?: PlayOptions) => Promise<void>;
}

export function Controls({ song, initial, display, mic, onClose, onApply }: Props) {
  const { colors, motion } = useTheme();
  const [options, setOptions] = useState(initial);
  const [settings, setSettings] = useState(display);
  const [bars] = useState(() => describeSong(song).measures);
  const { run, busy, error } = useAction();
  const from = options.fromMeasure ?? 1;
  const to = options.toMeasure ?? bars;
  const ids = options.trackIds ?? song.tracks.filter(t => t.notes.length).map(t => t.id);
  const changed = JSON.stringify(initial) !== JSON.stringify(options);
  const listening = mic && options.mode !== 'demo';
  const viewAndSound = (
      <>
        <Choices label="View" options={views} value={settings.view} onChange={view => setSettings({ ...settings, view })} />
        <Choices label="Key labels" options={labels} value={settings.labels} onChange={labels => setSettings({ ...settings, labels })} />
        <Choices label="Keyboard range" options={ranges} value={settings.range} onChange={range => setSettings({ ...settings, range })} />
        {settings.range === 'window' && (
          <View style={ui.label}>
            <Stepper label="Lowest key (MIDI)" value={settings.low} min={0} max={108} step={12}
              onChange={low => setSettings({ ...settings, low })} />
            <Caption>{noteName(settings.low)} to {noteName(Math.min(settings.low + 24, 127))}. Arrows point to off-screen targets.</Caption>
          </View>
        )}
        <Choices label="Sound" options={sounds} value={settings.sound} onChange={sound => setSettings({ ...settings, sound })} />
        <Toggle label="Metronome" value={settings.metronome} disabled={listening || settings.sound === 'silent'}
          onChange={metronome => setSettings({ ...settings, metronome })} />
        <Caption>{listening ? 'Single notes only. App sounds and clicks stay off while listening. Use MIDI for chords.'
          : 'Keyboard sound uses your instrument’s own speakers. To hear a demo on this device, select App piano.'}</Caption>
      </>
  );
  const selection = (
      <>
        <AppText variant="title">New run</AppText>
        <Caption>Changes below start the selection again. Your previous attempt stays in Progress.</Caption>
        <Choices label="Mode" options={modes} value={options.mode} onChange={mode => setOptions({ ...options, mode })} />
        <Choices label="Part" options={hands} value={options.hand ?? 'both'} onChange={hand => setOptions({ ...options, hand })} />
        {song.tracks.length > 1 && (
          <View style={ui.group}>
            <AppText variant="label">Tracks</AppText>
            <View style={ui.wrap}>
              {song.tracks.map(t => (
                <Chip key={t.id} disabled={!t.notes.length} selected={ids.includes(t.id)} label={t.name}
                  onPress={() => setOptions({ ...options, trackIds: ids.includes(t.id)
                    ? ids.filter(id => id !== t.id) : [...ids, t.id] })} />
              ))}
            </View>
          </View>
        )}
        <Stepper label="Tempo" suffix=" BPM" min={Math.min(song.tempo, 20)} max={Math.max(song.tempo, 260)}
          value={options.tempo ?? song.tempo} step={5} onChange={tempo => setOptions({ ...options, tempo })} />
        <Stepper label="Count-in beats" min={0} max={8}
          value={options.countInBeats} onChange={countInBeats => setOptions({ ...options, countInBeats })} />
        {bars > 1 && (
          <>
            <Stepper label="From measure" min={1} max={to} value={from} onChange={fromMeasure => setOptions({ ...options, fromMeasure })} />
            <Stepper label="Through measure" min={from} max={bars} value={to} onChange={toMeasure => setOptions({ ...options, toMeasure })} />
          </>
        )}
        <Toggle label="Repeat section" value={!!options.loop} hint="Loop until you pause. Loops don't count as a full song."
          onChange={loop => setOptions({ ...options, loop })} />
        {options.mode !== 'demo' && (
          <>
            <Toggle label="Strict holds" value={!!options.strictHold} onChange={strictHold => setOptions({ ...options, strictHold })} />
            <Toggle label="Accept other octaves" value={!!options.tolerateOctave} onChange={tolerateOctave => setOptions({ ...options, tolerateOctave })} />
            <Toggle label="Penalize extra keys" value={!!options.penalizeExtras} onChange={penalizeExtras => setOptions({ ...options, penalizeExtras })} />
          </>
        )}
        {!ids.length && <Caption color={colors.coral}>Select a track to practice.</Caption>}
      </>
  );
  return (
    <Modal visible onRequestClose={onClose} animationType={motion === 'full' ? 'slide' : 'none'}>
      <Page wide>
        <Heading title="Practice controls" onBack={onClose} subtitle={song.title} />
        <Columns first={viewAndSound} second={selection} />
        <ErrorNotice error={error} />
        <Button label={changed ? 'Apply and restart' : 'Apply controls'} busy={busy} disabled={!ids.length}
          onPress={() => run(() => onApply(settings, changed ? options : undefined))} />
        <Button label="Cancel" variant="ghost" onPress={onClose} />
      </Page>
    </Modal>
  );
}
