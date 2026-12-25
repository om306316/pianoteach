// Keep the drawing commands inspectable. Actual glyph bounds and ink are checked on Android.
export const Canvas = 'SkCanvas';
export const Group = 'SkGroup';
export const Rect = 'SkRect';
export const RoundedRect = 'SkRoundedRect';
export const Circle = 'SkCircle';
export const Path = 'SkPath';
export const LinearGradient = 'SkGradient';
export const Text = 'SkText';

export function matchFont({ fontSize }: { fontSize: number }) {
  return {
    measureText: (text: string) => ({
      x: 1, y: -fontSize * 0.7, width: text.length * fontSize * 0.6, height: fontSize * 0.75,
    }),
  };
}
