// @vitest-environment jsdom
//
// Tests for multi-video discovery in the VideoVault content script.
//
// The content script is a self-registering IIFE, so each case rebuilds the page
// and re-imports it with a fresh module registry to capture the message listener
// it registers. Nothing is exported for test purposes: the contract under test is
// what the popup actually receives back from `videovault:extract`.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const EXTRACTOR = '../src/components/video-vault/js/metadata/tabExtractor.js';

let listener;

beforeEach(() => {
  vi.resetModules();
  listener = null;
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  vi.stubGlobal('chrome', {
    runtime: { onMessage: { addListener: fn => { listener = fn; } } }
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Loads the content script and returns the response it sends for the active page. */
async function extract() {
  await import(EXTRACTOR);
  expect(listener, 'the content script must register a message listener').toBeTypeOf('function');
  let response;
  listener({ source: 'videovault-popup', message: 'videovault:extract' }, {}, value => { response = value; });
  return response;
}

const page = html => { document.body.innerHTML = html; };
const meta = html => { document.head.innerHTML = html; };
/** Absolute URL of a path on the page under test, whatever the jsdom origin is. */
const onPage = path => new URL(path, location.href).href;

describe('page video discovery', () => {
  it('finds every video on a page, not just the first', async () => {
    page(`
      <video aria-label="Clip one" src="/media/one.mp4"></video>
      <video aria-label="Clip two" src="/media/two.mp4"></video>
      <video aria-label="Clip three" src="/media/three.webm"></video>
    `);

    const response = await extract();

    expect(response.videos).toHaveLength(3);
    expect(response.videos.map(v => v.url)).toEqual([
      onPage('/media/one.mp4'),
      onPage('/media/two.mp4'),
      onPage('/media/three.webm'),
    ]);
    expect(response.videos.map(v => v.title)).toEqual(['Clip one', 'Clip two', 'Clip three']);
    expect(response.videos.every(v => v.pageUrl === location.href)).toBe(true);
  });

  it('keeps the single-video response shape intact', async () => {
    page('<video src="/media/only.mp4" width="640" height="360"></video>');

    const response = await extract();

    // Fields the existing save form already depends on.
    expect(response).toHaveProperty('title');
    expect(response).toHaveProperty('pageUrl');
    expect(response).toHaveProperty('url');
    expect(response).toHaveProperty('canonicalUrl');
    expect(response).toHaveProperty('thumbnail');
    expect(response).toHaveProperty('requiresLogin', false);
    expect(response).toHaveProperty('unavailable', false);
    expect(response.contentUrl).toBe(onPage('/media/only.mp4'));
    expect(response.video.width).toBe(640);
    expect(response.video.height).toBe(360);
    // One video on the page still reports as a single-item list.
    expect(response.videos).toHaveLength(1);
  });

  it('reports no videos for a page with none', async () => {
    page('<p>Just an article.</p>');

    const response = await extract();

    expect(response.videos).toEqual([]);
  });

  it('offers a file once even when two players share it', async () => {
    page(`
      <video src="/media/shared.mp4"></video>
      <video src="/media/shared.mp4"></video>
    `);

    const response = await extract();

    expect(response.videos).toHaveLength(1);
  });

  it('ignores sources that are not media files', async () => {
    page(`
      <video src="/media/real.mp4"></video>
      <video src="/tracker/beacon.gif"></video>
      <video src="/page/about.html"></video>
    `);

    const response = await extract();

    expect(response.videos.map(v => v.url)).toEqual([onPage('/media/real.mp4')]);
  });

  it('reads media URLs from <source> children and og:video', async () => {
    meta(`
      <meta property="og:title" content="Gallery page">
      <meta property="og:image" content="/poster.jpg">
      <meta property="og:video" content="https://cdn.example.com/hero.mp4">
    `);
    page(`
      <video poster="/local-poster.jpg">
        <source src="/media/from-source.m3u8">
      </video>
    `);

    const response = await extract();

    const urls = response.videos.map(v => v.url);
    expect(urls).toContain(onPage('/media/from-source.m3u8'));
    expect(urls).toContain('https://cdn.example.com/hero.mp4');
    // The poster is carried as the item thumbnail, not invented later.
    const fromSource = response.videos.find(v => v.url.endsWith('from-source.m3u8'));
    expect(fromSource.thumbnail).toBe(onPage('/local-poster.jpg'));
  });

  it('gives every item a URL of its own so the backend can tell them apart', async () => {
    page(`
      <video src="/media/a.mp4"></video>
      <video src="/media/b.mp4"></video>
    `);

    const response = await extract();

    const urls = response.videos.map(v => v.url);
    expect(new Set(urls).size).toBe(urls.length);
  });
});
