// The captured-link lifecycle: what happens to a save the backend could not accept.
//
// A link captured while the server is unreachable is held locally and replayed
// later. The behaviour under test is pre-existing (`remote.js` already
// implemented the queue); these tests pin it so the contract cannot drift, and
// they are what proves the "preserve existing functionality" requirement rather
// than assuming it.
//
// fetch is stubbed at the network boundary because the contract that matters is
// "what the user is told, and what is left in the queue" - exactly what a fake
// fetch can observe.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { setApiBaseUrl } from '../src/components/video-vault/js/config.js';
import {
  createVideo,
  fetchVideos,
  flushPending,
  getPendingSaves,
  discardPending,
} from '../src/components/video-vault/js/remote.js';
import { installMemoryStorage } from './helpers/memoryStorage.mjs';

const storage = installMemoryStorage();

let fetchMock;

const record = (overrides = {}) => ({
  id: 'v1',
  title: 'A captured link',
  url: 'https://example.com/watch?v=1',
  platform: 'YouTube',
  collections: [],
  ...overrides,
});

/** A transport failure: the request never got an answer. */
const offline = () => new TypeError('Failed to fetch');

const jsonResponse = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => JSON.stringify(body),
});

beforeEach(async () => {
  await setApiBaseUrl('http://localhost:8080');
  storage.clear();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('captured links', () => {
  it('goes straight to the backend when the backend is reachable', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ id: 'srv-1', title: 'A captured link' }, 201));

    const result = await createVideo(record());

    expect(result.queued).toBe(false);
    expect(result.video.id).toBe('srv-1');
    expect(await getPendingSaves()).toHaveLength(0);
  });

  it('enters the pending state when the link cannot reach the backend', async () => {
    fetchMock.mockRejectedValue(offline());

    const result = await createVideo(record());

    // The user is told it is pending rather than being shown a false success.
    expect(result.queued).toBe(true);
    const pending = await getPendingSaves();
    expect(pending).toHaveLength(1);
    expect(pending[0].payload.url).toBe('https://example.com/watch?v=1');
  });

  it('leaves the queue empty once a successful save has happened', async () => {
    fetchMock.mockRejectedValue(offline());
    await createVideo(record());
    expect(await getPendingSaves()).toHaveLength(1);

    // Backend comes back; a read replays the queue.
    fetchMock.mockResolvedValue(jsonResponse({ content: [] }, 200));
    await fetchVideos();

    expect(await getPendingSaves()).toHaveLength(0);
  });

  it('replays a queued link once the backend returns', async () => {
    fetchMock.mockRejectedValue(offline());
    await createVideo(record());

    // The backend comes back before the replay is attempted.
    fetchMock.mockResolvedValue(jsonResponse({ id: 'srv-1', title: 'A captured link' }, 201));
    const result = await flushPending();

    expect(result.flushed).toBe(1);
    expect(result.remaining).toBe(0);
    expect(await getPendingSaves()).toHaveLength(0);
  });

  it('keeps an unsaved link queued while the backend is still down', async () => {
    fetchMock.mockRejectedValue(offline());
    await createVideo(record());

    const result = await flushPending();

    // Deliberately NOT cleared. The record only exists in PostgreSQL, so dropping
    // it here would lose the user's video for good; it is retried on the next
    // successful call instead. A refresh does not discard it.
    expect(result.flushed).toBe(0);
    expect(result.remaining).toBe(1);
    expect(await getPendingSaves()).toHaveLength(1);
  });

  it('can be discarded explicitly', async () => {
    fetchMock.mockRejectedValue(offline());
    await createVideo(record({ title: 'keep me' }));
    await createVideo(record({ title: 'drop me', url: 'https://example.com/watch?v=2' }));
    expect(await getPendingSaves()).toHaveLength(2);

    await discardPending(0);

    const remaining = await getPendingSaves();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].record.title).toBe('drop me');
  });

  it('does not queue a save the server actively rejected', async () => {
    // A 400 is a real answer, not a transport failure. Retrying it forever would
    // hide a genuine problem from the user.
    fetchMock.mockResolvedValue(jsonResponse({ message: 'title must not be blank', violations: [] }, 400));

    await expect(createVideo(record())).rejects.toThrow();
    expect(await getPendingSaves()).toHaveLength(0);
  });

  it('replays in the order the links were captured', async () => {
    fetchMock.mockRejectedValue(offline());
    await createVideo(record({ title: 'first', url: 'https://example.com/1' }));
    await createVideo(record({ title: 'second', url: 'https://example.com/2' }));

    const sent = [];
    fetchMock.mockImplementation(async (url, init) => {
      sent.push(JSON.parse(init.body).url);
      return jsonResponse({ id: `srv-${sent.length}` }, 201);
    });

    await flushPending();

    expect(sent).toEqual(['https://example.com/1', 'https://example.com/2']);
  });

  it('renders the cached library instead of an empty gallery when offline', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ content: [{ id: 'a', title: 'Cached', url: 'u', platform: 'YouTube' }] }, 200));
    await fetchVideos();

    fetchMock.mockRejectedValue(offline());
    const offlineVideos = await fetchVideos();

    expect(offlineVideos.map((video) => video.id)).toEqual(['a']);
  });
});
