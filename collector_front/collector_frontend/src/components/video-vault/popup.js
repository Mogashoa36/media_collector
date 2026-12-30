import * as storage from './js/storage.js';
import { detectPlatform, escapeHtml, fetchVideoMetadata, formatDuration, placeholderThumbnail, sourceFor, thumbnailFor } from './js/utils.js';
import { filterVideos, suggestVideos } from './js/search.js';
import { clearNewBadge, renderGallery } from './js/gallery.js';
import { createSourceMenu } from './js/sources.js';
import { isViewed, markViewed, viewedIds } from './js/viewed.js';
import { buildCollectionCards, newCountForCollection } from './js/collections/summary.js';
import { filterByDuration } from './js/filters/duration.js';
import { showDetails, showPlayer, confirmDelete } from './js/modal.js';
import { adaptersFor, platforms } from './js/platforms/index.js';
import { buildSections } from './js/personalization/recommendationEngine.js';
import { dismissRecommendation, getFeedback } from './js/personalization/feedback.js';
import { clearPersonalization, getPreferences, setPreferences, resetPersonalization } from './js/personalization/preferences.js';
import { track, recordSelection, events, readCountsAsync as readSelCounts } from './js/personalization/tracking.js';
import { download, getDownloadOptions, fetchSaveFromMetadata, saveFromPageUrl, openOriginal } from './js/downloads/downloadManager.js';
import { showAuthRequired, privateContentHtml, unavailableHtml } from './js/downloads/authUi.js';
import { createNativeYtDlpBridge, setYtDlpBridge } from './js/downloads/downloadManager.js';
import { vvLog, vvWarn, vvError } from './js/log.js';

const state = { videos: [], view: 'all', query: '', sort: 'newest', collection: '', source: '', selectionMode: false, selectionAction: '' };
const selectedVideos = new Set();
// The action the current selection exists to perform. Each entry point below
// (Select, Move to folder, Share, Delete) sets one of these, and that is what
// reveals the card checkboxes — with no action active the cards show no
// selection affordance at all.
const SELECTION_MODES = {
  select: { label: 'SELECT MODE', buttons: ['bulk-favorite'] },
  move: { label: 'MOVE MODE', buttons: ['bulk-move'] },
  share: { label: 'SHARE MODE', buttons: ['bulk-share'] },
  delete: { label: 'DELETE MODE', buttons: ['bulk-delete'] }
};
const $ = selector => document.querySelector(selector);
const gallery = $('#gallery');
function toast(message) { const element = $('#toast'); element.textContent = `✓  ${message}`; element.classList.add('show'); setTimeout(() => element.classList.remove('show'), 2600); }
/**
 * The single "user opened a video" entry point.
 *
 * Opening is what marks a video viewed, so this is the only place the New badge
 * is cleared — and the only place `markViewed` is called at all. Merely seeing a
 * video in the gallery or in search results never gets here, so an unopened video
 * stays New until it is genuinely played. The record is written to local storage
 * (see js/viewed.js), so it survives the popup closing and the browser reloading.
 */
function openVideo(video) {
  track('opened', video);
  markViewed(video.id);
  // Drop the badge on this card right away rather than waiting for a re-render.
  clearNewBadge(gallery, video.id);
  // A collection's New count is derived from the same view state, so it has to be
  // recomputed here too - otherwise a collection would keep claiming an unread
  // video the user has just watched. Runs only in the collections view, and only
  // over the badges already on screen, so it costs no request and no re-render.
  refreshCollectionBadges();
  showPlayer(video, $('#modal-root'), { download: doDownload });
}

async function doDownload(video) {
  const result = await download(video);
  if (result.status === 'downloaded') toast(`Download started (${result.provider || 'direct'})`);
  else if (result.status === 'already-downloading') toast('This download is already in progress');
  else if (result.status === 'savefrom') toast('SaveFrom opened — pick a format to download');
  else if (result.status === 'ytdlp') showDownloadPicker(video, result.options || []);
  else if (result.status === 'auth-required') showDownloadAuth(video, result);
  else if (result.status === 'private') showDownloadPrivate(video, result);
  else showDownloadUnavailable(video, result);
}
function downloadDialogShell(title, body) {
  const root = document.querySelector('#modal-root');
  root.innerHTML = `<div class="modal-backdrop"><section class="modal download-modal" role="dialog" aria-modal="true"><button class="modal-close" data-modal-close aria-label="Close">×</button><div class="modal-body"><span class="modal-kicker">${title}</span><div data-download-body>${body}</div></div></section></div>`;
  root.querySelector('[data-modal-close]').onclick = () => root.innerHTML = '';
  root.querySelector('.modal-backdrop').onclick = event => { if (event.target.classList.contains('modal-backdrop')) root.innerHTML = ''; };
  return root.querySelector('[data-download-body]');
}
async function showDownloadPicker(video, options) {
  const rows = options.map((option, index) => `<label><input type="radio" name="dl" value="${index}" ${index === 0 ? 'checked' : ''}>${escapeHtml(option.quality || option.format || 'media')} — ${escapeHtml(option.fileType || option.format || '')} (${escapeHtml(option.provider)})</label>`).join('');
  const body = downloadDialogShell(`DOWNLOAD / ${escapeHtml((video.platform || '').toUpperCase())}`, `<h2>${escapeHtml(video.title || 'Choose a format')}</h2><div class="download-options">${rows || '<p>No formats found.</p>'}</div><p class="download-state" data-download-state>Detecting media…</p><div class="modal-actions"><button class="secondary-button" data-download-original>Open Original</button><button class="primary-button" data-download-start>Download</button></div>`);
  body.querySelector('[data-download-original]').onclick = () => openOriginal(video);
  body.querySelector('[data-download-start]').onclick = async () => {
    const picked = options[Number(body.querySelector('input[name="dl"]:checked')?.value || 0)] || options[0];
    if (!picked) return;
    const state = body.querySelector('[data-download-state]');
    if (picked.url && /^https?:/i.test(picked.url)) {
      state.textContent = 'Preparing download…';
      const link = document.createElement('a'); link.href = picked.url; link.download = ''; link.rel = 'noopener'; link.click();
      state.textContent = 'Download complete — check your downloads folder.';
      toast('Download started');
    } else {
      state.textContent = 'Preparing download… install the optional local yt-dlp helper to fetch this format (see docs/YTDlpSetup.md).';
    }
  };
}
function showDownloadAuth(video, result) {
  const pageUrl = result.pageUrl || video.url || video.canonicalUrl || '';
  const body = downloadDialogShell('DOWNLOAD / LOGIN', `<h2>${escapeHtml(video.title || 'Download')}</h2><div data-auth-slot></div><div class="modal-actions"><button class="secondary-button" data-download-original>Open Original</button></div>`);
  body.querySelector('[data-download-original]').onclick = () => openOriginal(video);
  showAuthRequired(body.querySelector('[data-auth-slot]'), { platform: video.platform, pageUrl, detail: result.error?.detail || '', onRetry: async () => { const retry = await download(video); if (retry.status === 'downloaded') { toast('Download started'); document.querySelector('#modal-root').innerHTML = ''; } else if (retry.status === 'auth-required') { showDownloadAuth(video, retry); } else if (retry.status === 'already-downloading') { toast('This download is already in progress'); } else { toast(retry.error?.message || 'Still unavailable — try Open Site & Login'); } } });
}
function showDownloadPrivate(video, result) {
  const body = downloadDialogShell('DOWNLOAD / RESTRICTED', `<h2>${escapeHtml(video.title || 'Download')}</h2>${privateContentHtml({ platform: video.platform })}<div class="modal-actions"><button class="secondary-button" data-download-original>Open Original</button></div>`);
  body.querySelector('[data-download-original]').onclick = () => openOriginal(video);
}
function showDownloadUnavailable(video, result) {
  const message = result?.error?.message || '';
  const body = downloadDialogShell('DOWNLOAD', `<h2>${escapeHtml(video.title || 'Download')}</h2>${unavailableHtml({ message })}<div class="modal-actions"><button class="secondary-button" data-download-original>Open Original</button></div>`);
  body.querySelector('[data-download-original]').onclick = () => openOriginal(video);
}
async function remove(video) { await storage.deleteVideo(video.id); exitSelectionMode(); await refresh(); toast('Video deleted'); }
function closeModal() { $('#modal-root').innerHTML = ''; }
function activeSelectionMode() { return SELECTION_MODES[state.selectionAction] || null; }

