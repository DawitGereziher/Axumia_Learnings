/**
 * The web app's address (X-11). The single default lives in D-auth/config/frontendUrl.js,
 * shared by the auth module and the API, so both fall back to the same address.
 *
 * FRONTEND_URL may list several origins separated by commas (all are allowed for CORS and
 * framing); links in emails and redirects use the first one.
 */
import * as shared from '../../../D-auth/config/frontendUrl';

export const DEFAULT_FRONTEND_URL: string = shared.DEFAULT_FRONTEND_URL;

/** Every origin listed in FRONTEND_URL (or the default), without trailing slashes. */
export function frontendOrigins(raw?: string | null): string[] {
  return shared.frontendOrigins(raw) as string[];
}

/** The base URL for links into the web app: the first origin, without a trailing slash. */
export function frontendUrl(raw?: string | null): string {
  return shared.frontendUrl(raw) as string;
}
