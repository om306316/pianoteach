import { z } from 'zod';

export const noteStyles = ['stardust', 'golden', 'crystal', 'aurora', 'plasma', 'fluid', 'classic'] as const;
export const backgrounds = ['nebula', 'aurora', 'golden', 'ocean', 'neon', 'minimal', 'ember'] as const;
export const presets = [
  'classic', 'cinematic', 'cosmic', 'performance', 'aurora', 'minimal', 'stardust', 'golden', 'plasma', 'crystal', 'fluid', 'ember',
] as const;
export const lightPresets = ['aurora', 'golden', 'cosmic', 'crystal', 'ember', 'minimal'] as const;
export const handInks = ['mint', 'violet', 'cyan', 'amber', 'ember', 'rose', 'ice'] as const;
export const effects = ['stardust', 'golden', 'crystal', 'plasma', 'fluid', 'ember', 'none'] as const;
export const strikeLines = ['match', 'purple', 'cyan', 'gold', 'white', 'gradient'] as const;
export type HandInk = typeof handInks[number];
export type Preset = typeof presets[number];
export type LightPreset = typeof lightPresets[number];
export type Effect = typeof effects[number];

const percent = z.int().min(0).max(100);
export const visualizerSchema = z.strictObject({
  mode: z.enum(['learn', 'concert']),
  preset: z.enum(presets),
  style: z.enum(noteStyles),
  background: z.enum(backgrounds),
  glow: percent,
  particles: percent,
  dissolveMs: z.int().min(200).max(1200),
  trail: percent,
  perspective: z.boolean(),
  lighting: z.boolean(),
  lightPreset: z.enum(lightPresets).optional(),
  left: z.enum(handInks),
  right: z.enum(handInks),
  intensity: percent,
  quality: z.enum(['low', 'medium', 'high']),
  tileInk: z.enum(['hands', ...handInks]).default('hands'),
  gradient: z.enum(['material', 'duet', 'solid']).default('material'),
  texture: z.boolean().default(true),
  outline: z.boolean().default(true),
  strikeLine: z.enum(strikeLines).default('match'),
  effect: z.enum(['preset', ...effects]).default('preset'),
  speed: z.int().min(50).max(200).default(100),
  lifetimeMs: z.int().min(200).max(1200).optional(),
  fluid: percent.default(65),
});
export type VisualizerPreferences = z.infer<typeof visualizerSchema>;

type Look = Pick<VisualizerPreferences, 'style' | 'background' | 'left' | 'right'> &
  { label: string; effect: Effect; light: LightPreset; depth: number };

export const looks: Record<Preset, Look> = {
  classic: { label: 'Classic Studio', style: 'classic', effect: 'none', background: 'minimal',
    left: 'violet', right: 'cyan', light: 'crystal', depth: 0.06 },
  cinematic: { label: 'Cinematic Concert', style: 'crystal', effect: 'crystal', background: 'aurora',
    left: 'violet', right: 'ice', light: 'aurora', depth: 0.36 },
  cosmic: { label: 'Cosmic', style: 'plasma', effect: 'stardust', background: 'nebula',
    left: 'rose', right: 'violet', light: 'cosmic', depth: 0.24 },
  performance: { label: 'Golden Performance', style: 'golden', effect: 'golden', background: 'golden',
    left: 'ember', right: 'amber', light: 'golden', depth: 0.2 },
  aurora: { label: 'Aurora Dream', style: 'aurora', effect: 'stardust', background: 'aurora',
    left: 'violet', right: 'cyan', light: 'aurora', depth: 0.16 },
  minimal: { label: 'Minimal', style: 'classic', effect: 'none', background: 'minimal',
    left: 'cyan', right: 'ice', light: 'minimal', depth: 0.06 },
  stardust: { label: 'Stardust', style: 'stardust', effect: 'stardust', background: 'ember',
    left: 'ice', right: 'cyan', light: 'crystal', depth: 0.1 },
  golden: { label: 'Golden Shatter', style: 'golden', effect: 'golden', background: 'golden',
    left: 'ember', right: 'amber', light: 'golden', depth: 0.12 },
  crystal: { label: 'Crystal', style: 'crystal', effect: 'crystal', background: 'aurora',
    left: 'violet', right: 'cyan', light: 'crystal', depth: 0.14 },
  plasma: { label: 'Plasma', style: 'plasma', effect: 'plasma', background: 'neon',
    left: 'violet', right: 'cyan', light: 'cosmic', depth: 0.19 },
  ember: { label: 'Ember', style: 'golden', effect: 'ember', background: 'ember',
    left: 'rose', right: 'ember', light: 'ember', depth: 0.14 },
  fluid: { label: 'Fluid Flow', style: 'fluid', effect: 'fluid', background: 'ocean',
    left: 'cyan', right: 'violet', light: 'aurora', depth: 0.18 },
};

export function selectedLight(settings: VisualizerPreferences) {
  return settings.lightPreset ?? looks[settings.preset].light;
}

export function selectLook(preset: Preset, quality: VisualizerPreferences['quality'] = 'medium'): VisualizerPreferences {
  const { style, background, left, right, light: lightPreset } = looks[preset];
  const simple = looks[preset].effect === 'none';
  return visualizerSchema.parse({
    mode: 'concert', preset, style, background, left, right, quality, lightPreset,
    glow: simple ? 20 : 80, particles: simple ? 0 : preset === 'performance' ? 100 : 85, dissolveMs: 500, lifetimeMs: 950,
    trail: simple ? 0 : preset === 'performance' ? 90 : 65, intensity: simple ? 20 : 80,
    perspective: preset !== 'minimal', lighting: preset !== 'minimal',
    strikeLine: simple ? 'match' : style === 'golden' ? 'gold' : 'gradient',
    texture: !simple, outline: !simple, fluid: preset === 'fluid' ? 95 : 65,
  });
}

export function particleLifetime(settings: Pick<VisualizerPreferences, 'lifetimeMs' | 'trail'>) {
  'worklet';
  // Studio backups coupled the tail to the trail length.
  return settings.lifetimeMs ?? 550 + settings.trail * 6;
}

export function selectedEffect(settings: VisualizerPreferences): Effect {
  return settings.effect === 'preset' ? looks[settings.preset].effect : settings.effect;
}

export const defaultVisualizer: VisualizerPreferences = { ...selectLook('stardust'), mode: 'learn' };
