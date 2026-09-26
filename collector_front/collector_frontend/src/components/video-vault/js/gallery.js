import { escapeHtml, formatDate, formatDuration, placeholderThumbnail } from './utils.js';
import { qualityLabelFor, resolutionLabelFor, thumbnailCandidatesFor } from './entity/video.js';

// Renders the video grid.
//
// Card anatomy, top to bottom:
//
//   +---------------------------+
//   | [o New]            [1080p] |  <- badge bar: one flex row, cannot collide
//   |                           |
//   |        THUMBNAIL          |  <- ~70% of the card's area
//   |                   12:34   |
//   +---------------------------+
//   | Title                     |
//   | YouTube - Sep 4, 2026     |
//   | [v Download]         (Y) * |
//   +---------------------------+
//
// The badge bar and the thumbnail foot are both flex rows with their ends pinned
// apart, so "New" and the resolution badge can never overlap each other, the
// selection checkbox, the favourite button or the download control, at any card
// width. Favourites and download live in the content row rather than on top of
// the image, which is what keeps the thumbnail unobstructed and the card honest
// about where its actions are.
//
// Performance/behaviour notes:
//  * images are lazy, async-decoded and carry intrinsic dimensions so the grid
//    does not reflow as thumbnails arrive;
//  * a single delegated click listener is attached to the grid instead of one
//    per card, so re-rendering a large library does not create thousands of
//    listeners.

/** Badge for an unviewed video. Omitted entirely once the video has been opened. */
function newBadgeHtml() {
  return (
    `<span class="new-badge" title="You have not opened this video yet">` +
    `<span class="new-badge-dot" aria-hidden="true"></span>New</span>`
  );
}

/** Resolution badge. Empty when the record carries no usable resolution. */
function qualityBadgeHtml(video) {
  const label = qualityLabelFor(video);
  if (!label) return '';
  const exact = resolutionLabelFor(video);
  const hint = exact ? `${exact} - from the saved video metadata` : 'From the saved video metadata';
  return `<span class="quality-badge" title="${escapeHtml(hint)}">${escapeHtml(label)}</span>`;
}

/**
 * The thumbnail `<img>`.
 *
 * `src` is the best URL the record has; the extractor's other candidates ride
 * along in `data-alt` (newline separated) so a hotlink-blocked or deleted image
 * walks down to the next best real thumbnail instead of straight to the grey
 * placeholder. Nothing is downscaled and no `srcset` is invented: the browser is
 * simply left to render the highest-quality image it was handed.
 */
function thumbnailHtml(video) {
  const candidates = thumbnailCandidatesFor(video);
  const stored = typeof video.thumbnail === 'object' && video.thumbnail ? video.thumbnail : null;
  // Real intrinsic size when the extractor measured it, 16:9 otherwise. Either
  // way the box is sized by CSS, so this only removes layout shift.
  const width = Number(stored?.width) > 0 ? Number(stored.width) : 1280;
  const height = Number(stored?.height) > 0 ? Number(stored.height) : 720;
  const src = candidates[0] || placeholderThumbnail();
  const fallbacks = candidates.slice(1, 3);
  return (
    `<img src="${escapeHtml(src)}" alt="" loading="lazy" decoding="async"` +
    `${candidates.length ? ' data-thumb="1"' : ''} width="${width}" height="${height}"` +
    `${fallbacks.length ? ` data-alt="${escapeHtml(fallbacks.join('\n'))}"` : ''}>`
  );
}

