// Content-discovery behaviour: keyword search, relevance, autocomplete,
// thumbnail quality selection, resolution badges, source grouping and the
// persistent "New" (never viewed) store.
//
// Every function under test is pure or storage-only, so no browser or backend is
// needed — the same import paths the popup uses are imported directly here.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { filterVideos, relevanceOf, searchTerms, suggestVideos } from '../src/components/video-vault/js/search.js';
import {
  qualityLabelFor,
  resolutionLabelFor,
  thumbnailCandidatesFor,
} from '../src/components/video-vault/js/entity/video.js';
import { sourceOptions, totalCount, faviconUrlFor, noteMissingFavicon } from '../src/components/video-vault/js/sources.js';
import { isViewed, markViewed, markUnviewed, viewedAt, viewedIds } from '../src/components/video-vault/js/viewed.js';

// A tiny in-memory `localStorage` so js/viewed.js can be exercised in the node
// environment this project runs Vitest in. The popup relies on the real one
// persisting across a reload; the module only ever goes through get/setItem, so
// this stands in for it faithfully.
class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(key) { return this.map.has(key) ? this.map.get(key) : null; }
  setItem(key, value) { this.map.set(key, String(value)); }
  removeItem(key) { this.map.delete(key); }
  clear() { this.map.clear(); }
}

const storage = new MemoryStorage();
globalThis.localStorage = storage;

const video = (overrides = {}) => ({
  id: 'v1',
  title: '',
  description: '',
  url: '',
  platform: 'YouTube',
  savedAt: '2026-01-01T00:00:00.000Z',
  favorite: false,
  collections: [],
  ...overrides,
});

const library = () => [
  video({ id: 'a', title: 'Java Spring Boot Tutorial', url: 'https://www.youtube.com/watch?v=a', savedAt: '2026-01-01T00:00:00.000Z', collections: ['Java'] }),
  video({ id: 'b', title: 'Angular Spring Boot API', url: 'https://www.youtube.com/watch?v=b', savedAt: '2026-01-02T00:00:00.000Z' }),
  video({ id: 'c', title: 'Java Microservices', url: 'https://www.youtube.com/watch?v=c', savedAt: '2026-01-03T00:00:00.000Z' }),
  video({ id: 'd', title: 'Python Tutorial', url: 'https://vimeo.com/76979871', platform: 'Vimeo', savedAt: '2026-01-04T00:00:00.000Z' }),
];

describe('keyword search', () => {
  it('splits a query into case-insensitive keywords', () => {
    expect(searchTerms('  Java   SPRING boot ')).toEqual(['java', 'spring', 'boot']);
    expect(searchTerms('')).toEqual([]);
    expect(searchTerms('   ')).toEqual([]);
  });

  it('ANDs across keywords rather than matching the exact phrase', () => {
    const titles = filterVideos(library(), 'java spring', 'all', 'newest').map((item) => item.title);
    expect(titles).toContain('Java Spring Boot Tutorial');
    expect(titles).not.toContain('Python Tutorial');
  });

  it('treats java, JAVA and Java identically', () => {
    const lower = filterVideos(library(), 'java spring', 'all', 'newest');
    const upper = filterVideos(library(), 'JAVA SPRING', 'all', 'newest');
    expect(upper.map((item) => item.id)).toEqual(lower.map((item) => item.id));
  });

  it('matches on description, platform and collection too', () => {
    expect(filterVideos([video({ id: 'x', title: 'Clip', description: 'a networking primer' })], 'networking')).toHaveLength(1);
    expect(filterVideos(library(), 'vimeo').map((item) => item.id)).toEqual(['d']);
    // "Trading" exists only as a collection name, so this can only match there.
    const collected = library().map((item) => ({ ...item, collections: item.id === 'd' ? ['Trading'] : [] }));
    expect(filterVideos(collected, 'trading').map((item) => item.id)).toEqual(['d']);
  });

  it('never mutates the array it was given', () => {
    const input = library();
    const before = input.map((item) => item.id);
    filterVideos(input, 'java', 'all', 'az');
    expect(input.map((item) => item.id)).toEqual(before);
  });
});

