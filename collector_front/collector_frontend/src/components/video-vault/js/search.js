// Gallery filtering, searching, ranking and autocomplete suggestions.
//
// Pure functions over plain arrays: no DOM, no storage, no network. Keeping this
// module pure is what makes the view cheap to re-run on every input event, and it
// lets the tests exercise search behaviour without a browser.
//
// Every field read below is a field the record actually carries (see
// `js/entity/video.js`): title, platform, url, description, creator, tags,
// hashtags, collections. Nothing is invented.

function lower(value) {
  return value === null || value === undefined || value === '' ? null : String(value).toLowerCase();
}

function listOf(value) {
  return Array.isArray(value) ? value : [];
}

/**
 * Every searchable field, lower-cased, one entry per value.
 *
 * A term matches when it is a substring of *any* entry, so a multi-word query
 * ANDs across keywords without needing the whole phrase to be contiguous.
 */
function textFields(video = {}) {
  const creator = video.creator || {};
  return [
    video.title,
    video.platform,
    video.url,
    video.description,
    creator.name,
    creator.username,
    ...listOf(video.tags),
    ...listOf(video.hashtags),
    ...listOf(video.collections),
  ]
    .map(lower)
    .filter(Boolean);
}

/**
 * The fields a *strong* match lives in: what a person sees on the card itself.
 * `description`, `url` and tags are searchable but rank below these.
 */
function coreFields(video = {}) {
  const creator = video.creator || {};
  return [video.title, video.platform, creator.name, creator.username, ...listOf(video.collections)]
    .map(lower)
    .filter(Boolean);
}

function every(fields, terms) {
  return terms.every((term) => fields.some((field) => field.includes(term)));
}

function timestamp(value) {
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function titleOf(video = {}) {
  return String(video.title ?? '');
}

/** Splits a query into lower-cased keywords. An empty query yields no terms. */
export function searchTerms(query = '') {
  return String(query || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * How well a video answers a query — 0 is the best match, 2 the weakest.
 *
 * Deliberately three buckets rather than a weighted score: the ordering is easy
 * to reason about, deterministic, and impossible to drift. A video only reaches
 * this function after passing the AND filter, so every term matches *somewhere*;
 * what the buckets separate is *where* it matched.
 *
 *   0  every term is in the title
 *   1  every term is in a card-visible field (platform, creator, collections)
 *   2  the terms only lined up in description / url / tags
 */
export function relevanceOf(video = {}, terms = []) {
  if (!terms.length) return 0;
  const title = lower(video.title);
  if (title && every([title], terms)) return 0;
  if (every(coreFields(video), terms)) return 1;
  return 2;
}

/**
 * Filters by free-text query and view, then sorts.
 *
 * Sorting is layered, and the user's chosen sort always wins:
 *   1. the selected sort (newest / oldest / A-Z / favorites-first)
 *   2. relevance, so `java spring` puts "Java Spring Boot" above a video that
 *      only mentioned both words in its description
 *   3. newest first, then title, so the order is stable and deterministic
 *
 * Never mutates the input: callers pass their state array directly and would
 * otherwise have their saved order scrambled by a mere search.
 */
export function filterVideos(videos = [], query = '', view = 'all', sort = 'newest') {
  const terms = searchTerms(query);

  const filtered = (videos || []).filter((video) => {
    if (view === 'favorites' && !video.favorite) return false;
    if (!terms.length) return true;
    return every(textFields(video), terms);
  });

  const primary =
    sort === 'oldest'
      ? (a, b) => timestamp(a.savedAt) - timestamp(b.savedAt)
      : sort === 'az'
        ? (a, b) => titleOf(a).localeCompare(titleOf(b))
        : sort === 'favorites'
          ? (a, b) => Number(b.favorite) - Number(a.favorite) || timestamp(b.savedAt) - timestamp(a.savedAt)
          : (a, b) => timestamp(b.savedAt) - timestamp(a.savedAt);

  return [...filtered].sort(
    (a, b) =>
      primary(a, b) ||
      relevanceOf(a, terms) - relevanceOf(b, terms) ||
      timestamp(b.savedAt) - timestamp(a.savedAt) ||
      titleOf(a).localeCompare(titleOf(b)),
  );
}

/**
 * Autocomplete suggestions, drawn only from the videos already in memory.
 *
 * There is no external search engine and no network call: the popup has the
 * whole library loaded, so the list is produced from that array alone.
 * Ordered best-first (relevance, then newest), de-duplicated by title, capped
 * so the dropdown can never grow tall enough to push the gallery off screen.
 */
export function suggestVideos(videos = [], query = '', limit = 8) {
  const terms = searchTerms(query);
  if (!terms.length) return [];

  const ranked = [];
  for (const video of videos || []) {
    if (!every(textFields(video), terms)) continue;
    ranked.push({ video, relevance: relevanceOf(video, terms), savedAt: timestamp(video.savedAt), title: titleOf(video) });
  }
  ranked.sort((a, b) => a.relevance - b.relevance || b.savedAt - a.savedAt || a.title.localeCompare(b.title));

  const seen = new Set();
  const suggestions = [];
  for (const entry of ranked) {
    // Two records of the same video, or one video saved twice, must not both
    // appear in the list.
    const key = entry.title.trim().toLowerCase() || entry.video.id;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    suggestions.push(entry.video);
    if (suggestions.length >= limit) break;
  }
  return suggestions;
}

