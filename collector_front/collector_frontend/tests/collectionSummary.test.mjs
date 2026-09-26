// Collection cards: preview thumbnails and the New badge.
//
// "New" is proved here against the real `js/viewed.js` store rather than a hand
// rolled set, because the whole point of the feature is that a collection and its
// videos read from ONE source of truth. A test that stubbed the store would pass
// even if the popup had started tracking views somewhere else.
import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildCollectionCards,
  newCountForCollection,
  membersOf,
  previewTilesFor,
  refreshNewCounts,
} from '../src/components/video-vault/js/collections/summary.js';
import { markViewed, markUnviewed, viewedIds } from '../src/components/video-vault/js/viewed.js';
import { installMemoryStorage } from './helpers/memoryStorage.mjs';

installMemoryStorage();

const record = (id, collections, extra = {}) => ({
  id,
  title: `Video ${id}`,
  savedAt: '2026-01-01T00:00:00.000Z',
  collections,
  ...extra,
});

const IDS = ['a', 'b', 'c', 'd', 'e', 'lonely', 'recent'];

beforeEach(() => {
  // viewed.js keeps an in-memory mirror once read, so marking each id unviewed
  // gives every test a clean slate without reaching into its internals.
  localStorage.clear();
  IDS.forEach((id) => markUnviewed(id));
});

describe('collection New counts', () => {
  it('counts members that have never been opened', () => {
    const videos = [record('a', ['Cats']), record('b', ['Cats'])];

    expect(newCountForCollection('Cats', videos, viewedIds())).toBe(2);
  });

  it('does not count a member that has been opened', () => {
    const videos = [record('a', ['Cats']), record('b', ['Cats'])];
    markViewed('a');

    expect(newCountForCollection('Cats', videos, viewedIds())).toBe(1);
  });

  it('ignores videos filed elsewhere', () => {
    const videos = [record('a', ['Dogs']), record('b', ['Dogs'])];

    expect(newCountForCollection('Cats', videos, viewedIds())).toBe(0);
  });

  it('accepts a Set as well as the store itself', () => {
    const videos = [record('a', ['Cats']), record('b', ['Cats'])];

    expect(newCountForCollection('Cats', videos, new Set(['a']))).toBe(1);
  });

  it('drops to zero once every member has been opened', () => {
    const videos = [record('a', ['Cats']), record('b', ['Cats'])];
    markViewed('a');
    expect(newCountForCollection('Cats', videos, viewedIds())).toBe(1);

    markViewed('b');
    expect(newCountForCollection('Cats', videos, viewedIds())).toBe(0);
  });

  it('builds cards whose New state follows the same rule', () => {
    const videos = [record('a', ['Cats']), record('b', ['Cats']), record('c', ['Dogs'])];
    markViewed('a');

    const cards = buildCollectionCards(
      [{ name: 'Cats', videoCount: 2 }, { name: 'Dogs', videoCount: 1 }],
      videos,
      viewedIds(),
    );

    expect(cards.find((card) => card.name === 'Cats')).toMatchObject({ newCount: 1, isNew: true });
    expect(cards.find((card) => card.name === 'Dogs')).toMatchObject({ newCount: 1, isNew: true });

    // Opening the last unread Cats video clears that card's badge entirely.
    markViewed('b');
    const updated = refreshNewCounts(cards, videos, viewedIds());
    expect(updated.find((card) => card.name === 'Cats')).toMatchObject({ newCount: 0, isNew: false });
    // ...and leaves the other collection alone.
    expect(updated.find((card) => card.name === 'Dogs')).toMatchObject({ newCount: 1, isNew: true });
  });

  it('never reads "recently saved" as New', () => {
    // Saved just now, but already opened: a fresh timestamp must not resurrect the
    // badge. This is the distinction the brief calls out explicitly.
    const videos = [record('recent', ['Cats'], { savedAt: new Date().toISOString() })];
    markViewed('recent');

    expect(newCountForCollection('Cats', videos, viewedIds())).toBe(0);
  });
});

