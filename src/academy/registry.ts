// Static requires so Metro bundles every Academy file; each file is read on first use, not at import.
// tests/academy-content.test.ts checks that this list matches content/learning-path exactly.

export interface WorldFiles {
  readonly folder: string;
  readonly world: unknown;
  readonly lessons: readonly unknown[];
  readonly exercises: readonly unknown[];
}

function world(folder: string, read: () => Omit<WorldFiles, 'folder'>): WorldFiles {
  let files: Omit<WorldFiles, 'folder'> | undefined;
  const get = () => (files ??= read());
  return {
    folder,
    get world() { return get().world; },
    get lessons() { return get().lessons; },
    get exercises() { return get().exercises; },
  };
}

export const learningPath: readonly WorldFiles[] = [
  world('world-01-piano-foundations', () => ({
    world: require('../../content/learning-path/worlds/world-01-piano-foundations/world.json'),
    lessons: [
      require('../../content/learning-path/worlds/world-01-piano-foundations/lesson-01-meet-your-piano.json'),
      require('../../content/learning-path/worlds/world-01-piano-foundations/lesson-02-white-keys.json'),
      require('../../content/learning-path/worlds/world-01-piano-foundations/lesson-03-black-keys.json'),
      require('../../content/learning-path/worlds/world-01-piano-foundations/lesson-04-middle-c.json'),
      require('../../content/learning-path/worlds/world-01-piano-foundations/lesson-05-musical-alphabet.json'),
      require('../../content/learning-path/worlds/world-01-piano-foundations/lesson-06-notes-across-keyboard.json'),
      require('../../content/learning-path/worlds/world-01-piano-foundations/lesson-07-first-five-notes.json'),
      require('../../content/learning-path/worlds/world-01-piano-foundations/lesson-08-first-melody-challenge.json'),
    ],
    exercises: require('../../content/learning-path/worlds/world-01-piano-foundations/exercises.json'),
  })),
  world('world-02-rhythm-and-timing', () => ({
    world: require('../../content/learning-path/worlds/world-02-rhythm-and-timing/world.json'),
    lessons: [
      require('../../content/learning-path/worlds/world-02-rhythm-and-timing/lesson-01-understanding-beats.json'),
      require('../../content/learning-path/worlds/world-02-rhythm-and-timing/lesson-02-quarter-notes.json'),
      require('../../content/learning-path/worlds/world-02-rhythm-and-timing/lesson-03-half-notes.json'),
      require('../../content/learning-path/worlds/world-02-rhythm-and-timing/lesson-04-whole-notes.json'),
      require('../../content/learning-path/worlds/world-02-rhythm-and-timing/lesson-05-eighth-notes.json'),
      require('../../content/learning-path/worlds/world-02-rhythm-and-timing/lesson-06-rests.json'),
      require('../../content/learning-path/worlds/world-02-rhythm-and-timing/lesson-07-counting-music.json'),
      require('../../content/learning-path/worlds/world-02-rhythm-and-timing/lesson-08-rhythm-challenge.json'),
    ],
    exercises: require('../../content/learning-path/worlds/world-02-rhythm-and-timing/exercises.json'),
  })),
  world('world-03-reading-music', () => ({
    world: require('../../content/learning-path/worlds/world-03-reading-music/world.json'),
    lessons: [
      require('../../content/learning-path/worlds/world-03-reading-music/lesson-01-treble-clef.json'),
      require('../../content/learning-path/worlds/world-03-reading-music/lesson-02-bass-clef.json'),
      require('../../content/learning-path/worlds/world-03-reading-music/lesson-03-staff-lines.json'),
      require('../../content/learning-path/worlds/world-03-reading-music/lesson-04-staff-spaces.json'),
      require('../../content/learning-path/worlds/world-03-reading-music/lesson-05-note-identification.json'),
      require('../../content/learning-path/worlds/world-03-reading-music/lesson-06-ledger-lines.json'),
      require('../../content/learning-path/worlds/world-03-reading-music/lesson-07-reading-simple-melodies.json'),
      require('../../content/learning-path/worlds/world-03-reading-music/lesson-08-sheet-music-challenge.json'),
    ],
    exercises: require('../../content/learning-path/worlds/world-03-reading-music/exercises.json'),
  })),
  world('world-04-right-hand-melodies', () => ({
    world: require('../../content/learning-path/worlds/world-04-right-hand-melodies/world.json'),
    lessons: [
      require('../../content/learning-path/worlds/world-04-right-hand-melodies/lesson-01-five-finger-position.json'),
      require('../../content/learning-path/worlds/world-04-right-hand-melodies/lesson-02-finger-numbers.json'),
      require('../../content/learning-path/worlds/world-04-right-hand-melodies/lesson-03-simple-stepwise-melodies.json'),
      require('../../content/learning-path/worlds/world-04-right-hand-melodies/lesson-04-skipping-notes.json'),
      require('../../content/learning-path/worlds/world-04-right-hand-melodies/lesson-05-playing-with-correct-timing.json'),
      require('../../content/learning-path/worlds/world-04-right-hand-melodies/lesson-06-short-musical-phrases.json'),
      require('../../content/learning-path/worlds/world-04-right-hand-melodies/lesson-07-first-complete-melody.json'),
      require('../../content/learning-path/worlds/world-04-right-hand-melodies/lesson-08-melody-challenge.json'),
    ],
    exercises: require('../../content/learning-path/worlds/world-04-right-hand-melodies/exercises.json'),
  })),
  world('world-05-left-hand-basics', () => ({
    world: require('../../content/learning-path/worlds/world-05-left-hand-basics/world.json'),
    lessons: [
      require('../../content/learning-path/worlds/world-05-left-hand-basics/lesson-01-left-hand-finger-numbers.json'),
      require('../../content/learning-path/worlds/world-05-left-hand-basics/lesson-02-root-notes.json'),
      require('../../content/learning-path/worlds/world-05-left-hand-basics/lesson-03-simple-bass-notes.json'),
      require('../../content/learning-path/worlds/world-05-left-hand-basics/lesson-04-octaves.json'),
      require('../../content/learning-path/worlds/world-05-left-hand-basics/lesson-05-basic-accompaniment.json'),
      require('../../content/learning-path/worlds/world-05-left-hand-basics/lesson-06-repeated-bass-patterns.json'),
      require('../../content/learning-path/worlds/world-05-left-hand-basics/lesson-07-left-hand-rhythm.json'),
      require('../../content/learning-path/worlds/world-05-left-hand-basics/lesson-08-bass-challenge.json'),
    ],
    exercises: require('../../content/learning-path/worlds/world-05-left-hand-basics/exercises.json'),
  })),
  world('world-06-chords-and-harmony', () => ({
    world: require('../../content/learning-path/worlds/world-06-chords-and-harmony/world.json'),
    lessons: [
      require('../../content/learning-path/worlds/world-06-chords-and-harmony/lesson-01-what-is-a-chord.json'),
      require('../../content/learning-path/worlds/world-06-chords-and-harmony/lesson-02-major-triads.json'),
      require('../../content/learning-path/worlds/world-06-chords-and-harmony/lesson-03-minor-triads.json'),
      require('../../content/learning-path/worlds/world-06-chords-and-harmony/lesson-04-c-major.json'),
      require('../../content/learning-path/worlds/world-06-chords-and-harmony/lesson-05-f-major.json'),
      require('../../content/learning-path/worlds/world-06-chords-and-harmony/lesson-06-g-major.json'),
      require('../../content/learning-path/worlds/world-06-chords-and-harmony/lesson-07-chord-inversions.json'),
      require('../../content/learning-path/worlds/world-06-chords-and-harmony/lesson-08-chord-progressions.json'),
      require('../../content/learning-path/worlds/world-06-chords-and-harmony/lesson-09-chord-challenge.json'),
    ],
    exercises: require('../../content/learning-path/worlds/world-06-chords-and-harmony/exercises.json'),
  })),
  world('world-07-two-hand-coordination', () => ({
    world: require('../../content/learning-path/worlds/world-07-two-hand-coordination/world.json'),
    lessons: [
      require('../../content/learning-path/worlds/world-07-two-hand-coordination/lesson-01-simple-hands-together.json'),
      require('../../content/learning-path/worlds/world-07-two-hand-coordination/lesson-02-melody-with-bass-notes.json'),
      require('../../content/learning-path/worlds/world-07-two-hand-coordination/lesson-03-simultaneous-notes.json'),
      require('../../content/learning-path/worlds/world-07-two-hand-coordination/lesson-04-chord-accompaniment.json'),
      require('../../content/learning-path/worlds/world-07-two-hand-coordination/lesson-05-playing-different-rhythms.json'),
      require('../../content/learning-path/worlds/world-07-two-hand-coordination/lesson-06-coordinating-both-hands.json'),
      require('../../content/learning-path/worlds/world-07-two-hand-coordination/lesson-07-complete-beginner-piece.json'),
      require('../../content/learning-path/worlds/world-07-two-hand-coordination/lesson-08-coordination-challenge.json'),
    ],
    exercises: require('../../content/learning-path/worlds/world-07-two-hand-coordination/exercises.json'),
  })),
  world('world-08-play-your-first-songs', () => ({
    world: require('../../content/learning-path/worlds/world-08-play-your-first-songs/world.json'),
    lessons: [
      require('../../content/learning-path/worlds/world-08-play-your-first-songs/lesson-01-canon-in-d.json'),
      require('../../content/learning-path/worlds/world-08-play-your-first-songs/lesson-02-fur-elise.json'),
      require('../../content/learning-path/worlds/world-08-play-your-first-songs/lesson-03-sakura-sakura.json'),
      require('../../content/learning-path/worlds/world-08-play-your-first-songs/lesson-04-gymnopedie-no-1.json'),
      require('../../content/learning-path/worlds/world-08-play-your-first-songs/lesson-05-jingle-bells.json'),
      require('../../content/learning-path/worlds/world-08-play-your-first-songs/lesson-06-greensleeves.json'),
      require('../../content/learning-path/worlds/world-08-play-your-first-songs/lesson-07-traumerei.json'),
      require('../../content/learning-path/worlds/world-08-play-your-first-songs/lesson-08-first-recital.json'),
    ],
    exercises: require('../../content/learning-path/worlds/world-08-play-your-first-songs/exercises.json'),
  })),
  world('world-09-intermediate-piano', () => ({
    world: require('../../content/learning-path/worlds/world-09-intermediate-piano/world.json'),
    lessons: [
      require('../../content/learning-path/worlds/world-09-intermediate-piano/lesson-01-scales.json'),
      require('../../content/learning-path/worlds/world-09-intermediate-piano/lesson-02-arpeggios.json'),
      require('../../content/learning-path/worlds/world-09-intermediate-piano/lesson-03-broken-chords.json'),
      require('../../content/learning-path/worlds/world-09-intermediate-piano/lesson-04-dynamic-control.json'),
      require('../../content/learning-path/worlds/world-09-intermediate-piano/lesson-05-pedal-usage.json'),
      require('../../content/learning-path/worlds/world-09-intermediate-piano/lesson-06-complex-rhythms.json'),
      require('../../content/learning-path/worlds/world-09-intermediate-piano/lesson-07-hand-independence.json'),
      require('../../content/learning-path/worlds/world-09-intermediate-piano/lesson-08-expressive-playing.json'),
      require('../../content/learning-path/worlds/world-09-intermediate-piano/lesson-09-intermediate-challenge.json'),
    ],
    exercises: require('../../content/learning-path/worlds/world-09-intermediate-piano/exercises.json'),
  })),
  world('world-10-performance-and-mastery', () => ({
    world: require('../../content/learning-path/worlds/world-10-performance-and-mastery/world.json'),
    lessons: [
      require('../../content/learning-path/worlds/world-10-performance-and-mastery/lesson-01-complete-compositions.json'),
      require('../../content/learning-path/worlds/world-10-performance-and-mastery/lesson-02-advanced-coordination.json'),
      require('../../content/learning-path/worlds/world-10-performance-and-mastery/lesson-03-tempo-consistency.json'),
      require('../../content/learning-path/worlds/world-10-performance-and-mastery/lesson-04-expression.json'),
      require('../../content/learning-path/worlds/world-10-performance-and-mastery/lesson-05-performance-challenges.json'),
      require('../../content/learning-path/worlds/world-10-performance-and-mastery/lesson-06-full-song-evaluation.json'),
    ],
    exercises: require('../../content/learning-path/worlds/world-10-performance-and-mastery/exercises.json'),
  })),
];

export function readSkills(): readonly unknown[] {
  return require('../../content/learning-path/skills.json');
}

export function readChallenges(): readonly unknown[] {
  return require('../../content/learning-path/challenges/challenges.json');
}
