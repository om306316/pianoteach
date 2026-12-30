// Metro must remove the entire diagnostic module from release bundles. The score lookup is synchronous.
// eslint-disable-next-line @typescript-eslint/no-require-imports
export const usbTools: typeof import('./usbChecks') | null = __DEV__ ? require('./usbChecks') : null;
