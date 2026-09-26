// Which saved videos the user has actually opened.
//
// "New" means *never viewed* — not *recently added*. A freshly saved video is
// New, and so is one saved months ago that has never been played; a video stops
// being New the first time it is opened and stays that way.
//
// Storage: `localStorage` under `videovault_viewed_videos`, the same origin-scoped
// store and key naming the rest of the popup already uses (`videovault-theme`,
// `videovault-authenticated:*`, `videovault-personalization-events`). That origin
// is stable for the extension and for the Angular preview, so the state survives
// closing the popup, a browser reload, an Angular reload and reopening the
// extension. Nothing is sent anywhere and no backend table is added: view state is
// per-device, so the server is not the right owner of it.
//
// Deliberately *not* built on `js/personalization/tracking.js`, even though that
// module also sees `opened` events: those events are a capped (500), opt-out
// behavioural log that "Clear Recommendation History" is allowed to erase. The New
// badge must not disappear because a recommendation history was cleared, so it gets
// its own small store rather than borrowing a lossy one.
//
// Reads are synchronous because the gallery paints badges in one pass. If storage
// is unavailable (private mode, blocked site data) the module degrades to an
// in-memory mirror, so the UI still works for the session.

const KEY = 'videovault_viewed_videos';
/** Oldest entries are dropped past this many, keeping the blob small. */
const MAX_ENTRIES = 2000;

let memory = null;

/** `{ [videoId]: viewedAtTimestamp }`, or `{}` when storage is unusable. */
function readStore() {
  if (memory) return memory;
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || '{}');
    memory = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    memory = {};
  }
  return memory;
}

function writeStore(store) {
  memory = store;
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    /* storage unavailable: the in-memory mirror above still carries the session */
  }
}

/** Every viewed video id, as a Set. */
export function viewedIds() {
  return new Set(Object.keys(readStore()));
}

/** True once the user has opened this video. A missing record means "New". */
export function isViewed(id) {
  return Boolean(id) && Object.hasOwn(readStore(), id);
}

/** Records a first view. Idempotent: re-opening does not move the timestamp. */
export function markViewed(id) {
  if (!id) return;
  const store = readStore();
  if (Object.hasOwn(store, id)) return;
  const next = { ...store, [id]: Date.now() };
  const keys = Object.keys(next);
  // Insertion order is chronological, so the oldest ids are the ones to drop.
  if (keys.length > MAX_ENTRIES) for (const stale of keys.slice(0, keys.length - MAX_ENTRIES)) delete next[stale];
  writeStore(next);
}

/** Marks a video New again. Exposed for tests and for a future "mark unread". */
export function markUnviewed(id) {
  if (!id) return;
  const store = readStore();
  if (!Object.hasOwn(store, id)) return;
  const next = { ...store };
  delete next[id];
  writeStore(next);
}

/** When the video was first opened, or 0 when it never was. */
export function viewedAt(id) {
  return Number(readStore()[id]) || 0;
}
