import { performances } from '../../../content/sources/commons-midi-lock.json';
import { downloadMidi } from '../midi/download';
import { COMMONS_API, commonsDownloadUrl, type CommonsPage } from '../midi/sources/commons';
import { getJson, type SourceContext } from '../midi/sources/common';

export { performances };
export type Performance = typeof performances[number];
export const PD_SELF = 'https://commons.wikimedia.org/wiki/Template:PD-self';

type FilePage = CommonsPage & {
  revisions?: { revid: number; timestamp: string; slots: { main: { content: string } } }[];
};

// A Commons search hit or a generic "Public domain" tag is not a reviewed performance.
export async function retrievePerformance(pin: Performance, ctx: SourceContext = {}) {
  const src = pin.source;
  const query = new URLSearchParams({
    action: 'query', titles: src.commonsTitle, prop: 'imageinfo|revisions', iiprop: 'url|sha1|size|timestamp|user|extmetadata',
    rvprop: 'ids|timestamp|content', rvslots: 'main', format: 'json', formatversion: '2',
  });
  const result = await getJson<{ query?: { pages: FilePage[] } }>(`${COMMONS_API}?${query}`, ctx);
  const page = result.query?.pages[0];
  const meta = page?.imageinfo?.[0];
  const rev = page?.revisions?.[0];
  const fields = meta?.extmetadata;
  if (!meta || !rev || page?.title !== src.commonsTitle || meta.descriptionurl !== src.descriptionUrl ||
      rev.revid !== src.pageRevisionId || rev.timestamp !== src.pageRevisionAt ||
      meta.user !== src.author || src.author !== src.uploader || meta.timestamp !== src.uploadedAt ||
      meta.sha1 !== pin.sha1 || meta.size !== pin.bytes || commonsDownloadUrl(meta.url) !== src.fileUrl ||
      !src.fileUrl.startsWith('https://upload.wikimedia.org/wikipedia/commons/') ||
      fields?.License?.value !== 'pd' || fields.LicenseShortName?.value !== 'Public domain' ||
      fields.Copyrighted?.value !== 'False' || fields.Restrictions?.value !== '' ||
      src.licenceTemplate !== 'PD-self' || !rev.slots.main.content.includes('{{PD-self}}') ||
      !rev.slots.main.content.includes(`User:${src.author}|`) || !rev.slots.main.content.includes(src.scoreUrl)) {
    throw new Error(`${pin.arrangementId}: Commons performance, author, source score or PD-self revision changed; review before use`);
  }
  return downloadMidi(src.fileUrl, {
    rules: [{ kind: 'exact', url: src.fileUrl }], expected: pin, maxRedirects: 0,
    fetch: ctx.fetch, signal: ctx.signal, userAgent: ctx.userAgent,
  });
}
