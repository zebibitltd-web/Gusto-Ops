import { describe, it, expect } from 'vitest';
import { isRetryable } from './retry-policy';

describe('isRetryable', () => {
  it('retries network failures and server errors', () => {
    expect(isRetryable(undefined)).toBe(true);
    expect(isRetryable(500)).toBe(true);
    expect(isRetryable(503)).toBe(true);
  });
  it('retries auth, timeout and rate-limit statuses', () => {
    for (const s of [401, 403, 408, 429]) expect(isRetryable(s)).toBe(true);
  });
  it('does not auto-retry validation or conflict rejections', () => {
    for (const s of [400, 404, 409, 422]) expect(isRetryable(s)).toBe(false);
  });
});
