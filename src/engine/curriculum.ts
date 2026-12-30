import { noteName, type Hand, type Song, type SongNote, type SongTrack } from '../contracts';

interface Step {
  pitches: number[];
  beats: number;
  fingers: number[];
  tied?: boolean;
}

const shape = (pitches: number[], beats: number, fingers: number[]): Step => ({ pitches, beats, fingers });
const key = (pitch: number, beats: number, finger: number) => shape([pitch], beats, [finger]);
const rest = (beats: number) => shape([], beats, []);
const line = (pitches: number[], fingers: number[], beats = 1) =>
  pitches.map((pitch, i) => key(pitch, beats, fingers[i]));

const levels = { p: 42, mp: 58, mf: 76, f: 96 };

interface Study {
  id: string;
  title: string;
  tempo: number;
  skills: string[];
  objective: string;
  explanation: string;
  right?: Step[][];
  left?: Step[][];
  meter?: [number, number];
  signature?: string;
  dynamics?: (keyof typeof levels)[];
  pedal?: boolean;
  tempoChanges?: Song['tempoChanges'];
}

function study(s: Study, difficulty: 'beginner' | 'intermediate'): Song {
  const [numerator, denominator] = s.meter ?? [4, 4];
  const length = numerator * 4 / denominator;
  const totalMeasures = (s.right ?? s.left)!.length;
  const tracks: SongTrack[] = [];
  function addPart(hand: Hand, bars: Step[][]) {
    const right = hand === 'right';
    const channel = right ? 0 : 1;
    const staff = right ? 1 : 2;
    const notes: SongNote[] = [];
    const rests: NonNullable<SongTrack['rests']> = [];
    const pedals: NonNullable<SongTrack['pedals']> = [];
    let lastLevel = '';
    let silence = 0;
    for (const [bar, steps] of bars.entries()) {
      const measure = bar + 1;
      const level = s.dynamics?.[bar] ?? 'mf';
      let startBeat = bar * length;
      if (s.pedal) {
        pedals.push({ startBeat: startBeat + 0.25, down: true, channel });
        pedals.push({ startBeat: startBeat + length, down: false, channel });
      }
      for (const [i, step] of steps.entries()) {
        const durationBeats = step.beats;
        if (!step.pitches.length) {
          rests.push({ startBeat, measure, staff, durationBeats });
          silence += durationBeats;
        } else {
          const accent = startBeat === bar * length || (denominator === 8 && startBeat === bar * length + 1.5);
          for (const [j, midiNote] of step.pitches.entries()) {
            const flat = midiNote === 63 && s.id === 'chord-colour';
            const spelling = flat ? 'Eb4' : noteName(midiNote);
            const cancelFlat = midiNote === 64 && steps.slice(0, i).some(previous => previous.pitches.includes(63));
            const sharp = spelling.includes('#') && !s.signature?.startsWith('G ');
            notes.push({
              id: `${s.id}-${hand}-${measure}-${i}-${j}`, midiNote, startBeat, durationBeats,
              measure, hand, staff, channel, fingering: step.fingers[j], spelling,
              velocity: levels[level] + (accent ? 5 : 0) - (!right && s.right ? 10 : 0),
              dynamics: level !== lastLevel && !j ? level : undefined,
              accidental: flat ? 'flat' : cancelFlat ? 'natural' : sharp ? 'sharp' : undefined,
              dots: !step.tied && [0.75, 1.5, 3].includes(durationBeats) ? 1 : undefined,
              tied: step.tied, restBefore: silence || undefined,
            });
          }
          lastLevel = level;
          silence = 0;
        }
        startBeat += durationBeats;
      }
    }
    tracks.push({
      id: hand, name: right ? 'Right hand' : 'Left hand', instrument: 'Piano', program: 0,
      hand, channel, notes, rests, pedals,
      clefs: [{ startBeat: 0, measure: 1, staff, sign: right ? 'G' : 'F', line: right ? 2 : 4 }],
    });
  }
  if (s.right) addPart('right', s.right);
  if (s.left) addPart('left', s.left);
  return {
    id: `keyflow-${s.id}`, title: s.title, sourceType: 'manual', composer: 'KeyFlow',
    tempo: s.tempo, timeSignature: { numerator, denominator }, keySignature: s.signature ?? 'C major',
    totalMeasures, tracks, tempoChanges: s.tempoChanges,
    measures: Array.from({ length: totalMeasures }, (_, i) =>
      ({ measure: i + 1, startBeat: i * length, durationBeats: length })),
    metadata: { difficulty, objective: s.objective, explanation: s.explanation, skills: s.skills },
  };
}

