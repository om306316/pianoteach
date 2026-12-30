import { selectionAsync } from 'expo-haptics';
import { RotateCcw } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { noteName, type InputEvent, type InputSource } from '@/contracts';
import { AppText, Button, Card, useTheme } from '@/design';
import { hardware, useDevice, useStudio } from '@/runtime';
import { ScoreView } from '@/visuals';
import { checks, evaluate, readingExercise, type Skill, type Trial } from './assessment';
import { NotePads, useInputListener } from './input';
import { Caption, ErrorNotice, messageOf, ui } from './ui';

export function Check({ skill, source, onNext }: {
  skill: Skill; source: InputSource; onNext: (demonstrated: boolean) => void;
}) {
  const { colors } = useTheme();
  const prefs = useStudio(s => s.preferences);
  const available = useDevice(s => s.available);
  const listening = useDevice(s => s.status.microphone);
  const [trial, setTrial] = useState<Trial>({ held: [], step: 0 });
  const [attempt, setAttempt] = useState(0);
  const [cue, setCue] = useState<number>();
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const { name, hint, pitches } = checks[skill];
  const chord = skill === 'chords';
  const rhythm = skill === 'rhythm';
  const pass = trial.outcome === 'pass';
  const canPlay = available && !listening && prefs.sound === 'app';
  const keys = skill === 'left' ? [48, 50, 52, 53, 55] : [60, 62, 64, 65, 67];
  useEffect(() => {
    if (pass && prefs.haptics) void selectionAsync().catch(() => {});
  }, [pass, prefs.haptics]);
  function reset() {
    if (timer.current !== null) clearInterval(timer.current);
    timer.current = null;
    setCue(undefined);
    setTrial({ held: [], step: 0 });
    setError(null);
    setAttempt(n => n + 1);
  }
  function onEvent(event: InputEvent) {
    if (timer.current === null) setTrial(previous => evaluate(skill, previous, event));
  }
  useInputListener(source, onEvent, reset);
  function replay() {
    reset();
    let index = 0;
    function playNext() {
      if (index === (chord ? 1 : pitches.length)) {
        reset();
        return;
      }
      setCue(index);
      try {
        if (canPlay) {
          if (rhythm) hardware.click(index === 0);
          else for (const pitch of chord ? pitches : [pitches[index]]) hardware.play(pitch, 88, 400);
        }
        index++;
      } catch (reason) {
        reset();
        setError(messageOf(reason));
      }
    }
    timer.current = setInterval(playNext, 750);
    playNext();
  }
  return (
    <Card>
      <AppText variant="title">{name}</AppText>
      <AppText color={colors.secondary}>{hint}</AppText>
      {skill === 'reading' ? (
        <View accessible accessibilityLabel="Treble clef: one whole note on the second line from the bottom." style={{ height: 150 }}>
          <ScoreView song={readingExercise} beat={0} />
        </View>
      ) : (
        <View style={ui.wrap}>
          {pitches.map((pitch, i) => {
            const active = cue !== undefined ? chord || cue === i : chord ? trial.held.includes(pitch) : trial.step > i;
            return (
              <View key={i} style={{
                minWidth: 44, padding: 8, alignItems: 'center', borderRadius: 8,
                backgroundColor: active ? colors.primary : colors.raised,
              }}>
                <AppText variant="heading" color={active ? colors.bg : colors.text}>
                  {rhythm ? i + 1 : chord && cue === undefined && !pass ? '•' : noteName(pitch)}
                </AppText>
              </View>
            );
          })}
        </View>
      )}
      {rhythm && <Caption>Tap C4 four times. Start whenever you are ready.</Caption>}
      {(skill === 'right' || skill === 'left') && <Caption>Checks the pattern, not which fingers you used.</Caption>}
      {chord && <Caption>{source === 'touch' ? 'Tap to hold each note; tap again to release.' : 'Hold all three notes together.'}</Caption>}
      {source === 'touch' && cue === undefined && !trial.outcome && (
        <NotePads key={attempt} pitches={keys} held={trial.held} onEvent={onEvent} latch={chord} />
      )}
      <AppText accessibilityLiveRegion="polite" color={pass ? colors.primary : trial.outcome ? colors.amber : colors.secondary}>
        {pass ? 'You got it.' : trial.outcome ? 'Not quite. Try again, or skip this check.'
          : cue !== undefined ? `Watch · ${cue + 1}` : `Your turn · ${chord ? trial.held.length : trial.step} of ${pitches.length}`}
      </AppText>
      <ErrorNotice error={error} />
      {pass ? <Button label="Continue" onPress={() => onNext(true)} /> : (
        <>
          {trial.outcome && <Button label="Try again" onPress={reset} />}
          {(canPlay || skill !== 'reading') && (
            <Button
              label={cue !== undefined ? 'Stop replay' : canPlay ? 'Replay' : 'Replay visually'}
              variant="secondary" icon={<RotateCcw size={18} color={colors.text} />}
              onPress={cue !== undefined ? reset : replay}
            />
          )}
          <Button label="Skip this check" variant="ghost" onPress={() => onNext(false)} />
        </>
      )}
    </Card>
  );
}
