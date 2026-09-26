import { escapeHtml, formatDate, formatDuration, placeholderThumbnail } from './utils.js';
import { thumbnailUrlOf } from './entity/video.js';
import { hostMatches } from './platforms/index.js';

const DIRECT_EXTENSION = /\.(mp4|m4v|mov|mkv|webm|ogg|ogv|m3u8|mpd)(?:$|[?#])/i;

// Hosts that send X-Frame-Options / frame-ancestors and therefore cannot be
// embedded. Matching is exact-or-subdomain, never a bare suffix test.
const UNEMBEDDABLE = ['facebook.com', 'fb.watch', 'instagram.com', 'x.com', 'twitter.com', 'reddit.com', 'threads.net'];

/** Best available inline source for a saved video. */
function directMedia(video) {
  const candidates = [video.video?.contentUrl, video.contentUrl, video.downloadUrl, video.url].filter(Boolean);
  for (const candidate of candidates) {
    try {
      if (DIRECT_EXTENSION.test(new URL(candidate).pathname)) return candidate;
    } catch { /* not a usable URL */ }
  }
  return '';
}

function youtubeEmbed(url) {
  const parsed = new URL(url);
  if (parsed.hostname === 'youtu.be') {
    return `https://www.youtube.com/embed/${encodeURIComponent(parsed.pathname.slice(1).split('/')[0])}?autoplay=1`;
  }
  const videoId = parsed.searchParams.get('v');
  if (videoId) return `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?autoplay=1`;
  if (parsed.pathname.startsWith('/shorts/')) {
    return `https://www.youtube.com/embed/${encodeURIComponent(parsed.pathname.split('/')[2] || '')}?autoplay=1`;
  }
  return '';
}

function lastPathSegment(url) {
  try {
    return new URL(url).pathname.split('/').filter(Boolean).pop() || '';
  } catch {
    return '';
  }
}

export function playerSource(video) {
  const media = directMedia(video);
  if (media) return { type: 'video', src: media, external: video.url || '' };

  const url = video.url || '';
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return { type: 'link', src: '', external: url };
  }
  const host = parsed.hostname.toLowerCase();

  if (hostMatches(host, 'youtube.com') || hostMatches(host, 'youtu.be')) {
    return { type: 'iframe', src: youtubeEmbed(url), external: url };
  }
  if (hostMatches(host, 'vimeo.com')) {
    const id = lastPathSegment(url);
    if (id) return { type: 'iframe', src: `https://player.vimeo.com/video/${encodeURIComponent(id)}?autoplay=1`, external: url };
  }
  if (hostMatches(host, 'tiktok.com')) {
    const id = lastPathSegment(url);
    if (id) return { type: 'iframe', src: `https://www.tiktok.com/embed/v2/${encodeURIComponent(id)}`, external: url };
  }
  if (hostMatches(host, 'dailymotion.com')) {
    const id = lastPathSegment(url);
    if (id) {
      return { type: 'iframe', src: `https://www.dailymotion.com/embed/video/${encodeURIComponent(id)}?autoplay=1`, external: url };
    }
  }
  if (UNEMBEDDABLE.some((domain) => hostMatches(host, domain))) {
    return { type: 'link', src: '', external: url };
  }
  return { type: 'iframe', src: url, external: url };
}


export function showPlayer(video, root, handlers = {}) {
  let source;
  try { source = playerSource(video); } catch { source = { type: 'link', src: '', external: video.url || '' }; }
  const open = source.external ? `<a class="player-open" href="${escapeHtml(source.external)}" target="_blank" rel="noopener noreferrer">Open in new tab ↗</a>` : '';
  const download = typeof handlers.download === 'function' ? '<button class="player-open download" data-player-download>Download</button>' : '';
  const player = source.type === 'link'
    ? `<div class="video-unavailable"><strong>Playback unavailable inline</strong><span>${escapeHtml(source.external || video.platform || 'This platform')} blocks embedding, so VideoVault can't play it in the popup. Open it in a new tab to watch it.</span>${open}${download}</div>`
    : source.type === 'video'
    ? `<video class="video-player" src="${escapeHtml(source.src)}" controls autoplay playsinline>Your browser cannot play this video.</video>${open}${download}`
    : `<iframe class="video-player" src="${escapeHtml(source.src)}" title="${escapeHtml(video.title)}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>${open}${download}`;
  root.innerHTML = `<div class="modal-backdrop player-backdrop"><section class="player-modal" role="dialog" aria-modal="true" aria-label="Playing ${escapeHtml(video.title)}"><button class="modal-close" data-modal-close aria-label="Close">×</button>${player}<div class="player-caption"><span class="modal-kicker">NOW PLAYING / ${escapeHtml(video.platform)}${video.video?.duration ? ` / ${formatDuration(video.video.duration)}` : ''}</span><h2>${escapeHtml(video.title)}</h2></div></section></div>`;
  root.querySelector('[data-modal-close]').onclick = () => root.innerHTML = '';
  root.querySelector('.modal-backdrop').onclick = event => { if (event.target.classList.contains('modal-backdrop')) root.innerHTML = ''; };
  root.querySelector('[data-player-download]')?.addEventListener('click', event => { event.stopPropagation(); handlers.download(video); });
}

export function showDetails(video, root, handlers = {}) {
  // A remote thumbnail may be gone; fall back to the generated placeholder so
  // the modal never shows a broken image.
  const thumb = thumbnailUrlOf(video) || placeholderThumbnail();
  root.innerHTML = `<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true" aria-label="Video details"><button class="modal-close" data-modal-close aria-label="Close">×</button><img class="modal-image" src="${escapeHtml(thumb)}" alt="" decoding="async"><div class="modal-body"><span class="modal-kicker">${escapeHtml(video.platform)} / SAVED VIDEO</span><h2>${escapeHtml(video.title)}</h2><dl><div><dt>URL</dt><dd>${escapeHtml(video.url)}</dd></div><div><dt>Saved</dt><dd>${formatDate(video.savedAt)}</dd></div></dl><div class="rec-row" data-rec-slot></div><div class="modal-actions"><button class="secondary-button" data-modal-download>Download</button><button class="secondary-button" data-modal-feedback>Not interested</button><button class="secondary-button" data-modal-favorite>${video.favorite ? '♥ Favorited' : '♡ Favorite'}</button><button class="primary-button" data-modal-open>Play video</button></div><button class="delete-button" data-modal-delete>Delete video</button></div></section></div>`;
  root.querySelector('[data-modal-close]').onclick = () => (root.innerHTML = '');
  root.querySelector('.modal-backdrop').onclick = (event) => {
    if (event.target.classList.contains('modal-backdrop')) root.innerHTML = '';
  };
  root.querySelector('[data-modal-open]').onclick = () => handlers.open?.(video);
  root.querySelector('[data-modal-download]').onclick = () => {
    (handlers.download ?? handlers.open)?.(video);
  };
  root.querySelector('[data-modal-feedback]').onclick = async () => {
    await handlers.dismiss?.(video);
    root.innerHTML = '';
  };
  // Every optional control is only wired when its handler exists, so a caller
  // that supplies a subset of handlers can never trigger a TypeError.
  const favoriteButton = root.querySelector('[data-modal-favorite]');
  if (favoriteButton && typeof handlers.favorite === 'function') {
    favoriteButton.onclick = () => {
      handlers.favorite(video);
      root.innerHTML = '';
    };
  } else if (favoriteButton) {
    favoriteButton.remove();
  }

  const deleteButton = root.querySelector('[data-modal-delete]');
  if (deleteButton && typeof handlers.confirmDelete === 'function') {
    deleteButton.onclick = () => handlers.confirmDelete(video);
  } else if (deleteButton) {
    deleteButton.remove();
  }

  const recGroups = handlers.recGroups?.length
    ? handlers.recGroups
    : handlers.similar?.length
      ? [{ title: 'SIMILAR VIDEOS', items: handlers.similar }]
      : [];
  const recSlot = root.querySelector('[data-rec-slot]');
  if (recGroups.length && recSlot) {
    recSlot.innerHTML = recGroups
      .filter((group) => group.items?.length)
      .map(
        (group) =>
          `<span class="modal-kicker">${escapeHtml(group.title)}</span><div class="rec-strip">${group.items
            .slice(0, 3)
            .map(
              (item) =>
                `<button class="rec-chip" data-rec="${escapeHtml(item.video?.id || '')}" title="${escapeHtml(
                  (item.reasons || []).map((r) => r.label).join(', '),
                )}">${escapeHtml((item.video?.title || 'Video').slice(0, 42))}</button>`,
            )
            .join('')}</div>`,
      )
      .join('');
    root.querySelectorAll('[data-rec]').forEach((button) => {
      button.onclick = () => handlers.openSimilar?.(button.dataset.rec);
    });
  }
}

export function confirmDelete(video, root, onConfirm) {
  root.innerHTML = `<div class="modal-backdrop"><section class="confirm-modal" role="alertdialog"><span class="warning-icon">!</span><h2>Delete this video?</h2><p>This will remove “${escapeHtml(video.title)}” from your gallery.</p><div><button class="secondary-button" data-cancel>Cancel</button><button class="danger-button" data-confirm>Delete</button></div></section></div>`;
  root.querySelector('[data-cancel]').onclick = () => root.innerHTML = '';
  root.querySelector('[data-confirm]').onclick = () => { root.innerHTML = ''; onConfirm(); };
}