function cardHtml(video, { downloadable, isNew }) {
  const duration = video.video?.duration;
  return (
    `<article class="video-card" data-id="${escapeHtml(video.id)}">` +
    `<div class="thumbnail-wrap">` +
    thumbnailHtml(video) +
    `<div class="thumb-badges">${isNew ? newBadgeHtml() : '<span></span>'}${qualityBadgeHtml(video)}</div>` +
    `<div class="play-overlay">▶</div>` +
    `<div class="thumb-foot">` +
    `<label class="card-select"><input type="checkbox" data-action="select"` +
    ` aria-label="Select ${escapeHtml(video.title)}"><span></span></label>` +
    `${duration ? `<span class="duration-badge">${formatDuration(duration)}</span>` : '<span></span>'}` +
    `</div></div>` +
    `<div class="card-content">` +
    `<div class="card-title">${escapeHtml(video.title)}</div>` +
    `<div class="card-meta"><span class="platform-dot"></span><span class="card-platform">${escapeHtml(video.platform)}</span>` +
    `<span class="card-sep">•</span><span class="card-date">${formatDate(video.savedAt)}</span></div>` +
    `<div class="card-actions">` +
    `${downloadable ? '<button class="card-download" data-action="download" title="Download this video"><span class="download-glyph" aria-hidden="true">⬇</span><span class="download-label">Download</span></button>' : ''}` +
    `<button class="card-favorite ${video.favorite ? 'is-favorite' : ''}" data-action="favorite"` +
    ` aria-pressed="${video.favorite ? 'true' : 'false'}"` +
    ` title="${video.favorite ? 'Remove from favorites' : 'Add to favorites'}"` +
    ` aria-label="${video.favorite ? 'Remove from favorites' : 'Add to favorites'}">${video.favorite ? '♥' : '♡'}</button>` +
    `<button class="more-button" data-action="details" aria-label="More options for ${escapeHtml(video.title)}">•••</button>` +
    `</div></div></article>`
  );
}


function emptyHtml(hasSearch) {
  if (hasSearch) {
    return (
      `<div class="empty-state"><div class="empty-art"><span></span><i></i><b></i></div>` +
      `<h2>No videos found</h2><p>Try a different search or clear your filters.</p></div>`
    );
  }
  return (
    `<div class="empty-state"><div class="empty-art"><span></span><i></i><b></i></div>` +
    `<h2>Your gallery is empty</h2><p>Save videos while browsing and they'll appear here.</p>` +
    `<button class="empty-save" data-action="save">Save Current Video</button></div>`
  );
}

export function renderGallery(gallery, videos = [], handlers = {}) {
  if (!gallery) return;

  if (!videos.length) {
    gallery.innerHTML = emptyHtml(Boolean(handlers.hasSearch));
    gallery.querySelector('[data-action="save"]')?.addEventListener('click', handlers.save);
    return;
  }

  const downloadable = handlers.canDownload ?? (() => false);
  // A video with no view record is New, so the safe default is "New" rather than
  // an empty list of badges if the caller forgets to pass `isNew`.
  const isNew = handlers.isNew ?? (() => true);
  gallery.innerHTML = videos
    .map((video) => cardHtml(video, { downloadable: downloadable(video), isNew: isNew(video) }))
    .join('');

  // A remote thumbnail that 404s or is hotlink-blocked must not leave a broken
  // image icon in the grid. Each `<img>` carries the extractor's remaining
  // candidates, so try those in turn before giving up on the placeholder.
  const placeholder = placeholderThumbnail();
  gallery.querySelectorAll('img[data-thumb]').forEach((image) => {
    image.addEventListener('error', () => {
      const next = (image.dataset.alt || '').split('\n').filter(Boolean);
      if (next.length) {
        const [best, ...rest] = next;
        if (rest.length) image.dataset.alt = rest.join('\n');
        else delete image.dataset.alt;
        image.src = best;
        return;
      }
      if (image.src !== placeholder) image.src = placeholder;
    });
  });

  // A new grid is created on every render, so this listener cannot be duplicated.
  gallery.onclick = (event) => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    const card = event.target.closest('.video-card');
    if (action === 'save') return handlers.save?.(event);
    if (!card) return;
    const video = videos.find((item) => item.id === card.dataset.id);
    if (!video) return;
    if (action === 'select') {
      handlers.select?.(video, event.target.checked, card);
      event.stopPropagation();
    } else if (action === 'favorite') {
      handlers.favorite?.(video);
    } else if (action === 'download') {
      handlers.download?.(video);
      event.stopPropagation();
    } else if (action === 'details') {
      handlers.details?.(video);
    } else {
      handlers.open?.(video);
    }
  };
}

/**
 * Drops the New badge from one card without rebuilding the whole grid.
 *
 * Called right after a video is opened, so the change the user just caused shows
 * up immediately rather than waiting for the next full render.
 */
export function clearNewBadge(gallery, id) {
  if (!gallery || !id) return;
  const card = [...gallery.querySelectorAll('.video-card')].find((element) => element.dataset.id === String(id));
  card?.querySelector('.new-badge')?.remove();
}

