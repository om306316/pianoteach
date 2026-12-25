/// <reference types="jest" />
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions } from 'react-native';
import { referenceScore } from '../../tests/reference-score';
import { Controls, type Display } from './Controls';
import { MusicStand, PositionStrip } from './MusicStand';

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/initializers', () => jest.requireActual('react-native-reanimated/src/initializers.ts'));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated/mock') }));
jest.mock('../runtime', () => ({ useStudio: () => 'touch', useDevice: () => ({ microphone: false }) }));

const window = Dimensions.get('window');
const song = referenceScore();
const options = { mode: 'wait', countInBeats: 2, startIndex: 1 } as const;
const display: Display = {
  layout: 'auto', range: 'fit', low: 48, view: 'tiles', labels: 'octaves', sound: 'app', metronome: true,
};
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.press(button(name));
const tab = (name: string) => fireEvent.press(screen.getByRole('tab', { name }));
const resize = (width: number, height: number, fontScale = 1) =>
  act(() => Dimensions.set({ window: { ...window, width, height, fontScale } }));

afterEach(async () => { await act(() => Dimensions.set({ window })); });

test('practice sheet preserves a checkpoint after resizing, changing labels and restoring the original tempo', async () => {
  await resize(320, 640, 1.75);
  const apply = jest.fn().mockResolvedValue(undefined);
  await render(<Controls page="display" song={song} initial={options} display={display}
    mic onApply={apply} onInput={jest.fn()} onClose={jest.fn()} />);
  await press('All notes');
  await press('Two octaves');
  await press('Higher octave');
  await press('Immersive');
  await resize(640, 320, 1.75);
  expect(screen.getByText('C4–C6')).toBeVisible();
  await tab('Playback');
  expect(screen.getByRole('switch', { name: 'Metronome', checked: false })).toBeDisabled();
  expect(button('Input settings')).toBeEnabled();
  await press('50%');
  expect(button('Apply and restart')).toBeEnabled();
  await press('Original');
  await press('Apply controls');
  expect(apply).toHaveBeenCalledWith(
    expect.objectContaining({ layout: 'immersive', range: 'window', low: 60, labels: 'all' }), undefined,
  );
});

test('practice sheet stages a loop, hand, bar and tempo as one explicit restart', async () => {
  const apply = jest.fn().mockResolvedValue(undefined);
  await render(<Controls page="loop" song={song} initial={options} display={display}
    mic={false} onApply={apply} onInput={jest.fn()} onClose={jest.fn()} />);
  expect(screen.getByRole('switch', { name: 'Repeat section' })).toBeChecked();
  await press('Right');
  await press('Decrease Through measure');
  await tab('Playback');
  await press('75%');
  await press('Silent');
  expect(screen.getByRole('switch', { name: 'Metronome', checked: false })).toBeDisabled();
  expect(apply).not.toHaveBeenCalled();
  await press('Apply and restart');
  expect(apply).toHaveBeenCalledWith(expect.objectContaining({ sound: 'silent' }),
    expect.objectContaining({ loop: true, hand: 'right', toMeasure: 1, tempo: 45 }));
});

test('practice stand toggles clicks live, opens shortcuts and keeps transport reachable when narrow', async () => {
  await resize(1280, 800);
  const click = jest.fn();
  const open = jest.fn();
  await render(<MusicStand song={song} options={options} display={display} mic={false} playLabel="Pause"
    busy={false} onBack={jest.fn()} onPlay={jest.fn()} onRestart={jest.fn()} onView={jest.fn()}
    onMetronome={click} onControls={open} />);
  await fireEvent.press(screen.getByRole('switch', { name: 'Metronome' }));
  expect(click).toHaveBeenCalledWith(false);
  expect(open).not.toHaveBeenCalled();
  await press('Tempo');
  await press('Part · Both hands');
  await press('Repeat section');
  await resize(320, 380, 2);
  expect(button('Pause')).toBeEnabled();
  expect(button('Restart')).toBeEnabled();
  await press('Practice controls');
  expect(open.mock.calls).toEqual([['playback'], ['section'], ['loop'], ['display']]);
});

test('practice stand shows measured zero only after an attempt and bounds octave shifts', async () => {
  const onOctave = jest.fn();
  const position = { bar: '1', beat: 1, tempo: 60, active: true, progress: 0, mic: false, onOctave };
  const ui = await render(<PositionStrip {...position} low={0} />);
  expect(screen.queryByText(/% accurate/)).toBeNull();
  expect(button('Lower octave')).toBeDisabled();
  await press('Higher octave');
  expect(onOctave).toHaveBeenCalledWith(12);
  await ui.rerender(<PositionStrip {...position} low={108} accuracy={0} />);
  expect(screen.getByText('0% through · 0% accurate')).toBeVisible();
  expect(button('Higher octave')).toBeDisabled();
});
