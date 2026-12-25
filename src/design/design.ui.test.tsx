/// <reference types="jest" />
import { fireEvent, render } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { AccessibilityInfo } from 'react-native';
import { AppText, Button, Card, Chip, DesignProvider, useTheme } from './index';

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
