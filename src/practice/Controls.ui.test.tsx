/// <reference types="jest" />
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Dimensions, StyleSheet } from 'react-native';
import { referenceScore } from '../../tests/reference-score';
import { resolveExercise } from '@/academy/content';
import { defaultVisualizer, looks, presets, selectLook } from '@/contracts';
import { DesignProvider } from '@/design';
import { catalogue, loadBundledArrangement } from '@/repertoire';
import { ZoomBar } from '@/visuals/ZoomBar';
import { windowFor } from '@/visuals/piano';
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
  layout: 'auto', range: 'fit', keyboardSize: 'medium', low: 48, view: 'tiles', labels: 'octaves', sound: 'app', metronome: true, sustain: false,
};
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.press(button(name));
const tab = (name: string) => fireEvent.press(screen.getByRole('tab', { name }));
const resize = (width: number, height: number, fontScale = 1) =>
  act(() => Dimensions.set({ window: { ...window, width, height, fontScale } }));

afterEach(async () => { await act(() => Dimensions.set({ window })); });

test('a graded exercise keeps its authored part, tempo, mode and evaluation while display and sound stay usable', async () => {
  const apply = jest.fn().mockResolvedValue(undefined);
  await render(<Controls graded page="loop" song={song} initial={options} display={display}
    mic={false} measure={1} onApply={apply} onInput={jest.fn()} onClose={jest.fn()} />);
  expect(screen.getByText(/Academy · Wait for Me at 60 BPM/)).toBeVisible();
  expect(screen.queryByRole('tab', { name: 'Section' })).toBeNull();
  for (const name of ['Continuous Play', 'Demo', '50%', 'Increase Jump to measure', 'Increase Count-in beats']) {
    expect(screen.queryByRole('button', { name })).toBeNull();
  }
  await press('Silent');
  await tab('Display');
  await press('All notes');
  await press('Apply controls');
  expect(apply).toHaveBeenCalledWith({ ...display, sound: 'silent', labels: 'all' }, undefined);
});

test('practice sheet preserves a checkpoint after resizing, changing labels and restoring the original tempo', async () => {
  await resize(320, 640, 1.75);
  const apply = jest.fn().mockResolvedValue(undefined);
  await render(<Controls page="display" song={song} initial={options} display={display}
    mic onApply={apply} onInput={jest.fn()} onClose={jest.fn()} />);
  await press('All notes');
  expect(button('Medium')).toBeSelected();
  await press('Small');
  expect(button('Small')).toBeSelected();
  await press('Two octaves');
  await press('Higher octave');
  await press('Large');
  await press('Immersive');
  await resize(640, 320, 1.75);
  expect(screen.getByText('C4–C6')).toBeVisible();
  await tab('Playback');
  expect(screen.getByRole('switch', { name: 'Metronome', checked: false })).toBeDisabled();
  expect(screen.getByRole('switch', { name: 'Sustain' })).toBeDisabled();
  expect(button('Input settings')).toBeEnabled();
  await press('50%');
  expect(button('Apply and restart')).toBeEnabled();
  await press('Original');
  await press('Apply controls');
  expect(apply).toHaveBeenCalledWith(
    expect.objectContaining({ layout: 'immersive', range: 'window', low: 60, labels: 'all', keyboardSize: 'large' }), undefined,
  );
});

test.each(catalogue.songs.flatMap(entry => entry.arrangements).filter(item => item.sourceTempo === null))(
  'an unmarked source resets to the KeyFlow default rather than an original tempo: $id', async arrangement => {
    const piece = loadBundledArrangement(arrangement.id);
    const apply = jest.fn().mockResolvedValue(undefined);
    await render(<Controls page="playback" song={piece} initial={options} display={display}
      mic={false} onApply={apply} onInput={jest.fn()} onClose={jest.fn()} />);
    expect(screen.getByText(`No tempo marked in the source. KeyFlow starts at ${piece.tempo} BPM by default.`)).toBeVisible();
    expect(screen.queryByText('Original')).toBeNull();
    await press('50%');
    await press('Default');
    expect(button('Apply controls')).toBeEnabled();
    if (arrangement.handMode === 'right_hand') {
      await tab('Section');
      expect(screen.getByText('Part · Right hand')).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Left' })).toBeNull();
    }
    await press('Apply controls');
    expect(apply).toHaveBeenCalledWith(display, undefined);
  },
);

