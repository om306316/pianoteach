import { useFocusEffect } from 'expo-router';
import { useCallback, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type Ref } from 'react';
import { AppState, View } from 'react-native';
import { audio } from '../../modules/keyflow-audio';
import { PlaybackLimitError } from '../../modules/keyflow-audio/src/bridge';
import type { Hand, Song } from '../contracts';
import { Button, Chip } from '../design';
import { PracticeTransport } from '../practice/transport';
import { practiceParts } from '../repertoire/arrangements';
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
  const [paused, setPaused] = useState(false);
  const [part, setPart] = useState<Hand | 'both'>('both');
  const { parts, fullPart } = useMemo(() => practiceParts(song), [song]);
  const hand = parts.includes(part) ? part : 'both';
  const [error, setError] = useState<string>();
  const active = useRef<{ player: PracticeTransport; timer?: ReturnType<typeof setInterval> } | null>(null);
  const stop = useCallback(() => {
    const current = active.current;
    if (!current) return;
    active.current = null;
    clearInterval(current.timer);
    setPlayer(undefined);
    setPaused(false);
    try {
      current.player.pause();
    } catch (cause) {
      setError(displayError(cause, 'Could not pause the preview.').message);
      try { audio.silence(); } catch (error) { diagnostic('Silencing preview', error); }
    }
  }, []);
  useImperativeHandle(ref, () => stop, [stop]);
  useLayoutEffect(() => stop, [song, available, disabled, hand, stop]);
  useFocusEffect(useCallback(() => {
    const listener = AppState.addEventListener('change', state => { if (state !== 'active') stop(); });
    return () => { listener.remove(); stop(); };
  }, [stop]));

  function fail(cause: unknown) {
    stop();
    setError(cause instanceof PlaybackLimitError ? cause.message :
      displayError(cause, 'Preview stopped. Check your audio device and try again.').message);
  }

  function pause() {
    const current = active.current;
    if (!current) return;
    try {
      clearInterval(current.timer);
      current.player.pause();
      if (current.player.finished()) return stop();
      setPaused(true);
    } catch (cause) { fail(cause); }
  }

  function play() {
    if (active.current?.player.running()) return;
    try {
      setError(undefined);
      const transport = active.current?.player ?? new PracticeTransport(song, { mode: 'demo', hand, countInBeats: 0 }, audio);
      active.current = { player: transport };
      transport.play({ source: 'touch', sound: 'app', metronome: false, onAudioError: fail });
      if (!transport.running()) return stop();
      setPaused(false);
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
      {parts.some(p => p === 'right' || p === 'left') && <View style={ui.wrap}>
        {(['both', 'right', 'left'] as const).filter(p => parts.includes(p)).map(p => (
          <Chip key={p} label={`Preview: ${p === 'both' ? fullPart : p === 'right' ? 'Right' : 'Left'}`}
            disabled={disabled} selected={p === hand} onPress={() => setPart(p)} />
        ))}
      </View>}
      {player && <View style={ui.wrap}>
        <Button label={paused ? 'Resume preview' : 'Pause preview'} variant="secondary" onPress={paused ? play : pause} />
        <Button label="Restart preview" variant="secondary" onPress={() => { stop(); play(); }} />
      </View>}
      <Button label={player ? 'Stop preview' : 'Listen with falling notes'} onPress={player ? stop : play}
        disabled={disabled || !available} />
      {player && <Tiles song={song} player={player} />}
      <Caption>{available ? 'Piano playback only. Preview does not record practice.'
        : 'Preview needs native audio and the microphone turned off.'}</Caption>
      <ErrorNotice error={error ?? null} />
    </View>
  );
}
