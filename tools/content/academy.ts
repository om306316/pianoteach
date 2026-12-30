// Keep boot, the skill tree and restored progress independent of score parsing.
import { academyArrangements, academyRecordIds, resolveExercise } from '../../src/academy/content';
import { otherHand } from '../../src/engine/timeline';
import { measureLabel } from '../../src/visuals/timeline';
import { writeJson } from './lib/derive';

const printedMeasures: Record<string, string[]> = {};
const exercises = Object.fromEntries(academyRecordIds().map(id => {
  const { eventCount, targets, modalities, options, song } = resolveExercise(id);
  const labels = song.measures?.map(bar => measureLabel(song, bar.measure));
  if (labels?.some((label, i) => label !== String(i + 1))) printedMeasures[id] = labels;
  return [id, {
    eventCount, targets, microphone: modalities.includes('microphone'), tempo: options.tempo ?? song.tempo,
    backing: otherHand(song, options),
  }];
}));
writeJson('content/learning-path/index.json', { exercises, arrangements: academyArrangements(), printedMeasures });
