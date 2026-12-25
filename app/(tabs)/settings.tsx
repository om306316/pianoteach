import { router } from 'expo-router';
import { Piano } from 'lucide-react-native';
import { lazy, Suspense } from 'react';

import { type Preferences } from '@/contracts';
import { AppText, Button, Card, useTheme } from '@/design';
import { studio, useStudio } from '@/runtime';
import { Privacy } from '@/screens/Privacy';
import { inputs, levels, views } from '@/screens/model';
import { Caption, Choices, Columns, ErrorNotice, Heading, Page, Stepper, Toggle, useAction } from '@/screens/ui';

const soundOptions = { app: 'App piano', external: 'External instrument', silent: 'Silent' };
const motionOptions = { full: 'Full', reduced: 'Reduced motion', low: 'Low effects' };
const DeveloperTools = __DEV__ ? lazy(() => import('@/dev/MidiLab')) : null;

export default function Settings() {
  const prefs = useStudio(s => s.preferences);
  const { colors } = useTheme();
  const { run, busy, error } = useAction();
  const save = (patch: Partial<Preferences>) => run(() => studio.preferences(patch));
  return (
    <Page tab wide>
      <Heading title="Settings" subtitle="Your choices are saved on this device." />
      {DeveloperTools && (
        <Suspense fallback={<Caption>Loading developer tools...</Caption>}>
          <DeveloperTools />
        </Suspense>
      )}
      <Columns tab first={(
        <>
          <Card>
            <AppText variant="title">Learning preferences</AppText>
            <AppText variant="label" color={colors.teal}>{levels[prefs.experience]} · {prefs.goal}</AppText>
            {!!prefs.genres.length && <Caption>{prefs.genres.join(' · ')}</Caption>}
            <Stepper label="Daily goal" suffix=" min" min={1} max={240} value={prefs.dailyMinutes}
              onChange={dailyMinutes => save({ dailyMinutes })} disabled={busy} />
            <Choices label="Practice view" options={views} value={prefs.style} onChange={style => save({ style })} disabled={busy} />
            <Button label="Edit goals or retake check" variant="secondary" onPress={() => router.push('/onboarding')} />
            <ErrorNotice error={error} />
          </Card>
          <Card>
            <AppText variant="title">Instrument & sound</AppText>
            <Button label={`Input · ${inputs[prefs.source]}`} variant="secondary" icon={<Piano size={20} color={colors.teal} />}
              onPress={() => router.push('/devices')} />
            <Caption>Manage devices, microphone permission and calibration. Timing offset: {prefs.latencyMs} ms.</Caption>
            <Choices label="Sound" options={soundOptions} value={prefs.sound} onChange={sound => save({ sound })} disabled={busy} />
            <Toggle label="Metronome" value={prefs.metronome} onChange={metronome => save({ metronome })} disabled={busy} />
            <ErrorNotice error={error} />
          </Card>
          <Card>
            <AppText variant="title">Grading</AppText>
            <Toggle label="Strict holds" hint="Keep matched notes sounding for the written duration."
              value={prefs.strictHold} onChange={strictHold => save({ strictHold })} disabled={busy} />
            <Toggle label="Accept other octaves" hint="Allow the same note name in a different octave."
              value={prefs.tolerateOctave} onChange={tolerateOctave => save({ tolerateOctave })} disabled={busy} />
            <Toggle label="Count extra notes" hint="Include extra keys in accuracy."
              value={prefs.penalizeExtras} onChange={penalizeExtras => save({ penalizeExtras })} disabled={busy} />
            <ErrorNotice error={error} />
          </Card>
        </>
      )} second={(
        <>
          <Card>
            <AppText variant="title">Accessibility</AppText>
            <Toggle label="High contrast" value={prefs.theme === 'contrast'} disabled={busy}
              onChange={value => save({ theme: value ? 'contrast' : 'midnight' })} />
            <Choices label="Motion & effects" options={motionOptions} value={prefs.motion} disabled={busy}
              onChange={motion => save({ motion })} />
            <Caption>Android’s reduced motion setting takes priority.</Caption>
            <Toggle label="Haptic feedback" value={prefs.haptics} disabled={busy} onChange={haptics => save({ haptics })} />
            <ErrorNotice error={error} />
          </Card>
          <Privacy />
        </>
      )} />
    </Page>
  );
}
