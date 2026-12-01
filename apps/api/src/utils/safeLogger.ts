export function logSafeError(context: string, error: unknown): void {
  const errorType = error instanceof Error ? error.name : 'UnknownError';
  console.error(`${context} (${errorType}).`);
}
