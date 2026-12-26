import { z } from 'zod';

export const noteStyles = ['stardust', 'golden', 'crystal', 'aurora', 'plasma', 'classic'] as const;
export const backgrounds = ['nebula', 'aurora', 'golden', 'ocean', 'neon', 'minimal', 'ember'] as const;
export const presets = ['aurora', 'stardust', 'golden', 'plasma', 'crystal', 'fluid', 'ember', 'minimal', 'classic'] as const;
export const handInks = ['mint', 'violet', 'cyan', 'amber', 'ember', 'rose', 'ice'] as const;
export const effects = ['stardust', 'golden', 'crystal', 'plasma', 'fluid', 'ember', 'none'] as const;
export const strikeLines = ['match', 'purple', 'cyan', 'gold', 'white', 'gradient'] as const;
export type HandInk = typeof handInks[number];
export type Preset = typeof presets[number];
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
  { label: string; effect: Effect };

export const looks: Record<Preset, Look> = {
  stardust: { label: 'Stardust', style: 'stardust', effect: 'stardust', background: 'ember', left: 'ice', right: 'cyan' },
  golden: { label: 'Golden Shatter', style: 'golden', effect: 'golden', background: 'golden', left: 'ember', right: 'amber' },
  crystal: { label: 'Crystal', style: 'crystal', effect: 'crystal', background: 'aurora', left: 'violet', right: 'cyan' },
  aurora: { label: 'Aurora Dream', style: 'aurora', effect: 'stardust', background: 'nebula', left: 'violet', right: 'cyan' },
  plasma: { label: 'Plasma', style: 'plasma', effect: 'plasma', background: 'neon', left: 'violet', right: 'cyan' },
  ember: { label: 'Ember', style: 'golden', effect: 'ember', background: 'ember', left: 'rose', right: 'ember' },
  fluid: { label: 'Fluid Flow', style: 'aurora', effect: 'fluid', background: 'ocean', left: 'cyan', right: 'violet' },
  classic: { label: 'Classic', style: 'classic', effect: 'none', background: 'minimal', left: 'violet', right: 'cyan' },
  minimal: { label: 'Minimal', style: 'classic', effect: 'none', background: 'minimal', left: 'cyan', right: 'ice' },
};

export function selectLook(preset: Preset, quality: VisualizerPreferences['quality'] = 'medium'): VisualizerPreferences {
  const { style, background, left, right } = looks[preset];
  const simple = looks[preset].effect === 'none';
  return visualizerSchema.parse({
    mode: 'concert', preset, style, background, left, right, quality,
    glow: simple ? 20 : 80, particles: simple ? 0 : 85, dissolveMs: 500, lifetimeMs: 950,
    trail: simple ? 0 : 65, intensity: simple ? 20 : 80, perspective: !simple, lighting: preset !== 'minimal',
    strikeLine: simple ? 'match' : preset === 'golden' || preset === 'ember' ? 'gold' : 'gradient',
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
