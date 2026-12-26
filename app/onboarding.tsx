import { router, useFocusEffect } from 'expo-router';
import { ArrowLeft, AudioLines, Music2, Piano, Play } from 'lucide-react-native';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { BackHandler, type ScrollViewInstance, View } from 'react-native';

import { type Preferences } from '@/contracts';
import { AppText, BrandMark, Button, Chip, ChoiceCard, Phraseprint, Reveal, useTheme } from '@/design';
import { recommend } from '@/engine';
import { studio, useDevice, useStudio } from '@/runtime';
import { Check } from '@/screens/Check';
import { checks, type Skill } from '@/screens/assessment';
import { InstrumentChoices, MicrophoneTest, MidiPorts } from '@/screens/input';
import { inputs, levels, views } from '@/screens/model';
import { PieceHeading } from '@/screens/pieces';
import { back, Caption, Choices, Columns, confirm, ErrorNotice, IconAction, Meter, Page, Toggle, ui, useAction, useSplit } from '@/screens/ui';

const goals = ['Learn songs', 'Read music', 'Play chords', 'Build technique', 'Improve rhythm'];
const genres = ['Classical', 'Pop', 'Film', 'Jazz', 'Blues', 'Folk'];
const allSkills = Object.keys(checks) as Skill[];
const titles = ['Where are you starting?', 'What would you love to play?', 'Set your practice pace',
  'Choose your instrument', 'Find your starting point', 'Play a few notes', 'Your first phrase'];
const experienceChoices = [
  { id: 'beginner', description: 'I’m finding my first notes.', icon: Music2 },
  { id: 'intermediate', description: 'I know my way around the keys.', icon: Piano },
  { id: 'advanced', description: 'I’m ready for two-hand passages.', icon: AudioLines },
] as const;
const guidance = [
  'Play on a piano or on this screen. No account needed.',
  'Pick one focus and any genres you enjoy.',
  'Choose a daily goal and how to see the notes.',
  'You can switch inputs before any practice session.',
  'A short, optional check helps match you with a lesson.',
  'Take your time. These checks won’t count as practice.',
  'Your suggested lesson is ready. You can change your goals in Settings.',
];

