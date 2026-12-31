/**
 * What this process does, from APP_ROLE:
 *   all     (default) answers HTTP requests and runs the background workers: one process,
 *           as in development and docker-compose.
 *   api     answers HTTP requests only; queue workers are created but never pick up jobs.
 *   worker  runs the background workers (emails, payouts, retention, bookings, ...). It still
 *           listens on PORT for the health probes, but no Service or ingress sends it traffic.
 *
 * Splitting them lets a slow job (a big data export, a burst of emails) never slow down page
 * loads, and lets each side scale on its own (docs/operations/DEPLOYMENT.md).
 */
export const APP_ROLES = ['all', 'api', 'worker'] as const;
export type AppRole = (typeof APP_ROLES)[number];

export function appRole(
  env: Record<string, string | undefined> = process.env,
): AppRole {
  const role = env.APP_ROLE;
  return (APP_ROLES as readonly string[]).includes(role ?? '')
    ? (role as AppRole)
    : 'all';
}

export function runsWorkers(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return appRole(env) !== 'api';
}

/** Options for every `@Processor`: workers only start in the `all` and `worker` roles. */
export function workerOptions(options: { concurrency?: number } = {}): {
  concurrency?: number;
  autorun: boolean;
} {
  return { ...options, autorun: runsWorkers() };
}
