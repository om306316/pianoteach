import type { AudioPort } from '../../src/contracts/input';
import { createAudioPort } from './src/bridge';
import { nativeAudio } from './src/native';

export const audioAvailable = nativeAudio !== null;
export const audio: AudioPort = createAudioPort(nativeAudio);
