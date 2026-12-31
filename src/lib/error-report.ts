/** Formats a server error for a chat webhook (Slack, Discord, Teams-style "text"/"content"). No cookies, bodies or user data are included. */
export interface ErrorInfo { message: string; path: string; method: string; routePath?: string; digest?: string }

const IGNORE = /NEXT_NOT_FOUND|NEXT_REDIRECT|NEXT_HTTP_ERROR_FALLBACK|aborted|ECONNRESET/i;

export function shouldReport(message: string, digest?: string): boolean {
  return !IGNORE.test(message) && !IGNORE.test(digest ?? '');
}

export function errorKey(i: ErrorInfo): string { return `${i.method} ${i.routePath ?? i.path}: ${i.message.slice(0, 120)}`; }

export function formatErrorAlert(i: ErrorInfo, app = 'Gusto Ops'): { text: string; content: string } {
  const where = (i.routePath ?? i.path).slice(0, 200);
  const msg = i.message.replace(/postgres(ql)?:\/\/\S+/gi, '[db url]').replace(/Bearer\s+\S+/gi, 'Bearer [hidden]').slice(0, 400);
  const text = `${app} server error\n${i.method} ${where}\n${msg}${i.digest ? `\nref ${i.digest}` : ''}`;
  return { text, content: text };
}

/** Allow at most one report per distinct error every `windowMs`. */
export function makeThrottle(windowMs = 5 * 60_000, max = 200) {
  const seen = new Map<string, number>();
  return (key: string, now = Date.now()): boolean => {
    const last = seen.get(key);
    if (last !== undefined && now - last < windowMs) return false;
    if (seen.size >= max) seen.clear();
    seen.set(key, now);
    return true;
  };
}