const beginner: Study[] = [
  {
    id: 'middle-c', title: 'The two-black-key landmark', tempo: 60, skills: ['notes', 'right'],
    objective: 'Find middle C and play C4, D4, E4, G4 in order.',
    explanation: 'Look for a pair of black keys near the middle. The white key just left of the pair is C4. Rest your right thumb there, with one finger per white key. Listen to Demo: two steps up, then a skip over F. Play with fingers 1, 2, 3, 5. In Wait for Me, take your time finding each key.',
    right: [line([60, 62, 64, 67], [1, 2, 3, 5])],
  },
  {
    id: 'octaves', title: 'Octave beacons', tempo: 64, skills: ['notes', 'octaves'],
    objective: 'Move from C4 to C5 and back twice without losing the register.',
    explanation: 'An octave spans twelve keys, counting black and white. The next C has the same name but sounds higher. Listen for the octave jumps. Move your entire right hand so the thumb finds the next pair of black keys; do not stretch. Say “four” or “five” on each C.',
    right: [
      [key(60, 2, 1), key(72, 2, 1)], [key(74, 1, 2), key(72, 1, 1), key(60, 2, 1)],
      [key(64, 1, 3), key(60, 1, 1), key(72, 2, 1)], [key(76, 1, 3), key(74, 1, 2), key(72, 1, 1), key(60, 1, 1)],
    ],
  },
  {
    id: 'black-keys', title: 'Twos, threes and half steps', tempo: 64, skills: ['notes', 'accidentals'],
    objective: 'Locate both black-key groups and play five distinct sharps.',
    explanation: 'A sharp raises a pitch by one neighboring key. C-sharp and D-sharp form a pair. F-sharp, G-sharp and A-sharp form a group of three. Listen to the groups answer each other. Use your longer fingers for the black keys and move sideways between groups.',
    right: [
      line([60, 61, 63, 64], [1, 2, 3, 4]), line([66, 68, 70, 68], [2, 3, 4, 3]),
      line([66, 65, 63, 61], [3, 1, 3, 2]), [key(63, 1, 3), key(61, 1, 2), key(60, 2, 1)],
    ],
  },
  {
    id: 'right', title: 'Right-hand arch', tempo: 68, skills: ['right', 'fingering'],
    objective: 'Play a five-finger pattern and its skips without shifting the hand.',
    explanation: 'Thumb is 1 and little finger is 5 on either hand. Let your fingertips rest lightly over C4 to G4 with a level wrist. Hear the steps turn into skips in bar three. Try the last bar looking at the notes instead of your hand.',
    right: [
      line([60, 62, 64, 65], [1, 2, 3, 4]), line([67, 65, 64, 62], [5, 4, 3, 2]),
      line([60, 64, 67, 65], [1, 3, 5, 4]), [key(64, 1, 3), key(62, 1, 2), key(60, 2, 1)],
    ],
  },
  {
    id: 'left', title: 'Left-hand mirror', tempo: 64, skills: ['left', 'fingering'],
    objective: 'Play the lower C3–G3 pattern using all five left fingers.',
    explanation: 'Place the left little finger on C3, one octave below middle C, and the thumb on G3. Notice how the numbers fall as the sound rises. Listen for the change of direction. Keep your palm relaxed and lift only the finger that just played.',
    left: [
      line([55, 53, 52, 50], [1, 2, 3, 4]), line([48, 50, 52, 53], [5, 4, 3, 2]),
      line([55, 52, 48, 50], [1, 3, 5, 4]), [key(52, 1, 3), key(50, 1, 4), key(48, 2, 5)],
    ],
  },
  {
    id: 'rhythm', title: 'Count the silence', tempo: 60, skills: ['rhythm', 'holds'],
    objective: 'Count four steady pulses per bar, holding for two and resting for one.',
    explanation: 'A quarter note lasts one beat here, a half note two. A rest is measured silence. Count “one, two, three, four” aloud with Demo, even while nothing sounds. Keep the pedal up. Try Strict hold for the long notes, then Continuous Play for the silent beats.',
    right: [
      [key(60, 2, 1), key(62, 1, 2), key(64, 1, 3)], [key(67, 2, 5), rest(1), key(64, 1, 3)],
      [key(65, 1, 4), rest(1), key(62, 2, 2)], [key(60, 2, 1), rest(1), key(60, 1, 1)],
    ],
  },
  {
    id: 'treble', title: 'Read from treble G', tempo: 66, skills: ['reading', 'right'],
    objective: 'Read steps and skips around G4 using the treble staff.',
    explanation: 'In score view, the treble clef curls around G4 on the second line from the bottom. E4 is the bottom line. Moving to a neighboring space is a step; line to next line is a skip. Point to each G in Demo. Then play the answer using only the staff.',
    right: [
      line([67, 65, 64, 65], [3, 2, 1, 2]), [key(67, 2, 3), key(71, 2, 5)],
      line([69, 65, 67, 64], [4, 2, 3, 1]), [key(65, 1, 2), key(69, 1, 4), key(67, 2, 3)],
    ],
  },
  {
    id: 'bass', title: 'Read from bass F', tempo: 66, skills: ['reading', 'left'],
    objective: 'Use F3 as an anchor and read its neighboring spaces without counting up from C.',
    explanation: 'The two dots of the bass clef surround F3, the fourth line from the bottom. The spaces immediately beside it are E3 and G3. Listen for the return to F after a skip. Start on left finger 2 and keep your little finger above C3.',
    left: [
      [key(53, 2, 2), key(52, 1, 3), key(55, 1, 1)], line([53, 50, 48, 50], [2, 4, 5, 4]),
      line([52, 55, 53, 50], [3, 1, 2, 4]), [key(52, 1, 3), key(55, 1, 1), key(53, 2, 2)],
    ],
  },
  {
    id: 'eighths', title: 'Find the “and”', tempo: 72, skills: ['rhythm', 'subdivision'],
    objective: 'Fit two even eighth notes into one quarter-note pulse without speeding up.',
    explanation: 'Count “one and two and three and four and” over the click. Listen for the two quick notes replacing a single beat. Tap the rhythm on one key, then play the changing pitches in Continuous Play. The last pair of eighths comes after a rest.',
    right: [
      line([60, 64, 62, 65], [1, 3, 2, 4]),
      [...line([60, 62, 64, 65], [1, 2, 3, 4], 0.5), key(67, 1, 5), key(64, 1, 3)],
      [key(65, 1, 4), ...line([64, 62, 60, 62], [3, 2, 1, 2], 0.5), key(64, 1, 3)],
      [rest(1), key(64, 0.5, 3), key(62, 0.5, 2), key(60, 2, 1)],
    ],
  },
  {
    id: 'hand-off', title: 'Pass the phrase', tempo: 72, skills: ['left', 'right', 'coordination'],
    objective: 'Alternate hands at bar lines, then exchange the melody halfway through a bar.',
    explanation: 'Place each hand over a five-note C position an octave apart. Listen for the same shape in two registers. Keep the resting hand poised over its first note. Count without a pause as the left hand takes over on beat three of the last bar.',
    right: [
      line([60, 62, 65, 64], [1, 2, 4, 3]), [rest(4)], [rest(2), key(67, 1, 5), key(64, 1, 3)],
      [key(62, 1, 2), key(60, 1, 1), rest(2)],
    ],
    left: [
      [rest(4)], line([48, 50, 53, 52], [5, 4, 2, 3]), [key(55, 1, 1), key(52, 1, 3), rest(2)],
      [rest(2), key(50, 1, 4), key(48, 1, 5)],
    ],
  },
  {
    id: 'thirds', title: 'Two fingers, one attack', tempo: 60, skills: ['chords', 'intervals'],
    objective: 'Land both notes of each third together without rolling the pair.',
    explanation: 'A third skips one letter name: C to E, D to F, E to G. Hear how both notes start together. Place the pair silently before pressing. If only one registers in Wait for Me, find the missing member while the first still sounds.',
    right: [
      [shape([60, 64], 2, [1, 3]), shape([62, 65], 2, [2, 4])],
      [shape([64, 67], 2, [3, 5]), shape([60, 64], 2, [1, 3])],
      [shape([62, 65], 1, [2, 4]), rest(1), shape([64, 67], 2, [3, 5])],
      [shape([62, 65], 2, [2, 4]), shape([60, 64], 2, [1, 3])],
    ],
  },
  {
    id: 'c-scale', title: 'Beyond five fingers', tempo: 76, skills: ['scales', 'right'],
    objective: 'Play one octave of C major up and down with smooth thumb crossings.',
    explanation: 'A major scale takes whole, whole, half, whole, whole, whole, half steps. In C major all the keys are white. Listen for even spacing. After finger 3 on E, move the hand and bring the thumb to F. Descending, pass 3 over the thumb to E. Loop the crossing before increasing speed.',
    right: [
      line([60, 62, 64, 65], [1, 2, 3, 1]), line([67, 69, 71, 72], [2, 3, 4, 5]),
      line([71, 69, 67, 65], [4, 3, 2, 1]), [key(64, 1, 3), key(62, 1, 2), key(60, 2, 1)],
    ],
  },
  {
    id: 'chord-colour', title: 'Change just the third', tempo: 64, skills: ['chords', 'major-minor'],
    objective: 'Alternate C major and C minor while keeping C and G in place.',
    explanation: 'Stack two thirds to make a triad. Listen to C–E–G, then lower only E by a half step to E-flat, the same key as D-sharp. The lowered third changes major to minor. Play the outside pair first, then add the changing middle note with finger 3.',
    right: [
      [key(60, 1, 1), key(64, 1, 3), key(67, 2, 5)], [shape([60, 64, 67], 4, [1, 3, 5])],
      [key(60, 1, 1), key(63, 1, 3), key(67, 2, 5)],
      [shape([60, 63, 67], 2, [1, 3, 5]), shape([60, 64, 67], 2, [1, 3, 5])],
    ],
  },
  {
    id: 'coordination', title: 'An anchor under the tune', tempo: 68, skills: ['coordination', 'left', 'right'],
    objective: 'Sustain each left-hand root for four beats while the right hand keeps moving.',
    explanation: 'Listen for a low line changing only on beat one. Practice the left hand alone with Strict hold. Learn the melody separately. Combine them in Continuous Play: sink both hands together on beat one, then keep the bass down while the right hand finishes the bar.',
    right: [
      line([64, 67, 65, 64], [3, 5, 4, 3]), [key(65, 2, 4), key(64, 1, 3), key(60, 1, 1)],
      line([62, 65, 64, 62], [2, 4, 3, 2]), [key(64, 1, 3), key(62, 1, 2), key(60, 2, 1)],
    ],
    left: [[key(48, 4, 5)], [key(53, 4, 2)], [key(55, 4, 1)], [key(48, 4, 5)]],
  },
];

