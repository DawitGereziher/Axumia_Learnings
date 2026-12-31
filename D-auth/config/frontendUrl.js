/**
 * The web app's address, shared by D-auth and the Axumia API (X-11).
 *
 * FRONTEND_URL may list several origins separated by commas (all are allowed for CORS);
 * links in emails and redirects use the first one. DEFAULT_FRONTEND_URL is the single
 * default used everywhere when FRONTEND_URL is not set.
 */
const DEFAULT_FRONTEND_URL = 'http://localhost:3001';

/** Every origin in FRONTEND_URL (or the default), trimmed and without trailing slashes. */
function frontendOrigins(raw) {
    const list = String(raw || DEFAULT_FRONTEND_URL)
        .split(',')
        .map((o) => o.trim().replace(/\/+$/, ''))
        .filter(Boolean);
    return list.length ? list : [DEFAULT_FRONTEND_URL];
}

/** The base for links into the web app: the first origin. */
function frontendUrl(raw) {
    return frontendOrigins(raw)[0];
}

module.exports = { DEFAULT_FRONTEND_URL, frontendOrigins, frontendUrl };
