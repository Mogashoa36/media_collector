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

/**
 * Intrinsic pixel size of the stored thumbnail, when the extractor recorded it.
 * `null` means "not measured" — which is different from "small".
 */
export function thumbnailSizeOf(video = {}) {
  const thumbnail = video?.thumbnail;
  if (!thumbnail || typeof thumbnail !== 'object') return null;
  const width = Number(thumbnail.width) || 0;
  const height = Number(thumbnail.height) || 0;
  return width > 0 && height > 0 ? { width, height } : null;
}

// The same preference signals `js/metadata/thumbnailExtractor.js` uses when it
// picks a winner at save time. Reusing them here means the fallback list is
// ranked by the same rules that produced it, instead of by a second opinion.
const LARGE_HINT = /original|full|hd|large|maxres|2160|1440|1280|1920|2x|3x|@2x|@3x/i;
const NOT_A_THUMBNAIL = /avatar|icon|logo|placeholder|pixel|tracking|favicon|emoji|sprite|spinner|banner/i;

/** Higher is a better-looking candidate. Deterministic: ties keep their order. */
function thumbnailPreference(url = '') {
  return LARGE_HINT.test(url) ? 2 : 1;
}

/** Usable as a gallery image at all — a logo or avatar never is. */
function isUsableThumbnail(url) {
  return typeof url === 'string' && Boolean(url) && !NOT_A_THUMBNAIL.test(url);
}

/**
 * Every thumbnail URL this record can offer, best first.
 *
 * `thumbnailExtractor` already verified the primary URL by loading it, so it
 * always leads and is never second-guessed here. The `alternatives` it recorded
 * are kept behind it as fallbacks: a hotlink-protected or since-deleted primary
 * walks down this list instead of dropping straight to the grey placeholder, which
 * is how the gallery ends up showing the best image that is *actually* reachable
 * rather than the largest one on paper. No probing, no downscale, no extra request
 * to decide.
 */
export function thumbnailCandidatesFor(video = {}) {
  const thumbnail = video?.thumbnail;
  const primary = thumbnailUrlOf(video);
  const alternatives = (Array.isArray(thumbnail?.alternatives) ? thumbnail.alternatives : [])
    .filter(isUsableThumbnail)
    .sort((a, b) => thumbnailPreference(b) - thumbnailPreference(a));
  return [primary, ...alternatives].filter((url, index, all) => url && all.indexOf(url) === index);
}

/** Label for a pixel size, e.g. 1920x1080 -> "1080p", 3840x2160 -> "4K". */
function sizeLabel(width, height) {
  // Portrait and square clips advertise their short side: 1080x1920 is 1080p.
  const short = Math.min(width, height);
  if (short >= 2000) return '4K';
  if (short >= 1400) return '1440p';
  if (short >= 1000) return '1080p';
  if (short >= 700) return '720p';
  if (short >= 460) return '480p';
  if (short >= 340) return '360p';
  return '';
}

// Labels a source may legitimately have already written into `video.quality`
// (yt-dlp, SaveFrom, platform adapters). Anything else is ignored rather than
// guessed at.
const EXPLICIT_QUALITY = /^(8k|4k|2160p?|1440p?|1080p?|720p?|480p?|360p?|240p?|144p?|hd|fhd|sd|uhd)$/i;
const EXPLICIT_DIMENSIONS = /^(\d{3,5})\s*[x×]\s*(\d{3,5})$/i;

/** Canonical casing: "4k" -> "4K", "1080P" -> "1080p", "hd" -> "HD". */
function normalizeQualityLabel(token) {
  if (/^\d+k$/i.test(token)) return `${token.slice(0, -1)}K`;
  if (/^\d+[pi]$/i.test(token)) return `${token.slice(0, -1)}p`;
  return token.toUpperCase();
}

/**
 * The resolution badge for a video, or `''` when the record does not know.
 *
 * Reads what is stored — an explicit `video.quality` label, else the measured
 * `video.width`/`video.height` — and returns nothing at all rather than
 * inventing a value, so an unknown quality is simply not badged.
 */
export function qualityLabelFor(video = {}) {
  const declared = String(video?.video?.quality ?? '').trim();
  if (EXPLICIT_QUALITY.test(declared)) return normalizeQualityLabel(declared);
  const dimensions = EXPLICIT_DIMENSIONS.exec(declared);
  if (dimensions) return sizeLabel(Number(dimensions[1]), Number(dimensions[2]));

  const width = Number(video?.video?.width);
  const height = Number(video?.video?.height);
  if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) return sizeLabel(width, height);
  return '';
}

/** The exact stored resolution, for a badge tooltip. Empty when unknown. */
export function resolutionLabelFor(video = {}) {
  const width = Number(video?.video?.width);
  const height = Number(video?.video?.height);
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0 ? `${width}×${height}` : '';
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