/**
 * Single writer for everything selection mode touches.
 *
 * Called after any change to `selectedVideos`, to `state.selectionAction` or to
 * the rendered cards, because a re-render rebuilds the grid and drops the
 * per-card `is-selected` class along with it.
 */
function syncSelectionDom() {
  const mode = activeSelectionMode();
  document.body.classList.toggle('selection-mode', Boolean(mode));
  $('#select-mode').classList.toggle('active', Boolean(mode));
  $('#select-mode').textContent = mode ? 'Done' : 'Select';
  $('#selected-count').textContent = selectedVideos.size;
  $('#selection-mode-label').textContent = mode ? mode.label : '';
  // The toolbar belongs to the active mode; the entry-point row is what replaces
  // it when no mode is running.
  $('#bulk-actions').hidden = !mode;
  $('#gallery-actions').hidden = Boolean(mode) || !state.videos.length;
  const visible = new Set(mode?.buttons || []);
  document.querySelectorAll('#bulk-actions button').forEach(button => {
    if (button.id === 'clear-selection' || button.id === 'bulk-select-all') return;
    button.hidden = !visible.has(button.id);
    // An action on an empty selection would prompt "Delete 0 selected video(s)?",
    // so the button is inert until something is ticked.
    button.disabled = !selectedVideos.size;
  });
  document.querySelectorAll('.video-card').forEach(card => card.classList.toggle('is-selected', selectedVideos.has(card.dataset.id)));
  document.querySelectorAll('.card-select input').forEach(input => {
    const card = input.closest('.video-card');
    if (card) input.checked = selectedVideos.has(card.dataset.id);
  });
}

