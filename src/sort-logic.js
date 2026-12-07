(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.LetterboxdBetterSort = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SORT_GUARD_STORAGE_KEY = 'lb_better_sort_guard_v1';
  const DEFAULT_COOLDOWN_MS = 5000;

  const RESERVED_ROOT_SEGMENTS = new Set([
    'about',
    'account',
    'activity',
    'actor',
    'ajax',
    'api',
    'apps',
    'contact',
    'country',
    'crew',
    'csi',
    'decade',
    'director',
    'film',
    'films',
    'followers',
    'following',
    'genre',
    'home',
    'journal',
    'language',
    'legal',
    'likes',
    'list',
    'lists',
    'members',
    'messages',
    'notifications',
    'patron',
    'popular',
    'privacy',
    'pro',
    'reviews',
    'search',
    'settings',
    'signin',
    'signup',
    'studio',
    'support',
    'tag',
    'terms',
    'this-week',
    'watchlist',
    'welcome',
    'year',
  ]);

  function parseUrl(urlLike) {
    if (!urlLike) return null;
    if (typeof urlLike === 'string') {
      try {
        return new URL(urlLike);
      } catch {
        return null;
      }
    }
    if (typeof urlLike.pathname === 'string' && typeof urlLike.origin === 'string') {
      return {
        origin: urlLike.origin,
        pathname: urlLike.pathname,
        search: urlLike.search || '',
        hash: urlLike.hash || '',
      };
    }
    return null;
  }

  function getSortedProfileFilmsTarget(urlLike) {
    const parsed = parseUrl(urlLike);
    if (!parsed) return null;

    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length !== 2) {
      return null;
    }

    const [username, section] = segments;
    if (section.toLowerCase() !== 'films') {
      return null;
    }

    if (!/^[a-zA-Z0-9_.-]+$/.test(username)) {
      return null;
    }

    if (RESERVED_ROOT_SEGMENTS.has(username.toLowerCase())) {
      return null;
    }

    const search = parsed.search || '';
    const hash = parsed.hash || '';
    return `${parsed.origin}/${username}/films/by/date/${search}${hash}`;
  }

  function normalizePath(pathname) {
    return pathname.endsWith('/') ? pathname : `${pathname}/`;
  }

  function shouldPerformSortRedirect(options) {
    const {
      currentUrl,
      storage = null,
      now = Date.now(),
      cooldownMs = DEFAULT_COOLDOWN_MS,
    } = options || {};

    const parsed = parseUrl(currentUrl);
    if (!parsed) {
      return { redirect: false, targetUrl: null, reason: 'invalid-url' };
    }

    const targetUrl = getSortedProfileFilmsTarget(parsed);
    if (!targetUrl) {
      return { redirect: false, targetUrl: null, reason: 'not-profile-films-root' };
    }

    const currentNormalized = normalizePath(parsed.pathname);

    if (storage && typeof storage.getItem === 'function') {
      try {
        const rawGuard = storage.getItem(SORT_GUARD_STORAGE_KEY);
        if (rawGuard) {
          const guard = JSON.parse(rawGuard);
          if (
            guard &&
            guard.fromPathname === currentNormalized &&
            typeof guard.timestamp === 'number' &&
            now - guard.timestamp >= 0 &&
            now - guard.timestamp < cooldownMs
          ) {
            return { redirect: false, targetUrl: null, reason: 'loop-guard-active' };
          }
        }
      } catch {
        // Ignore malformed guard payload and proceed cleanly.
      }
    }

    if (storage && typeof storage.setItem === 'function') {
      try {
        storage.setItem(
          SORT_GUARD_STORAGE_KEY,
          JSON.stringify({
            fromPathname: currentNormalized,
            toUrl: targetUrl,
            timestamp: now,
          })
        );
      } catch {
        // Storage may be unavailable in restricted frames; do not crash.
      }
    }

    return { redirect: true, targetUrl, reason: 'match' };
  }

  return {
    RESERVED_ROOT_SEGMENTS,
    SORT_GUARD_STORAGE_KEY,
    DEFAULT_COOLDOWN_MS,
    getSortedProfileFilmsTarget,
    shouldPerformSortRedirect,
  };
});
