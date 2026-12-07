(async function () {
  'use strict';

  const storageApi = globalThis.LetterboxdBetterStorage;
  const runtimeApi = globalThis.LetterboxdBetterRuntime;
  if (!storageApi || !runtimeApi) return;

  const lang = String(runtimeApi.getBrowserUILanguage(globalThis) || 'en').toLowerCase();
  const isTurkish = lang.startsWith('tr');

  const copy = isTurkish
    ? {
        runtimeLabel: 'Afişlerde film süresi',
        runtimeDesc: 'Film kartlarının sağ alt köşesinde süre gösterir',
        sortLabel: 'Profilde otomatik sıralama',
        sortDesc: 'Profil Films sayfasını yeni eklenene göre sıralar',
      }
    : {
        runtimeLabel: 'Poster runtimes',
        runtimeDesc: 'Shows film duration in bottom-right corner',
        sortLabel: 'Auto-sort profile films',
        sortDesc: 'Sorts profile Films by newest added',
      };

  document.documentElement.lang = isTurkish ? 'tr' : 'en';
  document.getElementById('label-show-runtime').textContent = copy.runtimeLabel;
  document.getElementById('desc-show-runtime').textContent = copy.runtimeDesc;
  document.getElementById('label-auto-sort').textContent = copy.sortLabel;
  document.getElementById('desc-auto-sort').textContent = copy.sortDesc;

  const runtimeToggle = document.getElementById('toggle-show-runtime');
  const sortToggle = document.getElementById('toggle-auto-sort');
  const storageAdapter = storageApi.createStorageAdapter(globalThis);

  const settings = await storageApi.getSettings(storageAdapter);
  runtimeToggle.checked = settings.showRuntime;
  sortToggle.checked = settings.autoSort;

  runtimeToggle.addEventListener('change', async () => {
    await storageApi.saveSettings(storageAdapter, { showRuntime: runtimeToggle.checked });
  });

  sortToggle.addEventListener('change', async () => {
    await storageApi.saveSettings(storageAdapter, { autoSort: sortToggle.checked });
  });
})();
