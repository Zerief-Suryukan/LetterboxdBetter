(async function () {
  'use strict';

  const storageApi = globalThis.LetterboxdBetterStorage;
  const runtimeApi = globalThis.LetterboxdBetterRuntime;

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
  });

  let controller = null;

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

  const initialSettings = await storageApi.getSettings(storageAdapter);
  if (initialSettings.showRuntime) {
    enableRuntimeBadges();
  }

  storageApi.subscribeSettingsChanged(globalThis, (nextSettings) => {
    if (nextSettings.showRuntime) {
      enableRuntimeBadges();
    } else {
      disableRuntimeBadges();
    }
  });
})();
