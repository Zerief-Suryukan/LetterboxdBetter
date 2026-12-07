(async function () {
  'use strict';

  const sortApi = globalThis.LetterboxdBetterSort;
  const storageApi = globalThis.LetterboxdBetterStorage;
  if (!sortApi || !storageApi || typeof window === 'undefined' || !window.location) {
    return;
  }

  let safeStorage = null;
  try {
    safeStorage = window.sessionStorage;
  } catch {
    safeStorage = null;
  }

  function applyRedirectIfEnabled(settings) {
    if (!settings || !settings.autoSort) {
      return;
    }

    const decision = sortApi.shouldPerformSortRedirect({
      currentUrl: window.location.href,
      storage: safeStorage,
    });

    if (decision.redirect && decision.targetUrl && decision.targetUrl !== window.location.href) {
      window.location.replace(decision.targetUrl);
    }
  }

  const storageAdapter = storageApi.createStorageAdapter(globalThis);
  const initialSettings = await storageApi.getSettings(storageAdapter);
  applyRedirectIfEnabled(initialSettings);

  storageApi.subscribeSettingsChanged(globalThis, (nextSettings) => {
    applyRedirectIfEnabled(nextSettings);
  });
})();
