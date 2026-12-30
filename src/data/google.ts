export const authScheme = 'app.keyflow.piano.auth';
export const googleCallback = `${authScheme}://google/callback`;

export type AuthBrowser = (url: string, redirect: string) => Promise<string | null>;

// Supabase uses Web Crypto globals. Hermes supplies TextEncoder and btoa but
// needs Expo's native secure RNG and digest to avoid the SDK's plain fallback.
export function installPkceCrypto(
  getRandomValues: typeof import('expo-crypto').getRandomValues,
  sha256: (data: BufferSource) => Promise<ArrayBuffer>,
) {
  if (!globalThis.crypto) Object.defineProperty(globalThis, 'crypto', { value: {}, configurable: true });
  if (!crypto.getRandomValues) Object.assign(crypto, { getRandomValues });
  if (!crypto.subtle) {
    Object.assign(crypto, {
      subtle: {
        async digest(algorithm: AlgorithmIdentifier, data: BufferSource) {
          const name = typeof algorithm === 'string' ? algorithm : algorithm.name;
          if (name.toUpperCase() !== 'SHA-256') throw new Error('Unsupported digest.');
          return sha256(data);
        },
      },
    });
  }
}

export function requirePkce() {
  if (typeof globalThis.crypto?.getRandomValues !== 'function' || typeof crypto.subtle?.digest !== 'function'
      || typeof TextEncoder !== 'function' || typeof btoa !== 'function') {
    throw new Error('Secure sign-in is unavailable on this device. You can still practice offline.');
  }
}

export async function requestGoogleCode(project: string, url: string, open: AuthBrowser) {
  const failure = 'Google sign-in failed. Check the Google provider and redirect URLs, then try again.';
  const request = new URL(url);
  const params = request.searchParams;
  if (request.origin !== project || request.pathname !== '/auth/v1/authorize'
      || params.get('provider') !== 'google' || params.get('redirect_to') !== googleCallback
      || params.get('code_challenge_method') !== 's256'
      || !/^[\w-]{43}$/.test(params.get('code_challenge') ?? '')) {
    throw new Error(failure);
  }
  let response: string | null;
  try {
    response = await open(url, googleCallback);
  } catch {
    throw new Error('Could not open Google sign-in. Check your browser and try again.');
  }
  if (response === null) return null;
  // Expo's Android browser matches a prefix. Require the exact callback and
  // a single opaque code, not a fragment, token, duplicate or provider error.
  const prefix = `${googleCallback}?`;
  const code = response.startsWith(prefix) && /^code=([\w.~-]{1,512})$/.exec(response.slice(prefix.length));
  if (!code) throw new Error(failure);
  return code[1];
}
