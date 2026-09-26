// Platform routing: URL -> platform name -> adapter instance.

import { adapterForPlatform } from './adapters.js';

export const platforms = ['YouTube', 'TikTok', 'Reddit', 'Instagram', 'X / Twitter', 'Vimeo', 'Facebook'];

const hosts = {
  YouTube: ['youtube.com', 'youtu.be'],
  TikTok: ['tiktok.com'],
  Reddit: ['reddit.com'],
  Instagram: ['instagram.com'],
  'X / Twitter': ['x.com', 'twitter.com'],
  Vimeo: ['vimeo.com'],
  Facebook: ['facebook.com', 'fb.watch'],
};

/**
 * True only when `hostname` is one of `domain` or a real subdomain of it.
 *
 * A plain `hostname.endsWith(domain)` is not equivalent: it also matches
 * "evilyoutube.com" for "youtube.com". Every platform check in the codebase
 * goes through this function so look-alike hosts are never handed to a platform's
 * embed or extractor.
 */
export function hostMatches(hostname, domain) {
  if (!hostname || !domain) return false;
  const host = String(hostname).toLowerCase().replace(/^www\./, '');
  const target = String(domain).toLowerCase();
  return host === target || host.endsWith(`.${target}`);
}

function hostnameOf(url) {
  return new URL(url).hostname.replace(/^www\./, '');
}

function platformsFor(hostname) {
  return platforms.filter((platform) => hosts[platform].some((host) => hostMatches(hostname, host)));
}

export function platformForUrl(url) {
  try {
    return platformsFor(hostnameOf(url))[0] || 'Other';
  } catch {
    return 'Other';
  }
}

export function adaptersFor(url) {
  try {
    const matched = platformsFor(hostnameOf(url));
    return (matched.length ? matched : ['Other']).map((platform) => adapterForPlatform(platform, url));
  } catch {
    return [];
  }
}