describe('sorting and relevance', () => {
  it('defaults to newest first', () => {
    expect(filterVideos(library(), '', 'all', 'newest').map((item) => item.id)).toEqual(['d', 'c', 'b', 'a']);
  });

  it('honours a manual sort choice', () => {
    expect(filterVideos(library(), '', 'all', 'oldest').map((item) => item.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(filterVideos(library(), '', 'all', 'az').map((item) => item.title)).toEqual([
      'Angular Spring Boot API',
      'Java Microservices',
      'Java Spring Boot Tutorial',
      'Python Tutorial',
    ]);
  });

  it('keeps the chosen sort as the primary key, so manual sort is never broken', () => {
    // A-Z stays A-Z even though relevance would prefer the "Java Spring Boot" title.
    expect(filterVideos(library(), 'spring', 'all', 'az').map((item) => item.title)).toEqual([
      'Angular Spring Boot API',
      'Java Spring Boot Tutorial',
    ]);
  });

  it('ranks a title containing every keyword above one matching fewer', () => {
    // "oldest" is the only sort where relevance can decide the order at all, and
    // it must still put the full-title match first.
    expect(filterVideos(library(), 'java spring', 'all', 'oldest')[0].title).toBe('Java Spring Boot Tutorial');
  });

  it('scores three deterministic relevance buckets', () => {
    const terms = ['java', 'spring'];
    expect(relevanceOf(video({ title: 'Java Spring Boot' }), terms)).toBe(0);
    expect(relevanceOf(video({ title: 'Boot', platform: 'Java Spring' }), terms)).toBe(1);
    expect(relevanceOf(video({ title: 'Boot', description: 'java spring notes' }), terms)).toBe(2);
    expect(relevanceOf(video({ title: 'Java Spring Boot' }), [])).toBe(0);
  });

  it('still applies the favorites view filter', () => {
    const withFavorites = library().map((item) => ({ ...item, favorite: item.id === 'c' }));
    expect(filterVideos(withFavorites, '', 'favorites', 'newest').map((item) => item.id)).toEqual(['c']);
  });
});

describe('autocomplete suggestions', () => {
  it('suggests matching saved videos and nothing else', () => {
    expect(suggestVideos(library(), 'java').map((item) => item.title)).toContain('Java Spring Boot Tutorial');
    expect(suggestVideos(library(), 'python').map((item) => item.id)).toEqual(['d']);
  });

  it('is empty for an empty query and never exceeds the limit', () => {
    expect(suggestVideos(library(), '')).toEqual([]);
    const many = Array.from({ length: 30 }, (_, index) => video({ id: `x${index}`, title: `Net tutorial ${index}` }));
    expect(suggestVideos(many, 'net', 8)).toHaveLength(8);
  });

  it('de-duplicates repeated titles', () => {
    expect(suggestVideos([video({ id: '1', title: 'Net' }), video({ id: '2', title: 'net' })], 'net')).toHaveLength(1);
  });

  it('orders the strongest title match first', () => {
    expect(suggestVideos(library(), 'java spring')[0].title).toBe('Java Spring Boot Tutorial');
  });
});


describe('thumbnail quality', () => {
  it('leads with the verified primary thumbnail', () => {
    const stored = {
      url: 'https://img.example/primary.jpg',
      width: 1280,
      height: 720,
      alternatives: ['https://img.example/other.jpg'],
    };
    expect(thumbnailCandidatesFor({ thumbnail: stored })).toEqual([
      'https://img.example/primary.jpg',
      'https://img.example/other.jpg',
    ]);
  });

  it('ranks a larger-looking alternative ahead of a smaller one', () => {
    const stored = {
      url: 'https://img.example/primary.jpg',
      alternatives: ['https://img.example/small.jpg', 'https://img.example/maxres.jpg'],
    };
    expect(thumbnailCandidatesFor({ thumbnail: stored })[1]).toBe('https://img.example/maxres.jpg');
  });

  it('never offers a logo or an avatar as a fallback', () => {
    const stored = {
      url: 'https://img.example/primary.jpg',
      alternatives: ['https://img.example/logo.png', 'https://img.example/real.jpg'],
    };
    expect(thumbnailCandidatesFor({ thumbnail: stored })).not.toContain('https://img.example/logo.png');
  });

  it('falls back to the alternative when there is no primary, and to nothing when there is no thumbnail', () => {
    expect(thumbnailCandidatesFor({ thumbnail: { url: '', alternatives: ['https://img.example/a.jpg'] } })).toEqual([
      'https://img.example/a.jpg',
    ]);
    expect(thumbnailCandidatesFor({})).toEqual([]);
    expect(thumbnailCandidatesFor({ thumbnail: 'https://img.example/flat.jpg' })).toEqual(['https://img.example/flat.jpg']);
  });
});

describe('quality detection', () => {
  const size = (width, height) => ({ video: { width, height } });

  it('derives the label from the stored resolution', () => {
    expect(qualityLabelFor(size(1920, 1080))).toBe('1080p');
    expect(qualityLabelFor(size(1280, 720))).toBe('720p');
    expect(qualityLabelFor(size(3840, 2160))).toBe('4K');
    expect(qualityLabelFor(size(2560, 1440))).toBe('1440p');
    expect(qualityLabelFor(size(854, 480))).toBe('480p');
    expect(qualityLabelFor(size(640, 360))).toBe('360p');
  });

  it('uses the short side so a vertical clip is not mislabelled', () => {
    expect(qualityLabelFor(size(1080, 1920))).toBe('1080p');
  });

  it('reads a quality label a provider already stored', () => {
    expect(qualityLabelFor({ video: { quality: '1080p' } })).toBe('1080p');
    expect(qualityLabelFor({ video: { quality: '4k' } })).toBe('4K');
    expect(qualityLabelFor({ video: { quality: '1920x1080' } })).toBe('1080p');
  });

  it('normalises the casing of a stored label', () => {
    expect(qualityLabelFor({ video: { quality: '1080P' } })).toBe('1080p');
    expect(qualityLabelFor({ video: { quality: '4K' } })).toBe('4K');
    expect(qualityLabelFor({ video: { quality: 'hd' } })).toBe('HD');
  });

  it('returns nothing rather than guessing when quality is unknown', () => {
    expect(qualityLabelFor({})).toBe('');
    expect(qualityLabelFor({ video: {} })).toBe('');
    expect(qualityLabelFor(size(0, 0))).toBe('');
    expect(qualityLabelFor({ video: { quality: 'some codec note' } })).toBe('');
    expect(resolutionLabelFor({ video: { width: null, height: null } })).toBe('');
  });

  it('exposes the exact stored resolution for a tooltip', () => {
    expect(resolutionLabelFor(size(1920, 1080))).toBe('1920×1080');
  });
});

describe('source picker model', () => {
  it('groups by host and counts from the real data', () => {
    const options = sourceOptions([
      video({ url: 'https://www.youtube.com/watch?v=a' }),
      video({ url: 'https://youtu.be/b' }),
      video({ url: 'https://vimeo.com/1' }),
    ]);
    expect(options.map((option) => [option.key, option.count])).toEqual([
      ['vimeo.com', 1],
      ['youtu.be', 1],
      ['youtube.com', 1],
    ]);
    expect(totalCount(options)).toBe(3);
  });

  it('uses a friendly platform name only when it is unambiguous', () => {
    // Two hosts both resolve to "YouTube", so both keep their hostname: they are
    // genuinely different filters.
    const ambiguous = sourceOptions([
      video({ url: 'https://www.youtube.com/watch?v=a' }),
      video({ url: 'https://youtu.be/b' }),
    ]);
    expect(ambiguous.map((option) => option.label)).toEqual(['youtu.be', 'youtube.com']);

    // One host for the platform: the friendly name is unambiguous.
    const clear = sourceOptions([video({ url: 'https://www.youtube.com/watch?v=a' })]);
    expect(clear[0].label).toBe('YouTube');
  });

  it('asks the site itself for its icon, and never a non-host', () => {
    expect(faviconUrlFor('youtube.com')).toBe('https://youtube.com/favicon.ico');
    expect(faviconUrlFor('Other')).toBe('');
    expect(faviconUrlFor('')).toBe('');
  });

  it('stops asking for an icon a host does not have', () => {
    expect(faviconUrlFor('noicons.example')).toBe('https://noicons.example/favicon.ico');
    noteMissingFavicon('noicons.example');
    expect(faviconUrlFor('noicons.example')).toBe('');
  });
});

describe('viewed state (the New badge)', () => {
  beforeEach(() => storage.clear());
  afterEach(() => storage.clear());

  it('treats a never-opened video as New and stops once it is opened', () => {
    expect(isViewed('a')).toBe(false);
    markViewed('a');
    expect(isViewed('a')).toBe(true);
    expect(viewedAt('a')).toBeGreaterThan(0);
    expect([...viewedIds()]).toEqual(['a']);
    markUnviewed('a');
    expect(isViewed('a')).toBe(false);
  });

  it('survives a reload because it is written to storage, not just memory', () => {
    markViewed('persisted');
    expect(JSON.parse(storage.getItem('videovault_viewed_videos'))).toHaveProperty('persisted');
  });

  it('ignores a re-open instead of moving the first-viewed timestamp', () => {
    markViewed('a');
    const first = viewedAt('a');
    markViewed('a');
    expect(viewedAt('a')).toBe(first);
  });
});

