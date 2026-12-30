import { useFocusEffect } from 'expo-router';
import { useCallback, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore, type Ref } from 'react';
import { AppState, View } from 'react-native';
import { audio } from '../../modules/keyflow-audio';
import type { Song } from '../contracts';
import { Button } from '../design';
import { PracticeTransport } from '../practice/transport';
import { diagnostic, displayError } from '../runtime/errors';
import { Caption, ErrorNotice, ui } from '../screens/ui';
import { PracticeStage } from '../visuals';

function Tiles({ song, player }: { song: Song; player: PracticeTransport }) {
  const frame = useSyncExternalStore(player.subscribe, player.displaySnapshot);
  return (
    <View style={{ height: 320 }}>
      <PracticeStage song={song} events={player.lesson.events} snapshot={frame} transport={player}
        view="tiles" embeddedPreview />
    </View>
  );
}

export function MidiPreview({ song, disabled, available, ref }: {
  song: Song; disabled: boolean; available: boolean; ref?: Ref<() => void>;
}) {
  const [player, setPlayer] = useState<PracticeTransport>();
  const [error, setError] = useState<string>();
  const active = useRef<{ player: PracticeTransport; timer?: ReturnType<typeof setInterval> } | null>(null);
  const stop = useCallback(() => {
    const current = active.current;
    if (!current) return;
    active.current = null;
    clearInterval(current.timer);
    setPlayer(undefined);
    try {
      current.player.pause();
    } catch (cause) {
      setError(displayError(cause, 'Could not pause the preview.').message);
      try { audio.silence(); } catch (error) { diagnostic('Silencing preview', error); }
    }
  }, []);
  useImperativeHandle(ref, () => stop, [stop]);
  useLayoutEffect(() => stop, [song, available, disabled, stop]);
  useFocusEffect(useCallback(() => {
    const listener = AppState.addEventListener('change', state => { if (state !== 'active') stop(); });
    return () => { listener.remove(); stop(); };
  }, [stop]));

  function play() {
    if (active.current) return;
    function fail(cause: unknown) {
      stop();
      setError(displayError(cause, 'Preview stopped. Check your audio device and try again.').message);
    }
    try {
      setError(undefined);
      const transport = new PracticeTransport(song, { mode: 'demo', countInBeats: 0 }, audio);
      active.current = { player: transport };
      transport.play({ source: 'touch', sound: 'app', metronome: false, onAudioError: fail });
      if (!transport.running()) return stop();
      setPlayer(transport);
      active.current.timer = setInterval(() => {
        if (active.current?.player !== transport) return;
        try {
          transport.pulse();
          if (transport.finished()) stop();
        } catch (cause) { fail(cause); }
      }, 16);
    } catch (cause) { fail(cause); }
  }

  return (
    <View style={ui.group}>
      <Button label={player ? 'Stop preview' : 'Listen with falling notes'} onPress={player ? stop : play}
        disabled={disabled || !available} />
      {player && <Tiles song={song} player={player} />}
      <Caption>{available ? 'Piano playback only. Preview does not record practice.'
        : 'Preview needs native audio and the microphone turned off.'}</Caption>
      <ErrorNotice error={error ?? null} />
    </View>
  );
}