test('jumping is distinct from restarting with a different selected section', async () => {
  const apply = jest.fn().mockResolvedValue(undefined);
  await render(<Controls page="playback" song={song} initial={options} display={display} measure={1}
    mic={false} onApply={apply} onInput={jest.fn()} onClose={jest.fn()} />);
  await press('Increase Jump to measure');
  expect(apply).not.toHaveBeenCalled();
  await press('Jump to bar 2');
  expect(apply).toHaveBeenCalledWith(display, undefined, 2);
  await tab('Section');
  await press('Increase From measure');
  await press('Apply and restart');
  expect(apply).toHaveBeenLastCalledWith(display, expect.objectContaining({ fromMeasure: 2 }));
});

test('Free practice shows the printed excerpt bars but seeks and selects with local indices', async () => {
  const apply = jest.fn().mockResolvedValue(undefined);
  const excerpt = resolveExercise('keyflow-academy-w04-l07-e2');
  await render(<Controls page="playback" song={excerpt.song} initial={excerpt.options} display={display} measure={1}
    mic={false} onApply={apply} onInput={jest.fn()} onClose={jest.fn()} />);
  expect(screen.getByLabelText('Jump to measure: 9')).toBeVisible();
  await press('Increase Jump to measure');
  await press('Jump to bar 10');
  expect(apply).toHaveBeenCalledWith(display, undefined, 2);
  await tab('Section');
  expect(screen.getByLabelText('From measure: 9')).toBeVisible();
  expect(screen.getByLabelText('Through measure: 16')).toBeVisible();
  await press('Increase From measure');
  await press('Apply and restart');
  expect(apply).toHaveBeenLastCalledWith(display, expect.objectContaining({ fromMeasure: 2 }));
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
  expect(screen.getByRole('switch', { name: 'Sustain' })).toBeDisabled();
  await tab('Visualizer');
  await press('Crystal');
  expect(apply).not.toHaveBeenCalled();
  await press('Apply and restart');
  expect(apply).toHaveBeenCalledWith(expect.objectContaining({ sound: 'silent', visualizer: selectLook('crystal') }),
    expect.objectContaining({ loop: true, hand: 'right', toMeasure: 1, tempo: 45 }));
});

test('Hear other hand follows the draft part, selected tracks and sound, but is not a new lesson or a Demo setting', async () => {
  const piece = loadBundledArrangement('bach-aria-bwv-515--score');
  const apply = jest.fn().mockResolvedValue(undefined);
  const controls = (mic: boolean) => (
    <Controls page="section" song={piece} initial={options} display={display} mic={mic}
      onApply={apply} onInput={jest.fn()} onClose={jest.fn()} />
  );
  const backing = () => screen.getByRole('switch', { name: 'Hear other hand' });
  const ui = await render(controls(false));
  expect(backing()).toBeDisabled();
  await press('Melody');
  expect(backing()).toBeDisabled();
  await press('Left');
  expect(backing()).toBeEnabled();
  expect(backing()).not.toBeChecked();
  await press('1. one:');
  expect(backing()).toBeDisabled();
  expect(screen.getByText('Select tracks and measures with both hands assigned.')).toBeVisible();
  await press('1. one:');
  await fireEvent.press(backing());
  await tab('Playback');
  expect(backing()).toBeChecked();
  await press('Continuous Play');
  expect(backing()).toBeEnabled();
  await press('Demo');
  expect(screen.queryByRole('switch', { name: 'Hear other hand' })).toBeNull();
  await press('Wait for Me');
  await ui.rerender(controls(true));
  expect(backing()).toBeDisabled();
  expect(screen.getByText('Use Touch or MIDI to hear the other hand.')).toBeVisible();
  await ui.rerender(controls(false));
  await press('Keyboard sound');
  expect(backing()).toBeDisabled();
  await press('Silent');
  expect(backing()).toBeDisabled();
  expect(screen.getByText('Choose App piano under Playback to hear the other hand.')).toBeVisible();
  expect(backing()).not.toBeChecked();
  await press('Apply and restart');
  expect(apply).toHaveBeenCalledWith(expect.objectContaining({ sound: 'silent', hearOtherHand: false }),
    expect.objectContaining({ hand: 'left' }));
});

