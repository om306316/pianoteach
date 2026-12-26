import { selectedLight, type LightPreset, type VisualizerPreferences } from '../contracts/visualizer';

// Stage lights are independent of the pitch/hand inks used for instruction.
const lights = {
  aurora: { fill: '#916AFF', rim: '#64F7E1', gain: 1 },
  golden: { fill: '#EB8A40', rim: '#FFE3A0', gain: 0.95 },
  cosmic: { fill: '#762AF3', rim: '#EA9BFF', gain: 1 },
  crystal: { fill: '#3B87FF', rim: '#B5E6FF', gain: 0.95 },
  ember: { fill: '#C9284A', rim: '#FF9954', gain: 0.94 },
  minimal: { fill: '#748297', rim: '#E7EFFB', gain: 0.26 },
} satisfies Record<LightPreset, { fill: string; rim: string; gain: number }>;

export function stageLight(settings?: VisualizerPreferences) {
  return lights[settings ? selectedLight(settings) : 'crystal'];
}
