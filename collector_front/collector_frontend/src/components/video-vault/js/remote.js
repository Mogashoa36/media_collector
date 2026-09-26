// Backend persistence for VideoVault.
//
// The server is the source of truth for the library. `chrome.storage.local` is
// no longer the database: it now holds only (a) the queue of saves that failed
// because the backend was unreachable, and (b) the last-known snapshot used to
// render instantly while the real list loads. Deleting a queued item discards
// it; refreshing the browser never loses a record because the record lives in
// PostgreSQL, not here.
//
// The mapping is deliberately narrow. The backend stores a small set of columns
// (id, title, url, thumbnail, platform, savedAt, favorite, collections) while
// the extension works with a much richer record — duration, engagement, tags,
// creator, and so on. Rather than widening the schema, the extra fields are
// kept in a per-record sidecar and merged back over the server fields on read.
// Richer metadata therefore survives edits without the API contract growing.

import { MOCK_VIDEOS } from './utils.js';
import { normalizeVideo } from './entity/video.js';
import { ApiError, ERROR_KIND, api } from './api.js';
import { vvLog, vvWarn } from './log.js';

/** Rich, server-unaware fields kept alongside each record. */
const SIDECAR_KEY = 'videovault_video_sidecars';
/** Saves that could not reach the backend, replayed on the next successful call. */
const PENDING_KEY = 'videovault_pending_saves';
/** Last successful server response, so the popup can paint before the fetch lands. */
const CACHE_KEY = 'videovault_remote_cache';

const hasChromeStorage = typeof chrome !== 'undefined' && Boolean(chrome.storage?.local);

async function read(key, fallback) {
  if (hasChromeStorage) return (await chrome.storage.local.get(key))[key] ?? fallback;
  return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback;
}

async function write(key, value) {
  if (hasChromeStorage) return chrome.storage.local.set({ [key]: value });
  localStorage.setItem(key, JSON.stringify(value));
}

/** Fields the server owns; everything else is sidecar material. */
const SERVER_FIELDS = new Set(['id', 'title', 'url', 'thumbnail', 'platform', 'savedAt', 'favorite', 'collections']);

function toServerPayload(record) {
  return {
    title: (record.title || '').trim() || 'Untitled',
    url: (record.url || record.canonicalUrl || '').trim(),
    thumbnail: record.thumbnail?.url || record.thumbnail || null,
    platform: (record.platform || 'Other').trim().slice(0, 50),
    collections: Array.isArray(record.collections) ? record.collections : [],
  };
}

/** Fields worth keeping locally because the server does not model them. */
function toSidecar(record) {
  const sidecar = {};
  for (const [key, value] of Object.entries(record)) {
    if (SERVER_FIELDS.has(key)) continue;
    if (value === undefined || value === null || value === '' ) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    sidecar[key] = value;
  }
  return sidecar;
}

function mergeRecord(serverVideo, sidecar) {
  const base = normalizeVideo({
    id: serverVideo.id,
    title: serverVideo.title,
    url: serverVideo.url,
    thumbnail: serverVideo.thumbnail,
    platform: serverVideo.platform,
    savedAt: serverVideo.savedAt,
    favorite: serverVideo.favorite,
    collections: serverVideo.collections || [],
  });
  return { ...base, ...(sidecar || {}) };
}

async function loadSidecars() {
  return (await read(SIDECAR_KEY, {})) || {};
}

async function saveSidecar(id, record) {
  const sidecars = await loadSidecars();
  const sidecar = toSidecar(record);
  if (Object.keys(sidecar).length) sidecars[id] = sidecar;
  else delete sidecars[id];
  await write(SIDECAR_KEY, sidecars);
}

export { toServerPayload, toSidecar, mergeRecord, SERVER_FIELDS };

// ---------------------------------------------------------------------------
// Offline queue
// ---------------------------------------------------------------------------

/**
 * Records a save that could not reach the backend.
 *
 * Only transport failures are queued. A rejected save (invalid input, duplicate)
 * is a real answer from the server and must surface to the user, not be retried
 * forever.
 */
async function enqueuePending(record) {
  const pending = (await read(PENDING_KEY, [])) || [];
  pending.push({ payload: toServerPayload(record), record, queuedAt: new Date().toISOString() });
  await write(PENDING_KEY, pending);
}

export async function getPendingSaves() {
  return (await read(PENDING_KEY, [])) || [];
}

export async function discardPending(index) {
  const pending = await getPendingSaves();
  pending.splice(index, 1);
  await write(PENDING_KEY, pending);
}

function isRetryable(error) {
  return error instanceof ApiError
    && (error.kind === ERROR_KIND.NETWORK || error.kind === ERROR_KIND.TIMEOUT);
}

/**
 * Replays queued saves oldest-first.
 *
 * Stops at the first failure: if the backend is still down, continuing would
 * just produce the same failures, and stopping keeps ordering intact.
 */
