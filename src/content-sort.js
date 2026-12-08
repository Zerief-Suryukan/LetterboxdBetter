(function () {
  'use strict';

  const sortApi = globalThis.LetterboxdBetterSort;
  const storageApi = globalThis.LetterboxdBetterStorage;
  if (!sortApi || !storageApi || typeof window === 'undefined' || !window.location) {
    return;
  }

  const LOCAL_AUTOSORT_KEY = 'lb_better_auto_sort_v1';

  let safeSessionStorage = null;
  try {
    safeSessionStorage = window.sessionStorage;
  } catch {
    safeSessionStorage = null;
  }

  function readLocalAutoSortHint() {
    try {
      const val = window.localStorage.getItem(LOCAL_AUTOSORT_KEY);
      if (val === '0') return false;
      if (val === '1') return true;
    } catch {}
    return null;
  }

  function writeLocalAutoSortHint(enabled) {
    try {
      window.localStorage.setItem(LOCAL_AUTOSORT_KEY, enabled ? '1' : '0');
    } catch {}
  }

  function performImmediateRedirect() {
    const decision = sortApi.shouldPerformSortRedirect({
      currentUrl: window.location.href,
      storage: safeSessionStorage,
    });

    if (decision.redirect && decision.targetUrl && decision.targetUrl !== window.location.href) {
      try {
        if (typeof window.stop === 'function') {
          window.stop();
        }
      } catch {}
      window.location.replace(decision.targetUrl);
      return true;
    }
    return false;
  }

  const candidateTarget = sortApi.getSortedProfileFilmsTarget(window.location.href);
  const localHint = readLocalAutoSortHint();

  if (candidateTarget && localHint !== false) {
    const redirected = performImmediateRedirect();
    if (redirected) {
      const adapter = storageApi.createStorageAdapter(globalThis);
      storageApi.getSettings(adapter).then((settings) => {
        writeLocalAutoSortHint(Boolean(settings && settings.autoSort));
      });
      return;
    }
  }

  const storageAdapter = storageApi.createStorageAdapter(globalThis);
  storageApi.getSettings(storageAdapter).then((initialSettings) => {
    const enabled = Boolean(initialSettings && initialSettings.autoSort);
    writeLocalAutoSortHint(enabled);
    if (enabled && candidateTarget) {
      performImmediateRedirect();
    }
  });

  storageApi.subscribeSettingsChanged(globalThis, (nextSettings) => {
    const enabled = Boolean(nextSettings && nextSettings.autoSort);
    writeLocalAutoSortHint(enabled);
    if (enabled) {
      performImmediateRedirect();
    }
  });
})();