describe('collection previews', () => {
  it('shows the two most recently saved members, newest first', () => {
    const videos = [
      record('old', ['Cats'], { savedAt: '2026-01-01T00:00:00.000Z' }),
      record('newest', ['Cats'], { savedAt: '2026-03-01T00:00:00.000Z' }),
      record('middle', ['Cats'], { savedAt: '2026-02-01T00:00:00.000Z' }),
    ];
    const summary = {
      name: 'Cats',
      previews: [
        { videoId: 'newest', thumbnail: 'newest.jpg' },
        { videoId: 'middle', thumbnail: 'middle.jpg' },
      ],
    };

    const tiles = previewTilesFor(summary, videos);

    expect(tiles.map((tile) => tile.videoId)).toEqual(['newest', 'middle']);
    expect(tiles[0].src).toBe('newest.jpg');
  });

  it('shows one tile when the collection holds one video', () => {
    const videos = [record('only', ['Cats'])];
    const summary = { name: 'Cats', previews: [{ videoId: 'only', thumbnail: 'only.jpg' }] };

    expect(previewTilesFor(summary, videos)).toHaveLength(1);
  });

  it('never shows more than two tiles', () => {
    const summary = {
      name: 'Cats',
      previews: [
        { videoId: '1', thumbnail: '1.jpg' },
        { videoId: '2', thumbnail: '2.jpg' },
        { videoId: '3', thumbnail: '3.jpg' },
      ],
    };

    expect(previewTilesFor(summary, [])).toHaveLength(2);
  });

  it('prefers the highest-quality local candidate over the stored URL', () => {
    // The local record carries the extractor's ranked alternatives; the server only
    // holds one URL. Quality wins, and the next best rides along as a fallback so a
    // hotlink-blocked primary still shows something.
    const videos = [
      record('a', ['Cats'], {
        thumbnail: {
          url: 'https://cdn.test/maxres.jpg',
          alternatives: ['https://cdn.test/sd.jpg', 'https://cdn.test/hq.jpg'],
        },
      }),
    ];
    const summary = { name: 'Cats', previews: [{ videoId: 'a', thumbnail: 'https://cdn.test/low.jpg' }] };

    const [tile] = previewTilesFor(summary, videos);

    expect(tile.src).toBe('https://cdn.test/maxres.jpg');
    expect(tile.fallback).toBe('https://cdn.test/sd.jpg');
  });

  it('falls back to the server thumbnail when the record is not loaded', () => {
    const summary = { name: 'Cats', previews: [{ videoId: 'ghost', thumbnail: 'server.jpg' }] };

    expect(previewTilesFor(summary, [])[0].src).toBe('server.jpg');
  });

  it('derives previews from the local library when the server sent none', () => {
    const videos = [
      record('a', ['Cats'], { savedAt: '2026-01-01T00:00:00.000Z' }),
      record('b', ['Cats'], { savedAt: '2026-02-01T00:00:00.000Z' }),
    ];

    const tiles = previewTilesFor({ name: 'Cats', previews: [] }, videos);

    expect(tiles.map((tile) => tile.videoId)).toEqual(['b', 'a']);
  });

  it('orders local members newest first', () => {
    const videos = [
      record('a', ['Cats'], { savedAt: '2026-01-01T00:00:00.000Z' }),
      record('b', ['Cats'], { savedAt: '2026-02-01T00:00:00.000Z' }),
      record('lonely', ['Dogs']),
    ];

    expect(membersOf('Cats', videos).map((video) => video.id)).toEqual(['b', 'a']);
  });

  it('reports the server member count even when the library is partial', () => {
    const cards = buildCollectionCards([{ name: 'Cats', videoCount: 42, previews: [] }], [record('a', ['Cats'])], viewedIds());

    expect(cards[0].videoCount).toBe(42);
  });

  it('falls back to the local count when the server sent none', () => {
    const cards = buildCollectionCards([{ name: 'Cats' }], [record('a', ['Cats']), record('b', ['Cats'])], viewedIds());

    expect(cards[0].videoCount).toBe(2);
  });
});
