(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.LetterboxdBetterRuntime = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEFAULT_MAX_CONCURRENT = 4;
  const BADGE_CLASS = 'lb-better-runtime-badge';
  const HOST_CLASS = 'lb-better-poster-host';

  function getBrowserUILanguage(env) {
    const targetEnv = env || (typeof globalThis !== 'undefined' ? globalThis : {});

    try {
      if (targetEnv.browser && targetEnv.browser.i18n && typeof targetEnv.browser.i18n.getUILanguage === 'function') {
        const uiLang = targetEnv.browser.i18n.getUILanguage();
        if (uiLang) return uiLang;
      }
    } catch {
      // Fallback to navigator.language below
    }

    try {
      if (targetEnv.chrome && targetEnv.chrome.i18n && typeof targetEnv.chrome.i18n.getUILanguage === 'function') {
        const uiLang = targetEnv.chrome.i18n.getUILanguage();
        if (uiLang) return uiLang;
      }
    } catch {
      // Fallback to navigator.language below
    }

    if (targetEnv.navigator) {
      if (targetEnv.navigator.language) {
        return targetEnv.navigator.language;
      }
      if (Array.isArray(targetEnv.navigator.languages) && targetEnv.navigator.languages.length > 0) {
        return targetEnv.navigator.languages[0];
      }
    }

    return 'en';
  }

  function getRuntimeUnit(language) {
    const normalized = String(language || '').trim().toLowerCase();
    return normalized.startsWith('tr') ? 'dk' : 'min';
  }

  function formatRuntime(runTime, language) {
    if (typeof runTime !== 'number' || !Number.isFinite(runTime) || runTime <= 0) {
      return null;
    }
    const minutes = Math.round(runTime);
    if (minutes <= 0) {
      return null;
    }
    return `${minutes} ${getRuntimeUnit(language)}`;
  }

  function normalizeDetailsEndpoint(rawEndpoint, origin) {
    if (typeof rawEndpoint !== 'string') return null;
    const trimmed = rawEndpoint.trim();
    if (!trimmed) return null;

    const baseOrigin = origin || 'https://letterboxd.com';
    try {
      const parsed = new URL(trimmed, baseOrigin);
      if (parsed.origin !== new URL(baseOrigin).origin) {
        return null;
      }
      return {
        key: `${parsed.pathname}${parsed.search}`,
        url: parsed.href,
      };
    } catch {
      return null;
    }
  }

  function extractRuntimeFromPayload(payload) {
    if (!payload || typeof payload !== 'object') {
      return null;
    }
    const raw = payload.runTime;
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
      return null;
    }
    return Math.round(raw);
  }

  function createRuntimeFetcher(options) {
    const {
      fetchImpl,
      cache,
      maxConcurrent = DEFAULT_MAX_CONCURRENT,
      logger = console,
    } = options || {};

    if (typeof fetchImpl !== 'function') {
      throw new Error('createRuntimeFetcher requires a fetchImpl function');
    }

    const inFlight = new Map();
    const queue = [];
    let activeCount = 0;

    function drainQueue() {
      while (activeCount < maxConcurrent && queue.length > 0) {
        const next = queue.shift();
        activeCount += 1;
        Promise.resolve()
          .then(next.task)
          .then(next.resolve, next.reject)
          .finally(() => {
            activeCount -= 1;
            drainQueue();
          });
      }
    }

    function schedule(task) {
      return new Promise((resolve, reject) => {
        queue.push({ task, resolve, reject });
        drainQueue();
      });
    }

    async function fetchAndParse(endpointUrl, endpointKey) {
      let response;
      try {
        response = await fetchImpl(endpointUrl, {
          credentials: 'same-origin',
          headers: {
            Accept: 'application/json',
          },
        });
      } catch (err) {
        if (logger && typeof logger.warn === 'function') {
          logger.warn('[Letterboxd Better] Network error fetching runtime:', endpointKey, err);
        }
        return null;
      }

      if (!response || !response.ok) {
        if (logger && typeof logger.warn === 'function') {
          logger.warn(
            '[Letterboxd Better] Non-OK response for runtime:',
            response ? response.status : 'unknown',
            endpointKey
          );
        }
        return null;
      }

      let payload;
      try {
        payload = await response.json();
      } catch (err) {
        if (logger && typeof logger.warn === 'function') {
          logger.warn('[Letterboxd Better] Failed to parse runtime JSON:', endpointKey, err);
        }
        return null;
      }

      const runTime = extractRuntimeFromPayload(payload);
      if (cache && typeof cache.set === 'function') {
        await cache.set(endpointKey, runTime);
      }
      return runTime;
    }

    async function getRuntime(endpointUrl, endpointKey) {
      if (cache && typeof cache.get === 'function') {
        const cached = await cache.get(endpointKey);
        if (cached && cached.hit) {
          return cached.runTime;
        }
      }

      if (inFlight.has(endpointKey)) {
        return inFlight.get(endpointKey);
      }

      const requestPromise = schedule(() => fetchAndParse(endpointUrl, endpointKey)).finally(() => {
        inFlight.delete(endpointKey);
      });

      inFlight.set(endpointKey, requestPromise);
      return requestPromise;
    }

    return {
      getRuntime,
      getActiveCount: () => activeCount,
      getQueueLength: () => queue.length,
    };
  }

  function createPosterRuntimeController(options) {
    const {
      doc,
      win,
      fetcher,
      getLanguage = () => getBrowserUILanguage(win),
      rootMargin = '250px 0px',
    } = options || {};

    const trackedCards = new WeakMap();
    const pendingElementMap = new WeakMap();
    let intersectionObserver = null;
    let mutationObserver = null;
    let destroyed = false;

    function findPosterHost(cardEl) {
      if (!cardEl) return null;
      if (typeof cardEl.matches === 'function' && cardEl.matches('.film-poster, .poster')) {
        return cardEl;
      }
      if (typeof cardEl.querySelector === 'function') {
        return cardEl.querySelector('.film-poster, .poster') || cardEl;
      }
      return cardEl;
    }

    function ensureBadge(cardEl, text) {
      const host = findPosterHost(cardEl);
      if (!host) return null;

      const existing = typeof host.querySelector === 'function' ? host.querySelector(`.${BADGE_CLASS}`) : null;
      if (existing) {
        existing.textContent = text;
        return existing;
      }

      if (typeof win.getComputedStyle === 'function') {
        const computedPos = win.getComputedStyle(host).position;
        if (!computedPos || computedPos === 'static') {
          host.classList.add(HOST_CLASS);
        }
      }

      const badge = doc.createElement('span');
      badge.className = BADGE_CLASS;
      badge.textContent = text;
      badge.setAttribute('aria-hidden', 'true');
      if (badge.dataset) {
        badge.dataset.lbBetterBadge = '1';
      }
      host.appendChild(badge);
      return badge;
    }

    async function processCard(cardEl) {
      if (destroyed || !cardEl) return;

      const rawEndpoint = cardEl.getAttribute('data-details-endpoint');
      const origin = (win.location && win.location.origin) || 'https://letterboxd.com';
      const normalized = normalizeDetailsEndpoint(rawEndpoint, origin);
      if (!normalized) {
        cardEl.setAttribute('data-lb-better-status', 'no-runtime');
        return;
      }

      const status = cardEl.getAttribute('data-lb-better-status');
      const lastEndpoint = cardEl.getAttribute('data-lb-better-endpoint');
      if (
        (status === 'loading' || status === 'done' || status === 'no-runtime') &&
        lastEndpoint === normalized.key
      ) {
        return;
      }

      cardEl.setAttribute('data-lb-better-status', 'loading');
      cardEl.setAttribute('data-lb-better-endpoint', normalized.key);

      const runTime = await fetcher.getRuntime(normalized.url, normalized.key);
      if (destroyed) return;
      if (cardEl.isConnected === false) return;
      if (cardEl.getAttribute('data-details-endpoint') !== rawEndpoint) return;

      const label = formatRuntime(runTime, getLanguage());
      if (!label) {
        cardEl.setAttribute('data-lb-better-status', 'no-runtime');
        return;
      }

      ensureBadge(cardEl, label);
      cardEl.setAttribute('data-lb-better-status', 'done');
    }

    function observeCard(cardEl) {
      if (destroyed || !cardEl || typeof cardEl.getAttribute !== 'function') return;

      const rawEndpoint = cardEl.getAttribute('data-details-endpoint');
      if (!rawEndpoint) return;

      if (trackedCards.get(cardEl) === rawEndpoint) {
        return;
      }
      trackedCards.set(cardEl, rawEndpoint);
      cardEl.setAttribute('data-lb-better-status', 'queued');

      if (intersectionObserver) {
        pendingElementMap.set(cardEl, rawEndpoint);
        intersectionObserver.observe(cardEl);
      } else {
        processCard(cardEl);
      }
    }

    function scan(rootNode) {
      if (destroyed || !rootNode) return;
      if (typeof rootNode.matches === 'function' && rootNode.matches('[data-details-endpoint]')) {
        observeCard(rootNode);
      }
      if (typeof rootNode.querySelectorAll === 'function') {
        const cards = rootNode.querySelectorAll('[data-details-endpoint]');
        for (const card of cards) {
          observeCard(card);
        }
      }
    }

    function isSelfBadgeNode(node) {
      if (!node || node.nodeType !== 1) return false;
      if (node.dataset && node.dataset.lbBetterBadge === '1') return true;
      if (node.classList && typeof node.classList.contains === 'function') {
        return node.classList.contains(BADGE_CLASS);
      }
      return false;
    }

    function start() {
      if (typeof win.IntersectionObserver === 'function') {
        intersectionObserver = new win.IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (!entry.isIntersecting && entry.intersectionRatio <= 0) {
                continue;
              }
              const cardEl = entry.target;
              intersectionObserver.unobserve(cardEl);
              pendingElementMap.delete(cardEl);
              processCard(cardEl);
            }
          },
          { rootMargin, threshold: 0.01 }
        );
      }

      scan(doc);

      const observeTarget = doc.body || doc.documentElement;
      if (observeTarget && typeof win.MutationObserver === 'function') {
        mutationObserver = new win.MutationObserver((mutations) => {
          if (destroyed) return;
          for (const mutation of mutations) {
            if (mutation.type === 'attributes' && mutation.attributeName === 'data-details-endpoint') {
              observeCard(mutation.target);
              continue;
            }
            if (mutation.type === 'childList' && mutation.addedNodes) {
              for (const node of mutation.addedNodes) {
                if (!node || node.nodeType !== 1 || isSelfBadgeNode(node)) {
                  continue;
                }
                scan(node);
              }
            }
          }
        });

        mutationObserver.observe(observeTarget, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['data-details-endpoint'],
        });
      }
    }

    function destroy() {
      destroyed = true;
      if (intersectionObserver) {
        intersectionObserver.disconnect();
        intersectionObserver = null;
      }
      if (mutationObserver) {
        mutationObserver.disconnect();
        mutationObserver = null;
      }
    }

    return {
      start,
      destroy,
      scan,
      processCard,
    };
  }

  return {
    DEFAULT_MAX_CONCURRENT,
    BADGE_CLASS,
    HOST_CLASS,
    getBrowserUILanguage,
    getRuntimeUnit,
    formatRuntime,
    normalizeDetailsEndpoint,
    extractRuntimeFromPayload,
    createRuntimeFetcher,
    createPosterRuntimeController,
  };
});
