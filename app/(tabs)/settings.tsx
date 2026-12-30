import { router } from 'expo-router';
import { Accessibility, AudioLines, ChevronRight, Mic, Piano, SlidersHorizontal, Target, Touchpad } from 'lucide-react-native';
import { lazy, Suspense } from 'react';
import { View } from 'react-native';

import { type Preferences } from '@/contracts';
import { Button, ChoiceCard, LoadingSkeleton, Reveal, useTheme } from '@/design';
import { studio, useStudio } from '@/runtime';
import { Privacy } from '@/screens/Privacy';
import { inputs, levels, views } from '@/screens/model';
import { Caption, Choices, Columns, ErrorNotice, Page, ProfileHeader, Section, SectionHeader, Stepper, Toggle, ui, useAction } from '@/screens/ui';

const soundOptions = { app: 'App piano', external: 'External instrument', silent: 'Silent' };
const motionOptions = { full: 'Full', reduced: 'Reduced motion', low: 'Low effects' };
const DeveloperTools = __DEV__ ? lazy(() => import('@/dev/MidiLab')) : null;

export default function Settings() {
  const prefs = useStudio(s => s.preferences);
  const { colors } = useTheme();
  const InputIcon = prefs.source === 'touch' ? Touchpad : prefs.source === 'microphone' ? Mic : Piano;
  const { run, busy, error } = useAction();
  const save = (patch: Partial<Preferences>) => run(() => studio.preferences(patch));
  return (
    <Page tab wide>
      <ProfileHeader settings subtitle="Your choices are saved on this device." />
      {DeveloperTools && (
        <Suspense fallback={<LoadingSkeleton label="Loading developer tools" />}>
          <DeveloperTools />
        </Suspense>
      )}
      <Columns tab first={(
        <Reveal style={ui.sections}>
          <View style={ui.stack}>
            <SectionHeader title="Instrument & sound" action={<AudioLines color={colors.blue} size={22} />} />
            <ChoiceCard label={`Input · ${inputs[prefs.source]}`} onPress={() => router.push('/devices')}
              description={`Devices & calibration · ${prefs.latencyMs} ms`}
              icon={<InputIcon size={24} color={colors.primary} />} trailing={<ChevronRight color={colors.primarySoft} size={20} />} />
            <Choices label="Sound" options={soundOptions} value={prefs.sound} onChange={sound => save({ sound })} disabled={busy} />
            <Toggle label="Metronome" value={prefs.metronome} onChange={metronome => save({ metronome })} disabled={busy} />
            <ErrorNotice error={error} />
          </View>
          <Section>
            <SectionHeader title="Learning preferences" subtitle={`${levels[prefs.experience]} · ${prefs.goal}`}
              action={<Target color={colors.amber} size={22} />} />
            {!!prefs.genres.length && <Caption>{prefs.genres.join(' · ')}</Caption>}
            <Stepper label="Daily goal" suffix=" min" min={1} max={240} value={prefs.dailyMinutes}
              onChange={dailyMinutes => save({ dailyMinutes })} disabled={busy} />
            <Choices label="Practice view" options={views} value={prefs.style} onChange={style => save({ style })} disabled={busy} />
            <Button label="Edit goals or retake check" variant="ghost" onPress={() => router.push('/onboarding')} />
            <ErrorNotice error={error} />
          </Section>
          <Section>
            <SectionHeader title="Grading" action={<SlidersHorizontal color={colors.violetText} size={21} />} />
            <Toggle label="Strict holds" hint="Keep matched notes sounding for the written duration."
              value={prefs.strictHold} onChange={strictHold => save({ strictHold })} disabled={busy} />
            <Toggle label="Accept other octaves" hint="Allow the same note name in a different octave."
              value={prefs.tolerateOctave} onChange={tolerateOctave => save({ tolerateOctave })} disabled={busy} />
            <Toggle label="Count extra notes" hint="Include extra keys in accuracy."
              value={prefs.penalizeExtras} onChange={penalizeExtras => save({ penalizeExtras })} disabled={busy} />
            <ErrorNotice error={error} />
          </Section>
        </Reveal>
      )} second={(
        <Reveal delay={60} style={ui.sections}>
          <View style={ui.stack}>
            <SectionHeader title="Accessibility" action={<Accessibility color={colors.cyan} size={22} />} />
            <Toggle label="High contrast" value={prefs.theme === 'contrast'} disabled={busy}
              onChange={value => save({ theme: value ? 'contrast' : 'midnight' })} />
            <Choices label="Motion & effects" options={motionOptions} value={prefs.motion} disabled={busy}
              onChange={motion => save({ motion })} />
            <Caption>Android’s reduced motion setting takes priority.</Caption>
            <Toggle label="Haptic feedback" value={prefs.haptics} disabled={busy} onChange={haptics => save({ haptics })} />
            <ErrorNotice error={error} />
          </View>
          <Privacy />
        </Reveal>
      )} />
    </Page>
  );
}
