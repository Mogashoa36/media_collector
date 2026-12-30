// The only module in the extension that performs HTTP calls against the backend.
//
// Every network interaction goes through here so the base URL, timeouts, JSON
// handling and error translation live in one place. No other module calls
// fetch() against the backend: the rest of the extension talks to this API and
// never sees a URL, a status code or a fetch failure.
//
// Errors surface as ApiError with a `kind` the UI can branch on, and a message
// that is safe to show a user: the backend's error body is parsed for a
// `message`, but no stack trace, SQL or exception class name is ever displayed.

import { getApiBaseUrl, getApiToken } from './config.js';
import { vvLog, vvWarn, vvError } from './log.js';

const DEFAULT_TIMEOUT_MS = 10000;

/** Distinct failure kinds so callers react rather than string-match. */
export const ERROR_KIND = Object.freeze({
  NETWORK: 'network',
  TIMEOUT: 'timeout',
  VALIDATION: 'validation',
  DUPLICATE: 'duplicate',
  NOT_FOUND: 'not-found',
  CONFLICT: 'conflict',
  UNAUTHORIZED: 'unauthorized',
  SERVER: 'server',
  MALFORMED: 'malformed',
  CONFIG: 'config',
});

export class ApiError extends Error {
  constructor(kind, message, { status = 0, existing = null, violations = [] } = {}) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
    /** Present on 409 duplicate responses once reconciled with the body. */
    this.existing = existing;
    this.violations = violations;
  }
}

function kindForStatus(status) {
  if (status === 400) return ERROR_KIND.VALIDATION;
  if (status === 401 || status === 403) return ERROR_KIND.UNAUTHORIZED;
  if (status === 404) return ERROR_KIND.NOT_FOUND;
  if (status === 409) return ERROR_KIND.CONFLICT;
  if (status >= 500) return ERROR_KIND.SERVER;
  return ERROR_KIND.MALFORMED;
}

/**
 * Pulls the short, user-facing `message` out of an error body for the console.
 *
 * The backend's ErrorResponse is deliberately free of stack traces, SQL and
 * exception class names, so this is safe to print. Anything unexpected falls
 * back to the HTTP status rather than dumping an arbitrary body.
 */
function detail(payload) {
  if (payload && typeof payload.message === 'string' && payload.message.trim()) return payload.message.trim();
  return undefined;
}

/**
 * Human-readable text for a failure. Anything unrecognised degrades to a
 * generic message rather than surfacing raw backend internals.
 */
function messageFor(kind, status, body) {
  const detail = typeof body?.message === 'string' ? body.message.trim() : '';
  switch (kind) {
    case ERROR_KIND.NETWORK:
      return 'Cannot reach the Media Collector server. Check that the backend is running.';
    case ERROR_KIND.TIMEOUT:
      return 'The server took too long to respond. Try again.';
    case ERROR_KIND.VALIDATION: {
      const fields = Array.isArray(body?.violations) ? body.violations : [];
      if (fields.length) {
        const first = fields[0];
        const field = first?.field ? `${first.field} ` : '';
        return `Check the ${field}field — ${first?.message || 'is invalid'}`;
      }
      return detail || 'That video could not be saved because some details were invalid.';
    }
    case ERROR_KIND.DUPLICATE:
      return detail || 'This video is already saved.';
    case ERROR_KIND.NOT_FOUND:
      return detail || 'That video no longer exists.';
    case ERROR_KIND.UNAUTHORIZED:
      return 'The server rejected this request as unauthorised.';
    case ERROR_KIND.SERVER:
      return 'The server had a problem saving this video. Try again shortly.';
    default:
      return detail || `The server returned an unexpected response (${status}).`;
  }
}

/**
 * Parses a response body.
 *
 * Returns `{ raw, payload }` so the caller can tell an empty body apart from a
 * body that failed to parse — both are otherwise `null`, and conflating them
 * would silently turn a corrupt response into an empty result.
 */
async function readBody(response) {
  const raw = await response.text().catch(() => '');
  if (!raw) return { raw: '', payload: null };
  try {
    return { raw, payload: JSON.parse(raw) };
  } catch {
    return { raw, payload: null };
  }
}

