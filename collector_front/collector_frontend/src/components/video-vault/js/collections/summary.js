// Builds the collection cards: preview thumbnails and a New badge.
//
// Pure functions over plain arrays plus the viewer's existing state - no DOM, no
// network, no second tracking store. Everything here is a projection of data the
// popup already holds, which is what keeps the collections view cheap: it adds no
// request of its own and downloads no video bytes.
//
// Two rules deserve stating outright, because both look like bugs otherwise:
//
//   * "New" means NEVER VIEWED, not recently saved. It is counted by asking
//     `js/viewed.js` - the same store the per-card badge already uses - so a
//     collection's count and its videos' badges can never disagree. There is no
//     second source of truth, and no notion of a "seen since" window.
//
//   * A preview shows the *highest-quality* thumbnail available. The server stores
//     one URL per video, but the local record also carries the extractor's ranked
//     `alternatives`, so the local best candidate wins when it exists and the
//     server URL is the fallback. Nothing is downscaled, no `srcset` is invented
//     and no extra request is made to decide - the browser is simply handed the
//     best image that is already known to be reachable.

import { thumbnailCandidatesFor } from '../entity/video.js';

/** Tiles per preview, matching the server's `CollectionPreview.MAX_PREVIEWS`. */
export const PREVIEW_TILES = 2;

function belongsTo(video, name) {
  return Array.isArray(video?.collections) && video.collections.includes(name);
}

/**
 * How many of a collection's members have never been opened.
 *
 * <p>Counted from the loaded library rather than the server summary because view
 * state is per-device (see `js/viewed.js`) and the server has no way to know it.
 * A member missing from the local library cannot be counted as New, which is the
 * safe direction: the badge under-reports rather than claims unread videos the
 * viewer has in fact watched.
 *
 * @param {string} name collection name
 * @param {Array}  videos the loaded library
 * @param {Set|object} viewed ids the viewer has already opened
 */
export function newCountForCollection(name, videos = [], viewed) {
  const isViewed = typeof viewed === 'function' ? viewed : (id) => Boolean(viewed && (viewed instanceof Set ? viewed.has(id) : viewed[id]));
  return (videos || []).filter((video) => belongsTo(video, name) && !isViewed(video.id)).length;
}

/** Members of a collection, newest first. */
export function membersOf(name, videos = []) {
  return (videos || [])
    .filter((video) => belongsTo(video, name))
    .sort((a, b) => new Date(b.savedAt || 0).getTime() - new Date(a.savedAt || 0).getTime());
}

/**
 * Preview tiles for one collection, newest member first.
 *
 * <p>Order comes from the server summary, which is already sorted newest-first;
 * the local library is only consulted to upgrade a thumbnail URL. If the server
 * sent no previews the local members are used, so the card still draws while
 * offline from the cached library.
 */
export function previewTilesFor(summary = {}, videos = []) {
  const byId = new Map((videos || []).map((video) => [String(video.id), video]));
  const serverPreviews = Array.isArray(summary.previews) ? summary.previews : [];

  const source = serverPreviews.length
    ? serverPreviews.map((preview) => ({ videoId: preview.videoId, thumbnail: preview.thumbnail }))
    : membersOf(summary.name, videos)
        .slice(0, PREVIEW_TILES)
        .map((video) => ({ videoId: video.id, thumbnail: null }));

  return source.slice(0, PREVIEW_TILES).map((preview) => {
    const local = byId.get(String(preview.videoId));
    const candidates = local ? thumbnailCandidatesFor(local) : [];
    return {
      videoId: preview.videoId,
      // Highest-quality known URL first, with the next best as a hotlink fallback.
      src: candidates[0] || preview.thumbnail || '',
      fallback: candidates[1] || '',
      title: local?.title || '',
    };
  });
}

/**
 * One card per collection: name, member count, preview tiles and New state.
 *
 * <p>`videoCount` prefers the server's number, which counts every member even if
 * the local library is a partial cache, and falls back to what is loaded.
 */
export function buildCollectionCards(summaries = [], videos = [], viewed) {
  return (summaries || []).map((summary) => {
    const newCount = newCountForCollection(summary.name, videos, viewed);
    const localMembers = membersOf(summary.name, videos).length;
    return {
      name: summary.name,
      videoCount: Number(summary.videoCount ?? localMembers),
      newCount,
      isNew: newCount > 0,
      previews: previewTilesFor(summary, videos),
    };
  });
}

/**
 * Recomputes just the New counts against a live view of the library.
 *
 * <p>Used to refresh the badges the instant a video is opened, without a refetch:
 * the video list has not changed, only what counts as viewed.
 */
export function refreshNewCounts(cards = [], videos = [], viewed) {
  return (cards || []).map((card) => {
    const newCount = newCountForCollection(card.name, videos, viewed);
    return { ...card, newCount, isNew: newCount > 0 };
  });
}
