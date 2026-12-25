import type { NativeAudio } from './bridge';

// Non-Android hosts have no device or native transport clock.
export const nativeAudio: NativeAudio | null = null;
