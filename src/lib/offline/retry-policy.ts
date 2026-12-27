/** Should a failed offline send be retried automatically? Network errors and transient/auth statuses are; validation-style 4xx are not. */
export function isRetryable(status?: number): boolean {
  if (status === undefined) return true; // network error
  return status >= 500 || [401, 403, 408, 429].includes(status);
}

/**
 * A record the server held back for confirmation (duplicate, oversell, weight check ...) is kept in the outbox as
 * "dead". This returns the fields that confirm it, so a person can resend it deliberately instead of only deleting it.
 * `null` means the code is not one a person can confirm.
 */
export function confirmPatchFor(code: string | undefined, reason?: string): Record<string, unknown> | null {
  switch (code) {
    case 'DUPLICATE': case 'OVERCOUNT': return { confirmDuplicate: true };
    case 'WEIGHT_CHECK': return { confirm: true, confirmWeight: true };
    case 'DEATHS_CHECK': return { confirmDeaths: true };
    // Held until the batch is weighed or a manager overrides; resend as it is once that is done.
    case 'WEIGH_IN_REQUIRED': return {};
    case 'OVERSELL': return reason && reason.trim().length >= 5 ? { confirmDuplicate: true, oversellReason: reason.trim() } : null;
    default: return null;
  }
}
