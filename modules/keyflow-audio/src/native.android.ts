import { requireOptionalNativeModule } from 'expo';
import type { NativeAudio } from './bridge';

export const nativeAudio = requireOptionalNativeModule<NativeAudio>('KeyflowAudio');
