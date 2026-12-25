export function diagnostic(operation: string, cause: unknown) {
  const kind = cause instanceof Error ? cause.name : 'Unknown error';
  // Native exceptions can contain content URIs, filenames or network requests.
  console.error(`[KeyFlow] ${operation}: ${kind}`);
}

export function displayError(cause: unknown, message: string) {
  diagnostic(message, cause);
  return new Error(message);
}