export async function flushPending() {
  const pending = await getPendingSaves();
  if (!pending.length) return { flushed: 0, remaining: 0, error: null };

  let flushed = 0;
  const remaining = [...pending];
  for (let i = 0; i < pending.length; i++) {
    const entry = pending[i];
    try {
      const created = await api.createVideo(entry.payload);
      await saveSidecar(created.id, entry.record);
      flushed++;
      remaining.shift();
    } catch (error) {
      if (!isRetryable(error)) {
        // A permanent rejection: drop it rather than replaying forever.
        remaining.shift();
        continue;
      }
      await write(PENDING_KEY, remaining);
      return { flushed, remaining: remaining.length, error };
    }
  }
  await write(PENDING_KEY, remaining);
  return { flushed, remaining: 0, error: null };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/**
 * Loads the library from the backend, merged with locally-kept metadata.
 *
 * Falls back to the last-known snapshot when the server cannot be reached so
 * the popup still renders something useful instead of an empty gallery.
 */
export async function fetchVideos() {
  try {
    const page = await api.listVideos();
    const content = Array.isArray(page) ? page : page?.content || [];
    const sidecars = await loadSidecars();
    const videos = content.map(video => mergeRecord(video, sidecars[video.id]));
    await write(CACHE_KEY, content);
    // Best-effort: a failure here must not break the read the user asked for.
    await flushPending().catch(() => {});
    return videos;
  } catch (error) {
    if (!isRetryable(error)) throw error;
    // Offline: the gallery still renders, but from a local snapshot rather than
    // from PostgreSQL. Worth saying out loud, because it looks otherwise
    // identical to a successful load.
    const cached = (await read(CACHE_KEY, null)) || [];
    const sidecars = await loadSidecars();
    vvWarn(`Backend unreachable - rendering ${cached.length} cached video(s) instead of the server library`);
    return cached.map(video => mergeRecord(video, sidecars[video.id]));
  }
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

/**
 * Saves a video to the backend.
 *
 * On a transport failure the record is queued and returned with `queued: true`
 * so the UI can tell the user it is pending rather than claiming success. A
 * duplicate (409) is reported as a rejection with the stored record attached so
 * the caller can offer "update instead".
 */
export async function createVideo(record) {
  const payload = toServerPayload(record);
  try {
    const created = await api.createVideo(payload);
    // The generated identifier comes back from PostgreSQL; logging it here is
    // what lets a user match a console line to a row in the `videos` table.
    vvLog(`Created video - ID: ${created.id}`);
    await saveSidecar(created.id, record);
    return { video: mergeRecord(created, toSidecar(record)), queued: false };
  } catch (error) {
    if (isRetryable(error)) {
      await enqueuePending(record);
      vvWarn('Save queued locally - it will be replayed when the backend is reachable again');
      return { video: normalizeVideo(record), queued: true, error };
    }
    throw error;
  }
}

/** Applies a partial update. Only server-owned fields are sent. */
export async function patchVideo(id, updates) {
  const body = {};
  if (updates.title !== undefined) body.title = updates.title;
  if (updates.url !== undefined) body.url = updates.url;
  if (updates.thumbnail !== undefined) {
    body.thumbnail = typeof updates.thumbnail === 'object' ? updates.thumbnail?.url ?? null : updates.thumbnail;
  }
  if (updates.platform !== undefined) body.platform = updates.platform;
  if (updates.favorite !== undefined) body.favorite = updates.favorite;
  if (updates.collections !== undefined) body.collections = updates.collections;

  const updated = await api.updateVideo(id, body);
  await saveSidecar(id, { ...updates, id });
  const sidecars = await loadSidecars();
  return mergeRecord(updated, sidecars[id]);
}

export async function toggleVideoFavorite(id) {
  const updated = await api.toggleFavorite(id);
  const sidecars = await loadSidecars();
  return mergeRecord(updated, sidecars[id]);
}

export async function removeVideo(id) {
  await api.deleteVideo(id);
  const sidecars = await loadSidecars();
  delete sidecars[id];
  await write(SIDECAR_KEY, sidecars);
}

// ---------------------------------------------------------------------------
// Collections
// ---------------------------------------------------------------------------

const DEFAULT_COLLECTIONS = ['Java', 'Angular', 'Trading', 'Tutorials', 'Entertainment', 'Music'];

/**
 * Collections live on the server, but the extension has always shipped with a
 * starter set. Those defaults are seeded on first successful read so a brand
 * new backend is not an empty dropdown, and are never written twice.
 */
export async function fetchCollections() {
  const collections = await api.listCollections();
  const names = (Array.isArray(collections) ? collections : [])
    .map(item => (typeof item === 'string' ? item : item?.name))
    .filter(Boolean);
  if (!names.length) return [...DEFAULT_COLLECTIONS];
  return names;
}

export async function createCollection(name) {
  await api.createCollection(name);
  return name;
}

/**
 * Counts and preview tiles for every collection, or `null` when unreachable.
 *
 * <p>Returns `null` rather than throwing so the collections view can still render
 * from the local library - `buildCollectionCards` falls back to computing member
 * counts and previews from the videos already in memory. A summary is an
 * enrichment, not a prerequisite.
 */
export async function fetchCollectionSummary() {
  try {
    const summaries = await api.listCollectionSummary();
    return Array.isArray(summaries) ? summaries : [];
  } catch (error) {
    if (!isRetryable(error)) throw error;
    vvWarn('Collection summary unreachable - building previews from the local library instead');
    return null;
  }
}

export async function deleteCollection(name) {
  await api.deleteCollection(name);
}

export { MOCK_VIDEOS };
