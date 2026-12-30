import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { UrlRule } from '../policy';
import { REPO_ROOT } from '../store';
import type { Candidate, Licence, RightsClass } from '../types';
import { byTitle, getText, queryMatches, stripHtml, type SourceContext } from './common';

export const MUTOPIA_FTP = 'https://www.mutopiaproject.org/ftp/';
export const MUTOPIA_RULES: UrlRule[] = [{ kind: 'prefix', prefix: MUTOPIA_FTP }];
export const PIECE_INFO = 'https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=';
const LOCK = 'content/sources/mutopia-lock.json';
const ADMIT = 'Review the edition, add the pick to content/sources/mutopia-picks.json and run ' +
  'node tools/content/fetch-mutopia.mjs; the lock it writes is the approval.';

export interface MutopiaLockPiece {
  mutopiaId: number;
  songId: string;
  role: string;
  infoUrl: string;
  midUrl: string;
  retrievedAt: string;
  file: string;
  bytes: number;
  sha256: string;
  listing: { title: string; opus?: string; edition?: string; licenseKey: string };
  header: Record<string, string | undefined>;
}

export function readMutopiaLock(root = REPO_ROOT): MutopiaLockPiece[] {
  const lock = JSON.parse(readFileSync(join(root, LOCK), 'utf8')) as { pieces: Record<string, MutopiaLockPiece> };
  return Object.values(lock.pieces).sort((a, b) => a.mutopiaId - b.mutopiaId);
}

const CC_CONDITIONS = ['attribution', 'licence-notice', 'indicate-changes'];
export const MUTOPIA_LOCKED_STATEMENT = 'Mutopia Project listing and the LilyPond header recorded in content/sources/mutopia-lock.json';
export const MUTOPIA_PAGE_STATEMENT = 'Mutopia Project piece page only; the LilyPond header has not been checked';

// Only the exact international (unported) wording is recognised. Ported (jurisdiction) versions
// and any other wording are held for review instead of being read as a generic licence.
const UNPORTED = /^Creative Commons Attribution((?:-NonCommercial)?(?:-ShareAlike|-NoDerivs|-NoDerivatives)?)\s+(\d\.\d)$/i;

function review(name: string, statedBy: string, attribution: boolean): { licence: Licence; rightsClass: RightsClass } {
  return {
    rightsClass: 'unclassified',
    licence: {
      status: 'stated', scope: 'file', spdx: null, name, url: null, statedBy,
      conditions: [...(attribution ? CC_CONDITIONS : []), 'review-required'],
    },
  };
}

// Mutopia states one licence per edition: a listing key (publicdomain, cca, ccasa) and the text
// in the page and LilyPond header. Both must agree; anything unexpected needs a human review.
export function mutopiaLicence(key: string | null, text: string, statedBy: string): { licence: Licence; rightsClass: RightsClass } {
  const name = text.replace(/\s+/g, ' ').trim();
  const mismatch = (expected: string) => review(name, `${statedBy}; listing key ${key} does not match "${name}" (expected ${expected})`,
    /Attribution/i.test(name));
  const publicDomain = { rightsClass: 'public_domain' as const, licence: {
    status: 'stated' as const, scope: 'file' as const, spdx: 'LicenseRef-Public-Domain', name: 'Public Domain',
    url: 'https://www.mutopiaproject.org/legal.html', statedBy, conditions: [],
  } };
  if (!name) {
    if (key === 'publicdomain') return publicDomain;
    return {
      rightsClass: 'unclassified',
      licence: { status: 'unknown', scope: 'file', spdx: null, name: key ? `Mutopia licence key ${key}` : null, url: null, statedBy, conditions: ['review-required'] },
    };
  }
  if (/^public domain$/i.test(name)) return !key || key === 'publicdomain' ? publicDomain : mismatch('publicdomain');
  const cc = name.match(UNPORTED);
  if (!cc) return review(name, `${statedBy}; ported or unrecognised licence wording`, /Attribution/i.test(name));
  const variant = cc[1].toLowerCase();
  const version = cc[2];
  const nc = variant.includes('noncommercial');
  const nd = variant.includes('noderiv');
  const sa = variant.includes('sharealike');
  const code = `by${nc ? '-nc' : ''}${sa ? '-sa' : ''}${nd ? '-nd' : ''}`;
  const expectedKey = nc || nd ? null : sa ? 'ccasa' : 'cca';
  if (key && key !== expectedKey) return mismatch(expectedKey ?? 'no Mutopia key');
  return {
    rightsClass: nc || nd ? 'other_licensed' : 'creative_commons',
    licence: {
      status: 'stated', scope: 'file', spdx: `CC-${code.toUpperCase()}-${version}`, name,
      url: `https://creativecommons.org/licenses/${code}/${version}/`, statedBy,
      conditions: [...CC_CONDITIONS, ...(sa ? ['share-alike'] : []), ...(nc ? ['noncommercial'] : []), ...(nd ? ['no-derivatives'] : [])],
    },
  };
}

