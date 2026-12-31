// lib/http.ts — small helpers for pages that call the API with authFetch directly.

/** Server JSON error body: `{ message: string | string[], code?, error?, errors?, warnings? }`. */
export interface ApiErrorBody {
  message?: string | string[];
  error?: string;
  code?: string;
  errors?: unknown[];
  warnings?: unknown[];
}

/** Reads the JSON body of a failed response, or an empty object when it has none. */
export async function readErrorBody(res: Response): Promise<ApiErrorBody> {
  try {
    const body = await res.clone().json();
    return body && typeof body === 'object' ? (body as ApiErrorBody) : {};
  } catch {
    return {};
  }
}

/** The server's message for a failed response, or `fallback` when it sent none. */
export async function responseError(res: Response, fallback: string): Promise<string> {
  const body = await readErrorBody(res);
  const msg = Array.isArray(body.message) ? body.message.filter(Boolean).join(' ') : body.message;
  return (typeof msg === 'string' && msg.trim()) || (typeof body.error === 'string' && body.error.trim()) || fallback;
}

/** Saves text (e.g. a CSV export) as a file download. */
export function downloadText(text: string, fileName: string, type = 'text/csv;charset=utf-8') {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
