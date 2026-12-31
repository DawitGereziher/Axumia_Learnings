import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { ROLES_KEY } from '../common/decorators/roles.decorator';
import { adminAreaFor, adminMayUse, type RouteArea } from './admin-areas';

function controllerFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return controllerFiles(p);
    return e.name.endsWith('.controller.ts') ? [p] : [];
  });
}

function join(...parts: string[]) {
  return (
    '/' +
    parts
      .flatMap((x) => x.split('/'))
      .filter(Boolean)
      .join('/')
  );
}

/** Every admin-only route, as "METHOD /path". */
function adminOnlyRoutes(): string[] {
  const found: string[] = [];
  for (const file of controllerFiles(path.join(__dirname, '..'))) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require(file) as Record<string, unknown>;
    for (const exported of Object.values(mod)) {
      if (typeof exported !== 'function') continue;
      const base = Reflect.getMetadata(PATH_METADATA, exported) as
        string | undefined;
      if (base === undefined) continue;
      const classRoles = Reflect.getMetadata(ROLES_KEY, exported) as
        string[] | undefined;
      const proto = (exported as { prototype: Record<string, unknown> })
        .prototype;
      for (const name of Object.getOwnPropertyNames(proto)) {
        const handler = proto[name];
        if (typeof handler !== 'function') continue;
        const routePath = Reflect.getMetadata(PATH_METADATA, handler) as
          string | undefined;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as
          RequestMethod | undefined;
        if (routePath === undefined || method === undefined) continue;
        const roles =
          (Reflect.getMetadata(ROLES_KEY, handler) as string[] | undefined) ??
          classRoles;
        if (roles && roles.length > 0 && roles.every((r) => r === 'admin')) {
          found.push(`${RequestMethod[method]} ${join(base, routePath)}`);
        }
      }
    }
  }
  return found.sort();
}

describe('admin areas (part 9)', () => {
  it('puts every admin-only route in the area the console expects', () => {
    const byArea: Record<RouteArea, string[]> = {
      any: [],
      full: [],
      support: [],
      kyc: [],
      finance: [],
      content: [],
    };
    for (const route of adminOnlyRoutes()) {
      const [method, p] = route.split(' ');
      byArea[adminAreaFor(method, p)].push(route);
    }
    // Spot checks: each area has the routes its page needs, and the dangerous ones are full only
    expect(byArea.any).toEqual(['GET /admin/me', 'GET /admin/stats']);
    expect(byArea.full).toEqual(
      expect.arrayContaining([
        'PATCH /admin/users/:id/role',
        'PATCH /admin/users/:id/admin-areas',
        'GET /admin/audit-logs',
        'POST /admin/queues/:queueName/retry-failed',
      ]),
    );
    expect(byArea.support).toEqual(
      expect.arrayContaining([
        'GET /admin/users',
        'PATCH /admin/users/:id/status',
        'GET /reviews/admin/reports/pending',
        'GET /bookings/admin',
        'GET /help-requests/admin/all',
      ]),
    );
    expect(byArea.kyc).toEqual(
      expect.arrayContaining([
        'GET /admin/kyc/pending',
        'PATCH /admin/kyc/:profileId',
      ]),
    );
    expect(byArea.finance).toEqual(
      expect.arrayContaining([
        'GET /admin/payouts/all',
        'GET /admin/transactions',
        'POST /payments/admin/refund/:tx_ref',
      ]),
    );
    expect(byArea.content).toEqual(
      expect.arrayContaining([
        'GET /admin/courses',
        'POST /admin/categories',
        'POST /certificates/admin/:number/revoke',
      ]),
    );
    // Nothing that names one area lands in another
    for (const route of byArea.finance) expect(route).not.toMatch(/kyc|users/);
    for (const route of byArea.kyc)
      expect(route).not.toMatch(/payout|transaction/);
  });

  it('lets full admins do everything and limited admins only their areas', () => {
    expect(adminMayUse([], 'full')).toBe(true);
    expect(adminMayUse(['finance'], 'finance')).toBe(true);
    expect(adminMayUse(['finance'], 'any')).toBe(true);
    expect(adminMayUse(['finance'], 'kyc')).toBe(false);
    expect(adminMayUse(['support', 'kyc'], 'full')).toBe(false);
  });

  it('reads the /api prefix and trailing slashes the same', () => {
    expect(adminAreaFor('GET', '/api/admin/kyc/pending/')).toBe('kyc');
    expect(adminAreaFor('GET', '/admin/somethingnew')).toBe('full');
  });
});
