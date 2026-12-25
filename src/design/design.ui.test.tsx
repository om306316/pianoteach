/// <reference types="jest" />
import { fireEvent, render } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { AccessibilityInfo } from 'react-native';
import { AppText, Button, Card, Chip, ChoiceCard, DesignProvider, ProgressRing, useTheme } from './index';

jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/initializers', () => jest.requireActual('react-native-reanimated/src/initializers.ts'));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated/mock') }));

test('busy actions, selected choices and system motion preference reach native controls', async () => {
  jest.mocked(AccessibilityInfo.isReduceMotionEnabled).mockResolvedValueOnce(true);
  const press = jest.fn();
  function Controls({ busy }: { busy: boolean }) {
    const { motion } = useTheme();
    return (
      <Card>
        <AppText variant="caption">{motion}</AppText>
        <Button label="Continue" busy={busy} onPress={press} />
        <Chip label="Touch" selected onPress={press} />
      </Card>
    );
  }
  const content = (busy: boolean) => (
    <DesignProvider theme="contrast" motion="full"><Controls busy={busy} /></DesignProvider>
  );
  const ui = await render(content(true));
  expect(await ui.findByText('reduced')).toBeTruthy();
  expect(ui.getByRole('button', { name: 'Continue', busy: true })).toBeDisabled();
  expect(ui.getByRole('button', { name: 'Touch', selected: true })).toBeTruthy();
  await ui.rerender(content(false));
  await fireEvent.press(ui.getByRole('button', { name: 'Continue' }));
  expect(press).toHaveBeenCalledTimes(1);
});

test('choice status is available without color and reduced motion still reports the goal', async () => {
  const choose = jest.fn();
  const ui = await render(
    <DesignProvider motion="reduced">
      <ChoiceCard label="Touch keyboard" selected icon={null} description="Play here" status="Available" onPress={choose} />
      <ProgressRing value={0.375} label="Daily goal" />
    </DesignProvider>,
  );
  const action = ui.getByRole('button', { name: 'Touch keyboard', selected: true });
  expect(action.props.accessibilityHint).toContain('Available');
  await fireEvent.press(action);
  expect(choose).toHaveBeenCalledTimes(1);
  expect(ui.getByRole('progressbar', { name: 'Daily goal' }).props.accessibilityValue.now).toBe(38);
});

test('a failed haptic never blocks the action or logs the native error', async () => {
  jest.mocked(AccessibilityInfo.isReduceMotionEnabled).mockResolvedValueOnce(false);
  const haptic = jest.spyOn(Haptics, 'selectionAsync').mockRejectedValue(new Error('native payload'));
  const warning = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const press = jest.fn();
  try {
    const ui = await render(
      <DesignProvider haptics><Button label="Play" onPress={press} /></DesignProvider>,
    );
    await fireEvent.press(ui.getByRole('button', { name: 'Play' }));
    expect(press).toHaveBeenCalledTimes(1);
    expect(warning.mock.calls).toEqual([['selectionAsync']]);
  } finally {
    warning.mockRestore();
    haptic.mockRestore();
  }
});
