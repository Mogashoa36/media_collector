import { escapeHtml, formatDate, formatDuration, placeholderThumbnail } from './utils.js';
import { thumbnailUrlOf } from './entity/video.js';

// Renders the video grid.
//
// Two performance/behaviour notes:
//  * images are lazy, async-decoded and carry intrinsic dimensions so the grid does
//    not reflow as thumbnails arrive;
//  * a single delegated click listener is attached to the grid instead of one
//    per card, so re-rendering a large library does not create thousands of
//    listeners.

function cardHtml(video, downloadable) {
  const thumbnail = thumbnailUrlOf(video);
  const duration = video.video?.duration;
  const resolution = video.video?.width && video.video?.height ? `${video.video.width}×${video.video.height}` : '';
  const src = thumbnail || placeholderThumbnail();
  return (
    `<article class="video-card" data-id="${escapeHtml(video.id)}">` +
    `<div class="thumbnail-wrap">` +
    `<img src="${escapeHtml(src)}" alt="" loading="lazy" decoding="async"` +
    `${thumbnail ? ' data-thumb="1"' : ''} width="320" height="180">` +
    `${duration ? `<span class="duration-badge">${formatDuration(duration)}</span>` : ''}` +
    `<label class="card-select"><input type="checkbox" data-action="select"` +
    ` aria-label="Select ${escapeHtml(video.title)}"><span></span></label>` +
    `<div class="play-overlay">▶</div>` +
    `<button class="card-favorite ${video.favorite ? 'is-favorite' : ''}" data-action="favorite"` +
    ` title="${video.favorite ? 'Unfavorite' : 'Favorite'}">${video.favorite ? '♥' : '♡'}</button>` +
    `</div>` +
    `<div class="card-content">` +
    `<div class="card-title">${escapeHtml(video.title)}</div>` +
    `<div class="card-meta"><span class="platform-dot"></span>${escapeHtml(video.platform)} <span>•</span>` +
    ` ${formatDate(video.savedAt)}${resolution ? ` <span>•</span> ${resolution}` : ''}` +
    `${downloadable ? '<button class="card-download" data-action="download" title="Download">⬇</button>' : ''}` +
    `<button class="more-button" data-action="details" aria-label="More options">•••</button>` +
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
  gallery.innerHTML = videos.map((video) => cardHtml(video, downloadable(video))).join('');

  // A remote thumbnail that 404s or is hotlink-blocked must not leave a broken
  // image icon in the grid; fall back to the generated placeholder instead.
  const placeholder = placeholderThumbnail();
  gallery.querySelectorAll('img[data-thumb]').forEach((image) => {
    image.addEventListener('error', () => {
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