function credit(title: string, composer: string | null, maintainer: string | undefined, licence: Licence) {
  const by = composer ? ` by ${composer}` : '';
  const typeset = maintainer ? `, typeset by ${maintainer}` : '';
  return `${title}${by}${typeset}, Mutopia Project (${licence.name ?? 'licence unknown'})`;
}

export function lockCandidate(piece: MutopiaLockPiece): Candidate {
  const header = piece.header;
  const { licence, rightsClass } = mutopiaLicence(piece.listing.licenseKey,
    header.license ?? header.mutopiacopyright ?? header.copyright ?? '', MUTOPIA_LOCKED_STATEMENT);
  const title = header.title ?? piece.listing.title;
  const composer = header.composer ?? null;
  const zipMember = piece.midUrl.includes('#');
  return {
    id: `mutopia:${piece.mutopiaId}`,
    adapter: 'mutopia',
    kind: 'file',
    title,
    composer,
    arranger: header.arranger ?? null,
    sourceUrl: piece.infoUrl,
    downloadUrl: zipMember ? null : piece.midUrl,
    format: 'midi',
    licence,
    attribution: credit(title, composer, header.maintainer, licence),
    rightsClass,
    verification: {
      status: 'publisher-locked',
      evidence: [
        { kind: 'lock', path: LOCK, sha256: piece.sha256, note: `Reviewed pick ${piece.songId} (${piece.role}), retrieved ${piece.retrievedAt}; repository copy ${piece.file}.` },
        { kind: 'piece-page', url: piece.infoUrl, note: `Edition: ${piece.listing.edition ?? header.source ?? 'not stated'}.` },
      ],
      notes: zipMember ? ['The MIDI is a member of a publisher ZIP; tools/content/fetch-mutopia.mjs extracts and locks it.'] : [],
    },
    expected: { sha256: piece.sha256, bytes: piece.bytes },
    authority: zipMember
      ? { download: false, basis: 'ZIP member: fetched and locked by tools/content/fetch-mutopia.mjs' }
      : { download: true, basis: `${LOCK} (reviewed pick ${piece.songId})` },
    related: [`song:${piece.songId}`],
  };
}

export function discoverMutopiaLock(query?: string, root = REPO_ROOT): Candidate[] {
  return readMutopiaLock(root)
    .filter(p => queryMatches(query, p.header.title, p.listing.title, p.header.composer, p.header.arranger,
      p.listing.opus, p.songId, p.mutopiaId, p.listing.edition))
    .map(lockCandidate).sort(byTitle);
}

function cell(html: string, label: string): string | null {
  const match = html.match(new RegExp(`<b>${label}:</b>([\\s\\S]*?)</td>`));
  const value = match ? stripHtml(match[1]) : '';
  return value || null;
}

export interface MutopiaPick {
  mutopiaId: number;
  songId: string;
  role: 'playable';
  title: string;
  opus?: string;
  licenseKey: string;
  edition: string;
  ftpPath: string;
  zip?: { midZip: string; midEntry: string; lyZip: string; lyEntry: string };
}

