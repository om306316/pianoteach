import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, BackHandler } from 'react-native';
import { PlaybackLimitError } from '../../modules/keyflow-audio/src/bridge';
import type { InputSource, Preferences, Song } from '@/contracts';
import { hardware, studio, useDevice } from '@/runtime';
import { diagnostic } from '@/runtime/errors';
import { progressSync } from '@/runtime/progressSync';
import { back, confirm, useAction } from '@/screens/ui';
import { checkpoint, type Run } from './session';
import type { PracticeTransport } from './transport';

export function usePractice(song: Song, run: Run, transport: PracticeTransport, source: InputSource, record = true) {
  const active = useSyncExternalStore(transport.subscribe, transport.running);
  const finished = useSyncExternalStore(transport.subscribe, transport.finished);
  const { busy, run: attempt, error, setError } = useAction();
  const [saveError, setSaveError] = useState(false);
  const ownsMic = useRef(false);
  const generation = useRef(0);
  const historyTime = useRef(run.checkpoint?.updatedAt ?? 0);
  const last = useRef<{ stamp: string; result: Promise<boolean> } | null>(null);

  const save = useCallback(() => {
    if (!record) return Promise.resolve(true);
    const frame = transport.lesson.snapshot();
    const { correct, wrong, missed, extras } = frame.metrics;
    const stamp = `${frame.elapsedMs}:${frame.index}:${frame.phase}:${frame.iteration}:${frame.seekCount ?? 0}:${correct + wrong + missed + extras}`;
    if (last.current?.stamp === stamp) return last.current.result;
    const session = checkpoint(song, run, frame, Math.max(Date.now(), historyTime.current + 1));
    if (!session) return Promise.resolve(true);
    historyTime.current = session.updatedAt;
    const result = studio.saveSession(session, !!run.academy && transport.running()).then(() => {
      setSaveError(false);
      return true;
    }, reason => {
      diagnostic('Saving practice', reason);
      if (last.current?.stamp === stamp) last.current = null;
      setSaveError(true);
      return false;
    });
    last.current = { stamp, result };
    return result;
  }, [record, run, song, transport]);

  const releaseMic = useCallback(() => {
    if (!ownsMic.current) return;
    ownsMic.current = false;
    void hardware.stopMicrophone().catch(reason => {
      diagnostic('Stopping microphone', reason);
      setError('Could not confirm microphone shutdown. Check Devices.');
    });
  }, [setError]);

  const pause = useCallback(() => {
    generation.current++;
    transport.pause();
    releaseMic();
    return save();
  }, [releaseMic, save, transport]);

  const leave = useCallback(() => {
    void pause().then(saved => {
      if (saved) back();
      else confirm('Progress not saved', 'Stay to retry, or leave without the latest progress?',
        'Leave anyway', back, true);
    });
  }, [pause]);

  const demo = run.options.mode === 'demo';
  useFocusEffect(useCallback(() => {
    let periodic = 0;
    let savedMetrics = transport.snapshot().metrics;
    let pulse: ReturnType<typeof setInterval> | undefined;
    const off = transport.subscribe(() => {
      if (transport.running()) {
        if (run.study === 'graded' && !demo) {
          const m = transport.snapshot().metrics;
          if (m.correct !== savedMetrics.correct || m.wrong !== savedMetrics.wrong ||
            m.missed !== savedMetrics.missed || m.extras !== savedMetrics.extras) {
            savedMetrics = m;
            void save();
          }
        }
        if (pulse !== undefined) return;
        progressSync.playing(true);
        periodic = transport.lesson.snapshot().elapsedMs;
        pulse = setInterval(() => {
          transport.pulse();
          if (!demo && !run.study && transport.running() && transport.lesson.snapshot().elapsedMs - periodic >= 12_000) {
            periodic = transport.lesson.snapshot().elapsedMs;
            void save();
          }
        }, demo ? 16 : 32);
      } else {
        if (pulse !== undefined) progressSync.playing(false);
        clearInterval(pulse);
        pulse = undefined;
        if (transport.finished()) {
          releaseMic();
          void save();
        }
      }
    });
    const status = useDevice.subscribe(({ status }, previous) => {
      if (!transport.running()) return;
      const lost = !demo && (source === 'midi' && !status.connected ||
        source === 'microphone' && !status.microphone);
      if (lost || (status.error && status.error !== previous.status.error)) {
        void pause();
        setError(status.error ?? 'Input lost. Reconnect in Devices, then resume.');
      }
    });
    const lifecycle = AppState.addEventListener('change', state => {
      if (state !== 'active') void pause();
    });
    const exit = BackHandler.addEventListener('hardwareBackPress', () => {
      leave();
      return true;
    });
    return () => {
      off();
      status();
      lifecycle.remove();
      exit.remove();
      clearInterval(pulse);
      if (pulse !== undefined) progressSync.playing(false);
      void pause();
      hardware.silence();
    };
  }, [demo, leave, pause, releaseMic, run.study, save, setError, source, transport]));

  function play(sound: Preferences['sound'], metronome: boolean, hearOtherHand = false) {
    return attempt(async () => {
      const ticket = ++generation.current;
      const device = useDevice.getState();
      if (!device.available) throw new Error('Audio unavailable. Install the KeyFlow Android build.');
      if (!demo && source === 'midi' && !device.status.connected) {
        throw new Error('Connect a MIDI port in Devices, or switch to Touch.');
      }
      if (!demo && source === 'microphone') {
        if (run.study === 'graded' && run.academy && !run.academy.modalities.includes('microphone')) {
          throw new Error('This exercise needs MIDI or Touch for chords, overlapping notes, pedal or graded releases. Choose an input in Devices.');
        }
        if (transport.polyphonic) throw new Error('For microphone practice choose Melody, or use MIDI or Touch for chords.');
        ownsMic.current = true;
        try {
          if (!await hardware.startMicrophone()) {
            ownsMic.current = false;
            setError('Listening was interrupted. Tap Play or Resume to start the microphone.');
            return;
          }
          if (generation.current !== ticket || AppState.currentState === 'background') {
            await hardware.stopMicrophone();
            return;
          }
          if (!useDevice.getState().status.microphone) throw new Error('Check microphone permission in Devices.');
        } catch (cause) {
          releaseMic();
          throw cause;
        }
      }
      try {
        transport.play({
          sound, source, metronome, hearOtherHand,
          onAudioError(cause) {
            diagnostic('Practice audio interrupted', cause);
            releaseMic();
            void save();
            setError(cause instanceof PlaybackLimitError ? cause.message : 'Audio was interrupted. Check your output before playing again.');
          },
        });
      } catch (cause) {
        void pause();
        throw cause;
      }
    });
  }
  return { active, finished, busy, error, saveError, save, play, pause, leave };
}
