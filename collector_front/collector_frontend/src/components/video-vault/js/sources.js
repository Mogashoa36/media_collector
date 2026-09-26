// The source picker: "All Sources / YouTube / Facebook / …" as a dropdown.
//
// Replaces the always-open rail of source chips. The filtering itself is
// unchanged — the popup still keys on `sourceFor(url)`, so every option selects
// exactly the same set of videos the old rail did.
//
// Icons come from the site's *own* `/favicon.ico`, served by the site itself.
// That is not a third-party icon service: no new host, no new dependency, and it
// works identically in the extension and in the Angular preview. Hosts whose
// icon 404s are remembered and fall back to a generic globe drawn inline as a
// data URI, so a broken-image icon can never appear.
//
// The menu is a self-contained widget: `createSourceMenu` owns open/close,
// click-outside, Escape and arrow-key navigation, and reports the chosen source
// through one callback. It holds no library state of its own — the popup's
// existing `state.source` string remains the single source of truth.

import { detectPlatform, escapeHtml, sourceFor } from './utils.js';

/** Every saved video, grouped by the host it was saved from. */
export function sourceOptions(videos = []) {
  const counts = new Map();
  for (const video of videos || []) {
    const key = sourceFor(video.url || video.canonicalUrl || '');
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }

  const options = [...counts]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, count]) => ({ key, count, platform: '', label: key }));

  // A friendly name is used only when it identifies the host unambiguously:
  // `youtu.be` and `youtube.com` are genuinely different filters, so two hosts
  // sharing a platform name both keep their hostname.
  const byPlatform = new Map();
  for (const option of options) {
    const platform = detectPlatform(`https://${option.key}`);
    option.platform = platform === 'Other' ? '' : platform;
    if (option.platform) byPlatform.set(option.platform, (byPlatform.get(option.platform) || 0) + 1);
  }
  for (const option of options) {
    if (option.platform && byPlatform.get(option.platform) === 1) option.label = option.platform;
  }
  return options;
}

/** Total saved videos, i.e. the count shown against "All Sources". */
export function totalCount(options = []) {
  return options.reduce((sum, option) => sum + option.count, 0);
}

/** Inline globe, used whenever a site has no icon we can load. */
export const GENERIC_SITE_ICON = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#a3a3a3" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.9 2.6 15.1 0 18M12 3c-2.6 2.9-2.6 15.1 0 18"/></svg>',
)}`;

/** Hosts that already failed; remembered so the menu stops re-requesting them. */
const iconlessHosts = new Set();

const HOSTNAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;

/**
 * The site's own favicon, or `''` when there is nothing sensible to ask for.
 *
 * A source key is a hostname, but a record with no usable URL lands on the
 * literal `'Other'`, which is not a host and must not become a request.
 */
export function faviconUrlFor(source = '') {
  if (!source || iconlessHosts.has(source) || !HOSTNAME.test(source)) return '';
  return `https://${source}/favicon.ico`;
}

/** Remembers that a host has no usable icon, so the fallback is instant next time. */
export function noteMissingFavicon(source = '') {
  if (source) iconlessHosts.add(source);
}

/** The icon element for one source. Always renders an image that can load. */
export function siteIconHtml(source = '') {
  const live = faviconUrlFor(source);
  const url = live || GENERIC_SITE_ICON;
  return (
    `<span class="site-icon" aria-hidden="true">` +
    `<img src="${escapeHtml(url)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"` +
    `${live ? ` data-favicon="${escapeHtml(source)}"` : ''}></span>`
  );
}

function optionHtml(row, isAuthenticated, id) {
  const selected = row.isSelected;
  const hint = row.key && row.label !== row.key ? row.key : 'Every saved video';
  return (
    `<button type="button" role="option" id="${id}" class="source-option${selected ? ' is-selected' : ''}"` +
    ` aria-selected="${selected}" data-source="${escapeHtml(row.key)}" title="${escapeHtml(hint)}">` +
    siteIconHtml(row.key) +
    `<span class="source-option-name">${escapeHtml(row.label)}</span>` +
    `${isAuthenticated(row.key) ? '<span class="auth-tick" title="Signed in">✓</span>' : ''}` +
    `<span class="source-option-count">${row.count}</span></button>`
  );
}


/**
 * Wires the picker to the popup.
 *
 * @param {object} elements  toggle / menu / label / count / icon / clearButton
 * @param {Function} isAuthenticated  (sourceKey) => boolean, for the signed-in tick
 * @param {Function} onSelect  (sourceKey) => void — the popup assigns state.source
 * @returns {{ refresh: Function, close: Function, isOpen: Function }}
 */
