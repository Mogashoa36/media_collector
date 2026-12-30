export const MOCK_VIDEOS = [
  { id: 'mock-1', title: 'Spring Boot Microservices Tutorial', url: 'https://www.youtube.com/watch?v=demo-spring', thumbnail: 'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=900&q=80', platform: 'YouTube', savedAt: '2026-09-04T01:00:00', favorite: true, collections: ['Java', 'Tutorials'] },
  { id: 'mock-2', title: 'Build a Calm, Focused Workspace', url: 'https://vimeo.com/76979871', thumbnail: 'https://images.unsplash.com/photo-1497366754035-f200968a6e72?w=900&q=80', platform: 'Vimeo', savedAt: '2026-09-02T12:30:00', favorite: false, collections: ['Entertainment'] },
  { id: 'mock-3', title: 'Angular Signals in 15 Minutes', url: 'https://www.youtube.com/watch?v=demo-angular', thumbnail: 'https://images.unsplash.com/photo-1555066931-4365d14bab8c?w=900&q=80', platform: 'YouTube', savedAt: '2026-08-28T09:15:00', favorite: false, collections: ['Angular', 'Tutorials'] },
  { id: 'mock-4', title: 'A Walk Through Tokyo at Night', url: 'https://www.tiktok.com/@videovault/video/demo', thumbnail: 'https://images.unsplash.com/photo-1540959733332-eab4deabeeaf?w=900&q=80', platform: 'TikTok', savedAt: '2026-08-21T18:00:00', favorite: true, collections: ['Entertainment'] }
];
export { detectPlatform } from './metadata/platformDetector.js';
import { extractMetadata } from './metadata/metadataExtractor.js';
export function formatDate(date) { return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(date)); }
export function escapeHtml(value = '') { return String(value ?? '').replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char])); }
export function makeId() { return `video-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; }
export function placeholderThumbnail() { return `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="100%" height="100%" fill="#1b1b1b"/><rect x="8" y="8" width="304" height="164" rx="8" fill="none" stroke="#343434"/><circle cx="160" cy="78" r="18" fill="none" stroke="#a3a3a3" stroke-width="3"/><polygon points="158,68 158,88 178,88 178,68" fill="#a3a3a3"/></svg>')}`; }
export function thumbnailFor(url) { return `https://image.thum.io/get/width/900/crop/600/${encodeURIComponent(url)}`; }
// Metadata fetches get a hard deadline: without one a slow or hanging page
// leaves the popup stuck on "Extracting metadata..." indefinitely.
export const METADATA_FETCH_TIMEOUT_MS = 10000;

/**
 * Best-effort metadata for a page URL.
 *
 * Inside the extension this runs the full native pipeline (platform detection,
 * JSON-LD, Open Graph, `<video>` inspection, thumbnail scoring). The legacy
 * browser-side HTML scrape that used to sit in this function has been removed:
 * an unconditional `return` above made it unreachable, and it duplicated logic
 * that already lives in `js/metadata/`.
 *
 * If the native pipeline fails entirely, oEmbed is tried as a last resort.
 */
export async function fetchVideoMetadata(url) {
  try {
    if (typeof chrome === 'undefined' || !chrome.runtime?.id) throw new Error('Browser preview cannot fetch cross-origin pages');
    return await extractMetadata(url, url, { timeoutMs: METADATA_FETCH_TIMEOUT_MS });
  } catch {
    try {
      const response = await fetch(`https://noembed.com/embed?url=${encodeURIComponent(url)}`, { credentials: 'omit', signal: AbortSignal.timeout(METADATA_FETCH_TIMEOUT_MS) });
      if (!response.ok) return { status: response.status };
      const data = await response.json();
      return { status: response.status, title: data.title, thumbnail: data.thumbnail_url };
    } catch {
      return {};
    }
  }
}
export function sourceFor(url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'Other'; } }
export function formatDuration(seconds) {
  if (!Number.isFinite(Number(seconds)) || Number(seconds) < 0) return '';
  const total = Math.round(Number(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remaining = total % 60;
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}` : `${minutes}:${String(remaining).padStart(2, '0')}`;
}