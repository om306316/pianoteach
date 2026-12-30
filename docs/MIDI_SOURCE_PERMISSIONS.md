# Personal MIDI discovery: permissions and privacy

Search is not a licence check on the whole internet. A hit means an index
returned a relevant record. It does not mean KeyFlow owns the music, has
verified the file or may distribute it.

| Evidence | What the app permits |
|---|---|
| No file evidence, external page, folder, restricted or paid listing | Show the page, source and available facts only. No in-app payment, login, extraction or preview. |
| PDF or MusicXML file | Label that format. The normal import centre handles a permitted local copy. No fictional MIDI button. |
| MIDI listed at source | Visit in the browser; a listing, viewer, ZIP, repository record or Archive directory is not a checked download. |
| Direct MIDI link | An explicit **Check MIDI & preview** action, not a verified Download badge. Only allowlisted URLs with suitable source statements qualify. Failed checks cannot be saved. |
| Checked MIDI | The selected bytes passed the normal parser. Preview and private save are possible. A successful parse never upgrades a source's licence claim. |

## Edition policy

- Mutopia: standalone HTTPS `www.mutopiaproject.org/ftp/…` MIDI, with a
  publisher detail page and public-domain, CC Attribution or Attribution-
  ShareAlike statement. [Terms](https://www.mutopiaproject.org/legal.html).
  A composition being old is not evidence about its edition.
- Commons: match the MIDI file's own MIME, size, Commons page, canonical
  `upload.wikimedia.org/wikipedia/commons/…` MIDI and a supported CC0, CC BY
  or CC BY-SA label. These are uploader statements, not independent proof.
  A generic public-domain tag, noncommercial or no-derivatives term is not
  enough for direct checking. [Reuse guidance](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia).
- Attribution and share-alike obligations still apply. Keep author,
  source and licence notices and identify changes where required. A learner
  must have rights to the composition as well as the specific arrangement.
  There is **no** publication or distribution path from these cards.
- One reviewed proof is bound to the **actual returned** Mutopia
  [Canon in D edition 1700](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1700),
  a violin edition, not a piano arrangement. Johann Pachelbel; Anonymous
  (maintainer), after Jim Paterson, www.mfiles.co.uk (with permission);
  © 2009 Mutopia Project, `Mutopia-2009/09/07-1700`,
  [CC BY 3.0 Unported](https://creativecommons.org/licenses/by/3.0/).
  The [register](CONTENT_LICENSING_REGISTER.md) records the precise publisher
  URL, 1,370 bytes and SHA-256
  `1358ba0799aeb727be0ef155fc9090ea55762a3b41f85d3dbb02918f4ac66515`.
  Do not substitute the repository's different version or transfer this
  licence to another Canon. The pin cannot create a search hit. Only the
  matched bytes and edition allow the original's commercial, redistribution
  and modification answers to be prefilled as yes, subject to CC BY.

## What is recorded

For a selected, checked MIDI, `metadata.midi.sha256` identifies the original.
The existing `metadata.provenance` keeps origin `user_import`, work, composer,
arranger, publisher, source URL, format, licence, credit and commercial,
redistribution and modification answers. Missing credits are not guessed.
Unverified permissions default to `unknown`. The optional `discovery` snapshot
keeps the initial publisher, title, source URL, licence and `reviewed_hash`
or `source_statement`, independently of editable fields. It describes the
original only. The separate personal-use toggle is never asserted by a search.
Manual picker files have no inferred relationship to a web listing.

## Privacy

Online search is optional. Public search services receive the submitted
terms or a derived title, relevant public record IDs and ordinary connection
metadata such as IP address and User-Agent. Requests for static indexes don't
include the search text. No stored library titles, notes, file digests, practice
data, user identifiers or account credentials are sent. Discover keeps the last
six submitted query strings in local SQLite, outside backups and cloud sync.
**Clear history** removes them and the three most recent viewed result cards.
Result cards live only in memory. Comparing an edition keeps a compact
summary until the query changes or Discover unmounts. Switching tabs
does not discard the search or a pending review. A draft keeps the
original in memory until discarded or saved. Saved originals remain in the
local SQLite store, not shared storage or a public bucket.

**Open source** and the separate search shortcuts leave the app. Browser
history, cookies and site privacy rules then apply. Review the destination
and any rights or account conditions there. [Integrations and evidence](MIDI_PROVIDER_INTEGRATIONS.md)
list which services are contacted and why.
