import { z } from 'zod';

export const noteStyles = ['stardust', 'golden', 'crystal', 'aurora', 'plasma', 'classic'] as const;
export const backgrounds = ['ember', 'aurora', 'golden', 'ocean', 'neon', 'minimal'] as const;
export const presets = ['stardust', 'golden', 'crystal', 'aurora', 'plasma', 'ember', 'fluid', 'classic', 'minimal'] as const;
export const handInks = ['mint', 'violet', 'cyan', 'amber', 'ember', 'rose', 'ice'] as const;
export type HandInk = typeof handInks[number];
export type Preset = typeof presets[number];
export type Effect = 'stardust' | 'golden' | 'crystal' | 'plasma' | 'fluid' | 'ember' | 'none';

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
});
export type VisualizerPreferences = z.infer<typeof visualizerSchema>;

type Look = Pick<VisualizerPreferences, 'style' | 'background' | 'left' | 'right'> &
  { label: string; effect: Effect };

export const looks: Record<Preset, Look> = {
  stardust: { label: 'Stardust', style: 'stardust', effect: 'stardust', background: 'ember', left: 'cyan', right: 'mint' },
  golden: { label: 'Golden Shatter', style: 'golden', effect: 'golden', background: 'golden', left: 'ember', right: 'amber' },
  crystal: { label: 'Crystal', style: 'crystal', effect: 'crystal', background: 'aurora', left: 'violet', right: 'cyan' },
  aurora: { label: 'Aurora', style: 'aurora', effect: 'stardust', background: 'aurora', left: 'violet', right: 'mint' },
  plasma: { label: 'Plasma', style: 'plasma', effect: 'plasma', background: 'neon', left: 'violet', right: 'cyan' },
  ember: { label: 'Ember', style: 'golden', effect: 'ember', background: 'ember', left: 'rose', right: 'ember' },
  fluid: { label: 'Fluid', style: 'aurora', effect: 'fluid', background: 'ocean', left: 'cyan', right: 'mint' },
  classic: { label: 'Classic', style: 'classic', effect: 'none', background: 'minimal', left: 'violet', right: 'mint' },
  minimal: { label: 'Minimal', style: 'classic', effect: 'none', background: 'minimal', left: 'cyan', right: 'ice' },
};

export function selectLook(preset: Preset, quality: VisualizerPreferences['quality'] = 'medium'): VisualizerPreferences {
  const { style, background, left, right } = looks[preset];
  const simple = looks[preset].effect === 'none';
  return {
    mode: 'concert', preset, style, background, left, right, quality,
    glow: simple ? 20 : 80, particles: simple ? 0 : 85, dissolveMs: 500,
    trail: simple ? 0 : 65, intensity: simple ? 20 : 80, perspective: !simple, lighting: preset !== 'minimal',
  };
}

export const defaultVisualizer: VisualizerPreferences = { ...selectLook('stardust'), mode: 'learn' };
