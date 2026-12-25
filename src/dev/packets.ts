export type Packet = readonly number[];
export type Source = 'fake' | 'virtual';

export interface DebugMidi {
  startSimulation(route: Source): Promise<void>;
  sendSimulation(bytes: number[]): Promise<void>;
  stopSimulation(): Promise<void>;
}

export function note(pitch: number, down: boolean, channel: number, velocity: number): Packet {
  return [(down ? 0x90 : 0x80) + channel, pitch, down ? velocity : 0];
}

// One native submission preserves simultaneity for a chord, including all its releases.
export function chord(down: boolean, channel: number, velocity: number) {
  return [60, 64, 67].flatMap(pitch => note(pitch, down, channel, velocity));
}

export function rapid(channel: number, velocity: number) {
  return Array.from({ length: 50 }, (_, i) => {
    const pitch = [60, 62, 64, 67][i % 4];
    return [...note(pitch, true, channel, velocity), ...note(pitch, false, channel, 0)];
  }).flat();
}

export function sequence(channel: number, velocity: number, gapMs: number) {
  const hold = Math.min(260, Math.floor(gapMs / 2));
  return [60, 62, 64, 67].flatMap(pitch => [
    { packet: note(pitch, true, channel, velocity), delay: hold },
    { packet: note(pitch, false, channel, 0), delay: gapMs - hold },
  ]);
}
