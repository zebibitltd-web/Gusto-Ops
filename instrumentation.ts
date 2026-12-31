import { shouldReport, errorKey, formatErrorAlert, makeThrottle } from '@/lib/error-report';

const throttle = makeThrottle();

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    console.log('[Instrumentation] Server monitoring enabled');
  }
}

export async function onRequestError(
  err: unknown,
  request: { path: string; method: string },
  context: { routePath: string; routeType: string; renderSource: string }
) {
  const message = err instanceof Error ? err.message : String(err);
  const digest = (err as { digest?: string })?.digest;
  console.error(
    JSON.stringify({
      message: 'Server Error',
      error: message,
      stack: err instanceof Error ? err.stack : undefined,
      digest,
      path: request.path,
      method: request.method,
      routePath: context.routePath,
      routeType: context.routeType,
    })
  );

  // Optional: send a short alert to a chat webhook (set ERROR_WEBHOOK_URL). Never blocks or breaks the request.
  const url = process.env.ERROR_WEBHOOK_URL;
  if (!url || !/^https:\/\//.test(url) || !shouldReport(message, digest)) return;
  const info = { message, path: request.path.split('?')[0], method: request.method, routePath: context.routePath, digest };
  if (!throttle(errorKey(info))) return;
  try {
    await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(formatErrorAlert(info)), signal: AbortSignal.timeout(3000),
    });
  } catch { /* alerting must never cause a second failure */ }
}
