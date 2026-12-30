import { RotateCcw } from 'lucide-react-native';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { looks, type Song, type VisualizerPreferences } from '../contracts';
import { useTheme } from '../design';
import { PracticeTransport } from '../practice/transport';
import { PracticeStage } from './PracticeStage';
import { finalImpactMs } from './scene';
import { useAppActive } from './usePlayhead';

const chord: Song = {
  id: 'studio-preview', title: 'Silent preview', sourceType: 'manual', metadata: {},
  tempo: 96, timeSignature: { numerator: 4, denominator: 4 },
  tracks: [{
    id: 'piano', name: 'Piano', notes: [60, 64, 67].map((midiNote, index) => ({
      id: String(midiNote), midiNote, hand: index ? 'right' : 'left',
      measure: 1, startBeat: 0, durationBeats: index ? 1 : 1.5,
    })),
  }],
};

function isolatedPreview() {
  const unavailable = (): never => { throw new Error('The visualizer preview has no audio or device input.'); };
  return new PracticeTransport(chord, { mode: 'wait', countInBeats: 0 }, {
    nowMs: () => performance.now(), onInput: unavailable, silence() {},
    sustainKey: unavailable, releaseSustain: unavailable,
    startScore: unavailable, play: unavailable, stop: unavailable, playBacking: unavailable, stopBacking: unavailable, click: unavailable,
  });
}

function Take({ settings, animated }: { settings: VisualizerPreferences; animated: boolean }) {
  const [sample] = useState(isolatedPreview);
  const [transport, setTransport] = useState(sample);
  const frame = useSyncExternalStore(transport.subscribe, transport.displaySnapshot);
  const duration = finalImpactMs(settings, Math.max(...chord.tracks[0].notes.map(
    note => sample.lesson.millisecondsAt(note.startBeat + note.durationBeats),
  )));

  useEffect(() => {
    if (!animated) return;
    sample.play({ source: 'touch', sound: 'silent', metronome: false });
    const hit = setTimeout(() => {
      for (const note of chord.tracks[0].notes) sample.touch(note.midiNote, true);
    }, 550);
    const settle = setTimeout(() => setTransport(isolatedPreview()), 550 + duration);
    return () => {
      clearTimeout(hit);
      clearTimeout(settle);
      sample.pause();
    };
  }, [animated, sample, duration]);

  return (
    <PracticeStage embeddedPreview song={chord} events={transport.lesson.events} transport={transport}
      snapshot={frame} feedback={transport.feedback} finishing={frame.phase === 'COMPLETED'}
      visualizer={settings} view="tiles" range={[55, 72]} labels="off" />
  );
}

export function VisualizerPreview({ settings }: { settings: VisualizerPreferences }) {
  const { colors, name, motion } = useTheme();
  const visible = useAppActive();
  const [ready, setReady] = useState(false);
  const [take, setTake] = useState(0);
  const animated = motion === 'full' && name === 'midnight' && (settings.mode === 'learn' || settings.intensity > 0);
  const mode = settings.mode === 'learn' ? 'Learn' : looks[settings.preset].label;

  return (
    <Pressable style={styles.preview} accessibilityRole={animated ? 'button' : 'image'}
      accessibilityLabel={`${animated ? 'Replay' : 'Still'} silent ${mode} preview`}
      onLayout={() => setReady(true)} onPress={animated ? () => setTake(i => i + 1) : undefined}>
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={styles.preview}>
        {visible && ready && <Take key={`${take}:${animated}:${JSON.stringify(settings)}`}
          settings={settings} animated={animated} />}
        {animated && <View style={[styles.replay, { backgroundColor: colors.surface }]}>
          <RotateCcw size={16} color={colors.text} />
        </View>}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  preview: { flex: 1 },
  replay: { position: 'absolute', top: 8, right: 8, borderRadius: 16, padding: 7 },
});
