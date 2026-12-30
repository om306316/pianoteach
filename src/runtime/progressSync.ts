import { AppState } from 'react-native';
import { create } from 'zustand';
import type { CloudPort } from '@/contracts';
import { diagnostic } from './errors';

type Status = 'off' | 'pending' | 'syncing' | 'synced' | 'retry' | 'accountChanged';
export const useProgressSync = create<{ status: Status }>(() => ({ status: 'off' }));

// Consent belongs to this open app and account, never to a portable backup.
let current: ReturnType<typeof foregroundQueue> | undefined;
let playing = false;

function foregroundQueue(cloud: CloudPort, account: string, reload: () => Promise<void>) {
  let active = AppState.currentState === 'active';
  let closed = false;
  let busy = false;
  let pending = false;
  let retryMs = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const status = (value: Status) => useProgressSync.setState({ status: value });
  const listener = AppState.addEventListener('change', next => {
    active = next === 'active';
    schedule(0);
  });

  function schedule(delay: number) {
    clearTimeout(timer);
    if (!closed && pending && active && !playing && !busy) timer = setTimeout(flush, delay);
  }

  function close() {
    closed = true;
    listener.remove();
    clearTimeout(timer);
  }

  async function flush() {
    if (closed || !active || playing || busy || !pending) return;
    busy = true;
    status('syncing');
    try {
      const address = await cloud.email();
      if (closed) return;
      if (address !== account) {
        close();
        current = undefined;
        status('accountChanged');
        return;
      }
      if (!active || playing) return;
      pending = false;
      // The port still verifies the authenticated owner, binding and summary allowlist.
      try { await cloud.sync(); } finally { await reload(); }
      retryMs = 0;
    } catch (error) {
      if (closed) return;
      diagnostic('Foreground progress sync', error);
      pending = true;
      retryMs = Math.min(120_000, retryMs ? 2 * retryMs : 5_000);
    } finally {
      busy = false;
      if (!closed) {
        status(retryMs ? 'retry' : pending ? 'pending' : 'synced');
        schedule(retryMs || 2_000);
      }
    }
  }

  function queue(now = false) {
    pending = true;
    if (!busy) status(retryMs ? 'retry' : 'pending');
    schedule(now ? 0 : retryMs || 2_000);
  }

  return { close, queue, schedule };
}

export const progressSync = {
  enable(cloud: CloudPort, account: string, reload: () => Promise<void>) {
    current?.close();
    current = foregroundQueue(cloud, account, reload);
    current.queue(true);
  },
  stop() {
    current?.close();
    current = undefined;
    useProgressSync.setState({ status: 'off' });
  },
  saved() { current?.queue(); },
  retry() { current?.queue(true); },
  playing(active: boolean) {
    playing = active;
    current?.schedule(2_000);
  },
};
