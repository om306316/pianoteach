import type { screen } from '@testing-library/react-native';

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

export const ClipOp = { Difference: 0, Intersect: 1 };
export const PaintStyle = { Stroke: 1 };
export const StrokeCap = { Round: 1 };
export const StrokeJoin = { Round: 1 };
export const PointMode = { Points: 0 };
export const TileMode = { Clamp: 0, Mirror: 1 };

function gradient(_start: unknown, _end: unknown, colors: string[]) {
  return { colors, dispose() {} };
}

function paint() {
  return {
    color: '', opacity: 1, gradient: undefined as string[] | undefined,
    reset() { this.opacity = 1; this.gradient = undefined; },
    setShader(shader: { colors: string[] }) { this.gradient = shader.colors; },
    setAlphaf(alpha: number) { this.opacity = alpha; },
    setColor(color: string) { this.color = color; },
    setStyle() {}, setAntiAlias() {}, setStrokeWidth() {}, setStrokeCap() {}, setStrokeJoin() {}, dispose() {},
  };
}

export const Skia = {
  RuntimeEffect: { Make: () => null }, Path: { MakeFromSVGString: (path: string) => path },
  Paint: paint, Color: (color: string) => color,
  Shader: { MakeLinearGradient: gradient, MakeRadialGradient: gradient },
};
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

type Node = ReturnType<typeof screen.getByTestId>;
type Bounds = { x: number; y: number; width: number; height: number };
type Paint = ReturnType<typeof paint>;
type State = { translateX: number; translateY: number; scaleX: number; scaleY: number; mask?: string; clip?: Bounds };

export function noteTrack(runway: Node) {
  return runway.queryAll(n => n.type === Group && n.props.transform?.get &&
    n.queryAll(child => child.type === Picture).length === 3)[0];
}

// Replay the actual picture callbacks, including from a previously mounted
// track. A JS render tree alone cannot tell which bodies the display paints.
export function rollCommands(track: Node) {
  const bodies: (Bounds & Pick<Paint, 'color' | 'opacity' | 'gradient'> & Pick<State, 'mask' | 'clip'>)[] = [];
  const points: { cx: number; cy: number; r: number }[] = [];
  const lights: State[] = [];
  const gutters: string[] = [];
  const labels: (State & { text: string; x: number; y: number; font: ReturnType<typeof matchFont> })[] = [];
  for (const [pass, node] of track.queryAll(n => n.type === Picture).entries()) {
    let state: State = { translateX: 0, translateY: 0, scaleX: 1, scaleY: 1 };
    const stack: State[] = [];
    node.props.picture.get().record({
      save() { stack.push({ ...state }); },
      restore() { state = stack.pop()!; },
      translate(x: number, y: number) { state.translateX += x; state.translateY += y; },
      scale(x: number, y: number) { state.scaleX *= x; state.scaleY *= y; },
      clipRect(rect: Bounds) { state.clip = rect; },
      clipPath(path: string, op: number) {
        if (op === ClipOp.Difference) state.mask = path;
        else if (pass === 0) gutters.push(path);
      },
      drawRRect({ rect }: { rect: Bounds }, { color, opacity, gradient }: Paint) {
        bodies.push({ ...rect, color, opacity, gradient, mask: state.mask, clip: state.clip });
      },
      drawCircle(cx: number, cy: number, r: number) {
        if (pass === 0) lights.push({ ...state });
        else points.push({ cx, cy, r });
      },
      drawPicture(picture: { record: (canvas: object) => void }) { picture.record(this); },
      drawText(text: string, x: number, y: number, _paint: Paint, font: ReturnType<typeof matchFont>) {
        labels.push({ ...state, text, x, y, font });
      },
      drawRect() {}, drawPath() {}, drawPoints() {},
    });
    if (stack.length) throw new Error('Unbalanced roll canvas');
  }
  return { bodies, points, lights, labels, gutters };
}
