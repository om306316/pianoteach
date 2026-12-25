import { router } from 'expo-router';
import { View } from 'react-native';
import type { Song, SongNote } from '../contracts';
import { Button } from '../design';
import type { PlayOptions } from '../practice/session';
import { Caption, ui } from '../screens/ui';
export { observe } from './checkTrace';

// Quarter-note position, length, then simultaneous MIDI pitches. No input is generated here.
type Group = [number, number, ...number[]];

function study(id: string, title: string, tempo: number, groups: Group[], mode: 'wait' | 'continuous' = 'wait', strictHold = false) {
  const song: Song = {
    id: `usb-check-${id}`, title: `USB check · ${title} · Not saved`, tempo,
    timeSignature: { numerator: 4, denominator: 4 }, sourceType: 'manual', metadata: {},
    totalMeasures: Math.ceil(Math.max(...groups.map(([start, duration]) => start + duration)) / 4),
    tracks: [{
      id: 'piano', name: 'Piano',
      notes: groups.flatMap(([startBeat, durationBeats, ...pitches], i) => pitches.map((midiNote): SongNote => ({
        id: `${i}-${midiNote}`, startBeat, durationBeats, measure: 1 + Math.floor(startBeat / 4), midiNote,
        hand: midiNote < 60 ? 'left' : 'right',
      }))),
    }],
  };
  const options: PlayOptions = {
    mode, countInBeats: 2, strictHold, tolerateOctave: false, penalizeExtras: true,
  };
  return { id, song, options };
}

export const studies = [
  study('warmup', 'Four notes', 60, [
    [0, 1, 60], [1, 1, 62], [2, 1, 64], [3, 1, 67],
  ]),
  study('harmony', 'Intervals and harmony', 75, [
    [0, 0.5, 60, 64], [1, 0.5, 60, 72], [2, 0.5, 60, 64, 67], [3, 0.5, 60, 63, 67],
    [4, 0.5, 66, 70, 73], [5, 0.5, 63, 67, 72], [6, 0.5, 67, 71, 74, 77], [7, 0.5, 60, 64, 67, 71],
  ]),
  study('retry', 'Chord retries', 75, [
    [0, 0.5, 60, 64, 67], [1, 0.5, 62, 65, 69], [2, 0.5, 64, 67, 71], [3, 0.5, 60, 64, 67, 70],
  ]),
  study('holds', 'Strict holds and pedal', 60, [
    [0, 1, 60], [1, 1, 62, 66], [2, 2, 48], [2, 1, 60, 64, 67], [4, 1, 72],
  ], 'wait', true),
  study('motion', 'Broken chords and syncopation', 100, [
    [1, 0.25, 60], [1.5, 0.25, 64], [2, 0.25, 67], [2.5, 0.25, 72],
    [3, 0.125, 64], [3.25, 0.125, 64], [3.5, 0.125, 64], [3.75, 0.125, 64],
    [4.5, 0.5, 62, 66], [5.25, 0.5, 64, 67], [6.5, 0.5, 67, 71, 74], [7.25, 0.5, 60, 64, 67],
  ], 'continuous'),
  study('hands', 'Independent hands', 80, [
    [1, 3, 48], [1, 0.75, 60, 64, 67], [2, 0.75, 62, 65, 69], [3, 0.75, 64, 67, 71],
    [4.5, 2, 43], [4.5, 1, 62, 65, 67, 71], [6, 0.75, 60, 64, 67], [7, 0.75, 48, 72],
  ], 'continuous', true),
];

// A new Android VIEW intent can pause the activity and close its physical MIDI port.
export function UsbChecks() {
  return (
    <View style={ui.group}>
      <Caption>USB checks · Development only · Not saved</Caption>
      <View style={ui.wrap}>
        {studies.map(({ id }) => (
          <Button key={id} variant="secondary" label={id} accessibilityLabel={`USB study: ${id}`}
            onPress={() => router.push({ pathname: '/practice', params: { usbCheck: id } })} />
        ))}
      </View>
    </View>
  );
}
