import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { createHttp, type Fetcher } from '../../src/discovery/http';
import { createOrchestrator } from '../../src/discovery/orchestrator';
import { midicollection } from '../../src/discovery/providers/midicollection';
import { fakeFetch } from '../../tests/fake-fetch';

// Offline cold-start probe: node --jitless --expose-gc --import tsx .\tools\testing\midi-collection.ts
// Model the observed ~222 KB gzip / 1.88 MB decoded lists on a shared 640 kbit/s connection.
const base = 'https://midicollection.com';
const index = Array.from({ length: 7 }, (_, i) => `<loc>${base}/sitemap-songs-${i + 1}.xml</loc>`).join('');
const shard = new TextEncoder().encode(Array.from({ length: 25_000 }, (_, i) =>
  `  <url><loc>${base}/song/${i ? i + 10 : 1}/${i ? `practice-${i.toString(36)}` : 'orange-your-lie-in-april'}</loc></url>\n`).join(''));
const songId = shard.indexOf('1'.charCodeAt(0));
const starts: number[] = [];
const { fetcher } = fakeFetch(url => url.endsWith('/sitemap.xml') ? { body: index } : { body: shard, chunk: 32 * 1024 });
const slow: Fetcher = async (url, init) => {
  starts.push(performance.now());
  const list = /sitemap-songs-(\d)\.xml$/.exec(url);
  await wait(250 + (list ? 222_298 / 80 : 0), undefined, { signal: init.signal });
  if (list) shard[songId] = list[1].charCodeAt(0);
  return fetcher(url, init);
};

async function measure() {
  const engine = createOrchestrator({ http: createHttp(slow), providers: [midicollection] });
  assert.ok(global.gc, 'Run with --expose-gc');
  global.gc();
  const baseline = process.memoryUsage();
  let peakHeap = baseline.heapUsed, peakRss = baseline.rss;
  const sample = () => {
    const { heapUsed, rss } = process.memoryUsage();
    peakHeap = Math.max(peakHeap, heapUsed);
    peakRss = Math.max(peakRss, rss);
  };
  const timer = setInterval(sample, 10);
  const start = performance.now();
  let firstMs: number | undefined;
  const snapshot = await engine.search('Orange — Your Lie in April', update => {
    sample();
    if (update.results.length) firstMs ??= Math.round(performance.now() - start);
  }).done;
  const elapsedMs = Math.round(performance.now() - start);
  clearInterval(timer);
  global.gc();
  const retained = process.memoryUsage().heapUsed - baseline.heapUsed;
  const mib = (bytes: number) => +(bytes / 1024 / 1024).toFixed(2);
  console.log(JSON.stringify({
    node: process.version, arch: process.arch, shardBytes: shard.length, requests: starts.length,
    minGapMs: Math.round(Math.min(...starts.slice(1).map((t, i) => t - starts[i]))),
    state: snapshot.providers[0], firstMs, elapsedMs, matches: snapshot.results.length,
    peakHeapDeltaMiB: mib(peakHeap - baseline.heapUsed), peakRssDeltaMiB: mib(peakRss - baseline.rss), retainedHeapDeltaMiB: mib(retained),
  }));
  assert.equal(snapshot.results.length, 7);
  assert.ok(firstMs && firstMs < 20_000);
}

void measure();
