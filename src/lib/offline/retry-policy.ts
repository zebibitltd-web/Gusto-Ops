/** Should a failed offline send be retried automatically? Network errors and transient/auth statuses are; validation-style 4xx are not. */
export function isRetryable(status?: number): boolean {
  if (status === undefined) return true; // network error
  return status >= 500 || [401, 403, 408, 429].includes(status);
}