test('Concert looks are previewed, retain quality and apply with display changes without restarting', async () => {
  await resize(412, 814);
  const preview = jest.fn(() => null);
  const apply = jest.fn().mockResolvedValue(undefined);
  await render(<Controls page="display" song={song} initial={options} mic={false}
    display={{ ...display, visualizer: { ...defaultVisualizer, quality: 'high' } }}
    onApply={apply} onInput={jest.fn()} onClose={jest.fn()} renderPreview={preview} />);
  await press('All notes');
  expect(preview).not.toHaveBeenCalled();
  await tab('Visualizer');
  for (const id of presets) expect(button(looks[id].label)).toBeEnabled();
  await press('Golden Shatter');
  expect(button('Concert')).toBeSelected();
  expect(preview).toHaveBeenLastCalledWith(selectLook('golden', 'high'));
  await tab('Playback');
  await resize(1280, 800);
  await tab('Visualizer');
  expect(button('Golden Shatter')).toBeSelected();
  await press('Crystal');
  expect(apply).not.toHaveBeenCalled();
  await press('Apply controls');
  expect(apply).toHaveBeenCalledWith({ ...display, labels: 'all', visualizer: selectLook('crystal', 'high') }, undefined);
});

test('advanced edits swap conflicting hand colours and survive mode changes only in the draft until applied', async () => {
  await resize(320, 640, 1.75);
  const original = { ...selectLook('crystal'), intensity: 10 };
  const preview = jest.fn(() => null);
  const apply = jest.fn();
  const close = jest.fn();
  await render(<Controls page="visualizer" song={song} initial={options} mic={false} display={{ ...display, visualizer: original }}
    onApply={apply} onInput={jest.fn()} onClose={close} renderPreview={preview} />);
  await press('Advanced');
  await press('Left hand · Cyan');
  expect(button('Right hand · Violet')).toBeSelected();
  await press('Note material · Plasma');
  await press('Customize · Scene');
  await press('Background · Fluid Dream');
  await press('Decrease Animation intensity');
  expect(screen.getByText(/static at 0% intensity/)).toBeVisible();
  await fireEvent.press(screen.getByRole('switch', { name: 'Keyboard lighting' }));
  await resize(640, 320, 1.75);
  await press('Learn');
  await press('Concert');
  expect(preview).toHaveBeenLastCalledWith({
    ...original, left: 'cyan', right: 'violet', background: 'ocean', style: 'plasma', intensity: 0, lighting: false,
  });
  await press('Cancel');
  expect(close).toHaveBeenCalledTimes(1);
  expect(apply).not.toHaveBeenCalled();
  expect(original).toEqual({ ...selectLook('crystal'), intensity: 10 });
});

test('the preview and Apply keep a custom combination independent of the base look and lesson', async () => {
  const preview = jest.fn(() => null);
  const apply = jest.fn().mockResolvedValue(undefined);
  await render(<Controls page="visualizer" song={song} initial={options} mic={false} display={display}
    onApply={apply} onInput={jest.fn()} onClose={jest.fn()} renderPreview={preview} />);
  await press('Crystal');
  await press('Advanced');
  await press('Note material · Aurora Glass');
  await press('Tile colour · Rose');
  await press('Duet');
  await fireEvent.press(screen.getByRole('switch', { name: 'Tile texture' }));
  await fireEvent.press(screen.getByRole('switch', { name: 'Tile outline' }));
  await press('Customize · Particles');
  await press('Impact · Fluid');
  await press('Decrease Density');
  await press('Increase Particle speed');
  await press('Decrease Particle lifetime');
  await press('Increase Trail');
  expect(screen.getByLabelText('Fluid intensity: 65%')).toBeVisible();
  await press('Increase Fluid intensity');
  expect(screen.getByLabelText('Fluid intensity: 70%')).toHaveTextContent('70%');
  await press('Decrease Fluid intensity');
  await press('Decrease Fluid intensity');
  await press('Customize · Scene');
  await press('Background · Cosmic Nebula');
  await press('Lighting · Golden Studio');
  await press('Strike line · White');
  await press('Low');
  const visualizer = {
    ...selectLook('crystal', 'low'), style: 'aurora', tileInk: 'rose', gradient: 'duet', texture: false, outline: false,
    effect: 'fluid', particles: 80, speed: 110, lifetimeMs: 900, trail: 70, fluid: 60, background: 'nebula', strikeLine: 'white',
    lightPreset: 'golden',
  };
  expect(preview).toHaveBeenLastCalledWith(visualizer);
  await press('Apply controls');
  expect(apply).toHaveBeenCalledWith({ ...display, visualizer }, undefined);
});

test('Android reduced motion and contrast explain the fallback without replacing the preferred look', async () => {
  jest.mocked(AccessibilityInfo.isReduceMotionEnabled).mockResolvedValueOnce(true);
  const preview = jest.fn(() => null);
  const apply = jest.fn().mockResolvedValue(undefined);
  await render(
    <DesignProvider motion="full" theme="contrast">
      <Controls page="visualizer" song={song} initial={options} display={display} mic={false}
        onApply={apply} onInput={jest.fn()} onClose={jest.fn()} renderPreview={preview} />
    </DesignProvider>,
  );
  expect(preview).toHaveBeenCalledWith(defaultVisualizer);
  await press('Stardust');
  expect(await screen.findByText(/Reduced motion.*High contrast.*Learn visuals/)).toBeVisible();
  await press('Apply controls');
  expect(apply).toHaveBeenCalledWith({ ...display, visualizer: selectLook('stardust') }, undefined);
});

