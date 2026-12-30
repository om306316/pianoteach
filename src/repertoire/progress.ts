import type { PracticeSession } from '../contracts/data';
import { passed } from '../engine/recommend';
import type { CatalogueArrangement, CatalogueSong } from './catalogue';

export interface LadderState {
  // Arrangements passed as a full song at the app's usual standard; a section run never counts.
  passed: ReadonlySet<string>;
  latest: ReadonlyMap<string, PracticeSession>;
  // Started but not yet passed, earliest rung first.
  open?: CatalogueArrangement;
  // The first unpassed rung after the furthest passed one, in ladder order (level, then right, left and both hands).
  next?: CatalogueArrangement;
}

export function ladderState(song: CatalogueSong, sessions: readonly PracticeSession[]): LadderState {
  const ids = new Set(song.arrangements.map(arrangement => arrangement.id));
  const done = new Set<string>();
  const latest = new Map<string, PracticeSession>();
  for (const session of sessions) {
    if (!ids.has(session.songId)) continue;
    if (passed(session)) done.add(session.songId);
    const known = latest.get(session.songId);
    if (!known || session.updatedAt > known.updatedAt) latest.set(session.songId, session);
  }
  const furthest = song.arrangements.findLastIndex(arrangement => done.has(arrangement.id));
  return {
    passed: done,
    latest,
    open: song.arrangements.find(arrangement => latest.has(arrangement.id) && !done.has(arrangement.id)),
    next: song.arrangements.slice(furthest + 1).find(arrangement => !done.has(arrangement.id)),
  };
}