export function createSourceMenu({ toggle, menu, label, count, icon, clearButton, isAuthenticated, onSelect }) {
  let rows = [];
  let open = false;
  let active = -1;

  function paintToggle() {
    const selected = rows.find((row) => row.isSelected) || rows[0];
    if (!selected) return;
    label.textContent = selected.label;
    // The count is read straight off the loaded library — never a made-up number.
    count.textContent = String(selected.count);
    icon.innerHTML = siteIconHtml(selected.isSelected ? selected.key : '');
    toggle.setAttribute('aria-label', `Source: ${selected.label}. ${selected.count} videos. Change source`);
  }

  function optionElements() {
    return [...menu.querySelectorAll('.source-option')];
  }

  function highlight(index) {
    const options = optionElements();
    if (!options.length) return;
    if (index < 0) {
      // Closing: nothing is highlighted any more, and no option is announced as
      // active to a screen reader.
      active = -1;
      options.forEach((option) => option.classList.remove('is-active'));
      return;
    }
    // Wraps at both ends, so holding ArrowDown cycles instead of sticking.
    active = (index + options.length) % options.length;
    options.forEach((option, position) => option.classList.toggle('is-active', position === active));
    toggle.setAttribute('aria-activedescendant', options[active].id);
    options[active].scrollIntoView({ block: 'nearest' });
  }

  function setOpen(next) {
    if (open === next) return;
    open = next;
    menu.hidden = !next;
    toggle.setAttribute('aria-expanded', String(next));
    if (next) {
      active = Math.max(0, rows.findIndex((row) => row.isSelected));
      highlight(active);
    } else {
      highlight(-1);
      toggle.removeAttribute('aria-activedescendant');
    }
  }

  function choose(key) {
    setOpen(false);
    toggle.focus();
    onSelect(key);
  }

  toggle.addEventListener('click', () => setOpen(!open));
  toggle.addEventListener('keydown', (event) => {
    if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      setOpen(true);
      highlight(event.key === 'ArrowDown' ? active + 1 : active - 1);
      return;
    }
    if (!open) return;
    if (event.key === 'ArrowDown') { event.preventDefault(); highlight(active + 1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); highlight(active - 1); }
    else if (event.key === 'Home') { event.preventDefault(); highlight(0); }
    else if (event.key === 'End') { event.preventDefault(); highlight(rows.length - 1); }
    else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const option = optionElements()[active];
      if (option) choose(option.dataset.source);
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      setOpen(false);
    }
  });

  // One delegated listener for the whole menu, so rebuilding the options on every
  // render cannot leave a stale handler behind.
  menu.addEventListener('click', (event) => {
    const option = event.target.closest('.source-option');
    if (option) choose(option.dataset.source);
  });
  menu.addEventListener('pointermove', (event) => {
    const option = event.target.closest('.source-option');
    if (option) highlight(optionElements().indexOf(option));
  });

  // A favicon that 404s (or is blocked) must leave the generic globe behind, not
  // a broken-image glyph. Captured so it also fires for images that were already
  // in flight when the listener was attached.
  menu.addEventListener(
    'error',
    (event) => {
      const image = event.target;
      if (image?.tagName !== 'IMG' || !image.dataset.favicon) return;
      noteMissingFavicon(image.dataset.favicon);
      image.removeAttribute('data-favicon');
      image.src = GENERIC_SITE_ICON;
    },
    true,
  );

  document.addEventListener('pointerdown', (event) => {
    if (!open) return;
    if (menu.contains(event.target) || toggle.contains(event.target)) return;
    setOpen(false);
  });

  clearButton?.addEventListener('click', () => {
    onSelect('');
    toggle.focus();
  });

  return {
    /** Rebuilds from the library, keeping the current selection if it still exists. */
    refresh(videos, selected) {
      const options = sourceOptions(videos);
      const keys = new Set(options.map((option) => option.key));
      const activeKey = selected && keys.has(selected) ? selected : '';
      rows = [
        { key: '', label: 'All Sources', count: totalCount(options), isSelected: activeKey === '' },
        ...options.map((option) => ({ ...option, isSelected: option.key === activeKey })),
      ];

      menu.innerHTML = rows
        .map((row, index) => optionHtml(row, isAuthenticated || (() => false), `source-option-${index}`))
        .join('');
      clearButton.hidden = !activeKey;
      paintToggle();
      // The old option elements are gone, so the highlight index no longer means
      // anything: close rather than leave the menu open with nothing highlighted.
      if (open) setOpen(false);
    },
    close: () => setOpen(false),
    isOpen: () => open,
  };
}
