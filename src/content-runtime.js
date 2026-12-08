(async function () {
  'use strict';

  const storageApi = globalThis.LetterboxdBetterStorage;
  const runtimeApi = globalThis.LetterboxdBetterRuntime;
  const sortApi = globalThis.LetterboxdBetterSort;

  if (!storageApi || !runtimeApi || typeof document === 'undefined' || typeof window === 'undefined') {
    return;
  }

  if (typeof window.fetch !== 'function') {
    return;
  }

  const storageAdapter = storageApi.createStorageAdapter(globalThis);
  const cache = storageApi.createRuntimeCache(storageAdapter);
  const fetcher = runtimeApi.createRuntimeFetcher({
    fetchImpl: window.fetch.bind(window),
    cache,
    maxConcurrent: runtimeApi.DEFAULT_MAX_CONCURRENT,
    minIntervalMs: runtimeApi.DEFAULT_MIN_INTERVAL_MS,
  });

  let controller = null;
  let autoSortEnabled = true;

  function enableRuntimeBadges() {
    if (controller) return;
    controller = runtimeApi.createPosterRuntimeController({
      doc: document,
      win: window,
      fetcher,
    });
    controller.start();
  }

  function disableRuntimeBadges() {
    if (controller) {
      controller.destroy();
      controller = null;
    }
    document.querySelectorAll(`.${runtimeApi.BADGE_CLASS}`).forEach((el) => el.remove());
    document.querySelectorAll('[data-lb-better-status]').forEach((el) => {
      el.removeAttribute('data-lb-better-status');
      el.removeAttribute('data-lb-better-endpoint');
    });
  }

  if (sortApi) {
    document.addEventListener(
      'click',
      (event) => {
        if (!autoSortEnabled) return;
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
          return;
        }
        const target = event.target;
        const anchor = target && typeof target.closest === 'function' ? target.closest('a[href]') : null;
        if (!anchor) return;
        if (anchor.target && anchor.target !== '_self') return;

        try {
          const resolved = new URL(anchor.getAttribute('href'), window.location.origin);
          if (resolved.origin !== window.location.origin) return;
          const sortedTarget = sortApi.getSortedProfileFilmsTarget(resolved.href);
          if (sortedTarget && sortedTarget !== resolved.href) {
            anchor.setAttribute('href', sortedTarget);
          }
        } catch {}
      },
      true
    );
  }

  const initialSettings = await storageApi.getSettings(storageAdapter);
  autoSortEnabled = Boolean(initialSettings && initialSettings.autoSort);
  if (initialSettings.showRuntime) {
    enableRuntimeBadges();
  }

  storageApi.subscribeSettingsChanged(globalThis, (nextSettings) => {
    autoSortEnabled = Boolean(nextSettings && nextSettings.autoSort);
    if (nextSettings.showRuntime) {
      enableRuntimeBadges();
    } else {
      disableRuntimeBadges();
    }
  });
})();