function updateSelection(video, selected, card) {
  selectedVideos[selected ? 'add' : 'delete'](video.id);
  card.classList.toggle('is-selected', selected);
  syncSelectionDom();
}
// Clears the chosen videos but stays in the current mode, so a mis-click can be
// undone without losing the mode the user asked for.
function clearSelection() {
  selectedVideos.clear();
  syncSelectionDom();
}
function selectAllVisible() {
  document.querySelectorAll('.video-card').forEach(card => selectedVideos.add(card.dataset.id));
  syncSelectionDom();
}
function enterSelectionMode(action) {
  state.selectionMode = true;
  state.selectionAction = action;
  syncSelectionDom();
}
// Leaving the mode also drops the selection, so re-entering a mode later starts
// from a clean slate instead of acting on stale ids.
function exitSelectionMode() {
  state.selectionMode = false;
  state.selectionAction = '';
  selectedVideos.clear();
  syncSelectionDom();
}
function toggleSelectionMode() { if (state.selectionMode) exitSelectionMode(); else enterSelectionMode('select'); }
// Frequent-selection signal: the count itself is written by recordSelection
// (single writer, no race with updateSelection). Every 3rd selection nudges
// the video into Favorites as implicit positive feedback.
function maybeAutoFavorite(video, selected) {
  if (!selected) return;
  readSelCounts().then((counts) => {
    if ((Number(counts[video.id]) || 0) >= 3 && !video.favorite) {
      storage.updateVideo(video.id, { favorite: true }).then(() => toast('Frequently selected video added to Favorites')).catch(() => { });
    }
  }).catch(() => { });
}
function authenticated(hostname) { return Boolean(localStorage.getItem(`videovault-authenticated:${hostname}`)); }
function showApiStatus(status, ok = true) { const element = $('#api-status'); element.textContent = `API ${status}`; element.className = `api-status ${ok ? 'success' : 'error'} show`; clearTimeout(showApiStatus.timer); showApiStatus.timer = setTimeout(() => element.classList.remove('show'), 2400); }
async function saveVideoFromLink(url, title, tabMetadata = null) {
  const normalizedUrl = url.trim();
  // Client-side guard so an empty box never costs a round trip. The input is
  // type="url" and required, so the browser blocks a malformed value before
  // this runs; the backend re-validates regardless, because it cannot trust
  // any client.
  if (!normalizedUrl) throw new Error('Enter a video URL to save.');
  vvLog(`URL entered: ${normalizedUrl}`);
  let parsedUrl;
  try { parsedUrl = new URL(normalizedUrl); } catch { throw new Error('Enter a valid video link.'); }
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) throw new Error('Only web links can be saved.');
  $('#save-progress').textContent = 'Extracting metadata...';
  const fetched = await fetchVideoMetadata(normalizedUrl);
  const metadata = { ...fetched, ...(tabMetadata || {}) };
  if (tabMetadata?.thumbnail?.url) metadata.thumbnail = tabMetadata.thumbnail;
  if (tabMetadata?.video) { const tabVideo = tabMetadata.video; metadata.video = { ...(fetched?.video || {}), duration: tabVideo.duration ?? fetched?.video?.duration, width: tabVideo.width ?? fetched?.video?.width, height: tabVideo.height ?? fetched?.video?.height, aspectRatio: tabVideo.aspectRatio ?? fetched?.video?.aspectRatio }; }
  if (tabMetadata?.contentUrl) metadata.contentUrl = tabMetadata.contentUrl;
  if (tabMetadata?.canonicalUrl) metadata.canonicalUrl = tabMetadata.canonicalUrl;
  showApiStatus(metadata.status || 'live', Boolean((metadata.status || 200) < 400));
  if (metadata.requiresLogin && !tabMetadata?.title) await showLoginNotice(parsedUrl.hostname, normalizedUrl);
  // SaveFrom rescue: when the native pipeline came up empty (app-shell pages,
  // login walls, missing thumbnails), ask SaveFrom for the title/thumbnail/direct URL.
  if (metadata.unavailable || (!metadata.title && !metadata.thumbnail?.url)) {
    $('#save-progress').textContent = 'Trying SaveFrom…';
    const saveFrom = await fetchSaveFromMetadata(normalizedUrl);
    if (saveFrom.ok) {
      metadata.title = metadata.title || saveFrom.title;
      metadata.contentUrl = metadata.contentUrl || saveFrom.url;
      metadata.downloadUrl = saveFrom.url;
      metadata.video = { ...(metadata.video || {}), duration: metadata.video?.duration || saveFrom.duration };
      if (saveFrom.thumbnail) metadata.thumbnail = { ...(metadata.thumbnail || {}), url: saveFrom.thumbnail, source: metadata.thumbnail?.source || 'savefrom' };
      $('#save-progress').textContent = 'Metadata restored via SaveFrom';
    }
  }
  $('#save-progress').textContent = 'Checking duplicates...';
  const candidate = { ...metadata, title: title.trim() || metadata.cleanedTitle || metadata.title || parsedUrl.hostname.replace(/^www\./, ''), url: normalizedUrl, pageUrl: normalizedUrl, contentUrl: metadata.contentUrl || '', canonicalUrl: metadata.canonicalUrl || normalizedUrl, platform: metadata.platform || detectPlatform(normalizedUrl), thumbnailData: metadata.thumbnail?.url ? metadata.thumbnail : { url: metadata.thumbnail || thumbnailFor(normalizedUrl), width: null, height: null, format: '', quality: 'standard', source: 'fallback', alternatives: [] }, metadata: { extractionMethod: metadata.extractionMethod || [], extractionSuccess: true } };
  const duplicate = await storage.findDuplicate(candidate);
  if (duplicate) {
    $('#save-progress').textContent = 'Video already saved';
    if (!window.confirm('Video already saved. Update its metadata?')) throw new Error('Video already saved.');
    await storage.updateVideo(duplicate.id, { ...candidate, id: duplicate.id, favorite: duplicate.favorite, collections: duplicate.collections, savedAt: duplicate.savedAt });
    await refresh(); closeModal(); toast('Video metadata updated'); return;
  }
  $('#save-progress').textContent = 'Saving video...';
  // saveVideo resolves with { video, queued }. `queued` means the backend was
  // unreachable and the record is held locally until it returns, so the user is
  // told the truth instead of being shown a success that is not persisted yet.
  let saved;
  let queued = false;
  try {
    ({ video: saved, queued } = await storage.saveVideo(candidate));
  } catch (reason) {
    // The findDuplicate check above is a convenience, not the guarantee: two
    // saves can both pass it before either is committed. The server's 409 is
    // the real guard, so recover here instead of showing a bare conflict.
    if (reason?.kind === 'conflict' || reason?.kind === 'duplicate') {
      $('#save-progress').textContent = 'Already saved on the server';
      vvWarn(`Server reported a duplicate - HTTP status: ${reason?.status ?? 409}`);
      if (!window.confirm('This video is already saved on the server. Update it instead?')) {
        throw new Error('Already saved.');
      }
      const existing = await storage.findDuplicate(candidate);
      if (existing?.id) {
        saved = await storage.updateVideo(existing.id, { ...candidate, id: existing.id });
        await refresh();
        closeModal();
        showApiStatus('updated');
        toast('Video metadata updated');
        return;
      }
    }
    throw reason;
  }
  track('saved', saved);
  vvLog('Video saved successfully');
  await refresh();
  closeModal();
  if (queued) {
    vvWarn('Save queued locally - the backend was unreachable, so the record is not persisted yet');
    showApiStatus('offline — saved locally', false);
    toast('Backend unreachable — saved locally, will sync when it returns');
    return;
  }
  showApiStatus('saved');
  const size = saved.thumbnail.width && saved.thumbnail.height ? `${saved.thumbnail.width} × ${saved.thumbnail.height}` : 'unavailable';
  const length = saved.video.duration ? formatDuration(saved.video.duration) : 'unavailable';
  toast(`Video saved: ${saved.title} | Thumbnail: ${size} | Platform: ${saved.platform} | Duration: ${length}`);
}
async function showLoginNotice(hostname, videoUrl = '') {
  const source = sourceFor(`https://${hostname}`);
  const key = `videovault-login-notice:${source}`;
  if (localStorage.getItem(key)) return;
  const root = $('#modal-root');
  const saveFrom = videoUrl ? `<a class="player-open" href="${escapeHtml(saveFromPageUrl(videoUrl))}" target="_blank" rel="noopener noreferrer">Try SaveFrom ↗</a>` : '';
  root.innerHTML = `<div class="modal-backdrop"><section class="confirm-modal login-modal" role="dialog" aria-modal="true" aria-labelledby="login-title"><span class="warning-icon">i</span><h2 id="login-title">Sign in to ${escapeHtml(source)}</h2><p>This site requires an account before its title and thumbnail can be read. Sign in on the site and save again — or open the video in SaveFrom.</p><div>${saveFrom}<button class="secondary-button" data-login-dismiss>Not now</button><button class="primary-button" data-login-done>I've signed in</button></div></section></div>`;
  await new Promise(resolve => { root.querySelector('[data-login-dismiss]').onclick = () => { closeModal(); resolve(); }; root.querySelector('[data-login-done]').onclick = () => { localStorage.setItem(key, '1'); localStorage.setItem(`videovault-authenticated:${source}`, '1'); closeModal(); renderSources(); resolve(); }; });
}
async function showSaveLinkForm(tabMetadata = null) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="modal-backdrop"><section class="confirm-modal save-link-modal" role="dialog" aria-modal="true" aria-labelledby="save-link-title"><button class="modal-close" data-modal-close aria-label="Close">×</button><span class="modal-kicker">ADD TO YOUR LIBRARY</span><h2 id="save-link-title">Save a video link</h2><form id="save-link-form"><label for="video-url">Video URL</label><input id="video-url" type="url" placeholder="https://youtube.com/..." required autocomplete="url"><label for="video-title">Title <span>(optional)</span></label><input id="video-title" type="text" placeholder="Use the site name if blank" maxlength="500"><p class="form-error" id="save-link-error" role="alert"></p><p class="save-progress" id="save-progress" aria-live="polite"></p><button class="primary-button" type="submit">Save video</button></form></section></div>`;
  root.querySelector('[data-modal-close]').onclick = closeModal;
  root.querySelector('.modal-backdrop').onclick = event => { if (event.target.classList.contains('modal-backdrop')) closeModal(); };
  const urlInput = $('#video-url');
  if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.url) { urlInput.value = tab.url; $('#video-title').value = tab.title || ''; }
  }
  urlInput.focus();
  const submitButton = root.querySelector('#save-link-form button[type="submit"]');
  root.querySelector('#save-link-form').onsubmit = async event => {
    event.preventDefault();
    const error = $('#save-link-error');
    error.textContent = '';
    // Guard against a second submit while the first is in flight. Without this
    // a double click (or Enter held down) fires two POSTs; the second would come
    // back 409 from the server's duplicate check and surface as a spurious
    // "already saved" error on a save that actually succeeded.
    if (submitButton.disabled) return;
    submitButton.disabled = true;
    submitButton.textContent = 'Saving…';
    try {
      await saveVideoFromLink(urlInput.value, $('#video-title').value, tabMetadata);
    } catch (reason) {
      // The form stays open so the user can correct a rejected save. ApiError
      // messages are already written to be safe to display, and the status
      // badge reflects the failure for anything that happens off this form.
      vvError('Save failed', reason?.status ? `HTTP status: ${reason.status}` : reason?.kind, reason?.message);
      error.textContent = reason?.message || 'Could not save this video.';
      if (reason?.kind === 'network' || reason?.kind === 'timeout') {
        showApiStatus('unreachable', false);
      } else if (reason?.kind === 'conflict' || reason?.kind === 'duplicate') {
        showApiStatus('duplicate', false);
      } else {
        showApiStatus('rejected', false);
      }
    } finally {
      // The modal is usually gone by now (a success closes it), so only restore
      // the button when it is still on screen.
      if (submitButton.isConnected) {
        submitButton.disabled = false;
        submitButton.textContent = 'Save video';
      }
    }
  };
}
/**
 * The library narrowed by the source and collection filters, before search.
 *
 * Both the gallery and the autocomplete read from this, so a suggestion can only
 * ever offer a video that the current source/collection filter would show — the
 * suggestion list is not a way around the filters.
 */
function filteredLibrary() {
  return state.videos.filter(
    video => (!state.collection || video.collections?.includes(state.collection)) && (!state.source || sourceFor(video.url) === state.source),
  );
}
function render() {
  const visible = filterVideos(filteredLibrary(), state.query, state.view, state.sort);

  renderSources();
  $('#video-count').textContent = state.videos.length; $('#favorite-count').textContent = state.videos.filter(video => video.favorite).length; $('#result-count').textContent = `${visible.length} ${visible.length === 1 ? 'video' : 'videos'}`; $('#view-label').textContent = state.view === 'favorites' ? 'FAVORITES' : 'YOUR LIBRARY';
  // The bulk-action row only makes sense over a grid of cards, so the views that
  // replace the grid hide it rather than offering actions on nothing. Leaving a
  // mode active there would strand a toolbar with no cards to act on.
  if (state.view === 'browse') { exitSelectionMode(); $('#gallery-actions').hidden = true; return renderBrowse(); }
  if (state.view === 'settings') { exitSelectionMode(); $('#gallery-actions').hidden = true; return renderSettings(); }
  if (state.view === 'collections') { exitSelectionMode(); $('#gallery-actions').hidden = true; return renderCollections(); }

  renderGallery(gallery, visible, {
    hasSearch: Boolean(state.query),
    open: openVideo,
    // A video with no view record has never been opened, so it is New. Reading
    // the store here (rather than caching a second copy) keeps the badge correct
    // for videos saved in another tab or restored from a backup.
    isNew: video => !isViewed(video.id),

    select: (video, checked, card) => {
      recordSelection(video);
      maybeAutoFavorite(video, checked);
      updateSelection(video, checked, card);
    },

    save: saveCurrentVideo,
    canDownload: video => getDownloadOptions(video).supported,
    download: doDownload,

    favorite: async video => {
      if (!video.favorite) track('favorite', video);

      await storage.toggleFavorite(video.id);
      await refresh();

      toast(
        video.favorite
          ? 'Removed from favorites'
          : 'Added to favorites'
      );
    },

    details: video => openDetails(video),

    confirmDelete: item =>
      confirmDelete(
        item,
        $('#modal-root'),
        () => remove(item)
      )
  });
  // The grid was just rebuilt, so re-apply the selection classes and checkboxes
  // that renderGallery could not carry over.
  syncSelectionDom();
}
async function openDetails(video) {
  const prefs = getPreferences();
  const feedback = await getFeedback().catch(() => ({ dismissed: {}, liked: {} }));
  const counts = await readSelCounts().catch(() => ({}));
  const built = buildSections({
    videos: state.videos, events: events(), selectionCounts: counts, feedback,
    preferences: { recommendationsEnabled: true, personalizationEnabled: prefs.enabled !== false, trendingEnabled: true },
    seedVideo: video, limits: { similar: 3 }
  });
  const sec = built.sections;
  // Display-level dedupe across the modal's recommendation groups.
  const seen = new Set();
  const dedupe = (list) => list.filter((i) => { const v = i.video || {}; const k = v.canonicalUrl || v.url || v.id; if (!k || seen.has(k)) return false; seen.add(k); return true; });
  const recGroups = [
    { title: 'SIMILAR VIDEOS', items: dedupe(sec.similar.items) },
    { title: 'FROM YOUR FAVORITES', items: dedupe(sec.fromFavorites.items) },
    { title: 'SIMILAR TO YOUR COLLECTIONS', items: dedupe(sec.fromCollections.items) }
  ].filter((g) => g.items.length);
  showDetails(video, $('#modal-root'), {
    open: openVideo, download: doDownload,
    dismiss: async (item) => { await dismissRecommendation(item.id || item.url, 'not-interested'); toast('Got it — fewer picks like this'); },
    similar: sec.similar.items,
    recGroups,
    openSimilar: (id) => { const target = state.videos.find(item => item.id === id); if (target) openDetails(target); },
    favorite: async item => { if (!item.favorite) track('favorite', item); await storage.toggleFavorite(item.id); await refresh(); }, confirmDelete: item => confirmDelete(item, $('#modal-root'), () => remove(item))
  });
}
function browseCard(video) { const thumbnail = typeof video.thumbnail === 'object' ? video.thumbnail : { url: video.thumbnail }; const duration = video.video?.duration; const downloadAvailable = getDownloadOptions(video).supported; return `<article class="browse-card"><img loading="lazy" src="${escapeHtml(thumbnail.url || '')}" alt=""><div><h3>${escapeHtml(video.title || 'Untitled video')}</h3><p>${escapeHtml(video.platform || 'Unknown')}${duration ? ` • ${formatDuration(duration)}` : ''}</p><button data-browse-save>+ Save</button><button data-browse-dismiss title="Not interested">✕</button>${downloadAvailable ? '<button data-browse-download>Download</button>' : ''}</div></article>`; }
let browseCache = { key: '', built: null };
async function browseSections(videos) {
  const prefs = getPreferences();
  const feedback = await getFeedback().catch(() => ({ dismissed: {}, liked: {} }));
  const counts = await readSelCounts().catch(() => ({}));
  const built = buildSections({
    videos, events: events(), selectionCounts: counts, feedback,
    preferences: { recommendationsEnabled: prefs.recommendationsEnabled !== false, personalizationEnabled: prefs.enabled !== false, trendingEnabled: prefs.trendingEnabled !== false, platforms: prefs.platforms || {} }
  });
  const sec = built.sections;
  const items = (key) => sec[key].items.map(i => i.video);
  // Display-level dedupe across recommendation sections (Recently Visited is
  // history, not a recommendation, so it may overlap). Precedence follows the
  // page order of recommendation slots.
  const seen = new Set();
  const dedupe = (list) => list.filter((v) => { const k = v.canonicalUrl || v.url || v.id; if (!k || seen.has(k)) return false; seen.add(k); return true; });
  const forYou = dedupe(items('forYou'));
  const recommended = dedupe(items('recommended'));
  const similar = dedupe(items('similar'));
  const fromFavorites = dedupe(items('fromFavorites'));
  const fromCollections = dedupe(items('fromCollections'));
  return {
    built, recent: items('recentlyVisited'), forYou, recommended, similar, fromFavorites, fromCollections,
    trendingState: sec.trending.state, platformFeed: built.platformFeed
  };
}
// Guards against overlapping Browse renders (rapid Refresh / platform picks):
// each render gets a token; a slower older render discards itself instead of
// clobbering the newer one.
let browseRenderToken = 0;
async function renderBrowseInner() {
  const token = ++browseRenderToken;
  const active = state.browsePlatform || ''; const pool = state.videos.filter(video => !active || video.platform === active); const sections = await browseSections(pool);
  if (token !== browseRenderToken) return;
  const videos = sections.forYou; gallery.innerHTML = `<section class="browse-dashboard"><div class="browse-title"><div><span class="eyebrow">DISCOVER</span><h2>Browse</h2></div><button id="browse-refresh" class="select-mode" type="button">↻ Refresh</button></div><p class="browse-note">Choose a source or discover the public page in your active tab.</p><div class="platform-picker">${[...platforms.filter(platform => platform !== 'Facebook'), 'Other websites'].map(platform => `<button class="platform-option ${active === platform ? 'selected' : ''}" data-platform="${platform}">${platform}</button>`).join('')}</div><button id="discover-active" class="primary-button" type="button">Discover active tab</button><div data-browse-auth></div><h3>Recently Visited</h3><div class="browse-grid">${sections.recent.map(browseCard).join('') || '<p class="browse-empty">Nothing visited yet.</p>'}</div><h3>For You</h3><div class="browse-grid">${videos.map(browseCard).join('') || '<p class="browse-empty">No recommendations yet — save some videos to build your feed.</p>'}</div><h3>Recommended</h3><div class="browse-grid">${sections.recommended.map(browseCard).join('') || '<p class="browse-empty">No recommendations yet.</p>'}</div><h3>Similar Videos</h3><div class="browse-grid">${sections.similar.map(browseCard).join('') || '<p class="browse-empty">Open a saved video to see similar picks.</p>'}</div><h3>From Your Favorites</h3><div class="browse-grid">${sections.fromFavorites.map(browseCard).join('') || '<p class="browse-empty">Favorite some videos to power this section.</p>'}</div><h3>Similar to Your Collections</h3><div class="browse-grid">${sections.fromCollections.map(browseCard).join('') || '<p class="browse-empty">Add videos to a collection to see related picks.</p>'}</div><h3>Trending</h3>${sections.trendingState === 'disabled' ? '<p class="browse-empty">Trending is turned off in Settings.</p>' : sections.trendingState === 'auth-required' ? '<div data-trending-auth></div>' : '<p class="browse-empty">Trending is unavailable without an official platform feed.</p>'}</section>`; gallery.querySelectorAll('[data-platform]').forEach(button => button.onclick = () => { state.browsePlatform = button.dataset.platform === 'Other websites' ? 'Other' : button.dataset.platform; renderBrowse(); }); $('#browse-refresh').onclick = () => renderBrowse();
  const trendingSlot = gallery.querySelector('[data-trending-auth]');
  if (trendingSlot) showAuthRequired(trendingSlot, { platform: active || 'platform', pageUrl: '', onRetry: async () => renderBrowse() }); $('#discover-active').onclick = discoverActiveTab; gallery.querySelectorAll('[data-browse-save]').forEach((button, index) => button.onclick = async () => { const duplicate = await storage.findDuplicate(videos[index]); if (duplicate) return toast('Already in Gallery'); await storage.saveVideo(videos[index]); track('saved', videos[index]); toast('Saved to Gallery'); }); gallery.querySelectorAll('[data-browse-download]').forEach((button, index) => button.onclick = () => doDownload(videos[index])); gallery.querySelectorAll('[data-browse-dismiss]').forEach((button, index) => button.onclick = async (event) => { event.stopPropagation(); await dismissRecommendation(videos[index]?.id || videos[index]?.url, 'not-interested'); toast('Recommendation dismissed'); renderBrowse(); });
}
async function renderBrowse() {
  gallery.innerHTML = '<section class="browse-dashboard"><p class="browse-empty">Loading recommendations…</p></section>';
  try {
    await renderBrowseInner();
  } catch {
    gallery.innerHTML = `<section class="browse-dashboard"><div class="auth-required"><strong>Recommendations unavailable</strong><span>Something went wrong while building your feed. Your saved videos are unaffected.</span><div class="auth-actions"><button type="button" class="primary-button" id="rec-retry">Retry</button></div></div></section>`;
    $('#rec-retry').onclick = () => renderBrowse();
  }
}
async function discoverActiveTab() {
  if (typeof chrome === 'undefined' || !chrome.tabs?.query) return toast('Open a public website in Chrome first');
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const adapter = adaptersFor(tab?.url || '')[0];
  if (!adapter) return toast('No public page found');
  const result = await adapter.getFeed();
  if (!result.supported) {
    if (result?.error?.code === 'AUTH_REQUIRED') {
      await renderBrowse();
      const slot = document.querySelector('[data-browse-auth]');
      if (slot) showAuthRequired(slot, { platform: adapter.platform, pageUrl: tab.url, onRetry: async () => discoverActiveTab() });
      return;
    }
    return toast(result.reason || 'Feed unavailable');
  }
  const normalized = result.videos.map(video => ({ ...video, platform: video.platform || adapter.platform, canonicalUrl: video.canonicalUrl || video.url || tab.url, pageUrl: video.pageUrl || tab.url, creator: video.creator || { name: '', username: '', profileUrl: '' } }));
  if (!normalized.length) return toast('Nothing discovered on this page');
  state.videos = [...normalized, ...state.videos];
  state.browsePlatform = normalized[0].platform;
  renderBrowse();
  toast('Active page discovered');
}
function wireApiSettings() {
  const input = document.querySelector('#api-base-url');
  const result = document.querySelector('#api-result');
  const button = document.querySelector('#api-save');
  if (!input || !button || !result) return;
  storage.getApiBaseUrl().then(url => { input.value = url; }).catch(() => { });
  storage.getApiToken().then(token => { const field = document.querySelector('#api-token'); if (field) field.value = token; }).catch(() => { });
  button.onclick = async () => {
    const value = input.value.trim();
    if (!value) { result.textContent = 'Enter a server URL.'; result.className = 'settings-result error'; return; }
    try {
      await storage.setApiBaseUrl(value);
      await storage.setApiToken(document.querySelector('#api-token')?.value || '');
    } catch (reason) {
      result.textContent = reason.message;
      result.className = 'settings-result error';
      return;
    }
    result.textContent = 'Testing...';
    result.className = 'settings-result';
    const health = await storage.checkHealth();
    if (health.ok) {
      result.textContent = 'Connected.';
      result.className = 'settings-result ok';
      const pending = await storage.getPendingSaves();
      if (pending.length) {
        const flushed = await storage.flushPending();
        result.textContent = `Connected — synced ${flushed.flushed} pending save(s).`;
      }
      await refresh();
      showApiStatus('connected');
    } else {
      result.textContent = health.error;
      result.className = 'settings-result error';
      showApiStatus('unreachable', false);
    }
  };
}
async function renderSettings() { const preferences = getPreferences(); gallery.innerHTML = `<section class="settings-panel"><span class="eyebrow">BACKEND</span><h2>Media Collector server</h2><p class="settings-hint">Videos and collections live on your Media Collector server, not in this browser profile.</p><label for="api-base-url">Server URL</label><input id="api-base-url" type="url" placeholder="http://localhost:8080"><label for="api-token">Access token (optional)</label><input id="api-token" type="password" autocomplete="off" placeholder="Only if the server requires one"><div class="settings-actions"><button id="api-save" class="primary-button" type="button">Save and test</button><span id="api-result" class="settings-result" role="status"></span></div><hr><span class="eyebrow">PREFERENCES</span><h2>Personalization</h2>${[['enabled', 'Personalize recommendations'], ['recommendationsEnabled', 'Enable recommendations'], ['trendingEnabled', 'Enable trending content'], ['trackSaved', 'Track saved videos'], ['trackFavorites', 'Track favorites'], ['trackViewing', 'Track viewing interactions']].map(([key, label]) => `<label><input type="checkbox" data-pref="${key}" ${preferences[key] !== false ? 'checked' : ''}>${label}</label>`).join('')}<h3>Platform preferences</h3>${platforms.map(platform => `<label><input type="checkbox" data-platform-pref="${platform}" ${(preferences.platforms || {})[platform] !== false ? 'checked' : ''}>${platform}</label>`).join('')}<button id="clear-personalization" class="danger-button" type="button">Clear Recommendation History</button><button id="reset-personalization" class="danger-button" type="button">Reset Personalization</button></section>`; gallery.querySelectorAll('[data-pref]').forEach(input => input.onchange = () => setPreferences({ [input.dataset.pref]: input.checked })); gallery.querySelectorAll('[data-platform-pref]').forEach(input => input.onchange = () => setPreferences({ platforms: { ...(getPreferences().platforms || {}), [input.dataset.platformPref]: input.checked } })); $('#clear-personalization').onclick = () => { if (window.confirm('Clear recommendation history?')) { clearPersonalization(); toast('Recommendation history cleared'); } }; $('#reset-personalization').onclick = async () => { if (window.confirm('Reset all personalization?')) { await resetPersonalization(); renderSettings(); toast('Personalization reset'); } }; wireApiSettings(); }
/**
 * The source filter, as a dropdown.
 *
 * The widget owns its open/close and keyboard behaviour (js/sources.js); the
 * only state it does not own is the selected source, which stays in the popup's
 * existing `state.source` string so the filter in `render()` is unchanged.
 */
const sourceMenu = createSourceMenu({
  toggle: $('#source-toggle'),
  menu: $('#source-menu'),
  label: $('#source-toggle-label'),
  count: $('#source-toggle-count'),
  icon: $('#source-toggle-icon'),
  clearButton: $('#clear-source'),
  isAuthenticated: authenticated,
  onSelect: source => { state.source = source; render(); }
});
function renderSources() { sourceMenu.refresh(state.videos, state.source); }

async function moveSelected() {
  const collections = await storage.getCollections();
  const target = window.prompt(`Move ${selectedVideos.size} video(s) to which folder?\nAvailable: ${collections.join(', ')}`);
  if (!target?.trim()) return;
  const folder = target.trim();
  if (!collections.includes(folder)) await storage.createCollection(folder);
  await Promise.all([...selectedVideos].map(id => storage.updateVideo(id, { collections: [folder] })));
  exitSelectionMode(); await refresh(); toast('Videos moved');
}
async function shareSelected() {
  const videos = state.videos.filter(video => selectedVideos.has(video.id));
  const text = videos.map(video => `${video.title}\n${video.url}`).join('\n\n');
  try { if (navigator.share) await navigator.share({ title: 'Shared videos', text }); else await navigator.clipboard.writeText(text); toast(navigator.share ? 'Share sheet opened' : 'Video links copied'); } catch (error) { if (error.name !== 'AbortError') toast('Sharing is unavailable'); }
  // Dismissing the native share sheet is still a finished share, so the mode ends
  // either way rather than stranding the user in selection.
  exitSelectionMode();
}
async function deleteSelected() {
  if (!window.confirm(`Delete ${selectedVideos.size} selected video(s)?`)) return;
  await Promise.all([...selectedVideos].map(id => storage.deleteVideo(id)));
  exitSelectionMode(); await refresh(); toast('Videos deleted');
}
async function favoriteSelected() {
  await Promise.all([...selectedVideos].map(id => storage.updateVideo(id, { favorite: true })));
  exitSelectionMode(); await refresh(); toast('Videos added to Favorites');
}
/**
 * The collections view: a card per collection with a preview and a New badge.
 *
 * <p>Kept as a card grid rather than the previous list of name chips because a
 * collection is identified by what is in it. The name is a label; the two
 * thumbnails next to it are what actually tells the viewer which folder they mean.
 *
 * <p>The summary fetch is separate from `getCollections()` on purpose. Counts and
 * previews come from one aggregated request that the server answers with a single
 * membership scan, and it is only issued when this view is opened - a normal
 * gallery load pays nothing for it. If the backend is unreachable the view still
 * renders, deriving both from the videos already in memory.
 */
async function renderCollections() {
  // `getCollectionSummary` is an enrichment, not a requirement. A 500 or a
  // malformed body must not blank the whole view, so a rejection falls through to
  // null and the cards are built from the local library alone.
  const [collections, summaries] = await Promise.all([
    storage.getCollections(),
    storage.getCollectionSummary().catch(() => null),
  ]);
  // The summary endpoint reports every collection it knows about, including any
  // created between the two calls; union the two so a card never flickers out.
  // `name` is taken from the union and the summary contributes only the data
  // columns, so the key can never be written twice.
  const summaryByName = new Map((summaries || []).map((item) => [item.name, item]));
  const names = [...new Set([...collections, ...summaryByName.keys()])];
  const cards = buildCollectionCards(
    names.map((name) => {
      const { videoCount, previews } = summaryByName.get(name) || {};
      return { name, videoCount, previews };
    }),
    state.videos,
    viewedIds(),
  );

  gallery.innerHTML =
    `<div class="collections-panel"><div class="collection-heading"><div><span class="eyebrow">ORGANIZE YOUR LIBRARY</span><h2>Collections</h2></div><button class="add-collection" id="add-collection" title="Create collection">＋</button></div>` +
    `<div class="collection-grid">${cards.map(collectionCardHtml).join('') || '<p class="collection-empty">No collections yet. Save a few videos and groups will form from their titles.</p>'}</div></div>`;

  // A hotlink-protected or since-deleted preview must fall back rather than leave a
  // broken image. Each tile carries its next-best URL, so walk down before the
  // placeholder - the same ladder the gallery cards use.
  const placeholder = placeholderThumbnail();
  gallery.querySelectorAll('.collection-preview img[data-preview]').forEach((image) => {
    image.addEventListener('error', () => {
      const next = image.dataset.alt;
      if (next) {
        delete image.dataset.alt;
        image.src = next;
        return;
      }
      if (image.src !== placeholder) image.src = placeholder;
    });
  });

  $('#add-collection').onclick = async () => { const name = window.prompt('Collection name'); if (name?.trim()) { await storage.createCollection(name.trim()); await renderCollections(); toast('Collection created'); } };
  gallery.querySelectorAll('[data-collection]').forEach(card => card.onclick = () => { state.collection = state.collection === card.dataset.collection ? '' : card.dataset.collection; state.view = 'all'; document.querySelectorAll('.nav-item').forEach(item => item.classList.toggle('active', item.dataset.view === 'all')); render(); });
}

/**
 * One collection card.
 *
 * <p>The New badge reads "New N" whenever there is more than one unread video and
 * a bare "New" for exactly one, because the number stops being informative once
 * it is on every card. The count is the number of members never opened, not the
 * number saved recently.
 *
 * <p>Thumbnails are rendered at the size the browser was given, with no `srcset`
 * and no downscaled variant, and carry intrinsic dimensions so the grid does not
 * reflow as they arrive.
 */
function collectionCardHtml(card) {
  const previews = card.previews.length
    ? card.previews
      .map((preview) =>
        preview.src
          ? `<img src="${escapeHtml(preview.src)}" alt="" loading="lazy" decoding="async" data-preview="1"` +
          `${preview.fallback ? ` data-alt="${escapeHtml(preview.fallback)}"` : ''} width="320" height="180">`
          : `<span class="collection-preview-empty" aria-hidden="true"></span>`)
      .join('')
    : `<span class="collection-preview-empty" aria-hidden="true"></span>`;

  const badge = card.isNew
    ? `<span class="collection-new" title="${card.newCount} video(s) in this collection have never been opened">` +
    `<span class="collection-new-dot" aria-hidden="true"></span>New${card.newCount > 1 ? ` ${card.newCount}` : ''}</span>`
    : '';

  return (
    `<button class="collection-card ${state.collection === card.name ? 'selected' : ''}" data-collection="${escapeHtml(card.name)}">` +
    `<span class="collection-preview">${previews}</span>` +
    `<span class="collection-meta"><span class="collection-name">${escapeHtml(card.name)}</span>` +
    `<span class="collection-stats">${badge}<b>${card.videoCount}</b></span></span></button>`
  );
}

/**
 * Updates just the New badges in place after a video is opened.
 *
 * <p>Called from the single "user opened a video" path. The video list has not
 * changed - only what counts as viewed - so recomputing the counts and rewriting
 * the badge text is instant and costs no request. Once the last unread member of
 * a collection has been watched, its badge disappears entirely.
 */
function refreshCollectionBadges() {
  if (state.view !== 'collections') return;
  gallery.querySelectorAll('.collection-card').forEach((card) => {
    const name = card.dataset.collection;
    const newCount = newCountForCollection(name, state.videos, viewedIds());
    let badge = card.querySelector('.collection-new');
    if (newCount > 0) {
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'collection-new';
        badge.innerHTML = '<span class="collection-new-dot" aria-hidden="true"></span>New';
        card.querySelector('.collection-stats')?.prepend(badge);
      }
      badge.innerHTML = `<span class="collection-new-dot" aria-hidden="true"></span>New${newCount > 1 ? ` ${newCount}` : ''}`;
      badge.title = `${newCount} video(s) in this collection have never been opened`;
    } else {
      badge?.remove();
    }
  });
}

/**
 * Loads the library from the backend, applying the minimum-duration rule once.
 *
 * <p>The filter lives here rather than inside `filterVideos` or `render` on
 * purpose. Applied here, every consumer sees the same set - the gallery, the
 * browse sections, the autocomplete and the collection cards - so a collection can
 * never advertise "New 2" and then open to show nothing. Applied in a view, the
 * views would disagree with each other, and with the counts on the cards.
 *
 * <p>Filtering at load also means one pass over the records instead of one per
 * render. Videos whose duration could not be measured are kept: see
 * `js/filters/duration.js`.
 */
async function refresh() { vvLog('Refreshing video list'); const loaded = await storage.getVideos(); state.videos = filterByDuration(loaded); const hidden = loaded.length - state.videos.length; if (hidden) vvLog(`Hidden ${hidden} video(s) shorter than the minimum duration`); vvLog(`Videos loaded: ${state.videos.length}`); render(); }
// ---------------------------------------------------------------------------
// Videos found on the active page
// ---------------------------------------------------------------------------
// Appears only when the page carries more than one video. Each entry is saved
// through the same `storage.saveVideo` -> `js/api.js` -> POST /api/videos path
// the single-video form already uses; no endpoint is added or bypassed.

let pageVideos = [];
let selectedPageVideos = new Set();

/** Builds the same record shape `saveVideoFromLink` sends, from a discovered item. */
function pageVideoCandidate(item) {
  const url = item.url.trim();
  return {
    title: (item.title || '').trim() || sourceFor(url),
    url,
    pageUrl: item.pageUrl || url,
    contentUrl: url,
    canonicalUrl: item.pageUrl || url,
    platform: detectPlatform(url),
    thumbnail: item.thumbnail ? { url: item.thumbnail, width: null, height: null, format: '', quality: 'standard', source: 'page-video', alternatives: [] } : null,
    video: { duration: item.duration ?? null, width: item.width ?? null, height: item.height ?? null, aspectRatio: item.width && item.height ? Number((item.width / item.height).toFixed(3)) : null },
    metadata: { extractionMethod: [item.origin || 'page'], extractionSuccess: true }
  };
}

function pageVideoItemHtml(item, index) {
  const resolution = item.width && item.height ? `${item.width}×${item.height}` : '';
  // formatDuration(null) renders as "0:00", so an unknown duration is dropped
  // rather than shown as a real zero-length clip.
  const seconds = Number(item.duration);
  const duration = Number.isFinite(seconds) && seconds > 0 ? formatDuration(seconds) : '';
  const meta = [sourceFor(item.url), duration, resolution].filter(Boolean).join(' • ');
  return (
    `<label class="page-video" data-uid="${index}">` +
    `<input type="checkbox" data-page-video aria-label="Select ${escapeHtml(item.title || `Video ${index + 1}`)}">` +
    `<span class="page-video-thumb"><img src="${escapeHtml(item.thumbnail || placeholderThumbnail())}" alt="" loading="lazy" decoding="async" width="96" height="54"${item.thumbnail ? ' data-thumb="1"' : ''}></span>` +
    `<span class="page-video-body"><span class="page-video-title">${escapeHtml(item.title || `Video ${index + 1}`)}</span>` +
    `<span class="page-video-meta">${escapeHtml(meta)}</span>` +
    `<span class="page-video-url">${escapeHtml(item.url)}</span>` +
    `<span class="page-video-flags" data-flags></span></span></label>`
  );
}

function setPageVideoStatus(message) { $('#page-videos-status').textContent = message; }

function setPageVideoFlag(index, kind, text) {
  const row = document.querySelector(`.page-video[data-uid="${index}"]`);
  const slot = row?.querySelector('[data-flags]');
  if (!slot) return;
  const flag = document.createElement('span');
  flag.className = `page-video-flag is-${kind}`;
  flag.textContent = text;
  slot.appendChild(flag);
  if (kind === 'error') row.classList.add('has-error');
  if (kind === 'saved' || kind === 'done' || kind === 'queued') row.classList.add('is-done');
}

function updatePageVideoSelection(message) {
  const count = selectedPageVideos.size;
  const save = $('#page-videos-save');
  save.textContent = count ? `Save Selected (${count})` : 'Save Selected';
  save.disabled = count === 0;
  $('#page-video-list').querySelectorAll('.page-video').forEach(row => row.classList.toggle('is-selected', selectedPageVideos.has(Number(row.dataset.uid))));
  setPageVideoStatus(message ?? (count ? `${count} of ${pageVideos.length} selected` : `Select at least one of the ${pageVideos.length} videos found.`));
}

/**
 * Flags the videos already in the library.
 *
 * One read of the whole list, not one lookup per item, and purely a hint: the
 * server's own duplicate check on insert remains the thing that actually prevents
 * a second row. When the backend cannot be reached the flag is simply skipped
 * and the save reports the real outcome.
 */
async function markAlreadySaved() {
  let saved;
  try { saved = new Set((await storage.getVideos()).map(video => (video.url || '').trim())); }
  catch { return; }
  pageVideos.forEach((item, index) => { if (saved.has(item.url.trim())) setPageVideoFlag(index, 'saved', 'Already saved'); });
}

async function showPageVideos(videos) {
  pageVideos = videos;
  selectedPageVideos = new Set(videos.map((_, index) => index));
  $('#page-video-count').textContent = videos.length;
  $('#page-video-source').textContent = sourceFor(videos[0]?.pageUrl || videos[0]?.url || '');
  $('#page-video-list').innerHTML = videos.map(pageVideoItemHtml).join('');
  $('#page-videos').hidden = false;
  updatePageVideoSelection();
  await markAlreadySaved();
}
/**
 * Saves every chosen video, one request at a time.
 *
 * Sequential on purpose: the progress line has to describe what has actually been
 * committed, and three POSTs fired at once could not say that. Every outcome is
 * counted separately so a partial failure is never reported as a clean success —
 * a duplicate rejected by the server is reported as "already saved" rather than
 * being counted as a new row.
 */
async function saveSelectedPageVideos() {
  const chosen = [...selectedPageVideos].sort((a, b) => a - b).filter(index => pageVideos[index]);
  if (!chosen.length) { setPageVideoStatus('Select at least one video to save.'); return; }
  const save = $('#page-videos-save');
  save.disabled = true;
  save.textContent = 'Saving…';
  const results = { saved: [], queued: [], duplicate: [], failed: [] };
  try {
    for (const [position, index] of chosen.entries()) {
      setPageVideoStatus(`Saving ${position + 1} of ${chosen.length}…`);
      try {
        const { queued } = await storage.saveVideo(pageVideoCandidate(pageVideos[index]));
        if (queued) { results.queued.push(index); setPageVideoFlag(index, 'queued', 'Queued — backend unreachable'); }
        else { results.saved.push(index); setPageVideoFlag(index, 'done', 'Saved'); }
      } catch (reason) {
        if (reason?.kind === 'conflict' || reason?.kind === 'duplicate') {
          vvWarn(`Server reported a duplicate while saving a page video - HTTP status: ${reason?.status ?? 409}`);
          results.duplicate.push(index);
          setPageVideoFlag(index, 'saved', 'Already saved');
        } else {
          vvError('Page video save failed', reason?.status ? `HTTP status: ${reason.status}` : reason?.kind, reason?.message);
          results.failed.push(index);
          setPageVideoFlag(index, 'error', reason?.message || 'Failed to save');
        }
      }
    }
  } finally {
    // However the loop ended, the button has to come back to a usable state.
    const count = selectedPageVideos.size;
    save.textContent = count ? `Save Selected (${count})` : 'Save Selected';
  }
  const plural = count => `${count} video${count === 1 ? '' : 's'}`;
  const summary = [];
  if (results.saved.length) summary.push(`${plural(results.saved.length)} saved successfully.`);
  if (results.duplicate.length) summary.push(`${plural(results.duplicate.length)} already saved.`);
  if (results.queued.length) summary.push(`${plural(results.queued.length)} queued — the backend was unreachable.`);
  if (results.failed.length) summary.push(`${plural(results.failed.length)} failed.`);
  updatePageVideoSelection(summary.join(' ') || 'Nothing was saved.');
  if (results.saved.length || results.queued.length) {
    showApiStatus(results.failed.length ? 'partial' : 'saved', results.failed.length === 0);
    // The gallery is the proof the saves landed, so it is re-read from the server.
    await refresh();
  }
}

/**
 * Metadata for the tab the user is looking at, read from the live page.
 *
 * Returns null outside the extension — the Angular preview has no tabs API, so
 * the popup falls back to the plain "paste a link" form there, exactly as before.
 */
async function activeTabMetadata() {
  if (typeof chrome === 'undefined' || !chrome.tabs?.query || !chrome.tabs?.sendMessage) return null;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !/^https?:/i.test(tab.url || '')) return null;
    const response = await chrome.tabs.sendMessage(tab.id, { source: 'videovault-popup', message: 'videovault:extract' });
    return response && typeof response === 'object' ? response : null;
  } catch { return null; }
}
async function saveCurrentVideo() {
  vvLog('Save button clicked');
  const tabMetadata = await activeTabMetadata();
  // A page holding one video keeps the original one-at-a-time flow untouched. The
  // chooser only appears when the same page carries several distinct videos, so
  // the common case never gains an extra step.
  const discovered = Array.isArray(tabMetadata?.videos) ? tabMetadata.videos.filter(item => item?.url) : [];
  if (discovered.length > 1) { await showPageVideos(discovered); return; }
  await showSaveLinkForm(tabMetadata);
}
document.querySelectorAll('.nav-item').forEach(button => button.onclick = () => { state.view = button.dataset.view; document.querySelectorAll('.nav-item').forEach(item => item.classList.toggle('active', item === button)); render(); });
// ---------------------------------------------------------------------------
// Search
//
// The query itself is unchanged: `state.query` is still what `filterVideos`
// matches, so search still composes with the source filter, the collection
// filter, the view and the sort. The suggestions are purely additive — picking
// one just puts its title into the same input.
//
// Suggestions come from `state.videos`, which is already fully loaded, so there
// is no request and no external search engine involved.
// ---------------------------------------------------------------------------
const searchInput = $('#search-input');
const suggestionList = $('#search-suggestions');
let suggestions = [];
let suggestionIndex = -1;

/** Rebuilds the suggestion list for the current query. */
function renderSuggestions() {
  suggestions = suggestVideos(filteredLibrary(), state.query, 8);
  suggestionIndex = suggestions.length ? 0 : -1;
  if (!state.query.trim() || !suggestions.length) {
    // An empty query has nothing to suggest. A query with no matches says so
    // instead of showing a list the user cannot act on.
    suggestionList.innerHTML = state.query.trim() ? '<p class="search-suggestions-empty">No saved video matches that yet.</p>' : '';
    suggestionList.hidden = !state.query.trim();
    searchInput.setAttribute('aria-expanded', String(Boolean(state.query.trim())));
    return;
  }
  suggestionList.innerHTML = suggestions
    .map((video, index) => `<button type="button" role="option" class="search-suggestion${index === suggestionIndex ? ' is-active' : ''}" aria-selected="${index === suggestionIndex}" id="search-suggestion-${index}" data-suggestion="${index}"><span class="search-suggestion-title">${escapeHtml(video.title || 'Untitled video')}</span><span class="search-suggestion-meta">${escapeHtml(video.platform || '')}</span></button>`)
    .join('');
  suggestionList.hidden = false;
  searchInput.setAttribute('aria-expanded', 'true');
  searchInput.setAttribute('aria-activedescendant', `search-suggestion-${suggestionIndex}`);
}

function hideSuggestions() {
  suggestionList.hidden = true;
  suggestionList.innerHTML = '';
  searchInput.setAttribute('aria-expanded', 'false');
  searchInput.removeAttribute('aria-activedescendant');
  suggestionIndex = -1;
}

function highlightSuggestion(index) {
  if (!suggestions.length) return;
  suggestionIndex = (index + suggestions.length) % suggestions.length;
  suggestionList.querySelectorAll('.search-suggestion').forEach((button, position) => {
    const active = position === suggestionIndex;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-selected', String(active));
  });
  searchInput.setAttribute('aria-activedescendant', `search-suggestion-${suggestionIndex}`);
  suggestionList.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
}

/** Fills the input with a suggestion's title and re-filters through it. */
function chooseSuggestion(index) {
  const video = suggestions[index];
  if (!video) return;
  searchInput.value = video.title || '';
  state.query = searchInput.value;
  hideSuggestions();
  render();
}

searchInput.addEventListener('input', event => { state.query = event.target.value; render(); renderSuggestions(); });
searchInput.addEventListener('focus', () => { if (state.query.trim()) renderSuggestions(); });
searchInput.addEventListener('keydown', event => {
  if (event.key === 'Escape') { hideSuggestions(); return; }
  if (!suggestions.length || suggestionList.hidden) return;
  if (event.key === 'ArrowDown') { event.preventDefault(); highlightSuggestion(suggestionIndex + 1); }
  else if (event.key === 'ArrowUp') { event.preventDefault(); highlightSuggestion(suggestionIndex - 1); }
  else if (event.key === 'Enter') { event.preventDefault(); chooseSuggestion(suggestionIndex); }
});
// `pointerdown` fires before the input's `blur`, so the click is not lost to the
// list disappearing underneath it.
suggestionList.addEventListener('pointerdown', event => {
  const button = event.target.closest('[data-suggestion]');
  if (!button) return;
  event.preventDefault();
  chooseSuggestion(Number(button.dataset.suggestion));
});
document.addEventListener('pointerdown', event => {
  if (suggestionList.hidden) return;
  if (searchInput.contains(event.target) || suggestionList.contains(event.target)) return;
  hideSuggestions();
});

$('#sort-select').onchange = event => { state.sort = event.target.value; render(); };
$('#save-button').onclick = saveCurrentVideo;
$('#select-mode').onclick = toggleSelectionMode; $('#clear-selection').onclick = exitSelectionMode; $('#bulk-select-all').onclick = selectAllVisible; $('#bulk-move').onclick = moveSelected; $('#bulk-favorite').onclick = favoriteSelected; $('#bulk-share').onclick = shareSelected; $('#bulk-delete').onclick = deleteSelected;
// Each of these entry points is what puts the gallery into the matching mode and
// makes the card checkboxes appear.
document.querySelectorAll('[data-selection-action]').forEach(button => button.onclick = () => enterSelectionMode(button.dataset.selectionAction));
$('#page-videos-all').onclick = () => { pageVideos.forEach((_, index) => selectedPageVideos.add(index)); updatePageVideoSelection(); };
$('#page-videos-clear').onclick = () => { selectedPageVideos.clear(); updatePageVideoSelection(); };
$('#page-videos-save').onclick = saveSelectedPageVideos;
$('#page-videos-close').onclick = () => { $('#page-videos').hidden = true; };
$('#page-video-list').addEventListener('change', event => {
  const input = event.target.closest('[data-page-video]');
  const index = Number(input?.closest('.page-video')?.dataset.uid);
  if (!Number.isInteger(index)) return;
  if (input.checked) selectedPageVideos.add(index); else selectedPageVideos.delete(index);
  updatePageVideoSelection();
});
// A page thumbnail that is hotlink-blocked must not leave a broken image behind.
$('#page-video-list').addEventListener('error', event => {
  const image = event.target;
  if (image?.tagName === 'IMG' && image.dataset.thumb && image.src !== placeholderThumbnail()) image.src = placeholderThumbnail();
}, true);
// The light theme paints the page background, which lives on <html>; the class
// therefore goes on the document element too, or overscroll shows the dark canvas.
$('#theme-toggle').onclick = () => { const light = document.body.classList.toggle('light-theme'); document.documentElement.classList.toggle('light-theme', light); localStorage.setItem('videovault-theme', light ? 'light' : 'dark'); };
if (localStorage.getItem('videovault-theme') === 'light') { document.body.classList.add('light-theme'); document.documentElement.classList.add('light-theme'); }
document.addEventListener('keydown', event => { const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName); if (event.key === '/' && !typing) { event.preventDefault(); $('#search-input').focus(); } if (event.key === 'Escape') { if ($('#modal-root').innerHTML) $('#modal-root').innerHTML = ''; else if (sourceMenu.isOpen()) sourceMenu.close(); else if (!suggestionList.hidden) hideSuggestions(); else if (state.selectionMode) exitSelectionMode(); } });
try { if (typeof chrome !== 'undefined' && chrome.runtime?.sendNativeMessage && !window['videovault-ytdlp-autowire']) { window['videovault-ytdlp-autowire'] = true; setYtDlpBridge(createNativeYtDlpBridge()); } } catch { /* yt-dlp stays disabled */ }
// Print the backend this popup will talk to. Loading the library right after
// makes the very first console line a complete "where am I pointing" answer.
storage.getApiBaseUrl().then(baseUrl => vvLog(`Backend: ${baseUrl}`)).catch(() => { });
refresh();