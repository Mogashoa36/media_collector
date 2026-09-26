// Tests for the backend integration layer: the API client and its error
// translation.
//
// fetch is stubbed rather than mocked at a library boundary, because the
// contract that matters is "what goes on the wire" — URL, method, body — and
// that is exactly what a fake fetch observes.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { api, ApiError, ERROR_KIND, checkHealth } from '../src/components/video-vault/js/api.js';
import { DEFAULT_API_BASE_URL, setApiBaseUrl } from '../src/components/video-vault/js/config.js';
import { toServerPayload, toSidecar, mergeRecord } from '../src/components/video-vault/js/remote.js';

let fetchMock;

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  };
}

beforeEach(async () => {
  await setApiBaseUrl('http://localhost:8080');
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('api client', () => {
  it('targets the configured base URL and sends JSON', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ id: '1', title: 'T' }, 201));

    await api.createVideo({ title: 'T', url: 'https://e.test/1', platform: 'YouTube' });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:8080/api/videos');
    expect(init.method).toBe('POST');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(init.body)).toEqual({ title: 'T', url: 'https://e.test/1', platform: 'YouTube' });
  });

  it('never sends credentials, so a future cookie auth cannot leak silently', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ content: [] }));
    await api.listVideos();
    expect(fetchMock.mock.calls[0][1].credentials).toBe('omit');
  });

  it('maps 400 to a validation error carrying the field violations', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ message: 'Validation failed', violations: [{ field: 'title', message: 'must not be blank' }] }, 400));

    const error = await api.createVideo({}).catch(e => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error.kind).toBe(ERROR_KIND.VALIDATION);
    expect(error.violations[0].field).toBe('title');
    // The message names the offending field instead of leaking internals.
    expect(error.message).toContain('title');
  });

  it('maps 409 to a conflict without retrying', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ message: 'This video is already saved: X' }, 409));

    const error = await api.createVideo({}).catch(e => e);

    expect(error.kind).toBe(ERROR_KIND.CONFLICT);
    expect(error.status).toBe(409);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    [401, ERROR_KIND.UNAUTHORIZED],
    [403, ERROR_KIND.UNAUTHORIZED],
    [404, ERROR_KIND.NOT_FOUND],
    [500, ERROR_KIND.SERVER],
  ])('maps HTTP %i to the %s kind', async (status, kind) => {
    fetchMock.mockResolvedValue(jsonResponse({ message: 'x' }, status));
    const error = await api.getVideo('missing').catch(e => e);
    expect(error.kind).toBe(kind);
  });

  it('reports an unreachable backend as a network error, not a crash', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const error = await api.listVideos().catch(e => e);

    expect(error.kind).toBe(ERROR_KIND.NETWORK);
    // User-facing wording, not the raw transport error.
    expect(error.message).not.toContain('Failed to fetch');
  });

  it('reports a timeout distinctly from other network failures', async () => {
    const timeout = new Error('timed out');
    timeout.name = 'TimeoutError';
    fetchMock.mockRejectedValue(timeout);

    const error = await api.listVideos().catch(e => e);

    expect(error.kind).toBe(ERROR_KIND.TIMEOUT);
  });

  it('treats an unreadable success body as malformed rather than crashing', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, text: async () => 'not json at all' });
    const error = await api.listVideos().catch(e => e);
    expect(error.kind).toBe(ERROR_KIND.MALFORMED);
  });

  it('returns null for 204 so delete does not try to parse a body', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 204, text: async () => '' });
    await expect(api.deleteVideo('1')).resolves.toBeNull();
  });

  it('unwraps the paginated envelope', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ content: [{ id: 'a' }], totalElements: 1 }));
    const page = await api.listVideos();
    expect(page.content).toHaveLength(1);
  });

  it('uses PATCH for updates because the backend update is partial', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ id: '1' }));
    await api.updateVideo('1', { title: 'new' });
    expect(fetchMock.mock.calls[0][1].method).toBe('PATCH');
  });

  it('escapes ids so a hostile id cannot alter the path', async () => {
    fetchMock.mockResolvedValue(jsonResponse({}));
    await api.getVideo('../api/collections');
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:8080/api/videos/..%2Fapi%2Fcollections');
  });

  it('reports health without throwing when the backend is down', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const health = await checkHealth();
    expect(health.ok).toBe(false);
    expect(health.error).toBeTruthy();
  });
});

describe('api base url configuration', () => {
  it('defaults to localhost', () => {
    expect(DEFAULT_API_BASE_URL).toBe('http://localhost:8080');
  });

  it('trims trailing slashes so paths do not double up', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ content: [] }));
    await setApiBaseUrl('http://example.test:9000/');
    await api.listVideos();
    expect(fetchMock.mock.calls[0][0]).toContain('http://example.test:9000/api/videos');
  });
});

// The extension's record is far richer than the columns the backend models
// (duration, creator, engagement, …). These tests pin the mapping that keeps
// both sides whole: the request carries only what the API accepts, and the
// extra metadata survives locally without ever widening the API contract.
describe('server <-> extension record mapping', () => {
  const rich = {
    id: 'local-1',
    title: 'LoFi',
    url: 'https://e.test/1',
    canonicalUrl: 'https://e.test/1',
    thumbnail: { url: 'https://e.test/t.jpg', width: 640, height: 360 },
    platform: 'YouTube',
    video: { duration: 120 },
    creator: { name: 'Someone' },
    engagement: { views: 10 },
    savedAt: '2026-01-01T00:00:00Z',
    favorite: false,
    collections: ['Music'],
  };

  it('sends only the columns the backend models', () => {
    const payload = toServerPayload(rich);
    expect(Object.keys(payload).sort()).toEqual(['collections', 'platform', 'thumbnail', 'title', 'url']);
    // The thumbnail object collapses to the URL string the column stores.
    expect(payload.thumbnail).toBe('https://e.test/t.jpg');
  });

  it('keeps rich metadata available locally but out of the request', () => {
    const sidecar = toSidecar(rich);
    expect(sidecar.creator).toEqual({ name: 'Someone' });
    expect(sidecar.video).toEqual({ duration: 120 });
    // Server-owned fields must not be duplicated into the sidecar.
    expect(sidecar.title).toBeUndefined();
    expect(sidecar.collections).toBeUndefined();
  });

  it('restores rich metadata, with the server winning on shared fields', () => {
    const merged = mergeRecord(
      { id: 'srv-1', title: 'Server title', url: 'https://e.test/1', platform: 'Vimeo', collections: ['A'] },
      { creator: { name: 'Someone' }, video: { duration: 120 } }
    );
    expect(merged.creator).toEqual({ name: 'Someone' });
    expect(merged.video.duration).toBe(120);
    expect(merged.id).toBe('srv-1');
    // The server is the source of truth for what it stores.
    expect(merged.title).toBe('Server title');
    expect(merged.platform).toBe('Vimeo');
  });

  it('produces a complete record even with no sidecar', () => {
    const merged = mergeRecord({ id: 'srv-2', title: 'T', url: 'u', platform: 'P', collections: [] }, undefined);
    expect(merged.id).toBe('srv-2');
    expect(merged.collections).toEqual([]);
    expect(merged.thumbnail).toBeTruthy();
  });
});
