/// <reference types="jest" />
import { render, renderHook } from '@testing-library/react-native';
import { View } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import { backgrounds, selectLook, type VisualizerPreferences } from '../contracts/visualizer';
import { ConcertBackground } from './ConcertBackground';
import type { Burst, ConcertScene } from './scene';

jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/initializers', () => jest.requireActual('react-native-reanimated/src/initializers.ts'));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated/mock') }));
jest.mock('@shopify/react-native-skia', () => jest.requireActual('../../tests/skia'));

test('low quality, zero intensity and Minimal paint without sampling the live scene', async () => {
  const { result } = await renderHook(() => ({
    value: useSharedValue(0), bursts: useSharedValue<readonly Burst[]>([]),
  }));
  const read = jest.fn(() => 0);
  const signal = { ...result.current.value, get: read };
  const stage = (settings: VisualizerPreferences) => {
    const scene: ConcertScene = {
      settings, effect: 'none', moving: true, sceneMs: signal, impact: signal, hold: signal,
      bursts: result.current.bursts, commitImpacts: jest.fn(), consumed: new Set(), attacks: new Map(), held: [],
    };
    return (
      <View testID="sky">
        <ConcertBackground width={1280} height={360} playhead={signal} scene={scene} />
      </View>
    );
  };
  const settings = selectLook('stardust');
  const ui = await render(stage(selectLook('minimal')));
  const palettes = new Set<string>();
  for (const background of backgrounds) {
    await ui.rerender(stage({ ...settings, background, quality: 'low' }));
    const sky = ui.getByTestId('sky');
    const paints = sky.queryAll(n => n.type === 'SkGradient' || n.type === 'SkRect');
    palettes.add(paints.map(n => n.props.colors ?? n.props.color).join());
    expect(sky.queryAll(n => n.type === 'SkPoints').length > 0).toBe(background !== 'minimal');
    await ui.rerender(stage({ ...settings, background, intensity: 0 }));
    expect(sky.queryAll(n => n.type === 'SkRect')).toHaveLength(1);
    expect(sky.queryAll(n => n.type === 'SkPath')).toHaveLength(0);
  }
  expect(palettes.size).toBe(backgrounds.length);
  expect(read).not.toHaveBeenCalled();
  await ui.rerender(stage(settings));
  expect(read).toHaveBeenCalled();
});
