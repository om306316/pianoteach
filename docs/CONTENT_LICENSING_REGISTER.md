# KeyFlow music source and licensing register

Reviewed 2026-12-26 against the separate repertoire baseline `a912269`.
**Use the publisher's identified edition, not a collection-wide licence.**
This register does not add or approve any files for distribution. Follow the
[release rule](#release-rule) against the actual candidate build.

To reproduce the baseline inventory, run
`git show a912269:content/licensing-manifest.json` (`files` and
`derivationSources`) in a checkout that has that commit. The corresponding
source lock and credits were `content/sources/mutopia-lock.json` and
`content/CREDITS.md` at the same revision.
The baseline's 81 published MIDI files and 19 KeyFlow MusicXML simplifications
are not 100 grants from third parties. The originals' `spdx: null` is **not** CC0.

**Integrated inventory `546b8065`, not a release approval.** This includes
the `52e46dd` source correction, six [Noctave editions](CLASSICAL_REPERTOIRE.md#noctave-editions)
and the reviewed 1888 *Sakura Sakura* melody.
The [catalogue](../content/catalogue.json) links each arrangement's `sourceUrl`
to its [manifest](../content/licensing-manifest.json) `provenance.originUrl`.
That is a source page, not a grant. For commercial use, redistribution and
modification, read the [per-file flags and conditions](CONTENT_LICENSING.md#per-arrangement-provenance-record),
not the general policy or a mirror's description:

- Only 64 public-domain and 13 CC0 files have `allowed` flags.
- Seven CC BY and 12 CC BY-SA files have `allowed_with_conditions` for
  all three uses. Keep attribution and the exact licence link. Share
  adaptations of BY-SA files alike under the applicable version's terms.
- The 21 KeyFlow simplifications and three reviewed transcriptions have
  `owner_decision` flags and no licence. Source rights do not pass through
  as a licence on those files.

The Public Domain Mark on the Duff, 1929 *Alouette* and 1888 *Sakura Sakura*
scans describes the libraries' copies. It is not CC0, a licence or worldwide clearance.
Their `underlyingSource.sourcePermissions` are `allowed_with_conditions`
with `clearance: not_independently_established`. Duff's dates are missing
and the *Alouette* piano arranger is unidentified. Check the term in each
target territory before distribution. For *Sakura Sakura*, credit the
[National Diet Library](https://dl.ndl.go.jp/info:ndljp/pid/857651)
under its [reuse terms](https://www.ndl.go.jp/en/use/reproduction/index.html).
The print's status outside Japan was not independently established. Only
the reviewed melody is playable, not the koto part or any modern setting.

**Canon in D:** Neither Mutopia string edition below is a piano edition.
The baseline had no playable piano file. The catalogue instead uses
Open Score Library's [13-bar easy-piano setting](https://musicnotesdir.com/piece/canon-in-d-easy-piano/)
for both hands at level 3. Its page and file header state CC0 1.0; the
operator is not individually named. The separate level 2 melody and bass
line are KeyFlow simplifications, not CC0 grants. None of these three
represents the full work or establishes which original bars were used.
The separate 11-bar and 57-bar Noctave piano arrangements credit Michael
Fischer v. Mollard / Mutopia 2047 under CC BY 4.0. Both need the supplied
credit and licence link. The longer reduction covers the canon, not all
three violin lines or the gigue. See the [edition comparison](CLASSICAL_REPERTOIRE.md#canon-in-d).

## Inventory and decision

Each link pins the inspected commit. Counts are paths, not unique works or
permissions. They come from complete GitHub Git Trees responses
(`GET /repos/{owner}/{repo}/git/trees/{commit}?recursive=1`, `truncated: false`),
counting blobs by case-insensitive extension. MusicXML includes `.musicxml`,
`.mxl` and score XML, not a web sitemap. Archives, historical snapshots and
publisher downloads are separate. No LFS pointer was encountered in the sampled
files: checks used blob sizes, attributes where present, `MThd`, `%PDF-`, XML
roots or ZIP directories, not extensions alone. These are targeted file audits,
not inspection of every byte or clearance of every work. **Unreviewed files
remain on hold**, including any unseen archive members.

| Source at reviewed revision | MIDI | MusicXML | PDF | Commercial redistribution decision |
|---|---:|---:|---:|---|
| [jkleinne/PianoSheets](https://github.com/jkleinne/PianoSheets/tree/58606f42cfa7e45936c7ebe132993b6f727ccb05) | 0 | 0 | 1,576 | Hold. One more PDF inside a ZIP; no verified grant. |
| [qiao/openpiano](https://github.com/qiao/openpiano/tree/e868211014a4e4963b6491fc2f164488f46d2d39) | 333 | 0 | 0 | 332 catalogue claims plus one fixture. Use verified publisher originals, not the mirror chain. |
| [LaDoger/music-library](https://github.com/LaDoger/music-library/tree/ecb8652209c437b82c4b4cbadddc20044dc82243) | 8,431 | 1,884 | 3 | Seven loose files matched to four Mutopia editions below. No blanket approval. |
| [MutopiaProject/MutopiaProject](https://github.com/MutopiaProject/MutopiaProject/tree/0aa3694357e5ff0b18b5de7ba5e8d1506d1f6731) | 0 | 0 | 0 | Source tree; one MIDI and three PDFs inside an unfinished ZIP. Use individual published editions. |
| [lucasnfe/adl-piano-midi](https://github.com/lucasnfe/adl-piano-midi/tree/bdb483614c25d64794c798a21adde9504eb09719) | 0 | 0 | 0 | 11,086 MIDI members in ZIP. Hold; citation is not permission. |
| [cheriell/ClassicalPianoMIDI-dataset](https://github.com/cheriell/ClassicalPianoMIDI-dataset/tree/505aef5e7539ac56cdb4cbc72d08a98bfaf7a208) | 337 | 0 | 0 | **No** from this version: study and research only. |
| [nightingale-ai/midi-data](https://github.com/nightingale-ai/midi-data/tree/dc8778935091cd07e4dbe6edf24600adc234437e) | 0 | 0 | 0 | Historical files and external downloads exist. Hold; no verified grant. |

## Mutopia: use the edition served with the file

The tree contains 5,678 `.ly` and 10,918 `.ily` files, including parts and
includes, not that many editions. [JavaScript COPYING](https://github.com/MutopiaProject/MutopiaProject/blob/0aa3694357e5ff0b18b5de7ba5e8d1506d1f6731/site/static/js/COPYING)
is GPLv3; neither it nor the licence templates in `cc-rdfs/` select terms for a
piece. Compare [publisher terms](https://www.mutopiaproject.org/legal.html),
piece page, distributed LilyPond header and exact output. The site and Git
revision can differ.

- **Johann Pachelbel, [Canon per 3 Violini e Basso, 2047](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=2047)**,
  three violins and cello. Credit: Michael Fischer v. Mollard, © 2015, Mutopia
  Project, `Mutopia-2015/09/02-2047`, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  No separate piano arranger named. The [source ZIP](https://www.mutopiaproject.org/ftp/PachelbelJ/Canon_per_3_Violini_e_Basso/Canon_per_3_Violini_e_Basso-lys.zip)
  `Canon_per_3_Violini_e_Basso-lys/header.ily` and
  [Git header](https://github.com/MutopiaProject/MutopiaProject/blob/0aa3694357e5ff0b18b5de7ba5e8d1506d1f6731/ftp/PachelbelJ/Canon_per_3_Violini_e_Basso/Canon_per_3_Violini_e_Basso-lys/header.ily)
  agree; IMSLP is cited as source, not a separate grant for a scan. Verified
  five MIDI and five PDF signatures in the [MIDI ZIP](https://www.mutopiaproject.org/ftp/PachelbelJ/Canon_per_3_Violini_e_Basso/Canon_per_3_Violini_e_Basso-mids.zip)
  and [A4 ZIP](https://www.mutopiaproject.org/ftp/PachelbelJ/Canon_per_3_Violini_e_Basso/Canon_per_3_Violini_e_Basso-a4-pdfs.zip):
  full score and four parts, not five arrangements. Full member
  `canon_per_3_violini_e_basso.mid` (16,705 bytes), SHA-256
  `953b73e270117d388e9ef1a76f8b9e97ff640d1400768849f41a3cf71c59cbc1`.
- **Johann Pachelbel, [Canon in D, 1700](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1700)**,
  violin. Credit: Anonymous (maintainer), based on Jim Paterson,
  www.mfiles.co.uk (with permission), © 2009, Mutopia Project,
  `Mutopia-2009/09/07-1700`, [CC BY 3.0 Unported](https://creativecommons.org/licenses/by/3.0/).
  The [distributed header](https://www.mutopiaproject.org/ftp/PachelbelJ/CanonInD/CanonInD.ly)
  and listing say 3.0. The [Git source](https://github.com/MutopiaProject/MutopiaProject/blob/0aa3694357e5ff0b18b5de7ba5e8d1506d1f6731/ftp/PachelbelJ/CanonInD/CanonInD.ly)
  says `CC-BY-4.0` but retains a 3.0 tagline. Use 3.0 for the verified
  publisher [MIDI](https://www.mutopiaproject.org/ftp/PachelbelJ/CanonInD/CanonInD.mid)
  (1,370 bytes, SHA-256 `1358ba0799aeb727be0ef155fc9090ea55762a3b41f85d3dbb02918f4ac66515`)
  and [A4 PDF](https://www.mutopiaproject.org/ftp/PachelbelJ/CanonInD/CanonInD-a4.pdf);
  do not silently upgrade or extend permission to other mfiles editions.
- **Unfinished is not published.** Inspected the five ZIP/tar.gz directories
  under [unfinished](https://github.com/MutopiaProject/MutopiaProject/tree/0aa3694357e5ff0b18b5de7ba5e8d1506d1f6731/unfinished).
  Only `K499.zip` contained target files: `K499/score.mid`, `score.pdf`,
  `vlc.pdf`, `vn2.pdf` under the same prefix. `score.ly` names Wolfgang
  Amadeus Mozart, source Andreas Moser and Hugo Becker, maintainer Chris Matlak,
  CC BY 3.0. No equivalent grant established for each part; hold the draft.

## LaDoger: distinguish copies, reconstructions and recordings

The [schema](https://github.com/LaDoger/music-library/blob/ecb8652209c437b82c4b4cbadddc20044dc82243/SCHEMA.md)
separates `editable_license`, `recording_license`, scope and legal notes.
[`library.csv`](https://github.com/LaDoger/music-library/blob/ecb8652209c437b82c4b4cbadddc20044dc82243/library.csv)
has 334 records and [`library_bulk.csv`](https://github.com/LaDoger/music-library/blob/ecb8652209c437b82c4b4cbadddc20044dc82243/library_bulk.csv)
5,590. No single music grant: vendor licences (e.g. Tone MIT) and
[collection notes](https://github.com/LaDoger/music-library/tree/ecb8652209c437b82c4b4cbadddc20044dc82243/docs/licences)
apply only in context. Of the MIDI paths, 8,426 are in `files/scores/` and
five in `files/midi_play/`. There are 1,666 `.mxl`, 206 score `.musicxml`
and 12 annotated `.musicxml` paths. The 114 additional score ZIPs are not
counted as loose files or audited as a group.

For these [score paths](https://github.com/LaDoger/music-library/tree/ecb8652209c437b82c4b4cbadddc20044dc82243/files/scores)
only, compared the full MIDI and, where indicated, PDF bytes with Mutopia
downloads and checked the publisher listings and headers. Source and credit
links below belong with the files. No recording or preview is covered.

| Basename and matched extensions | Composition, arrangement and edition credit | Commercial copying and modification |
|---|---|---|
| `pachelbel_canon_d.mid` | [Item](https://github.com/LaDoger/music-library/blob/ecb8652209c437b82c4b4cbadddc20044dc82243/data/items/pachelbel_canon_d.json) matches the full 2047 member above, not 1700. | Conditional on BY 4.0 attribution and notices as above. |
| `grieg_peer_gynt_mountain_king` `.mid`, `.pdf` | [1888](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1888), *In the Hall of the Mountain King*. [Header](https://www.mutopiaproject.org/ftp/GriegE/O46/Dans_l_antre_du_roi_de_la_montagne/Dans_l_antre_du_roi_de_la_montagne.ly): composer and arranger Edvard Grieg, The University Society 1918, Coyau. | Public domain; credit by courtesy. Already represented at baseline. |
| `bizet_carmen_prelude` `.mid`, `.pdf` | [635](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=635), *Carmen - Prelude*, Georges Bizet, Schirmer 1895, Alex O'S; [header](https://www.mutopiaproject.org/ftp/BizetG/prelude/prelude.ly) names no separate arranger. The row `bizet_carmen_toreador` is not proof this is the complete Toreador Song. | Conditional on [CC BY-SA 2.5](https://creativecommons.org/licenses/by-sa/2.5/) attribution and notices; share adaptations alike. |
| `mussorgsky_night_on_bald_mountain` `.mid`, `.pdf` | [1892](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1892), *Night on Bald Mountain*, Modest Mussorgsky, piano arrangement Konstantin Chernov, Robert Clausecker, [header](https://www.mutopiaproject.org/ftp/MussorgskyM/nobm/nobm.ly) cites IMSLP 19990. | Conditional on [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) attribution and notices. |

**Other file checks, not cleared:**

- `pachelbel_canon_d_reconstructed.mxl` opens as a ZIP with a four-part
  `score-partwise` document, music21 v.10.5.0. The item says reconstructed
  from MIDI, not publisher notation. No separate reconstruction author or
  grant established. `arensky_imslp64446_1.musicxml` is also `score-partwise`,
  piano, Anton Arensky. The [Op. 74 item](https://github.com/LaDoger/music-library/blob/ecb8652209c437b82c4b4cbadddc20044dc82243/data/items/arensky_imslp64446_1.json)
  claims PD scan 64446 and CC0 OCR transcription. No independent scan or
  transcription rights check; no named arranger inferred from software.
- [One-handed Canon variation](https://github.com/LaDoger/music-library/blob/ecb8652209c437b82c4b4cbadddc20044dc82243/data/items/pachelbel_a_one_handed_variation_on_pa.json):
  `pachelbel_a_one_handed_variation_on_pa.mid` has a Piano track. The row
  claims CC0 via [PDMX v9](https://zenodo.org/records/15571083), which itself
  warns of conflicting licence metadata. A [possible arranger listing](https://musescore.com/user/11379461/scores/2990671)
  indexed under phillipwolke describes a variation **in F**. Direct access
  returned 403; neither identity nor that waiver was verified against the
  archive member. The PDMX compilation licence does not clear an arrangement.

## PianoSheets and OpenPiano: search resolution

The supplied [PianoSheets query](https://github.com/search?q=PianoSheets+1583+sheet+music&type=repositories)
and [OpenPiano query](https://github.com/search?q=OpenPiano+classical+MIDI&type=repositories)
returned zero exact repository-search hits during review. They are not fixed
repository URLs. Expanded name and README searches led to these candidates:

**PianoSheets:** `jkleinne/PianoSheets` is the exact **description fingerprint**
(`1,583` and `102 directories` in the [README](https://github.com/jkleinne/PianoSheets/blob/58606f42cfa7e45936c7ebe132993b6f727ccb05/readme.md)),
not 1,583 verified PDFs. The tree also has four `.ove`, an MP3, a ZIP and
non-score files. The ZIP central directory for
`Mercuziopianist/The Shape of Water (Alexandre Desplat).zip` lists a PDF
and MP3. Alexandre Desplat is the named composer; the README credits
Mercuziopianist for transcriptions in that folder, not a rights transfer.
`Classical/Bach, JS/371 Four-Part Chorales/4-Part Chorales (part 1).pdf`
and `Classical/Beethoven/Bagatelles/Bagatelle (Fur Elise), WoO 59.pdf`
have PDF signatures. Composer labels identify J. S. Bach and Ludwig van
Beethoven, not the editor or arranger; sampled author fields were unreadable.
No licence file or per-file permission established. **Do not redistribute,
adapt or convert these files for the bundle.**

**OpenPiano:** `qiao/openpiano` is a plausible, **not uniquely specified**
match: its [README](https://github.com/qiao/openpiano/blob/e868211014a4e4963b6491fc2f164488f46d2d39/README.md)
describes 332 classical MIDI works. The [MIT licence](https://github.com/qiao/openpiano/blob/e868211014a4e4963b6491fc2f164488f46d2d39/LICENSE)
is for software. [NOTICE](https://github.com/qiao/openpiano/blob/e868211014a4e4963b6491fc2f164488f46d2d39/NOTICE)
and [piano-midi.txt](https://github.com/qiao/openpiano/blob/e868211014a4e4963b6491fc2f164488f46d2d39/public/licenses/piano-midi.txt)
separate asset rights and identify the cheriell archive. All 332
[LICENSES.tsv rows](https://github.com/qiao/openpiano/blob/e868211014a4e4963b6491fc2f164488f46d2d39/public/music/classics/LICENSES.tsv)
map to `public/music/classics/`, 25 composers, Bernd Krueger as MIDI author,
CC BY-SA 3.0 Germany. The only other MIDI, `tests/fixtures/after-rain.mid`,
has an `After Rain` title but no verified creator or music licence. Hold it.
`public/sitemap.xml` is not MusicXML.

## Classical Piano MIDI: separate the mirror from the publisher

The [cheriell COPYRIGHT](https://github.com/cheriell/ClassicalPianoMIDI-dataset/blob/505aef5e7539ac56cdb4cbc72d08a98bfaf7a208/COPYRIGHT)
states **"This version is for study and research only."** Its
[metadata](https://github.com/cheriell/ClassicalPianoMIDI-dataset/blob/505aef5e7539ac56cdb4cbc72d08a98bfaf7a208/metadata.csv)
lists composer, title, year, path and duration, not permissions. All 332
OpenPiano catalogue Git blob IDs match this tree; four Schubert D850 paths
differ in case. Five `midis/Christmas/bk_xmas1.mid` through `bk_xmas5.mid`
are outside that selection. The first names Heinrich Lichner and Bernd
Krueger (1996), not a blanket licence for Christmas music. Do not ingest
either mirror on this evidence. This policy does not revoke a valid grant
directly from the rights holder.

[Krueger's own statement](http://piano-midi.de/copy.htm) explicitly links
[CC BY-SA 3.0 Germany](https://creativecommons.org/licenses/by-sa/3.0/de/deed.en)
for his MIDI, permits adaptation and requires identical terms for distribution
or public playback. Credit **Bernd Krueger, http://www.piano-midi.de**, title,
composer, licence link and changes. Commercial use is permitted under those
terms. The non-www publisher pages were reachable over HTTP; the www HTTPS
endpoint failed certificate validation. Two direct downloads matched the
catalogue Git blobs, including `MThd` and embedded Krueger copyrights:

| Publisher work and direct file | OpenPiano / cheriell path below `midis/` | Publisher SHA-256 |
|---|---|---|
| [Isaac Albéniz, España Op. 165, Prélude](http://piano-midi.de/albeniz.htm), [MIDI](http://piano-midi.de/midis/albeniz/alb_esp1.mid), © 2001 | `001.mid` / `Albeniz/alb_esp1.mid` | `901b938a5d1754186236e99a5c4dbd254d4f66e39f987927fa2e4f766a071b6a` |
| [J. S. Bach, Prelude and Fugue BWV 846](http://piano-midi.de/bach.htm), [MIDI](http://piano-midi.de/midis/bach/bach_846.mid), © 1996 | `015.mid` / `Bach/bach_846.mid` | `107f2b6a298f283f8d26d4e8359669e7780f7ea64011b7844f2ed066d874a37e` |

Krueger is the sequencer, not necessarily the arranger. These two upstream
checks do not validate the other 330 rows, an editor's contribution, a PDF,
or worldwide public-domain status. Capture direct provenance before use.
The bundled BWV 846 *Prelude* is a different file from
[Mutopia edition 5](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=5),
marked public domain. Krueger's licence does not describe that edition.

## ADL Piano MIDI

The [archive](https://github.com/lucasnfe/adl-piano-midi/blob/bdb483614c25d64794c798a21adde9504eb09719/midi/adl-piano-midi.zip)
is a 36,826,788-byte ZIP, not a pointer. HTTP range reads of the central
directory found 11,086 `.mid` files, eight `.DS_Store` files and directories;
no MusicXML, PDFs or licence file. Within
`adl-piano-midi/Classical/Classical/Johann Pachelbel/`, `Canon in D.mid`
(3,182 bytes) and `Canon.mid` (14,514 bytes) have MIDI headers. The former
includes `Right hand`; neither sample established an arranger, sequencer
or licence. A public-domain composer and a hand label do not clear the files.

The [README](https://github.com/lucasnfe/adl-piano-midi/blob/bdb483614c25d64794c798a21adde9504eb09719/README.md)
describes 9,021 piano extractions from Lakh plus about 2,065 web files and
requests citation of Lucas N. Ferreira, Levi H. S. Lelis and Jim Whitehead,
[AIIDE 2020](https://arxiv.org/abs/2008.07009). [Lakh](https://colinraffel.com/projects/lmd/#license)
requests Colin Raffel's 2016 thesis and labels the dataset CC BY 4.0, but
expressly cannot attribute every transcription. No ADL music licence or
per-member chain was found. **No commercial reuse or adaptation cleared.**

## Nightingale MIDI Data

The [current README](https://github.com/nightingale-ai/midi-data/blob/dc8778935091cd07e4dbe6edf24600adc234437e/README.md)
claims 221,599 files, including 2,607 piano and 1,152 classical. The tree
contains documentation and utilities, not those payloads. External MEGA
downloads were not inspected. The [source list](https://github.com/nightingale-ai/midi-data/blob/dc8778935091cd07e4dbe6edf24600adc234437e/SOURCES.md)
is not a file-to-rights mapping; the README says "we do not own this data".
No licence file was found.

At the linked **historical** `6865a563766348272a4004a975a208b0ace5ab54`,
complete piano and classical subtrees contain 2,606 and 1,151 `.mid` blobs
respectively, no MusicXML or PDF there. Do not substitute these counts for
the uninspected downloads. Header samples, both real MIDI:

- [piano/000812cc883c0e62383bce91a301ad84.mid](https://github.com/nightingale-ai/midi-data/blob/6865a563766348272a4004a975a208b0ace5ab54/piano/000812cc883c0e62383bce91a301ad84.mid)
  names Kuzmenko, *In Memoriam*, Vivian Lou and the 2011 ePiano Junior
  Competition; likely [Larysa Kuzmenko](http://larysakuzmenko.com/bio_full.html).
  Performer and capture credits are not an arrangement or performance grant.
- [classical/00229370562be516f2aecf7fe5e17449.mid](https://github.com/nightingale-ai/midi-data/blob/6865a563766348272a4004a975a208b0ace5ab54/classical/00229370562be516f2aecf7fe5e17449.mid)
  identifies Madonna's *Live to Tell* ([writers Patrick Leonard and Madonna](https://musicbrainz.org/release/b3cb3020-3caa-398e-80ea-733556741f81)),
  karaoke, lyric entry by Raphael Pungin. Not evidence of classical repertoire
  or an authorised arrangement. Arrangers unknown for both; **hold both**.

## Release rule

Check the composition in the target territories, the specific arrangement,
engraving, transcription or performance, and any separate recording. Verify
the exact bytes, revision, notices and credit line in the manifest before
shipping. Public-domain editions can be sold and modified where that status
holds. CC BY and BY-SA allow commercial copying and changes: preserve supplied
credits, copyright and licence notices, link the source and exact licence,
identify edits and avoid implied endorsement or downstream restrictions
(including restrictive DRM). For BY-SA distribute adaptations under the same
terms unless the exact licence permits another option. Review store terms and
aggregation separately. KeyFlow simplifies only public-domain or CC0
sources, even when a CC licence would allow adaptations. Unresolved, noncommercial
and research-only material is not a source for bundled notes, conversions or
previews. Metadata or an authorised user's private import is a separate matter.
