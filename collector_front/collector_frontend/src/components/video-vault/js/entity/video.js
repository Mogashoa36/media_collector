// Canonical VideoVault video shape.
//
// The same record is produced by three code paths — metadata extraction, the
// Browse platform adapters, and records already sitting in storage — so the
// normalisation rules live here once instead of being re-implemented per caller.

import { makeId } from '../utils.js';

/** Empty thumbnail descriptor; the gallery falls back to a generated placeholder. */
export function emptyThumbnail(url = '') {
  return {
    url,
    width: null,
    height: null,
    format: '',
    quality: '',
    source: '',
    alternatives: [],
  };
}

/** Reads the thumbnail URL regardless of whether it is stored as a string or an object. */
export function thumbnailUrlOf(video = {}) {
  const thumbnail = video?.thumbnail;
  return typeof thumbnail === 'object' && thumbnail ? thumbnail.url || '' : thumbnail || '';
}

function videoDetails(video) {
  const base = video.video || {};
  // Faithful to the previous implementation: a record that carries a nested
  // `video` block takes its duration from there, flat records from the top level.
  const duration = video.video ? (base.duration ?? null) : (video.duration ?? null);
  return {
    duration,
    width: base.width ?? null,
    height: base.height ?? null,
    aspectRatio: base.aspectRatio ?? null,
    format: base.format || '',
    mimeType: base.mimeType || '',
    quality: base.quality || '',
    frameRate: base.frameRate ?? null,
    bitrate: base.bitrate ?? null,
    contentUrl: video.contentUrl || base.contentUrl || '',
  };
}

/**
 * Returns a complete, self-consistent video record.
 *
 * Accepts both the modern nested shape and the older flat records still present
 * in users' storage, and back-fills every field the gallery and the
 * recommendation engine rely on. Never throws, and never returns a shared object
 * (the defaults are rebuilt per call) so callers cannot corrupt each other's
 * state by mutating a nested object.
 */
export function normalizeVideo(video = {}) {
  const now = new Date().toISOString();
  return {
    id: video.id || makeId(),
    title: video.title || '',
    description: video.description || '',
    url: video.url || '',
    contentUrl: video.contentUrl || video.video?.contentUrl || '',
    downloadUrl: video.downloadUrl || '',
    canonicalUrl: video.canonicalUrl || video.url || '',
    pageUrl: video.pageUrl || video.url || '',
    platform: video.platform || 'Other',
    domain: video.domain || '',
    videoId: video.videoId || '',
    creator: video.creator || { name: '', username: '', profileUrl: '' },
    video: videoDetails(video),
    thumbnail:
      video.thumbnailData ||
      (typeof video.thumbnail === 'object' && video.thumbnail
        ? video.thumbnail
        : emptyThumbnail(video.thumbnail || '')),
    engagement: video.engagement || { views: null, likes: null, comments: null, shares: null },
    publication: video.publication || { publishedAt: null },
    tags: video.tags || [],
    hashtags: video.hashtags || [],
    categories: video.categories || [],
    savedAt: video.savedAt || now,
    updatedAt: video.updatedAt || now,
    favorite: Boolean(video.favorite),
    collections: video.collections || [],
    metadata: video.metadata || { extractionMethod: [], extractionSuccess: true },
  };
}

/**
 * Stable identity used for duplicate detection and display de-duplication:
 * canonical URL, then page URL, then `platform:id`, then the record id.
 */
export function videoKey(video = {}) {
  return (
    video.canonicalUrl ||
    video.url ||
    (video.videoId ? `${video.platform}:${video.videoId}` : '') ||
    video.id ||
    ''
  );
}
