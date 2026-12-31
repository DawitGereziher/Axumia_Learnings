/**
 * Areas of the admin console an admin can be limited to (platform checklist part 9). An admin
 * with no areas (the default) can do everything, as before. One with areas can use only those
 * routes; everything else, including role and area changes, the audit log, queues and
 * integrations, stays with full admins.
 */
export const ADMIN_AREAS = ['support', 'kyc', 'finance', 'content'] as const;
export type AdminArea = (typeof ADMIN_AREAS)[number];

/** `any`: every admin; `full`: admins with no area limits only. */
export type RouteArea = AdminArea | 'any' | 'full';

type Rule = [method: string, pattern: RegExp, area: RouteArea];

/** First match wins; method "*" is any method. Paths are route templates without /api. */
const RULES: Rule[] = [
  ['GET', /^\/admin\/(stats|me)$/, 'any'],

  ['PATCH', /^\/admin\/users\/:id\/(role|admin-areas)$/, 'full'],
  ['*', /^\/admin\/users(\/|$)/, 'support'],
  ['*', /^\/reviews\/(:reviewId|comments\/:commentId)\/moderate$/, 'support'],
  ['POST', /^\/reviews\/admin\/auto-verify$/, 'content'],
  ['*', /^\/reviews\/admin\//, 'support'],
  ['*', /^\/bookings\/(admin$|:id\/(complete|no-show)$)/, 'support'],
  ['*', /^\/help-requests\/admin\//, 'support'],
  ['*', /^\/messages\/admin\//, 'support'],
  ['*', /^\/leaderboards\/admin\//, 'support'],
  ['*', /^\/organisations\/admin\/:id\/invoices(\/|$)/, 'finance'],
  ['*', /^\/organisations\/admin(\/|$)/, 'support'],
  ['*', /^\/admin\/session-monitoring(\/|$)/, 'support'],

  ['*', /^\/admin\/kyc(\/|$)/, 'kyc'],
  ['*', /^\/users\/admin\/:userId\/kyc$/, 'kyc'],

  ['*', /^\/admin\/(payouts|transactions|finance)(\/|$)/, 'finance'],
  ['*', /^\/payments\/admin\//, 'finance'],

  ['*', /^\/admin\/(courses|categories)(\/|$)/, 'content'],
  ['*', /^\/certificates\/admin\//, 'content'],
  ['*', /^\/skills\/admin(\/|$)/, 'content'],
  ['*', /^\/exams\/admin\//, 'content'],
  ['*', /^\/insights\/admin\//, 'full'],
  ['*', /^\/tutor\/admin\//, 'content'],
  ['*', /^\/resources(\/:id)?$/, 'content'],
];

/** Which area an admin-only route belongs to. Unknown routes are for full admins. */
export function adminAreaFor(method: string, routePath: string): RouteArea {
  const path = routePath.replace(/^\/api(?=\/)/, '').replace(/\/+$/, '') || '/';
  for (const [m, pattern, area] of RULES) {
    if ((m === '*' || m === method.toUpperCase()) && pattern.test(path)) {
      return area;
    }
  }
  return 'full';
}

/** Whether an admin with these areas may use a route of this area. */
export function adminMayUse(
  areas: readonly string[],
  area: RouteArea,
): boolean {
  if (areas.length === 0) return true;
  if (area === 'any') return true;
  if (area === 'full') return false;
  return areas.includes(area);
}
