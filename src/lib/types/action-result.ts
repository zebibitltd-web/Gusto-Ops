export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string; field?: string };

export const err = <T,>(code: string, message: string, field?: string): ActionResult<T> =>
  ({ ok: false, code, message, field });
export const ok = <T,>(data: T): ActionResult<T> => ({ ok: true, data });
