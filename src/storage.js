(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.LetterboxdBetterStorage = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const CACHE_PREFIX = 'lb_rt_v1:';
  const SETTINGS_STORAGE_KEY = 'lb_better_settings_v1';
  const DEFAULT_SETTINGS = Object.freeze({
    showRuntime: true,
    autoSort: true,
  });
  const DEFAULT_VALID_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  const DEFAULT_EMPTY_TTL_MS = 24 * 60 * 60 * 1000;

  function createMemoryStorageArea() {
    const store = new Map();
    return {
      async get(keys) {
        const list = Array.isArray(keys) ? keys : [keys];
        const result = {};
        for (const key of list) {
          if (store.has(key)) {
            result[key] = store.get(key);
          }
        }
        return result;
      },
      async set(items) {
        for (const [key, value] of Object.entries(items)) {
          store.set(key, value);
        }
      },
      async remove(keys) {
        const list = Array.isArray(keys) ? keys : [keys];
        for (const key of list) {
          store.delete(key);
        }
      },
    };
  }

  function createStorageAdapter(env) {
    const targetEnv = env || (typeof globalThis !== 'undefined' ? globalThis : {});

    // Firefox / WebExtension standard Promise-based browser.storage.local
    if (targetEnv.browser && targetEnv.browser.storage && targetEnv.browser.storage.local) {
      const area = targetEnv.browser.storage.local;
      return {
        backend: 'browser.storage.local',
        get: (keys) => area.get(keys),
        set: (items) => area.set(items),
        remove: (keys) => area.remove(keys),
      };
    }

    // Chromium chrome.storage.local (supports callback + runtime.lastError across MV2/MV3 versions)
    if (targetEnv.chrome && targetEnv.chrome.storage && targetEnv.chrome.storage.local) {
      const area = targetEnv.chrome.storage.local;
      const getRuntimeError = () => targetEnv.chrome.runtime && targetEnv.chrome.runtime.lastError;

      return {
        backend: 'chrome.storage.local',
        get(keys) {
          return new Promise((resolve, reject) => {
            area.get(keys, (items) => {
              const err = getRuntimeError();
              if (err) {
                reject(new Error(err.message || 'chrome.storage.local.get failed'));
                return;
              }
              resolve(items || {});
            });
          });
        },
        set(items) {
          return new Promise((resolve, reject) => {
            area.set(items, () => {
              const err = getRuntimeError();
              if (err) {
                reject(new Error(err.message || 'chrome.storage.local.set failed'));
                return;
              }
              resolve();
            });
          });
        },
        remove(keys) {
          return new Promise((resolve, reject) => {
            area.remove(keys, () => {
              const err = getRuntimeError();
              if (err) {
                reject(new Error(err.message || 'chrome.storage.local.remove failed'));
                return;
              }
              resolve();
            });
          });
        },
      };
    }

    // Fallback memory adapter when running outside an extension environment (e.g., tests or sandbox)
    const mem = createMemoryStorageArea();
    return {
      backend: 'memory',
      get: mem.get,
      set: mem.set,
      remove: mem.remove,
    };
  }

  function normalizeSettings(raw) {
    const obj = raw && typeof raw === 'object' ? raw : {};
    return {
      showRuntime: typeof obj.showRuntime === 'boolean' ? obj.showRuntime : DEFAULT_SETTINGS.showRuntime,
      autoSort: typeof obj.autoSort === 'boolean' ? obj.autoSort : DEFAULT_SETTINGS.autoSort,
    };
  }

  async function getSettings(storageAdapter, logger = console) {
    try {
      const result = await storageAdapter.get(SETTINGS_STORAGE_KEY);
      return normalizeSettings(result ? result[SETTINGS_STORAGE_KEY] : null);
    } catch (err) {
      if (logger && typeof logger.warn === 'function') {
        logger.warn('[Letterboxd Better] Failed to read settings:', err);
      }
      return { ...DEFAULT_SETTINGS };
    }
  }

  async function saveSettings(storageAdapter, partial, logger = console) {
    const current = await getSettings(storageAdapter, logger);
    const next = normalizeSettings({ ...current, ...(partial || {}) });
    await storageAdapter.set({ [SETTINGS_STORAGE_KEY]: next });
    return next;
  }

  function subscribeSettingsChanged(env, onChange) {
    const targetEnv = env || (typeof globalThis !== 'undefined' ? globalThis : {});
    const storageNs =
      (targetEnv.browser && targetEnv.browser.storage) ||
      (targetEnv.chrome && targetEnv.chrome.storage) ||
      null;

    if (!storageNs || !storageNs.onChanged || typeof storageNs.onChanged.addListener !== 'function') {
      return () => {};
    }

    const listener = (changes, areaName) => {
      if (areaName && areaName !== 'local') return;
      if (!changes || !changes[SETTINGS_STORAGE_KEY]) return;
      onChange(normalizeSettings(changes[SETTINGS_STORAGE_KEY].newValue));
    };

    storageNs.onChanged.addListener(listener);
    return () => {
      if (typeof storageNs.onChanged.removeListener === 'function') {
        storageNs.onChanged.removeListener(listener);
      }
    };
  }

  function createRuntimeCache(storageAdapter, options) {
    const {
      validTtlMs = DEFAULT_VALID_TTL_MS,
      emptyTtlMs = DEFAULT_EMPTY_TTL_MS,
      now = () => Date.now(),
      logger = console,
    } = options || {};

    const memoryCache = new Map();

    function makeKey(endpointKey) {
      return `${CACHE_PREFIX}${endpointKey}`;
    }

    function isValidEntry(entry) {
      return (
        entry &&
        typeof entry === 'object' &&
        typeof entry.expiresAt === 'number' &&
        entry.expiresAt > now() &&
        (entry.runTime === null || (typeof entry.runTime === 'number' && Number.isFinite(entry.runTime)))
      );
    }

    async function get(endpointKey) {
      const storageKey = makeKey(endpointKey);
      const memEntry = memoryCache.get(storageKey);
      if (isValidEntry(memEntry)) {
        return { hit: true, runTime: memEntry.runTime };
      }
      if (memEntry) {
        memoryCache.delete(storageKey);
      }

      try {
        const stored = await storageAdapter.get(storageKey);
        const entry = stored ? stored[storageKey] : undefined;
        if (isValidEntry(entry)) {
          memoryCache.set(storageKey, entry);
          return { hit: true, runTime: entry.runTime };
        }
        if (entry) {
          storageAdapter.remove(storageKey).catch(() => {});
        }
      } catch (err) {
        if (logger && typeof logger.warn === 'function') {
          logger.warn('[Letterboxd Better] Storage read error:', err);
        }
      }

      return { hit: false, runTime: null };
    }

    async function set(endpointKey, runTime) {
      const storageKey = makeKey(endpointKey);
      const normalized =
        typeof runTime === 'number' && Number.isFinite(runTime) && runTime > 0
          ? Math.round(runTime)
          : null;
      const ttl = normalized !== null ? validTtlMs : emptyTtlMs;
      const entry = {
        runTime: normalized,
        expiresAt: now() + ttl,
      };

      memoryCache.set(storageKey, entry);

      try {
        await storageAdapter.set({ [storageKey]: entry });
      } catch (err) {
        if (logger && typeof logger.warn === 'function') {
          logger.warn('[Letterboxd Better] Storage write error:', err);
        }
      }
    }

    async function clearMemory() {
      memoryCache.clear();
    }

    return {
      get,
      set,
      clearMemory,
      backend: storageAdapter.backend,
    };
  }

  return {
    CACHE_PREFIX,
    SETTINGS_STORAGE_KEY,
    DEFAULT_SETTINGS,
    DEFAULT_VALID_TTL_MS,
    DEFAULT_EMPTY_TTL_MS,
    createStorageAdapter,
    normalizeSettings,
    getSettings,
    saveSettings,
    subscribeSettingsChanged,
    createRuntimeCache,
  };
});
