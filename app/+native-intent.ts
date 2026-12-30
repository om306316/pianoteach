import { authScheme } from '../src/data/google';

export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  // Only the active browser session may consume a code. Never put it in route state.
  if (path.toLowerCase().startsWith(`${authScheme}:`)) return initial ? '/' : '';
  return path;
}