export default function Onboarding() {
  const { colors } = useTheme();
  const split = useSplit();
  const stored = useStudio(s => s.preferences);
  const sessions = useStudio(s => s.sessions);
  const [draft, setDraft] = useState(stored);
  const [step, setStep] = useState(0);
  const [question, setQuestion] = useState(0);
  const page = useRef<ScrollViewInstance>(null);
  useLayoutEffect(() => { page.current?.scrollTo({ y: 0, animated: false }); }, [step]);
  const status = useDevice(s => s.status);
  const { run, busy, error } = useAction();
  const retaking = stored.onboarded;
  const skills = allSkills.filter(key => key !== 'chords' || draft.source !== 'microphone');
  const position = step === 5 ? step + (question + 1) / skills.length : step + 1;
  const demonstrated = allSkills.filter(key => draft.assessment.includes(key));
  const ready = draft.source === 'touch' || (draft.source === 'midi' ? !!status.connected : status.microphone);
  const first = step === 6 ? recommend(draft, sessions) : null;
  const patch = (next: Partial<Preferences>) => setDraft(previous => ({ ...previous, ...next }));
  const previous = useCallback(() => {
    if (busy) return true;
    if (step === 5 && question > 0) setQuestion(q => q - 1);
    else if (step > 0) setStep(step === 6 ? 4 : step - 1);
    else if (retaking) confirm('Leave setup?', 'Your previous preferences will stay in place.', 'Discard changes', back);
    else return false;
    return true;
  }, [busy, question, retaking, step]);
  useFocusEffect(useCallback(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', previous);
    return () => listener.remove();
  }, [previous]));
  function finish(play: boolean) {
    void run(async () => {
      await studio.preferences({
        experience: draft.experience, goal: draft.goal, genres: draft.genres, source: draft.source,
        ownsKeyboard: draft.ownsKeyboard, style: draft.style, dailyMinutes: draft.dailyMinutes,
        assessment: draft.assessment, onboarded: true,
      });
      if (retaking && !play) back();
      else {
        router.replace('/home');
        if (play && first) router.push({ pathname: '/practice', params: { id: first.id, mode: 'wait' } });
      }
    });
  }
  function nextCheck(passed: boolean) {
    if (passed && !draft.assessment.includes(skills[question])) {
      patch({ assessment: [...draft.assessment, skills[question]] });
    }
    if (question + 1 < skills.length) setQuestion(question + 1);
    else setStep(6);
  }
  return (
    <Page scrollRef={page} wide={split}>
      <View style={ui.wrap}>
        <View style={[ui.row, ui.cell]}>
          {step > 0 || retaking ? <IconAction label="Back" icon={<ArrowLeft color={colors.text} />} onPress={previous} />
            : <BrandMark size={38} />}
          <View style={[ui.grow, ui.label]}>
            <AppText variant="heading">KeyFlow</AppText>
            <Caption>Step {step + 1} of {titles.length}</Caption>
          </View>
        </View>
        {step < 6 && <Button label={step === 5 ? 'Finish check' : 'Skip'} variant="ghost" onPress={() => setStep(6)} />}
      </View>
      <Meter animated label="Setup" value={position / titles.length} />
      <Columns key={step} first={(
        <Reveal style={ui.stack}>
          <View style={ui.stack}>
            {(split || step === 0) && (
              <View style={{ borderRadius: 26, overflow: 'hidden' }}>
                <Phraseprint song={first ?? undefined} variant="hero" />
              </View>
            )}
            <AppText variant={split ? 'hero' : 'display'}
              accessibilityRole="header" accessibilityLiveRegion="polite">{titles[step]}</AppText>
          </View>
          <AppText color={colors.secondary}>{guidance[step]}</AppText>
        </Reveal>
      )} second={(
        <Reveal delay={55} style={ui.stack}>
          {step === 0 && (
            <>
              <View style={ui.label}>
                {experienceChoices.map(({ id, description, icon: Icon }) => (
                  <ChoiceCard
                    key={id} label={levels[id]} description={description} selected={draft.experience === id}
                    icon={<Icon size={22} color={draft.experience === id ? colors.primary : colors.secondary} />}
                    onPress={() => patch({ experience: id })}
                  />
                ))}
              </View>
              <Toggle label="I have a piano or keyboard" value={draft.ownsKeyboard} onChange={ownsKeyboard => patch({ ownsKeyboard })} />
            </>
          )}
          {step === 1 && (
            <>
              <AppText variant="label">Main goal</AppText>
              <View style={ui.wrap}>
                {goals.map(goal => <Chip key={goal} label={goal} selected={goal === draft.goal} onPress={() => patch({ goal })} />)}
              </View>
              <AppText variant="label">Favorite genres · Optional</AppText>
              <View style={ui.wrap}>
                {genres.map(genre => (
                  <Chip key={genre} label={genre} selected={draft.genres.includes(genre)} onPress={() => patch({
                    genres: draft.genres.includes(genre) ? draft.genres.filter(g => g !== genre) : [...draft.genres, genre],
                  })} />
                ))}
              </View>
            </>
          )}
          {step === 2 && (
            <View style={ui.stack}>
              <AppText variant="label">Daily target</AppText>
              <View style={ui.wrap}>
                {[...new Set([5, 10, 15, 20, 30, draft.dailyMinutes])].map(dailyMinutes => (
                  <Chip key={dailyMinutes} label={`${dailyMinutes} min`} selected={draft.dailyMinutes === dailyMinutes}
                    onPress={() => patch({ dailyMinutes })} />
                ))}
              </View>
              <Choices label="Learning view" options={views} value={draft.style} onChange={style => patch({ style })} />
              <Caption>Wait for Me lets you learn note by note. Change the view or try Continuous Play in a lesson.</Caption>
            </View>
          )}
          {step === 3 && (
            <View style={ui.stack}>
              <InstrumentChoices value={draft.source}
                onChange={source => patch({ source, ownsKeyboard: source !== 'touch' || draft.ownsKeyboard })} />
              {draft.source === 'midi' ? <MidiPorts /> : draft.source === 'microphone'
                ? <Caption>We ask for permission when you choose to listen, never at launch.</Caption>
                : <Caption>Play here without an instrument or any permissions.</Caption>}
            </View>
          )}
          {step <= 3 && <Button label="Continue" onPress={() => setStep(step + 1)} />}
          {step === 4 && (
            <>
              <AppText color={colors.secondary}>
                Try {skills.length} short checks on {inputs[draft.source]}: notes, rhythm, patterns for each hand,
                {draft.source !== 'microphone' && ' chords,'} and reading. Only skills you demonstrate shape your starting point. Skipping is fine.
              </AppText>
              <Button label="Start quick check" onPress={() => { setQuestion(0); setStep(5); }} />
              <Button label="Skip assessment" variant="secondary" onPress={() => setStep(6)} />
            </>
          )}
          {step === 5 && (
            <>
              <Caption color={colors.primary}>Check {question + 1} of {skills.length} · {inputs[draft.source]}</Caption>
              {draft.source === 'microphone' && <MicrophoneTest />}
              {draft.source === 'midi' && !status.connected && <MidiPorts />}
              {ready ? (
                <Check key={skills[question]} skill={skills[question]} source={draft.source} onNext={nextCheck} />
              ) : (
                <View style={ui.group}>
                  <Caption>Connect or start listening to try this check, or switch to on-screen keys.</Caption>
                  <Button label="Use Touch" variant="secondary" onPress={() => { patch({ source: 'touch' }); setQuestion(0); }} />
                  <Button label="Skip this check" variant="ghost" onPress={() => nextCheck(false)} />
                </View>
              )}
            </>
          )}
          {step === 6 && first && (
            <>
              <PieceHeading song={first} artwork={!split}
                eyebrow={`${levels[draft.experience]} · ${draft.dailyMinutes} min a day · ${inputs[draft.source]}`} />
              <AppText>{first.metadata.objective ?? first.metadata.explanation}</AppText>
              {demonstrated.length > 0 && (
                <Caption>Demonstrated: {demonstrated.map(key => checks[key].name).join(' · ')}</Caption>
              )}
              {draft.source === 'midi' && !status.connected && (
                <>
                  <Caption color={colors.amber}>No MIDI instrument connected yet.</Caption>
                  <Button label="Choose input" variant="secondary" onPress={() => setStep(3)} />
                </>
              )}
              <Button label="Play first phrase" icon={<Play color={colors.bg} size={18} />} busy={busy} onPress={() => finish(true)} />
              <Button label={retaking ? 'Save preferences' : 'Go to Home'} variant="secondary" disabled={busy} onPress={() => finish(false)} />
            </>
          )}
          <ErrorNotice error={error} />
        </Reveal>
      )} />
    </Page>
  );
}
