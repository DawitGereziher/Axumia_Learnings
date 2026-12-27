/**
 * The administrator account the gateway suites sign in with. It is created by
 * seed-admin.mjs against a throwaway database; never point these at production.
 */
import './harness.mjs';

export const ADMIN_EMAIL =
  process.env.REGRESSION_ADMIN_EMAIL || 'gateway-admin@regression.test';
export const ADMIN_PASSWORD =
  process.env.REGRESSION_ADMIN_PASSWORD || 'Blue-Kettle-Orbit-7319!';
