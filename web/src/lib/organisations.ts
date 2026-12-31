import { authFetch } from './auth';
import { responseError } from './http';

/** Organisations (platform checklist part 33). */
export type OrgRole = 'owner' | 'admin' | 'member';

export async function orgJson<T>(path: string, init: RequestInit = {}, fallback = 'Something went wrong'): Promise<T> {
  const res = await authFetch(`/api/organisations${path}`, init);
  if (!res.ok) throw new Error(await responseError(res, fallback));
  return res.json() as Promise<T>;
}

export const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });
export const patch = (body: unknown): RequestInit => ({ method: 'PATCH', body: JSON.stringify(body) });
export const del: RequestInit = { method: 'DELETE' };

export async function downloadOrgReport(orgId: string): Promise<boolean> {
  const res = await authFetch(`/api/organisations/${orgId}/report.csv`);
  if (!res.ok) return false;
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'axumia-organisation-report.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(a.href);
  return true;
}