test.each([[412, 814, 1], [1280, 800, 1], [320, 380, 2]])(
  'the live switch keeps transport and shortcuts intact at %i × %i, scale %i', async (width, height, scale) => {
    await resize(width, height, scale);
    const switchMode = jest.fn();
    const other = jest.fn();
    const stand = (settings: Display) => (
      <MusicStand song={song} options={options} display={settings} mic={false} playLabel="Play" busy={false}
        onVisualizerModeChange={switchMode} onBack={other} onPlay={other} onRestart={other} onView={other}
        onMetronome={other} onControls={other} />
    );
    const ui = await render(stand(display));
    const before = StyleSheet.flatten(button('Switch to Concert').props.style);
    await press('Switch to Concert');
    await ui.rerender(stand({ ...display, visualizer: selectLook('fluid') }));
    if (width === 1280) {
      for (const label of ['Touch. Input settings', 'Switch to Score', 'Tempo', 'Part · Both hands', 'Repeat section']) {
        expect(button(label)).toBeEnabled();
      }
      expect(screen.getByRole('switch', { name: 'Metronome' })).toBeEnabled();
    } else {
      expect(button('Switch to Learn')).toHaveStyle({ width: before.width, height: before.height });
    }
    for (const label of ['Back', 'Play', 'Restart', 'Practice controls']) expect(button(label)).toBeEnabled();
    await press('Switch to Learn');
    expect(switchMode.mock.calls).toEqual([['concert'], ['learn']]);
    expect(other).not.toHaveBeenCalled();
  },
);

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

test('ten-second controls stay beside Play at narrow and tablet widths without enabling jumps in an assessment or Demo', async () => {
  const seek = jest.fn();
  const controls = (mode: 'wait' | 'continuous' | 'demo', graded = false) => (
    <MusicStand song={song} options={{ ...options, mode }} display={display} mic={false}
      study={graded ? 'graded' : undefined} playLabel={mode === 'continuous' ? 'Resume' : 'Pause'}
      busy={false} onBack={jest.fn()} onPlay={jest.fn()} onRestart={jest.fn()} onView={jest.fn()}
      onVisualizerModeChange={jest.fn()} onMetronome={jest.fn()} onControls={jest.fn()} onSeek={seek} />
  );
  await resize(320, 380, 2);
  const field = await render(controls('wait'));
  expect(screen.getAllByText('10 s')).toHaveLength(2);
  await press('Forward 10 seconds');
  await press('Back 10 seconds');
  await resize(1280, 800);
  await field.rerender(controls('continuous'));
  expect(button('Resume')).toBeEnabled();
  await press('Back 10 seconds');
  expect(seek.mock.calls).toEqual([[10], [-10], [-10]]);
  for (const locked of [controls('continuous', true), controls('demo')]) {
    await field.rerender(locked);
    expect(screen.queryAllByText('10 s')).toHaveLength(0);
  }
});

test('practice stand shows measured zero only after an attempt', async () => {
  const position = { bar: '1', beat: 1, tempo: 60, active: true, progress: 0, mic: false };
  const ui = await render(<PositionStrip {...position} />);
  expect(screen.queryByText(/% accurate/)).toBeNull();
  await ui.rerender(<PositionStrip {...position} accuracy={0} />);
  expect(screen.getByText('0% through · 0% accurate')).toBeVisible();
});

test('the two-octave shortcut still bounds shifts and can return to adaptive zoom', async () => {
  const onOctave = jest.fn();
  const onZoom = jest.fn();
  const view = (low: number) => (
    <ZoomBar width={412} frame={windowFor(low, low + 24)} rangeLabel="Two octaves" zoom="fit"
      manual={false} delayed={false} adjust={jest.fn()} low={low} onOctave={onOctave} onZoom={onZoom} />
  );
  const ui = await render(view(0));
  expect(button('Lower octave')).toBeDisabled();
  await press('Higher octave');
  expect(onOctave).toHaveBeenCalledWith(12);
  await ui.rerender(view(108));
  expect(button('Higher octave')).toBeDisabled();
  await press('Keyboard zoom');
  await press('Reset to song range');
  expect(onZoom).toHaveBeenCalledWith('fit');
});