const intermediate: Study[] = [
  {
    id: 'g-major', title: 'One sharp, two crossings', tempo: 84, signature: 'G major', skills: ['scales', 'reading', 'left'],
    objective: 'Play G major with each hand and use F-sharp in both registers.',
    explanation: 'The sharp in G major applies to every F. Hear the half step from F-sharp to G. The right hand crosses from B to C. In the left hand, pass finger 3 over the thumb from D to E; reverse that movement on the way back. Practice bars 5–8 alone before trading hands.',
    right: [
      line([67, 69, 71, 72], [1, 2, 3, 1]), line([74, 76, 78, 79], [2, 3, 4, 5]),
      line([78, 76, 74, 72], [4, 3, 2, 1]), [key(71, 1, 3), key(69, 1, 2), key(67, 2, 1)],
      [rest(4)], [rest(4)], [rest(4)], [rest(4)],
    ],
    left: [
      [rest(4)], [rest(4)], [rest(4)], [rest(4)],
      line([43, 45, 47, 48], [5, 4, 3, 2]), line([50, 52, 54, 55], [1, 3, 2, 1]),
      line([54, 52, 50, 48], [2, 3, 1, 2]), [key(47, 1, 3), key(45, 1, 4), key(43, 2, 5)],
    ],
  },
  {
    id: 'inversions', title: 'Turn the triad', tempo: 72, skills: ['inversions', 'chords'],
    objective: 'Play C major in root position and both inversions, then descend.',
    explanation: 'Move the lowest note of C–E–G up one octave. E–G–C is first inversion. Rotate again to G–C–E for second inversion. The notes still spell C major. Listen for the changing bass. Use 1–2–5 on the first inversion so your hand can move freely.',
    right: [
      [shape([60, 64, 67], 2, [1, 3, 5]), shape([64, 67, 72], 2, [1, 2, 5])],
      [shape([67, 72, 76], 2, [1, 3, 5]), shape([72, 76, 79], 2, [1, 3, 5])],
      [shape([67, 72, 76], 2, [1, 3, 5]), shape([64, 67, 72], 2, [1, 2, 5])],
      [shape([60, 64, 67], 4, [1, 3, 5])],
    ],
  },
  {
    id: 'close-changes', title: 'The shortest way home', tempo: 76, skills: ['inversions', 'chords', 'coordination'],
    objective: 'Connect I–IV–V–I in C with nearby right-hand shapes over root notes.',
    explanation: 'The left hand names the chord: C, F, G, C. Listen to the top line G–A–G–G. Keep your thumb near C as F major moves into second inversion. Play G major with B at the bottom. Re-articulate repeated notes with the bass, rather than holding through the change.',
    right: [
      [shape([60, 64, 67], 4, [1, 3, 5])], [shape([60, 65, 69], 4, [1, 3, 5])],
      [shape([59, 62, 67], 4, [1, 2, 5])], [shape([60, 64, 67], 4, [1, 3, 5])],
    ],
    left: [[key(48, 4, 5)], [key(53, 4, 2)], [key(55, 4, 1)], [key(48, 4, 5)]],
  },
  {
    id: 'arpeggios', title: 'Unfold the harmony', tempo: 78, skills: ['arpeggios', 'rhythm', 'right'],
    objective: 'Play four one-octave broken chords with an even eighth-note subdivision.',
    explanation: 'An arpeggio separates chord tones in time. Listen for the high octave on the “and” of beat two, not on beat three. Practice each turn slowly with 1–2–3–5, moving the arm sideways rather than stretching. Sustain the returning low note for one full beat before moving to the next shape.',
    right: [
      [...line([60, 64, 67, 72, 67, 64], [1, 2, 3, 5, 3, 2], 0.5), key(60, 1, 1)],
      [...line([57, 60, 64, 69, 64, 60], [1, 2, 3, 5, 3, 2], 0.5), key(57, 1, 1)],
      [...line([59, 62, 67, 71, 67, 62], [1, 2, 3, 5, 3, 2], 0.5), key(59, 1, 1)],
      [...line([60, 64, 67, 72, 67, 64], [1, 2, 3, 5, 3, 2], 0.5), key(60, 1, 1)],
    ],
  },
  {
    id: 'syncopation', title: 'Across the strong beat', tempo: 80, skills: ['rhythm', 'syncopation', 'reading'],
    objective: 'Enter on the “and” of two and hold across beat three without striking again.',
    explanation: 'A tie carries one attack across a beat. Listen for the accent just before three. Clap the pulse and sing the off-beat note through the clap on three. Count eighths in Continuous Play. Bar three moves the same accent a beat earlier.',
    right: [
      [key(60, 1, 1), rest(0.5), { ...key(67, 1.5, 5), tied: true }, key(64, 1, 3)],
      [key(62, 1, 2), rest(0.5), { ...key(65, 1.5, 4), tied: true }, key(64, 1, 3)],
      [rest(0.5), { ...key(67, 1.5, 5), tied: true }, key(65, 0.5, 4), key(64, 0.5, 3), key(62, 1, 2)],
      [key(64, 1.5, 3), key(62, 0.5, 2), key(60, 2, 1)],
    ],
  },
  {
    id: 'waltz', title: 'Three steps around', tempo: 90, meter: [3, 4], skills: ['coordination', 'rhythm', 'chords'],
    objective: 'Balance one low bass note and two light pairs against a melody in 3/4.',
    explanation: 'Listen for “ONE, two, three.” Move the left hand from bass to a pair of chord tones, releasing the pair between attacks. Learn this motion alone. Add the right hand, keeping its dotted rhythm independent of the lighter left-hand beats.',
    right: [
      [key(67, 1.5, 3), key(69, 0.5, 4), key(67, 1, 3)], [key(65, 2, 2), key(69, 1, 4)],
      [key(71, 1, 5), key(69, 1, 4), key(65, 1, 2)], [key(64, 3, 1)],
    ],
    left: [
      [key(48, 1, 5), shape([52, 55], 1, [3, 1]), shape([52, 55], 1, [3, 1])],
      [key(41, 1, 5), shape([48, 53], 1, [3, 1]), shape([48, 53], 1, [3, 1])],
      [key(43, 1, 5), shape([47, 53], 1, [3, 1]), shape([47, 53], 1, [3, 1])],
      [key(48, 1, 5), shape([52, 55], 1, [3, 1]), shape([52, 55], 1, [3, 1])],
    ],
  },
  {
    id: 'six-eight', title: 'Two waves in six', tempo: 84, meter: [6, 8], skills: ['rhythm', 'coordination', 'arpeggios'],
    objective: 'Group six eighth notes into two pulses and align the hands on one and four.',
    explanation: 'A bar of 6/8 has the same duration as 3/4 at the same quarter-note tempo, but a different feel. Listen for “ONE two three, FOUR five six.” The left hand plays two dotted quarters. Practice without the pedal so each bass change is clear.',
    right: [
      line([60, 64, 67, 72, 67, 64], [1, 2, 3, 5, 3, 2], 0.5),
      line([60, 65, 69, 72, 69, 65], [1, 2, 4, 5, 4, 2], 0.5),
      line([59, 62, 67, 71, 67, 62], [1, 2, 3, 5, 3, 2], 0.5),
      [key(60, 0.5, 1), key(64, 0.5, 2), key(67, 0.5, 3), key(72, 1.5, 5)],
    ],
    left: [
      [key(48, 1.5, 5), key(55, 1.5, 1)], [key(41, 1.5, 5), key(48, 1.5, 1)],
      [key(43, 1.5, 5), key(50, 1.5, 1)], [key(48, 1.5, 5), key(55, 1.5, 1)],
    ],
  },
  {
    id: 'shading', title: 'An answer in the distance', tempo: 76, skills: ['dynamics', 'phrasing'],
    objective: 'Repeat one phrase softly, then build from moderately soft to strong without rushing.',
    explanation: 'Forte (f) is strong, piano (p) soft; mp and mf lie between. Listen for the echo in bar two. Change the speed of the key attack rather than pushing harder after the note sounds. Keep the pulse steady. On a velocity-sensitive keyboard compare your attacks; otherwise judge the contrast by ear.',
    dynamics: ['f', 'p', 'mp', 'mf', 'f', 'p'],
    right: [
      line([64, 67, 65, 62], [3, 5, 4, 2]), line([64, 67, 65, 62], [3, 5, 4, 2]),
      line([60, 62, 64, 62], [1, 2, 3, 2]), line([64, 65, 67, 65], [1, 2, 3, 2]),
      [key(69, 2, 4), key(67, 1, 3), key(64, 1, 1)], [key(62, 2, 2), key(60, 2, 1)],
    ],
  },
  {
    id: 'pedal', title: 'Clear the old harmony', tempo: 64, skills: ['pedal', 'holds', 'chords'],
    objective: 'Sustain each chord to the end of its bar, clearing the sound at each change.',
    explanation: 'Listen for four separate harmonies. Strike first, then lower the sustain pedal while the fingers still hold the keys. Lift your fingers and let the pedal carry the sound. Clear it at the next bar line. With a MIDI pedal, try Strict hold. Without one, hold the keys for the entire bar.',
    pedal: true,
    right: [
      [shape([60, 64, 67], 4, [1, 3, 5])], [shape([60, 64, 69], 4, [1, 2, 5])],
      [shape([59, 62, 67], 4, [1, 2, 5])], [shape([60, 64, 67], 4, [1, 3, 5])],
    ],
  },
  {
    id: 'minor', title: 'A sharper pull toward A', tempo: 80, signature: 'A minor', skills: ['scales', 'major-minor', 'reading'],
    objective: 'Contrast natural and harmonic minor by changing G to G-sharp on the way to A.',
    explanation: 'A natural minor shares the white keys of C major but comes to rest on A. Harmonic minor raises the seventh degree, G, so the last step into A shrinks to a half step. Listen to the two endings. Use finger 4 on G-sharp and avoid a pause after F.',
    right: [
      line([69, 71, 72, 74, 76, 77, 79, 81], [1, 2, 3, 1, 2, 3, 4, 5], 0.5),
      [...line([79, 77, 76, 74, 72, 71], [4, 3, 2, 1, 3, 2], 0.5), key(69, 1, 1)],
      line([69, 71, 72, 74, 76, 77, 80, 81], [1, 2, 3, 1, 2, 3, 4, 5], 0.5),
      [...line([80, 77, 76, 74, 72, 71], [4, 3, 2, 1, 3, 2], 0.5), key(69, 1, 1)],
    ],
  },
  {
    id: 'lantern', title: 'Lantern at the crossing', tempo: 84, skills: ['coordination', 'phrasing', 'rhythm', 'dynamics'],
    objective: 'Perform eight bars with independent parts, a fuller return and a slower final cadence.',
    explanation: 'Listen for the opening leap returning in bar five. Learn the left-hand broken chords and the off-beat entries separately. Loop bars 3–5 to connect the phrases. In Continuous Play follow a brighter second phrase and a gentler last bar. Let the bass support the tune, not cover it.',
    dynamics: ['mp', 'mp', 'mf', 'mp', 'f', 'mf', 'mp', 'p'],
    tempoChanges: [{ startBeat: 16, tempo: 90 }, { startBeat: 28, tempo: 72 }],
    right: [
      [key(64, 1, 1), key(71, 1.5, 5), key(69, 0.5, 4), key(67, 1, 3)],
      [key(65, 1.5, 2), key(69, 0.5, 4), key(67, 1, 3), key(65, 1, 2)],
      [rest(0.5), key(62, 0.5, 1), key(67, 1, 4), key(65, 1.5, 3), key(64, 0.5, 2)],
      [key(62, 2, 1), key(67, 1, 4), rest(1)],
      [key(64, 1, 1), key(71, 1, 4), key(72, 0.5, 5), key(71, 0.5, 4), key(69, 1, 3)],
      [key(69, 1.5, 4), key(67, 0.5, 3), key(65, 1, 2), key(64, 1, 1)],
      [key(62, 1, 2), ...line([65, 67, 65, 62], [4, 5, 4, 2], 0.5), key(59, 1, 1)],
      [key(60, 4, 1)],
    ],
    left: [
      line([48, 55, 52, 55], [5, 1, 3, 1]), line([41, 48, 45, 48], [5, 1, 3, 1]),
      line([43, 50, 47, 50], [5, 1, 3, 1]), [key(43, 2, 5), shape([47, 50], 2, [3, 1])],
      line([45, 52, 48, 52], [5, 1, 3, 1]), line([41, 48, 45, 48], [5, 1, 3, 1]),
      [key(43, 2, 5), shape([47, 53], 2, [3, 1])], [shape([48, 55], 4, [5, 1])],
    ],
  },
];

export const curriculum: Song[] = [
  ...beginner.map(s => study(s, 'beginner')),
  ...intermediate.map(s => study(s, 'intermediate')),
];
