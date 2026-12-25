// Keep the drawing commands inspectable. Actual glyph bounds and ink are checked on Android.
export const Canvas = 'SkCanvas';
export const Group = 'SkGroup';
export const Rect = 'SkRect';
export const RoundedRect = 'SkRoundedRect';
export const Circle = 'SkCircle';
export const Path = 'SkPath';
export const LinearGradient = 'SkGradient';
export const RadialGradient = 'SkRadialGradient';
export const Points = 'SkPoints';
export const Picture = 'SkPicture';
export const Oval = 'SkOval';
export const Line = 'SkLine';
export const Text = 'SkText';

// React tests inspect picture placement, not the GPU. The SkSL test uses real CanvasKit.
export const Skia = { RuntimeEffect: { Make: () => null } };
export function createPicture(record: unknown) {
  return { record };
}

export function select<T extends object, K extends keyof T>(data: { get(): T }, key: K) {
  return { get: () => data.get()[key] };
}

export function matchFont({ fontSize }: { fontSize: number }) {
  return {
    measureText: (text: string) => ({
      x: 1, y: -fontSize * 0.7, width: text.length * fontSize * 0.6, height: fontSize * 0.75,
    }),
  };
}
