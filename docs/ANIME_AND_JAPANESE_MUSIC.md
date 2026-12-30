# Anime and Japanese music: edition, credit and rights audit

**2026-12-27 catalogue update.** The Anime and Japanese Soundtracks shelf now includes three playable classical works on the [official *Your Lie in April* compilation ESCL-4302](https://www.kimiuso.jp/sp/music/soundtrack.html): Debussy's *Clair de Lune* (10, existing MIDI), Chopin's *Revolutionary Étude* (13) and *Ballade No. 1* (14, both new MIDI). These are independent piano scores, not the show's recordings. The shelf has 23 entries; the legacy union with games has 31. The twelve requests below still need imports.

Audit date: 2026-12-26. The twelve items in the "Anime and Japanese music" brief were checked against the separate KeyFlow repertoire snapshot `a912269` and the publishers and rights sources that could be reached. The baseline and the later candidate below are not the installed Library.

**Content candidate `c8e5abe`.** All six proposed entries in section 6.2 are present. The candidate uses `anime-japanese` (20 entries, including the live-action *Summer*), not the proposed `anime-music`, and `video-game-music` (9). *Gate of Steiner* belongs to both. The legacy `anime-and-game-music` is their union: 28 distinct import-only entries. Genres for `anime_game` now follow `medium`. Both *Your Name* songs credit Yojiro Noda as composer.

**Verdict.** The authorised arrangements found were sold for personal use. No reviewed licence permitted redistribution inside an app, so **no score for these titles is cleared for bundling**. Keep entries `contentStatus: "user_import_required"` unless the [release rule](CONTENT_LICENSING_REGISTER.md#release-rule) is met. This audit documents credit and edition evidence and proposes metadata corrections, search aliases and shelves.

## 1. Method and evidence labels

No score, MIDI, MusicXML, lyric or artwork was downloaded or copied. Only product-page metadata (titles, credits, publisher codes, level wording, contents lists, terms) was read.

| Tag | Meaning |
|---|---|
| **[F]** | The publisher or retailer page was fetched in this audit and the text quoted is from that page. |
| **[S]** | Taken from a search-engine excerpt of the page. The page itself blocked scripted access (print-gakufu.com answered 202 with an empty body, Sheet Music Direct 403, Yamaha once 429) or was not opened. Re-check in a browser before relying on it. |
| **[R]** | Repertoire baseline `a912269` (`content/catalogue.json`, `content/sources/*`). |

| Source | Access in this audit |
|---|---|
| Hal Leonard (halleonard.com): 9 product pages fetched | [F] |
| Alfred (alfred.com): 4 product pages and 3 search pages fetched | [F] |
| Yamaha Sheet Music Store (sheetmusic.jp.yamaha.com): 1 product page fetched | [F] |
| Canon Score, 電子楽譜カノン (canon-score.com, FunTap Co., Ltd.): 1 score page, terms page and licence-number page fetched | [F] |
| 楽譜＠ELISE (at-elise.com): listing pages only (hit counts and level labels) | [F] listings |
| Yamaha ぷりんと楽譜 (print-gakufu.com), Sheet Music Direct, Tomplay (except its Pokémon Theme page, fetched [F]) | [S] |
| Apple Music (one song page, for recording credits) | [F] |
| Musicnotes, Sheet Music Plus, MuseScore | 403 or Cloudflare challenge; not accessed and not worked around |
| JASRAC J-WID, NexTone | Not queried (see section 8) |
| Wikipedia | Secondary source, used only for the three dates marked "(Wikipedia)" |

Level words are the publisher's own. Japanese labels: 超初級 super-beginner, 入門 introductory, 初級 beginner, 初~中級 beginner to intermediate, 中級 intermediate, 中~上級 intermediate to advanced, 上級 advanced. **No publisher label states hands or note counts**, so none maps onto KeyFlow levels 1 to 6 or onto `handMode`. Keep the publisher label as evidence and let KeyFlow's own difficulty model grade the file after import.

## 2. Coverage of the brief against the catalogue

The baseline covered 7 of the 12 brief items and lacked 5. All 22 related entries (the 19 in `anime_game`, the two *Your Name* songs and `summer-kikujiro`) were metadata only (`arrangements: []`) [R].

| Brief line | Baseline catalogue [R] | Concrete title used here |
|---|---|---|
| Merry-Go-Round of Life | `merry-go-round-of-life`, category `anime_game` | same |
| One Summer's Day | `one-summers-day`, `anime_game` | same |
| Sparkle | `your-name-sparkle`, category **`cinematic`** | same |
| Nandemonaiya | `your-name-nandemonaiya`, category **`cinematic`** | same |
| Unravel | `unravel`, `anime_game` | same |
| Fairy Tail Main Theme | **missing** | Fairy Tail Main Theme |
| Pokémon themes | **missing** | Mezase Pokémon Master (anime OP); English "Pokémon Theme" as a second entry |
| One Piece themes | **missing** | We Are! |
| Attack on Titan themes | **missing** | Guren no Yumiya |
| Steins;Gate, Gate of Steiner | **missing** | Gate of Steiner |
| Zelda piano arrangements | `zeldas-lullaby`, `song-of-storms` | Song of Storms (the one with level evidence) |
| Final Fantasy piano arrangements | `aeriths-theme`, `to-zanarkand` | Aerith's Theme ("Aeris's Theme" in print) |

## 3. Evidence per title

Credits are as printed on the cited page. Editions are listed by publisher level.

### 3.1 Merry-Go-Round of Life (人生のメリーゴーランド): Joe Hisaishi (久石譲), *Howl's Moving Castle*, 2004 [R]

| Edition | Publisher and ID | Level | Tag |
|---|---|---|---|
| [Studio Ghibli Recital Repertoire Book 1](https://www.halleonard.com/product/364783/studio-ghibli-recital-repertoire-book-1) (19 pieces, 56 pp) | Zen-On ZN179221, ISBN 9784111792214 | Elementary Level | [F] |
| [Ghibli Best Stories Original Edition](https://www.halleonard.com/product/49044225/ghibli-best-stories) (listed as "Merry-Go-Round", 80 pp) | Zen-On ZN179017, ISBN 9784111790173; page says it is "the only edition approved by the composer" | not stated | [F] |
| [Joe Hisaishi Piano Solo Collection](https://www.halleonard.com/product/1924794/joe-hisaishi-piano-solo-collection) (12 themes) | Hal Leonard, ISBN 9798350163803 | "intermediate to early advanced" | [F] |
| [Anime Favorites for Piano Solo](https://www.halleonard.com/product/2243643/anime-favorites) (15 pieces, 72 pp) | Hal Leonard HL 02243643, ISBN 9798350187885 | "intermediate to advanced" | [F] |
| Digital singles (HL 1000265798, 1001116783, 1001010868) | Sheet Music Direct | not fetched | [F] listing only |
| [print-gakufu 413814](https://www.print-gakufu.com/score/detail/413814/), arr. 花ヶ崎有子, 制作元 リットーミュージック | Yamaha ぷりんと楽譜 | 初~中級 | [S] |
| ELISE: 109 hits for the title; piano-solo levels seen 初級, 初中級, 中級, 上級; Zen-On wind parts also listed | ELISE | 初級 to 上級 | [F] listing |

The print-gakufu list for this keyword shows levels from 入門 (A4, 2 pages) to 上級, but the excerpt does not tie each row to this song (the keyword also matches the film's theme song), so only 413814 is attributed. [S]

### 3.2 One Summer's Day (あの夏へ): Joe Hisaishi, *Spirited Away*, 2001 [R]

| Edition | Publisher and ID | Level | Tag |
|---|---|---|---|
| [Studio Ghibli Recital Repertoire Book 2](https://www.halleonard.com/product/364784/studio-ghibli-recital-repertoire-book-2) (18 pieces, 60 pp) | Zen-On ZN179222, ISBN 9784111792221 | Elementary Level | [F] |
| Ghibli Best Stories (above), Joe Hisaishi Piano Solo Collection (above), Anime Favorites (above) | Zen-On / Hal Leonard | see 3.1 | [F] |
| [print-gakufu 436232](https://www.print-gakufu.com/score/detail/436232/), 制作元 リットーミュージック, composer 久石 譲, ¥350 | Yamaha ぷりんと楽譜 | 初~中級 | [S] |
| print-gakufu list: further editions 初級, 中級, 上級, 中~上級 | Yamaha | various | [S] |
| ELISE: 61 hits; piano-solo levels 超初級, 初級, 初中級; duets and 2-piano editions also listed | ELISE | 超初級 to 中級 | [F] listing |
| ELISE: あの夏へ（ピアノ指番号付き）, 楽譜 type **メロディ譜**, publisher **KMP**, ¥220 download, ¥300 convenience-store print | ELISE | melody score with finger numbers | [F] listing |

The KMP title [初心者でも弾ける! 片手だけ!右手だけ!で弾ける♪ 宮崎 駿&スタジオジブリ 全79曲収載!](https://www.amazon.co.jp/dp/477324612X) describes right-hand-only melodies. That the ELISE melody score belongs to that book is an inference from the title and the "メロディ譜" label, not something the ELISE listing states. [S]

### 3.3 Sparkle (スパークル): RADWIMPS, *Your Name* (君の名は。), 2016 [R]

* **Composer and lyricist: 野田洋次郎 (Yojiro Noda). Artist: RADWIMPS.** [F] The baseline listed the composer as "RADWIMPS". [R]
* [ピアノソロ『君の名は。』music by RADWIMPS](https://sheetmusic.jp.yamaha.com/products/4947817296102): Yamaha Music Entertainment Holdings, GTP01100893, ISBN 9784636106442, JAN 4947817296102, released 2022-11-11, 84 pp, billed as the film's official piano score (オフィシャルピアノスコア), whole book 中級. Track 14 "スパークル (movie ver.)": 作曲・作詞 野田洋次郎, 編曲 渋谷絵梨香, 中級. [F]
* print-gakufu: スパークル (original ver.), arr. 内田美雪, 中級, A4 9 pp; several 初級 editions in the same list. [S] The same keyword also returns unrelated songs called スパークル (幾田りら; 山下達郎 "SPARKLE"), so match on the artist as well as the title.
* [print-gakufu 152062](https://www.print-gakufu.com/score/detail/152062/): "スパークル (movie ver.) 〜公式楽譜集より〜" (from the official score book), arr. 渋谷絵梨香, 制作元 Yamaha Music Entertainment Holdings, **初級**. Its playing notes say "両手ともに" (both hands), so this beginner edition is **not** single-hand. The list for "スパークル (movie ver.)" also shows an unattributed 入門 row, a 初級 row (A4, 7 pp) and 中級 rows (one A4, 11 pp). [S]
* No advanced edition and no one-hand edition found.

### 3.4 Nandemonaiya (なんでもないや): RADWIMPS, *Your Name*, 2016 [R]

* Composer and lyricist 野田洋次郎. Same Yamaha book, track 15 "なんでもないや (movie ver.)", 編曲 川田千春, 中級. [F]
* print-gakufu list [S]: movie ver. arr. 森真奈美 **入門** (A4, 4 pp, ¥440); movie ver. arr. 川田千春 初級 (3 pp); G-major edition arr. 高橋美夕己 初級 (7 pp); [detail 443076](https://www.print-gakufu.com/score/detail/443076/) arr. 青山しおり 初~中級 (制作元 ドリームミュージック); movie ver. arr. 川田千春 中級 (6 pp).
* No advanced edition found.

### 3.5 Unravel (unravel): TK from 凛として時雨, *Tokyo Ghoul* (東京喰種トーキョーグール) opening, 2014 [R]

* Composer and lyricist **TK**, confirmed. The title is written in lower case. [S]
* [print-gakufu 472684](https://www.print-gakufu.com/score/detail/472684/): "unravel-ドレミ振り仮名付き&ハ調でやさしい！-", arr. 渋谷絵梨香, 制作元 Yamaha Music Entertainment Holdings, **入門**. The page's playing notes mention a right hand in sixteenth notes and a left hand in quarter and half notes, so an 入門 edition is **two-handed**, not one-handed. [S]
* [print-gakufu 556855](https://www.print-gakufu.com/score/detail/556855/): "unravel（TVサイズ／歌詞付き）", arr. 安井恵一, 初~中級. [S]
* Hal Leonard's Anime Favorites has "Glassy Sky" for *Tokyo Ghoul*, not "Unravel". [F]
* No advanced edition found.

### 3.6 Fairy Tail Main Theme (フェアリーテイル メインテーマ): Yasuharu Takanashi (高梨康治), *Fairy Tail* anime (TV Tokyo, from 2009-10-12, Wikipedia)

* [Canon Score](https://www.canon-score.com/scores/2395): 曲名 フェアリーテイル メインテーマ, English title "FAIRY TAIL Main Theme", 作曲 高梨康治, **初級**, arr. HIBIKI Music Supply, 5 pp, 61 keys or more, distribution from 2018-05-07, another level offered: 中級. [F]
* Not found at Hal Leonard (search returned unrelated items) [F]. A MuseScore community arrangement exists (intermediate), but it is community-made and was not accessed. [S]
* No advanced edition found.

### 3.7 Pokémon: two different songs, so two entries

* **Mezase Pokémon Master (めざせポケモンマスター)**: artist 松本梨香 (Rika Matsumoto), composer たなかひろかず (Hirokazu Tanaka), lyricist 戸田昭吾 (Shogo Toda), opening of the TV anime *Pocket Monsters* (the anime premiered April 1997, Wikipedia). [print-gakufu 556846](https://www.print-gakufu.com/score/detail/556846/) is TV size with lyrics, arr. 安井恵一, 初~中級. The list for the title shows 初級, 初~中級, 中級 and 中~上級 piano-solo editions, including a 初級 edition arr. 青山しおり (A4, 4 pp, ¥330). [S]
* **Pokémon Theme (English series theme)**, English *Pokémon: Indigo League* opening, sung by Jason Paige. Credits differ by source, so they are scoped to each:
  * Hal Leonard prints "T. Loeffler, J. Siegler" on its editions (concert-band listings [F]; Sheet Music Direct lists writers "J. Siegler T. Loeffler" [S]). [Pokémon Theme – Easy Piano](https://www.halleonard.com/product/2500139/pokemon-theme-easy-piano), HL 02500139, ISBN 9781575602677. Sheet Music Direct 403890: "Beginning Piano Solo", Hal Leonard, 3 pp, C major, 4/4, range C4 to A4, grand staff. [S] Also in Anime Favorites (intermediate to advanced) [F].
  * [Apple Music, Pokémon Theme (1999)](https://music.apple.com/us/song/pok%C3%A9mon-theme/1833899281): songwriters John Siegler (also arranger) and Tamara Loeffler; producers John Siegler and John Loeffler; vocals Jason Paige. These are recording credits, not score credits. [F]
  * [Tomplay](https://tomplay.com/sheet-music/siegler-john-loeffler-tamara/pokemon-theme) headings say "John Siegler & Tamara Loeffler", while its prose says "John Siegler, John Loeffler"; it lists 3 piano arrangements from Easy to Intermediate, hands recorded separately. [F]
  * "T. Loeffler" at Hal Leonard fits "Tamara Loeffler", but no Hal Leonard page expands the initial. Use the printed credit for the Hal Leonard edition and the Apple/Tomplay-heading credit for the composition, and say which is which in the app.
* Pokémon video-game music was not audited.

### 3.8 We Are! (ウィーアー！): Hiroshi Kitadani (きただにひろし), *ONE PIECE* first opening, single of 1999-11-20

* Composer 田中公平 (Kohei Tanaka), lyricist 藤林聖子. [print-gakufu 413926](https://www.print-gakufu.com/score/detail/413926/), arr. 花ヶ崎有子, 制作元 リットーミュージック, 初~中級. [S]
* [Tomplay](https://tomplay.com/ja/sheet-music/hiroshi-kitadani/one-piece-we-are) lists 11 piano arrangements from 超初級 to 上級, with fingering. It is a licensed interactive-score service; its terms were not read. [S]

### 3.9 Guren no Yumiya (紅蓮の弓矢): Linked Horizon, *Attack on Titan* (進撃の巨人) opening, single of 2013-07-10

* Composer and lyricist **Revo**. [S]
* [print-gakufu 100909](https://www.print-gakufu.com/score/detail/100909/): 上級, 制作元 Yamaha Music Entertainment Holdings; the page says MIDI data for the piano score is sold. [S]
* [ELISE JPDPZO17245](https://www.at-elise.com/elise/JPDPZO17245/): TV size, with lyrics, Zen-On, arr. 佐藤匠, 初中級, ¥330, series "Anime on Piano [Action]". [S]
* Hal Leonard: "Guren-No-Yumiya (Attack On Titan)" is in Anime Favorites (intermediate to advanced); the Zen-On book [Anime on Piano (Action)](https://www.halleonard.com/product/49047669/anime-on-piano-action) (HL 49047669, ISBN 9784111917013, 56 pp, "elementary to intermediate") names *Attack on Titan* but its page has no song list. [F]

### 3.10 Gate of Steiner (GATE OF STEINER -PIANO-, シュタイナーの門): Takeshi Abo (阿保剛), *Steins;Gate*

* The work comes from the 2009 visual novel by 5pb. and Nitroplus (Wikipedia), so it belongs on the game shelf as well as the anime shelf.
* [print-gakufu 147050](https://www.print-gakufu.com/score/detail/147050/): composer 阿保剛, transcriber 村上由紀 (採譜), **中級**. [S] "シュタイナーの門" is the Japanese title shown on a MuseScore page. [S]
* Only one edition found. No easier or advanced edition, no one-hand edition.

### 3.11 Zelda piano: Koji Kondo and the Nintendo sound team

* Alfred sells **officially licensed** folios: [The Legend of Zelda Series for Piano](https://www.alfred.com/products/the-legend-of-zeldatm-series-for-piano-00-38601) (33 themes, item 00-38601, ISBN 978-0-7390-8296-6, Intermediate / Advanced) and [Series for Easy Piano](https://www.alfred.com/products/the-legend-of-zeldatm-series-for-easy-piano-00-38634) (00-38634, Easy Piano). Alfred's text: "officially licensed, collectible sheet music companion folios", "note-for-note transcriptions". [F]
* Credited to Koji Kondo, Kozue Ishikawa, Toru Minegishi, Kenta Nagata, Akito Nakatsuka, Asuka Ohta, Manaka Tominaga and Hajime Wakai. [F]
* **Song of Storms**: [Piano, 00-PS-0015300](https://www.alfred.com/products/the-legend-of-zeldatm-ocarina-of-timetm-song-of-storms-00-ps-0015300), Intermediate / Advanced, and [Easy Piano, 00-PS-0015399](https://www.alfred.com/products/the-legend-of-zeldatm-ocarina-of-timetm-song-of-storms-00-ps-0015399), both digital downloads at $4.99. [F] This is the only Zelda title in the catalogue with level evidence in both an easy and an advanced edition.
* **Zelda's Lullaby** is not in the 28 titles visible in Alfred's related-items list, which is not a table of contents. [F] Its Japanese title ゼルダの子守歌 appears on a JA MuseScore page. [S]
* Also at Alfred: Symphony of the Goddesses (00-44550, Late Intermediate / Early Advanced) [F].
* Tomplay lists a *Ocarina of Time* title-theme arrangement in 初級 and 中級 with the two hands recorded separately for one-hand practice. [S]

### 3.12 Final Fantasy piano: Nobuo Uematsu (植松伸夫) and others

* [Selections from Final Fantasy](https://www.halleonard.com/product/148699/selections-from-final-fantasy) (piano solo, HL 148699, ISBN 9781495029769, 48 pp) and [Final Fantasy, Easy Piano Songbook](https://www.halleonard.com/product/369088/final-fantasy) (HL 369088, ISBN 9781705142554, 48 pp). Both list the same 12 pieces, including **"Aeris's Theme"** and **"Zanarkand"**. [F]
* Hal Leonard's digital books are "designed for online viewing and cannot be printed or downloaded." [F]
* ELISE returns 3 results for ザナルカンドにて [F] listing; エアリスのテーマ returned none that could be read.
* No Japanese publisher edition was audited. The concrete title is Aerith's Theme.

## 4. Level coverage by request

| Request | What the evidence supports |
|---|---|
| **Easy one-hand** | Only two leads. KMP right-hand melody editions (the Ghibli book above; ELISE lists "あの夏へ" as a KMP melody score) and Tomplay's separate-hand practice tracks (Zelda *Ocarina of Time* title theme; English Pokémon Theme). **No Yamaha, Hal Leonard, Alfred or Canon edition states one hand.** Nothing at all for the other titles. |
| **Beginner two-hand** | Fairy Tail 初級 (Canon); Nandemonaiya 入門, 初級 (Yamaha); Unravel 入門 with two-hand notes (Yamaha); Mezase Pokémon Master 初級 (Yamaha); Pokémon Theme "Beginning Piano Solo" (Hal Leonard); Zelda Easy Piano and Final Fantasy Easy Piano (Alfred, Hal Leonard); Ghibli "Elementary Level" books (Zen-On); We Are! 超初級 and 初級 (Tomplay); Sparkle 初級 (Yamaha, both hands) and an unattributed 入門 row. Nothing found for Steins;Gate below 中級. |
| **Intermediate** | Sparkle and Nandemonaiya 中級 (Yamaha book); Gate of Steiner 中級; Fairy Tail 中級 (Canon); Hisaishi collection; Anime Favorites; Alfred Zelda. |
| **Advanced** | Guren no Yumiya 上級 (Yamaha); Zelda Intermediate / Advanced and Symphony of the Goddesses (Alfred); Hisaishi collection "early advanced"; Anime Favorites "to advanced"; Merry-Go-Round and One Summer's Day have 上級 rows in the Yamaha lists that the excerpts do not tie to a single edition; Zen-On's [Studio Ghibli Advanced Recital Repertoire](https://www.halleonard.com/product/49047694/studio-ghibli-advanced-recital-repertoire) (HL 49047694, ISBN 9784111792368, 48 pp) has no contents list on its page. **No advanced edition found for Sparkle, Nandemonaiya, Unravel, Fairy Tail, Steins;Gate or Final Fantasy.** |

## 5. Authorisation scope: what each source actually allows

| Source | Verified scope | Bundle in the app? | User import? |
|---|---|---|---|
| Hal Leonard books and digital books | Sale of the edition. Digital books are view-only, not printable or downloadable [F]. An "HL Permissions Portal" page exists at [halleonard.com/licensing](https://www.halleonard.com/licensing); the fetched page held only that heading, so no terms were read [F]. | No. Licence would have to be requested. | None found. |
| Alfred | "Officially licensed" folios sold to players [F]. A [licensing page](https://www.alfred.com/pages/licensing) exists [F]. | No; licence request needed. | None found. |
| Zen-On (via Hal Leonard) | Ghibli Best Stories is "the only edition approved by the composer" [F]. That is an endorsement, not a redistribution licence. | No. | None found. |
| Yamaha ぷりんと楽譜 | [Terms](https://www.print-gakufu.com/about/1008/): reproduction, distribution, lending, transfer, public transmission and screening of score, registration and MIDI data are forbidden whether commercial or not, unless the terms allow it; personal use only; no modification [S]. [FAQ 3103](https://www.print-gakufu.com/help/3103/): copying beyond private use is infringement. [S] | **No.** | Yamaha sells piano-score MIDI for some titles (the Guren no Yumiya page says so [S]; the Yamaha store has a MIDI section and a monthly MIDI plan [F]). A buyer may hold the file for personal use only; see section 7. |
| Canon Score (FunTap Co., Ltd.) | [Terms](https://www.canon-score.com/policies/terms): copying beyond private reproduction, rental, display, sale, transfer, redistribution, sublicensing, reposting and commercial use without permission are prohibited [F]. [Licence page](https://www.canon-score.com/licenses): JASRAC licence numbers 9013404014Y31015, 9013404013Y38026, 9013404015Y37019 and NexTone numbers ID000002152, ID000005334 [F]. | **No.** | Not assessed. |
| ELISE, Tomplay, Sheet Music Direct, Musicnotes, MuseScore | Retail or subscription access for the buyer. Terms not read; the last three were not accessible. | No (no evidence of permission). | Not assessed. |

No rights holder (Zen-On, Yamaha, Nintendo, Square Enix, Pokémon Company, the artists' publishers) was contacted. The licence-number pages show that a store may *sell* scores under JASRAC and NexTone licences; they say nothing about a third party embedding a score.

## 6. Proposed changes to the audited baseline

### 6.1 Corrections to existing entries in `content/sources/songs.catalogue-only.json`

| Entry | Problem | Change |
|---|---|---|
| `your-name-sparkle`, `your-name-nandemonaiya` | Composer is "RADWIMPS". Category `cinematic`, though both already carry `anime-and-game-music`. | `composer: "Yojiro Noda"` (keep `artist: "RADWIMPS"`); put both on the anime shelf. Add hints `Sparkle (movie ver.)`, `スパークル (movie ver.)`, `Sparkle (original ver.)`, `なんでもないや (movie ver.)`, `Yojiro Noda`, `野田洋次郎`. |
| `aeriths-theme` | Hal Leonard prints "Aeris's Theme". | Add hints `Aeris's Theme`, `Aeris Theme`. |
| `to-zanarkand` | Hal Leonard prints "Zanarkand". | Add hints `Zanarkand`, `ザナルカンドにて`. |
| `zeldas-lullaby` | No Japanese alias. | Add `ゼルダの子守歌`. |
| `song-of-storms` | Only entry with Alfred level evidence. | Add `The Legend of Zelda: Ocarina of Time Song of Storms`. Candidate Japanese title `嵐の歌` was **not verified**; confirm before adding. |
| `merry-go-round-of-life` | Publisher titles differ. | Add `The Merry-Go-Round Of Life` (Hal Leonard digital title), `Merry-Go-Round` (Zen-On), `久石譲`. |
| `one-summers-day` | Complete. | Add `久石譲`. |
| `unravel` | The official title is lower case; `アンラベル` appears on no publisher page. | Add `unravel (TV size)`, `東京喰種トーキョーグール`, `凛として時雨`, `TK from 凛として時雨`. Keep `アンラベル` only if a source is found. |
| Games | The `movie` field holds the game name (for example `The Legend of Zelda: Ocarina of Time`). | Keep, or add a `game` field. A tooling decision. |

### 6.2 New entries

All have `rights: copyrighted` by category default, so `copyright.status` becomes `copyrighted` and `contentStatus` `user_import_required`. Years marked (Wikipedia) are from a secondary source; the others are on the publisher pages cited above.

```json
{ "id": "fairy-tail-main-theme", "category": "anime_game", "title": "Fairy Tail Main Theme", "composer": "Yasuharu Takanashi", "movie": "Fairy Tail", "year": 2009,
  "hints": ["FAIRY TAIL Main Theme", "Fairy Tail Theme", "フェアリーテイル メインテーマ", "フェアリーテイル", "高梨康治", "Fairy Tail"] }
{ "id": "mezase-pokemon-master", "category": "anime_game", "title": "Mezase Pokémon Master", "artist": "Rika Matsumoto", "composer": "Hirokazu Tanaka", "movie": "Pokémon (Pocket Monsters)", "year": 1997,
  "hints": ["Mezase Pokemon Master", "Pokémon Master", "めざせポケモンマスター", "めざせ！ポケモンマスター", "松本梨香", "たなかひろかず", "ポケットモンスター"] }
{ "id": "pokemon-theme", "category": "anime_game", "title": "Pokémon Theme", "composer": "John Siegler, Tamara Loeffler", "movie": "Pokémon",
  "hints": ["Gotta Catch 'Em All", "Pokemon Theme", "Pokémon Theme Easy Piano", "John Siegler", "J. Siegler", "Tamara Loeffler", "T. Loeffler", "John Loeffler", "Jason Paige"] }
{ "id": "we-are-one-piece", "category": "anime_game", "title": "We Are!", "artist": "Hiroshi Kitadani", "composer": "Kohei Tanaka", "movie": "ONE PIECE", "year": 1999,
  "hints": ["We Are One Piece", "ウィーアー！", "ウィーアー!", "きただにひろし", "田中公平", "ワンピース", "One Piece Opening 1"] }
{ "id": "guren-no-yumiya", "category": "anime_game", "title": "Guren no Yumiya", "artist": "Linked Horizon", "composer": "Revo", "movie": "Attack on Titan", "year": 2013,
  "hints": ["Crimson Bow and Arrow", "Attack on Titan Opening 1", "Guren-No-Yumiya", "紅蓮の弓矢", "進撃の巨人", "Revo"] }
{ "id": "gate-of-steiner", "category": "anime_game", "title": "Gate of Steiner", "composer": "Takeshi Abo", "movie": "Steins;Gate", "year": 2009,
  "hints": ["GATE OF STEINER -PIANO-", "Steins Gate Gate of Steiner", "シュタイナーの門", "GATE OF STEINER", "シュタインズ・ゲート", "阿保剛"] }
```

`pokemon-theme` has no `year`: Tomplay says the song was written for the English series of 1998 to 1999 and Apple Music dates the recording 1999, but no source gives a first-publication year. The composer string follows Apple Music's songwriter credits; every variant (including "John Loeffler", a producer on Apple Music and the name in Tomplay's prose) stays in the hints so import matching works. See section 3.7 for per-source credits.

### 6.3 Proposed shelves

The baseline used **one** category (`anime_game`, "Anime and Game Music") and one collection (`anime-and-game-music`). The proposal was to keep `anime_game`, add collections `anime-music` and `video-game-music` to `content/sources/taxonomy.json`, and tag each entry. Two tooling details at `a912269` explain that choice:

* `tools/content/build.ts` builds a catalogue-only entry's `collections` and `genres` as the **union** of the category defaults and the entry's own values. Every `anime_game` entry therefore carries both the `anime` and `game` genres; shelves must be driven by collection, not genre.
* `tools/content/lib/verify.ts` line 12 hard-codes `anime_game` in `SIX_BRIEF_CATEGORIES`. Replacing the category with two new category ids fails verification until that list is changed.

| Proposed shelf | Entries relative to the baseline |
|---|---|
| **Anime** (13 existing) | `merry-go-round-of-life`, `one-summers-day`, `path-of-the-wind`, `always-with-me`, `your-name-sparkle`\*, `your-name-nandemonaiya`\*, `unravel`, `gurenge`, `a-cruel-angels-thesis`, `tank`, `hikaru-nara`, `blue-bird`, `kimi-no-shiranai-monogatari` |
| Anime (6 new) | `fairy-tail-main-theme`, `mezase-pokemon-master`, `pokemon-theme`, `we-are-one-piece`, `guren-no-yumiya`, `gate-of-steiner` (also on the game shelf) |
| **Video game** (8 existing) | `zeldas-lullaby`, `song-of-storms`, `minecraft-sweden`, `undertale-his-theme`, `undertale-megalovania`, `to-zanarkand`, `aeriths-theme`, `super-mario-bros-theme` |
| Japanese, on neither shelf | `summer-kikujiro` (Hisaishi, live-action film, category `cinematic`) |

\* In category `cinematic` at the baseline (also `movie-soundtracks`). Keep `movie-soundtracks` explicitly if the film shelf should still show them.

## 7. What the app can say to a user

* Offer **Import Arrangement**, not **Play**, for metadata-only titles. Show **Play** only when a playable arrangement is available.
* The best "what to buy" pointers are the editions in section 3 with their publisher level. Do not show a publisher level as a KeyFlow level.
* Yamaha's terms (as excerpted) allow personal use only. Permission for third-party apps was not confirmed. Keep any permitted personal import on the device; do not upload, share or add it to `content/`.

## 8. Limitations and open items

1. Several credits and levels are **[S]** and must be re-opened in a browser: print-gakufu (all rows), Sheet Music Direct, Tomplay. The terms in section 5 for Yamaha are an excerpt of the live page.
2. **JASRAC J-WID and NexTone were not queried.** Composer credits come from publisher and retailer pages (Yamaha, Canon, Hal Leonard, Alfred, Apple Music, Tomplay), not from a rights database. For the English Pokémon Theme the sources disagree on the second writer (Tamara or John Loeffler, section 3.7) and that is left open. Lyricists in section 3 are recorded where the page gave them.
3. Musicnotes, Sheet Music Plus and MuseScore were blocked, so their editions and levels are not recorded. MuseScore community arrangements of copyrighted songs were not treated as licensed.
4. No page states hands or note counts. One-hand evidence is only the KMP melody editions and the Tomplay hand-separation feature; whether the KMP Ghibli book contains Merry-Go-Round of Life was not verified.
5. Arrangers of the Hal Leonard, Zen-On and Alfred books are not named on those product pages and are not recorded.
6. The contents of Studio Ghibli Advanced Recital Repertoire and of the Zen-On *Anime on Piano* books are not listed on their Hal Leonard pages.
7. Dates marked (Wikipedia) are secondary: Fairy Tail 2009-10-12, *Pocket Monsters* April 1997, Steins;Gate game 2009.
8. Final Fantasy, Zelda and Pokémon game music beyond the titles named here, and the other Japanese titles already in the catalogue (Gurenge, Blue Bird, Tank!, Cruel Angel's Thesis, Hikaru Nara, Kimi no Shiranai Monogatari, Path of the Wind, Always With Me), were not audited.
9. No permission to bundle any score was sought or verified. Section 5 lists the routes (Hal Leonard Permissions Portal, Alfred licensing, the Japanese publishers) a future negotiation would start from.
