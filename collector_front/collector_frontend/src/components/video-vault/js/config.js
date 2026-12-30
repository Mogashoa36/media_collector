// Single source of truth for where the Spring Boot backend lives.
//
// Every module reads the base URL from here, so pointing the extension at a
// different backend is a one-line change rather than a search across files.
//
// The value is overridable at runtime from extension storage, which is what
// makes a loaded (unpacked) extension usable against a developer's local
// backend without editing and reloading source.

export const DEFAULT_API_BASE_URL = 'http://localhost:8080';

const API_URL_KEY = 'videovault_api_base_url';

/** Injected at build time by the bundler/packaging step for production bundles. */
const BUILD_TIME_API_BASE_URL =
  typeof globalThis !== 'undefined' && globalThis.VIDEOVAULT_API_BASE_URL
    ? String(globalThis.VIDEOVAULT_API_BASE_URL)
    : '';

function chromeStorageGet(key) {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return null;
  return new Promise(resolve => {
    try {
      chrome.storage.local.get(key, result => resolve(result?.[key] ?? null));
    } catch {
      resolve(null);
    }
  });
}

function chromeStorageSet(key, value) {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return Promise.resolve();
  return new Promise(resolve => {
    try {
      chrome.storage.local.set({ [key]: value }, () => resolve());
    } catch {
      resolve();
    }
  });
}

let cachedBaseUrl = null;

/**
 * Resolves the backend base URL, without a trailing slash.
 *
 * Precedence: runtime override > build-time value > localhost default.
 */
export async function getApiBaseUrl() {
  if (cachedBaseUrl) return cachedBaseUrl;
  const stored = await chromeStorageGet(API_URL_KEY);
  const chosen = stored || BUILD_TIME_API_BASE_URL || DEFAULT_API_BASE_URL;
  cachedBaseUrl = String(chosen).replace(/\/+$/, '');
  return cachedBaseUrl;
}

/** Points the extension at a different backend; persists across sessions. */
export async function setApiBaseUrl(value) {
  const trimmed = String(value || '').trim().replace(/\/+$/, '');
  // Saved videos are sent to this address, so only http(s) URLs are accepted.
  if (trimmed && !/^https?:\/\/[^\s/]+/i.test(trimmed)) {
    throw new Error('The server URL must start with http:// or https://');
  }
  cachedBaseUrl = trimmed || null;
  await chromeStorageSet(API_URL_KEY, trimmed);
  return cachedBaseUrl;
}

/** True when the user has explicitly chosen a backend. */
export async function isApiBaseUrlOverridden() {
  return Boolean(await chromeStorageGet(API_URL_KEY));
}

const API_TOKEN_KEY = 'videovault_api_token';

let cachedToken = null;

/** Shared secret sent as `X-API-Key`. Empty when the backend does not require one. */
export async function getApiToken() {
  if (cachedToken !== null) return cachedToken;
  cachedToken = String((await chromeStorageGet(API_TOKEN_KEY)) || '');
  return cachedToken;
}

export async function setApiToken(value) {
  cachedToken = String(value || '').trim();
  await chromeStorageSet(API_TOKEN_KEY, cachedToken);
  return cachedToken;
}

export { API_URL_KEY, API_TOKEN_KEY };