async function request(path, { method = 'GET', body, timeoutMs = DEFAULT_TIMEOUT_MS, query } = {}) {
  const base = await getApiBaseUrl();
  if (!base) {
    throw new ApiError(ERROR_KIND.CONFIG, 'No backend URL is configured.');
  }

  const url = new URL(base.replace(/\/+$/, '') + path);
  for (const [key, value] of Object.entries(query || {})) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value));
    }
  }

  // No cookies are sent. When the backend has app.security.api-token set, the
  // shared secret travels as X-API-Key; this is the only place it is attached.
  const init = {
    method,
    headers: { Accept: 'application/json' },
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  };
  const token = await getApiToken();
  if (token) init.headers['X-API-Key'] = token;
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  // The single choke point for backend traffic, so this is where the request
  // and its outcome are logged. Only method + path and the status are written:
  // the query string and the body can carry user content, and this API sends no
  // Authorization header or cookie that could leak.
  vvLog(`Sending ${method} ${url.pathname}`);

  let response;
  try {
    response = await fetch(url.toString(), init);
  } catch (reason) {
    // AbortSignal.timeout rejects with TimeoutError; anything else here is a
    // transport failure (backend down, DNS, refused connection, CORS block).
    if (reason?.name === 'TimeoutError' || reason?.name === 'AbortError') {
      vvWarn(`Backend response: timeout (${method} ${url.pathname})`);
      throw new ApiError(ERROR_KIND.TIMEOUT, messageFor(ERROR_KIND.TIMEOUT));
    }
    // Most often this is the backend being down or a CORS rejection - the
    // message names the likely cause instead of showing the browser's text.
    vvError(`Backend unreachable (${method} ${url.pathname})`, reason?.message ?? reason);
    throw new ApiError(ERROR_KIND.NETWORK, messageFor(ERROR_KIND.NETWORK));
  }

  const { raw, payload } = await readBody(response);

  if (!response.ok) {
    const kind = kindForStatus(response.status);
    vvError(`Backend response: ${response.status} (${kind})`, detail(payload));
    const error = new ApiError(kind, messageFor(kind, response.status, payload), {
      status: response.status,
      violations: Array.isArray(payload?.violations) ? payload.violations : [],
    });
    throw error;
  }

  vvLog(`Backend response: ${response.status}`);

  if (response.status === 204) return null;
  // readBody returns null both for an empty body and for a body that is not
  // JSON. Only the first is a legitimate empty success; the second is a broken
  // response and must not be handed back as "no data".
  if (payload === null) {
    if (!raw) return null;
    throw new ApiError(ERROR_KIND.MALFORMED, 'The server returned an unreadable response.');
  }
  if (typeof payload !== 'object') {
    throw new ApiError(ERROR_KIND.MALFORMED, 'The server returned an unreadable response.');
  }
  return payload;
}

export const api = {
  listVideos: (query) => request('/api/videos/search', { query: { size: 200, ...(query || {}) } }),
  getVideo: (id) => request(`/api/videos/${encodeURIComponent(id)}`),
  createVideo: (video) => request('/api/videos', { method: 'POST', body: video }),
  /** PATCH, not PUT: the backend's update is a partial update by design. */
  updateVideo: (id, updates) =>
    request(`/api/videos/${encodeURIComponent(id)}`, { method: 'PATCH', body: updates }),
  toggleFavorite: (id) => request(`/api/videos/${encodeURIComponent(id)}/favorite`, { method: 'PATCH' }),
  deleteVideo: (id) => request(`/api/videos/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listCollections: () => request('/api/collections'),
  /**
   * Collections view payload: member counts and preview tiles.
   *
   * <p>Separate from {@link api.listCollections} rather than a flag on it: the two
   * answer different questions, and the plain name list is what the "move to
   * folder" picker needs. This one is only fetched when the collections view is
   * actually opened, so a normal gallery load pays nothing for it.
   */
  listCollectionSummary: () => request('/api/collections/summary'),
  createCollection: (name) => request('/api/collections', { method: 'POST', body: { name } }),
  deleteCollection: (name) => request(`/api/collections/${encodeURIComponent(name)}`, { method: 'DELETE' }),
};

/** Cheap reachability probe used by the settings screen. */
export async function checkHealth({ timeoutMs = 5000 } = {}) {
  try {
    await request('/api/videos', { query: { size: 1 }, timeoutMs });
    return { ok: true, error: null };
  } catch (reason) {
    return { ok: false, error: reason instanceof ApiError ? reason.message : 'Unexpected error' };
  }
}