// Publisher page facts become a lead and a ready pick for the existing fetch-mutopia workflow.
export function parsePiecePage(html: string, id: number): { candidate: Candidate; pick: MutopiaPick | null } {
  const infoUrl = `${PIECE_INFO}${id}`;
  const title = stripHtml(html.match(/<h2>([\s\S]*?)<\/h2>/)?.[1] ?? '');
  if (!title) throw new Error(`Mutopia piece ${id}: no title on the piece page.`);
  const byline = stripHtml(html.match(/<h4>\s*by\s+([\s\S]*?)<\/h4>/)?.[1] ?? '');
  const composer = byline.replace(/\s*\([^)]*\)\s*$/, '') || null;
  const copyrightCell = html.match(/<b>Copyright:<\/b>([\s\S]*?)<\/td>/)?.[1] ?? '';
  const licenceText = stripHtml(copyrightCell.match(/<a [^>]*>([\s\S]*?)<\/a>/)?.[1] ?? copyrightCell);
  const { licence, rightsClass } = mutopiaLicence(null, licenceText, MUTOPIA_PAGE_STATEMENT);
  // fetch-mutopia.mjs understands only the three Mutopia keys; anything else gets no pick.
  const licenseKey = rightsClass === 'public_domain' ? 'publicdomain'
    : /^CC-BY-SA-\d\.\d$/.test(licence.spdx ?? '') ? 'ccasa' : /^CC-BY-\d\.\d$/.test(licence.spdx ?? '') ? 'cca' : null;
  const instrument = cell(html, 'Instrument\\(s\\)');
  const musicId = cell(html, 'Music ID Number');
  const maintainer = cell(html, 'Maintainer') ?? undefined;
  const edition = cell(html, 'Source');
  const opus = cell(html, 'Opus');
  const mid = html.match(/<a href="(https:\/\/www\.mutopiaproject\.org\/ftp\/[^"]+?\.mid)">/)?.[1];
  const midZip = html.match(/<a href="(https:\/\/www\.mutopiaproject\.org\/ftp\/[^"]+?-mids\.zip)">/)?.[1];
  const lyZip = html.match(/<a href="(https:\/\/www\.mutopiaproject\.org\/ftp\/[^"]+?-lys\.zip)">/)?.[1];
  const notes: string[] = [];
  if (instrument && !/piano|keyboard|harpsichord|organ|clavichord/i.test(instrument)) {
    notes.push(`Instrument(s): ${instrument}. Not a keyboard edition; KeyFlow needs a piano arrangement.`);
  }
  if (!mid) notes.push(midZip ? 'The MIDI is published inside a ZIP; name the member in the pick.' : 'No MIDI download on the page.');
  if (!licenseKey) notes.push(`Licence "${licenceText || 'not stated'}" is not one of Mutopia's public-domain, CC BY or CC BY-SA keys; no pick is offered.`);
  const candidate: Candidate = {
    id: `mutopia:${id}`,
    adapter: 'mutopia',
    kind: 'file',
    title,
    composer,
    arranger: cell(html, 'Arranger\\(s\\)'),
    sourceUrl: infoUrl,
    downloadUrl: mid ?? null,
    format: mid || midZip ? 'midi' : 'unknown',
    licence,
    attribution: credit(title, composer, maintainer, licence),
    rightsClass,
    verification: {
      status: 'publisher-stated',
      evidence: [{ kind: 'piece-page', url: infoUrl, note: `Page only, LilyPond header not checked. ${musicId ?? 'No Music ID'}; edition: ${edition ?? 'not stated'}; maintainer: ${maintainer ?? 'not stated'}.` }],
      notes: [...notes, 'Compare the page with the distributed LilyPond header before adding the pick.'],
    },
    authority: { download: false, basis: `Lead only. ${ADMIT}` },
  };
  const ftp = (url: string) => url.slice(MUTOPIA_FTP.length);
  let pick: MutopiaPick | null = null;
  if (licenseKey && (mid || midZip)) {
    const base = mid ? ftp(mid).replace(/\.mid$/, '') : ftp(midZip!).replace(/-mids\.zip$/, '');
    pick = {
      mutopiaId: id, songId: '<choose-a-permanent-song-id>', role: 'playable', title,
      ...(opus ? { opus } : {}), licenseKey, edition: edition ?? '', ftpPath: base,
      ...(!mid && midZip ? {
        zip: {
          midZip: midZip.split('/').pop()!, midEntry: '<member>.mid',
          lyZip: lyZip?.split('/').pop() ?? '<name>-lys.zip', lyEntry: '<member>.ly',
        },
      } : {}),
    };
  }
  return { candidate, pick };
}

export async function inspectMutopiaPage(id: number, ctx: SourceContext, root = REPO_ROOT) {
  if (!Number.isInteger(id) || id <= 0) throw new Error(`Invalid Mutopia piece id ${id}`);
  const locked = readMutopiaLock(root).find(p => p.mutopiaId === id);
  const page = parsePiecePage(await getText(`${PIECE_INFO}${id}`, ctx), id);
  return { ...page, locked: locked ? lockCandidate(locked) : null };
}
