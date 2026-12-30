import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectMidi } from '../../src/music';
import { handOptions, isBundled, loadBundledArrangement } from '../../src/repertoire/arrangements';
import { findArrangement, searchCatalogue, suggestCatalogueSong } from '../../src/repertoire/catalogue';
import { filterCatalogue } from '../../src/repertoire/filters';
import { findShelf, shelfSongs } from '../../src/repertoire/shelves';

// Test queries, not catalogue seeds. A franchise request can resolve to multiple individual works.
const searches: Record<string, [query: string, ...expectedIds: string[]][]> = {
  anime: [
    ['Merry-Go-Round of Life - Howl’s Moving Castle', 'merry-go-round-of-life'],
    ['One Summer’s Day - Spirited Away', 'one-summers-day'],
    ['Sparkle - Your Name', 'your-name-sparkle'],
    ['Nandemonaiya - Your Name', 'your-name-nandemonaiya'],
    ['Unravel - Tokyo Ghoul', 'unravel'],
    ['Fairy Tail Main Theme', 'fairy-tail-main-theme'],
    ['Pokémon themes', 'pokemon-theme', 'mezase-pokemon-master'],
    ['One Piece themes', 'we-are-one-piece'],
    ['Attack on Titan themes', 'guren-no-yumiya'],
    ['Gate of Steiner - Steins;Gate', 'gate-of-steiner'],
  ],
  games: [
    ['Zelda themes', 'zeldas-lullaby', 'song-of-storms'],
    ['Final Fantasy piano arrangements', 'aeriths-theme', 'to-zanarkand'],
  ],
  romantic: [
    ['River Flows in You - Yiruma', 'river-flows-in-you'],
    ['Kiss the Rain - Yiruma', 'kiss-the-rain'],
    ['Mariage d’Amour - Paul de Senneville', 'mariage-damour'],
    ['Ballade pour Adeline - Richard Clayderman', 'ballade-pour-adeline'],
    ['A Thousand Years - Christina Perri', 'a-thousand-years'],
  ],
  emotional: [
    ['Nuvole Bianche - Ludovico Einaudi', 'nuvole-bianche'],
    ['Experience - Ludovico Einaudi', 'experience'],
    ['Comptine d’un autre été - Yann Tiersen', 'comptine-dun-autre-ete'],
    ['Una Mattina - Ludovico Einaudi', 'una-mattina'],
  ],
  'classical-essentials': [
    ['Canon in D - Pachelbel', 'pachelbel-canon-in-d'],
    ['Für Elise - Beethoven', 'beethoven-fur-elise-woo-59'],
    ['Moonlight Sonata - Beethoven', 'beethoven-moonlight-sonata-op-27-2'],
    ['Clair de Lune - Debussy', 'debussy-clair-de-lune'],
    ['Gymnopédie No. 1 - Erik Satie', 'satie-gymnopedie-no-1'],
    ['Nocturne Op. 9 No. 2 - Chopin', 'chopin-nocturne-op-9-no-2'],
    ['Turkish March - Mozart', 'mozart-rondo-alla-turca-k-331'],
    ['Prelude in C Major - Bach', 'bach-prelude-in-c-major-bwv-846'],
    ['Waltz in A Minor - Chopin', 'chopin-waltz-in-a-minor'],
    ['The Entertainer - Scott Joplin', 'joplin-the-entertainer'],
    ['Liebestraum No. 3 - Liszt', 'liszt-liebestraum-no-3'],
  ],
  cinematic: [
    ['Mia & Sebastian’s Theme - La La Land', 'mia-and-sebastians-theme'],
    ['Cornfield Chase - Interstellar', 'cornfield-chase'],
    ['First Step - Interstellar', 'interstellar-first-step'],
    ['Time - Inception', 'inception-time'],
    ['Hedwig’s Theme - Harry Potter', 'hedwigs-theme'],
    ['Concerning Hobbits - The Lord of the Rings', 'concerning-hobbits'],
  ],
  pop: [
    ['Someone Like You - Adele', 'someone-like-you'], ['Another Love - Tom Odell', 'another-love'],
    ['Perfect - Ed Sheeran', 'perfect'], ['All of Me - John Legend', 'all-of-me'],
    ['Fix You - Coldplay', 'fix-you'], ['Golden Hour - JVKE', 'golden-hour'],
    ['Photograph - Ed Sheeran', 'photograph'], ['Let Her Go - Passenger', 'let-her-go'],
    ['Lovely - Billie Eilish and Khalid', 'lovely'], ['Shallow - Lady Gaga and Bradley Cooper', 'shallow'],
  ],
  bollywood: [
    ['Tum Hi Ho', 'tum-hi-ho'], ['Channa Mereya', 'channa-mereya'], ['Agar Tum Saath Ho', 'agar-tum-saath-ho'],
    ['Kal Ho Naa Ho', 'kal-ho-naa-ho'], ['Kabira', 'kabira'], ['Kesariya', 'kesariya'],
    ['Raabta', 'raabta'], ['Phir Le Aya Dil', 'phir-le-aya-dil'], ['Zara Zara', 'zara-zara'],
    ['Pehla Nasha', 'pehla-nasha'], ['Hawayein', 'hawayein'], ['O Maahi', 'o-maahi'],
  ],
};

