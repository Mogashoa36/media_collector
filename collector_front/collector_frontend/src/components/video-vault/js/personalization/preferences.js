// Local personalization preferences.
//
// Preferences live in localStorage (the popup has its own origin-scoped store).
// Behavioural signals are split: events are written to localStorage, while the
// selection counter and feedback store are written to chrome.storage.local when
// available. Any "clear" action must therefore touch BOTH stores — previously
// "Clear Recommendation History" only touched localStorage, so inside Chrome it
// silently did nothing.

const KEY = 'videovault-personalization-preferences';
const EVENTS_KEY = 'videovault-personalization-events';
const COUNTS_KEY = 'videovault-selection-counts';
const FEEDBACK_KEY = 'videovault-recommendation-feedback';

const defaults = { enabled: true, trackSaved: true, trackFavorites: true, trackViewing: true, cloud: false, recommendationsEnabled: true, trendingEnabled: true, platforms: {} };

function hasExtensionStore() {
  return typeof chrome !== 'undefined' && Boolean(chrome.storage?.local);
}

function removeEverywhere(keys) {
  for (const key of keys) localStorage.removeItem(key);
  if (!hasExtensionStore()) return Promise.resolve();
  try {
    return Promise.resolve(chrome.storage.local.remove(keys)).catch(() => {});
  } catch {
    return Promise.resolve();
  }
}

export function getPreferences() {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...defaults };
  }
}

export function setPreferences(updates) {
  const next = { ...getPreferences(), ...updates };
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

/** Clears the behavioural event log from both stores. */
export function clearPersonalization() {
  return removeEverywhere([EVENTS_KEY]);
}

/** Clears every personalization signal and restores the default preferences. */
export async function resetPersonalization() {
  await removeEverywhere([EVENTS_KEY, COUNTS_KEY, FEEDBACK_KEY]);
  localStorage.setItem(KEY, JSON.stringify({ ...defaults }));
  return { ...defaults };
}
