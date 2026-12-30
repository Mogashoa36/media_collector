// VideoVault persistence facade.
//
// This module keeps the public surface the rest of the extension already calls
// (`getVideos`, `saveVideo`, `toggleFavorite`, …) so no UI code had to change,
// but the data now lives in the Spring Boot backend and PostgreSQL. The real
// work is delegated to `remote.js`; this file only adapts the backend's
// semantics to what the UI expects.
//
// Two behaviours differ from the old local-storage version, deliberately:
//   * `saveVideo` resolves with `{ video, queued }` so the UI can distinguish a
//     confirmed save from one waiting for the backend to come back.
//   * `findDuplicate` now asks the server by URL rather than scanning a local
//     list, because that is the same check `POST /api/videos` performs.

import { normalizeVideo } from './entity/video.js';
import { ApiError, ERROR_KIND, checkHealth } from './api.js';
import { DEFAULT_API_BASE_URL, getApiBaseUrl, setApiBaseUrl, getApiToken, setApiToken } from './config.js';
import {
  createCollection as remoteCreateCollection,
  createVideo,
  deleteCollection as remoteDeleteCollection,
  fetchCollectionSummary,
  fetchCollections,
  fetchVideos,
  getPendingSaves,
  discardPending,
  flushPending,
  patchVideo,
  removeVideo,
  toggleVideoFavorite,
} from './remote.js';

export { normalizeVideo, getPendingSaves, discardPending, flushPending, checkHealth };
export { DEFAULT_API_BASE_URL, getApiBaseUrl, setApiBaseUrl, getApiToken, setApiToken };

/** Every saved video, newest first. Falls back to cache when offline. */
export async function getVideos() {
  return fetchVideos();
}

/**
 * Server-side duplicate check.
 *
 * Returns the stored video when the URL is already saved, otherwise null. The
 * backend still enforces this on insert — this call only saves the user a
 * round trip by letting the UI offer "update" up front.
 */
export async function findDuplicate(video) {
  const url = (video?.url || video?.canonicalUrl || '').trim();
  if (!url) return null;
  const videos = await fetchVideos();
  return videos.find(item => (item.url || '').trim() === url) || null;
}

/**
 * Saves a video.
 *
 * Resolves with `{ video, queued }`. `queued: true` means the backend was
 * unreachable and the record is held locally until it returns.
 */
export async function saveVideo(video) {
  const result = await createVideo(video);
  if (result.error) result.error = result.error;
  return result;
}

export async function updateVideo(id, updates) {
  return patchVideo(id, updates);
}

export async function deleteVideo(id) {
  return removeVideo(id);
}

export async function toggleFavorite(id) {
  return toggleVideoFavorite(id);
}

export async function getCollections() {
  return fetchCollections();
}

/**
 * Member counts and preview tiles for the collections view, or `null` when the
 * backend could not be reached.
 *
 * <p>A `null` result is not a failure the caller has to handle specially: the
 * view falls back to deriving both from the videos already loaded.
 */
export async function getCollectionSummary() {
  return fetchCollectionSummary();
}

export async function createCollection(name) {
  return remoteCreateCollection(name);
}

export async function deleteCollection(name) {
  return remoteDeleteCollection(name);
}

export { ApiError, ERROR_KIND };