for (const [shelf, queries] of Object.entries(searches)) {
  test(`${shelf}: priority searches return the intended songs with the correct offline or import action`, t => {
    const context = { onDevice: isBundled };
    const songs = shelfSongs(findShelf(shelf)!);
    const editions: string[] = [];
    for (const [text, ...ids] of queries) {
      const matches = searchCatalogue(text, songs);
      const playable = filterCatalogue({ text, availability: 'now' }, context, songs);
      const imports = filterCatalogue({ text, availability: 'import' }, context, songs);
      for (const id of ids) {
        const song = matches.find(s => s.id === id);
        assert.ok(song, `${text} did not find ${id}`);
        assert.equal(playable.some(s => s.id === id), song.arrangements.some(a => isBundled(a.id)), id);
        assert.equal(imports.some(s => s.id === id), song.contentStatus === 'user_import_required', id);
        editions.push(...song.arrangements.map(a => a.id));
      }
    }
    t.diagnostic(`${queries.length} requests; ${editions.length} editions: ${editions.join(', ') || 'import required'}`);
  });
}

test('screen associations and J-pop guides appear as playable MIDI without unlocking commercial versions', () => {
  const onDevice = { onDevice: isBundled };
  const available = (shelf: string, text: string) => filterCatalogue({ shelf, text, availability: 'now' }, onDevice)
    .flatMap(song => song.arrangements.filter(a => a.sourceFormat === 'midi' && isBundled(a.id)).map(a => a.id)).sort();
  const anime = ['chopin-ballade-no-1-op-23--score', 'chopin-revolutionary-etude-op-10-no-12--score', 'debussy-clair-de-lune--score'];
  for (const query of ['Your Lie in April', '四月は君の嘘']) assert.deepEqual(available('anime', query), anime);
  assert.deepEqual(available('bollywood', 'Ekla Chalo Re'), ['tagore-ekla-cholo-re--melody']);
  assert.deepEqual(available('cinematic', 'Kahaani'), ['tagore-ekla-cholo-re--melody']);
  assert.deepEqual(available('pop', 'J-Pop'), ['keynata-karaoke-12280--melody', 'keynata-karaoke-12716--melody']);
  for (const [shelf, text] of [['anime', 'Unravel'], ['bollywood', 'Tum Hi Ho'], ['pop', 'Golden Hour']]) {
    assert.deepEqual(available(shelf, text), []);
    assert.ok(filterCatalogue({ shelf, text, availability: 'import' }, onDevice).length > 0);
  }
});

test('the Ballade keeps its changing meter and the three melody tracks play only their piano part', () => {
  const id = 'chopin-ballade-no-1-op-23--score';
  const ballade = loadBundledArrangement(id);
  assert.equal(ballade.timeSignatureChanges?.length, 3);
  assert.equal(ballade.totalMeasures, 264);
  assert.equal(findArrangement(id)!.arrangement.measureCount, ballade.totalMeasures);
  for (const [song, bars, meter, notes] of [
    ['tagore-ekla-cholo-re', 72, 6, 359], ['keynata-karaoke-12716', 96, 4, 450], ['keynata-karaoke-12280', 96, 4, 524],
  ] as const) {
    const { arrangement } = findArrangement(`${song}--melody`)!;
    const loaded = loadBundledArrangement(arrangement.id);
    assert.equal(loaded.totalMeasures, bars);
    assert.deepEqual(loaded.timeSignature, { numerator: meter, denominator: 4 });
    assert.equal(arrangement.handMode, 'right_hand');
    assert.equal(loaded.tracks.filter(t => t.notes.length).length, 1);
    const performance = projectMidi(loaded);
    assert.equal(performance.notes.length, notes);
    assert.ok(performance.notes.every(n => n.program === 0 && n.channel !== 9));
  }
});

test('specific import titles distinguish franchise examples and the two minor-key waltzes', () => {
  assert.equal(suggestCatalogueSong('Pokémon themes Mezase Pokémon Master.mid')?.id, 'mezase-pokemon-master');
  assert.equal(suggestCatalogueSong('Zelda themes Song of Storms.midi')?.id, 'song-of-storms');
  assert.equal(suggestCatalogueSong('Final Fantasy piano arrangements Aerith’s Theme.mid')?.id, 'aeriths-theme');
  assert.equal(suggestCatalogueSong('Waltz in A Minor B.150.mid')?.id, 'chopin-waltz-in-a-minor');
  assert.equal(suggestCatalogueSong('Waltz in B Minor, Op. 69 No. 2.mid')?.id, 'chopin-waltz-in-b-minor-op-69-no-2');
  assert.equal(suggestCatalogueSong('Kabira (Encore).mid'), undefined);
});

test('live Joplin retains the original MIDI grid past the last note, with no invented hand split', () => {
  const { arrangement } = findArrangement('joplin-the-entertainer--ie-live-2007')!;
  const loaded = loadBundledArrangement(arrangement.id);
  const source = loaded.metadata.midi!;
  const performance = projectMidi(loaded);
  assert.equal(source.sha256, arrangement.scoreFile.sha256);
  assert.deepEqual(handOptions(arrangement), ['both']);
  assert.equal(arrangement.handsStatus, 'unknown');
  assert.equal(arrangement.measureCount, loaded.totalMeasures);
  assert.equal(arrangement.durationMs, Math.round(performance.durationMs));
  const lastRelease = Math.max(...performance.notes.map(n => n.endTick));
  assert.ok(source.controlChanges.some(e => e.controller === 64 && e.value === 0 && e.tick > lastRelease));
});
