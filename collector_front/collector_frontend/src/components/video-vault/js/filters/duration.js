// Minimum-duration filtering for the gallery.
//
// Pure functions over plain arrays - no DOM, no storage, no network - matching the
// shape of `js/search.js`, so the rule is testable on its own and cheap enough to
// re-run on every render.
//
// Why client-side: duration is not part of the `videos` table. The server stores
// id/title/url/thumbnail/platform/savedAt/favorite/collections, and the richer
// fields (duration, creator, tags) live in a per-record sidecar merged back over
// the server fields at read time. Filtering on the server would mean widening the
// schema and the API contract for a value most rows do not even carry; filtering
// here costs one pass over records that are already in memory and downloads
// nothing.
//
// Quality note: this filters *which* videos are listed. It never touches a
// thumbnail, never re-encodes, and never substitutes a lower-quality asset for a
// higher-quality one.

/**
 * Shortest video the gallery will show, in seconds.
 *
 * <p>The boundary is inclusive: a video of exactly this length is kept, one second
 * shorter is dropped. 58s is therefore excluded and 59s is included.
 *
 * <p>Chosen to keep genuine clips while dropping the sub-minute scraps (stingers,
 * loops, accidental taps) that otherwise dominate a fast-save library.
 */
export const MIN_DURATION_SECONDS = 59;

/**
 * Duration in seconds, or `null` when the record does not know one.
 *
 * <p>Accepts both record shapes the extension has ever produced: the modern nested
 * `video.duration` and the older flat `duration`. `0` is a real value (a video can
 * legitimately report none), so only a missing or unparseable field yields `null`.
 */
export function durationOf(video = {}) {
  const nested = video?.video?.duration;
  const flat = video?.duration;
  const value = nested === null || nested === undefined ? flat : nested;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

/**
 * True when a video is long enough to show, or when its length is simply unknown.
 *
 * <p>Unknown durations are <b>kept</b>. Silently hiding every record whose duration
 * the extractor failed to read would empty the gallery of exactly the videos most
 * likely to be interesting, and "we could not measure it" is not the same claim as
 * "it is too short".
 */
export function meetsMinimumDuration(video, minimum = MIN_DURATION_SECONDS) {
  const seconds = durationOf(video);
  if (seconds === null) return true;
  return seconds >= minimum;
}

/** Keeps only the videos that are long enough. Never mutates the input. */
export function filterByDuration(videos = [], minimum = MIN_DURATION_SECONDS) {
  return (videos || []).filter((video) => meetsMinimumDuration(video, minimum));
}
