// Gallery filtering, searching and sorting.
//
// Pure functions over plain arrays: no DOM, no storage, no network. Keeping this
// module pure is what makes the view cheap to re-run on every input event.

/** Lower-cased searchable text for one video. */
function haystack(video = {}) {
  const creator = video.creator || {};
  return [
    video.title,
    video.platform,
    video.url,
    video.description,
    creator.name,
    creator.username,
    ...(video.tags || []),
    ...(video.hashtags || []),
  ]
    .filter((value) => value !== null && value !== undefined && value !== '')
    .map((value) => String(value).toLowerCase());
}

function timestamp(value) {
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function titleOf(video = {}) {
  return String(video.title ?? '');
}

/**
 * Filters by free-text query and view, then sorts.
 *
 * Never mutates the input: callers pass their state array directly and would
 * otherwise have their saved order scrambled by a mere search.
 */
export function filterVideos(videos = [], query = '', view = 'all', sort = 'newest') {
  const normalized = String(query || '').trim().toLowerCase();
  const terms = normalized ? normalized.split(/\s+/) : [];

  const filtered = (videos || []).filter((video) => {
    if (view === 'favorites' && !video.favorite) return false;
    if (!terms.length) return true;
    const text = haystack(video);
    return terms.every((term) => text.some((field) => field.includes(term)));
  });

  const sorted = [...filtered];
  switch (sort) {
    case 'oldest':
      return sorted.sort((a, b) => timestamp(a.savedAt) - timestamp(b.savedAt));
    case 'az':
      return sorted.sort((a, b) => titleOf(a).localeCompare(titleOf(b)));
    case 'favorites':
      return sorted.sort(
        (a, b) => Number(b.favorite) - Number(a.favorite) || timestamp(b.savedAt) - timestamp(a.savedAt),
      );
    default:
      return sorted.sort((a, b) => timestamp(b.savedAt) - timestamp(a.savedAt));
  }
}
