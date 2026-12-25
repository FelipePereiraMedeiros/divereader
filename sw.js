/**
 * Service worker: faz o DiveReader abrir sem internet.
 *
 * Cada versão tem o próprio cache, preenchido por inteiro na instalação e com o hash de cada
 * arquivo conferido. Se um deles não bater (publicação pela metade, por exemplo), a instalação
 * falha, a versão atual continua servindo e o navegador tenta de novo depois. Assim nunca há
 * arquivos de versões diferentes na mesma página.
 *
 * Só os arquivos listados aqui passam pelo cache. PDFs, grifos e notas ficam no IndexedDB e no
 * localStorage, que este arquivo não acessa.
 */

// <gerado> por `npm run sw`; não edite à mão
const VERSION = 'n2S73yRme8NU';
const FILES = {
  'icons/apple-touch-icon.png': 'sha256-M+tdfus7xm2Sy6Q80PwlwRyREg9XYjIBR7i8ESa8f9o=',
  'icons/icon-192.png': 'sha256-z1L09RHw/8Qnxp4bHP7SFduEPC3SXzrDQ+5nInYTnkE=',
  'icons/icon-512.png': 'sha256-2XQ81VE+3rQ+6oHnLJmQOXRYaekeoUZHE5ax675ZyaA=',
  'icons/icon-maskable-512.png': 'sha256-YyZ3zptgsLb6s90S4nQD1fp7S4X0KT43xstqOf2Qysc=',
  'icons/icon.svg': 'sha256-zvK1l3CH5X5IZlqKO4opul2r3vF7mkkUspG6Dy0tR/A=',
  'index.html': 'sha256-fSoH/eOB+zXuC01RpYg7Qa3/C59AcXOIRALb3JikEgw=',
  'manifest.webmanifest': 'sha256-5sJb/L66RU82QxmebrcoPMQ2C/XdtabYrDTrqAaHxO0=',
  'src/css/base.css': 'sha256-g93MtdmJWfr5N1ZJf/YA0oDr1HufIdKBfqwwMU6rmiM=',
  'src/css/dialogs.css': 'sha256-kbAAfeZVNYJPLE+L+7o993nn+0vcgqf1TtOeujL0u6A=',
  'src/css/layout.css': 'sha256-H4DBTCbq755qkejbkYo1rRcWJLcsDA7Z0b0/5nM0eFU=',
  'src/css/main.css': 'sha256-y3iXIdnivU2Ec1O8RkMvQIrwa95K2Jfxq8sIO8yGraM=',
  'src/css/mobile.css': 'sha256-4hfl7PVTPjXXPQRnyncVsZA5HtmHHkunaLPGqtHHiiU=',
  'src/css/pomodoro.css': 'sha256-jxI5lcC+YwH0l0kq+Osr4aylKOOciruZ1b4suoLJRRw=',
  'src/css/reader.css': 'sha256-TT4FbmbDJ9+w/z8ydR0eRFLhajvDTX+LVFcV7zMNdCw=',
  'src/css/recents.css': 'sha256-LRLoRBKKkpIjLY2GbQ8L3/YIwnGbH/IUAWQdP58MMB4=',
  'src/css/search.css': 'sha256-S18CkiWJrDGZpJIDaquiYwacOfOZVXaxoekA7F1iQgI=',
  'src/css/sidebar.css': 'sha256-xgWfi8WFOhx2ztGynYE4P2h5npwoR3tMYAUdnNF05lQ=',
  'src/css/tokens.css': 'sha256-XD7vVWFTFI52AF9NOO+qm/tgKAEX2t19FJcZ4/Ev3KU=',
  'src/js/app.js': 'sha256-Shdeq1XcmoCXdwYU26tQKmW+tgq/npEW1M57l4J4AxA=',
  'src/js/constants.js': 'sha256-yPO3nu9nq0vEgBPAOCyXM3S+F1IbACYIdimbU+WGIrc=',
  'src/js/events/keyboard.js': 'sha256-aEzFrl41yL5DjOP18WbgXln7MiALUMssbymw5GcrCFg=',
  'src/js/events/mouse.js': 'sha256-crA0xnctKLAKHhrbm1YPn7awWITjDPhTSAtgrmMz8i8=',
  'src/js/events/touch.js': 'sha256-4VwDJ5uPH015XYC6H/GfGPikc3eG7lUwgbCPIs9ROiM=',
  'src/js/models/Highlight.js': 'sha256-wrYL4IPxLuUoKUuRxWeIGr12osjiAucym0DGwrYNFGU=',
  'src/js/models/Note.js': 'sha256-jYxPOP/4OXI+fE6Csj5Q9YQs558FbwJn28pjiHgnTeg=',
  'src/js/models/version.js': 'sha256-fDeNs9sgKQ33OsZIDu9UpB6zd048NIKpm8v6RHPvedA=',
  'src/js/models/zoomMath.js': 'sha256-IJ8keNQLEsg8yXgGGFgU+7I1764lQ3gVviEOI06yo1w=',
  'src/js/services/backupService.js': 'sha256-TFgnZlVl0XgbJdvccnDbgAZMDdU5SxhQ0nSXYykCIuA=',
  'src/js/services/citationService.js': 'sha256-jClsjLovwDUluOxYOHDu+P2LhkHj6iMzu2fs95gNWgc=',
  'src/js/services/highlightService.js': 'sha256-+Y2EiGMqGRixl2VQhbOMClB6T9I0P3VpM/YrmHg62G0=',
  'src/js/services/librarySearchService.js': 'sha256-swPNGOL+K98tvWnsnVAG7RddvETnIiRb7gnCOm7EFqo=',
  'src/js/services/mergeService.js': 'sha256-et7zEQxwUQjHlNK5NJe1DQhgo1Dus6UOR7eHqZdEQMU=',
  'src/js/services/noteService.js': 'sha256-7lVNDK8V+carcb1ejxDEOwl0LlzfvQWnCppzshCmGkM=',
  'src/js/services/pageRenderer.js': 'sha256-2XKgJ7YEYWBVPDdKbm4+sopl8ZdKvjSU5vHj1Hx45Xc=',
  'src/js/services/pdfService.js': 'sha256-mv86oQ0Tq6LatlIlsVsADJ8HzK1U+EwIzLa1J/70Nro=',
  'src/js/services/pomodoroService.js': 'sha256-mbFvpKNK/JrH4tyIaTuJBucw+yW5JAnas2vPIRXz8NY=',
  'src/js/services/recentsService.js': 'sha256-B6XE3gn2X4H5znm3BvsCZ4hyyAks3yWEf78jixcg+dI=',
  'src/js/services/searchService.js': 'sha256-/PCxDeOxjF1EmppQi7fg+cMkFBrp71Wg2ggWpYbovnA=',
  'src/js/services/ttsService.js': 'sha256-qUA9DxjXDKVeSfzVym7+zqhP1EgQQhN12iB7ry92sAI=',
  'src/js/services/updateService.js': 'sha256-Vq4kS2DkjVgXz85HVfIh0B1QDzmCmLbJVWExYAcK+Uo=',
  'src/js/state.js': 'sha256-HWV4t84Y9BY71FO2OMnYdJE2QjJDFiqBuKfne64Vv2A=',
  'src/js/storage.js': 'sha256-Ejky26VzJcjHCDyD2fwDYlTXWdbzUV9VWgR3epMjd2g=',
  'src/js/storage/indexedDB.js': 'sha256-FT5+RALP5EuYy8zziQwlC41P4FaEInYbi2Eaha0YGeU=',
  'src/js/ui/backupDialog.js': 'sha256-dFgPytQhZY88iKRuLEuIkuYaYZftA6HeAb4hYPfuM9g=',
  'src/js/ui/bookDataDialog.js': 'sha256-v7S0htu09esdB4IQHuroTEo6RGvVcVBMweKcWyQWTWI=',
  'src/js/ui/clipboard.js': 'sha256-yl9UaDwOXamvdo+NDK0YnCyL7parOZ5DxP6iSSzJ/Bo=',
  'src/js/ui/dialogs.js': 'sha256-7DPs0d9yPtEJpetM7wp/l85GJYMyzGRLKYMoeeglick=',
  'src/js/ui/dom.js': 'sha256-dxaHBfzYxR03Tgw2nBZgxPzhOsKzmJIZJ6rVD8L6WpA=',
  'src/js/ui/libraryResults.js': 'sha256-S2exVNUGRu7MK0CNoYz4zPjOh1AGpLgwAfIllKapI8g=',
  'src/js/ui/notebookView.js': 'sha256-FhQf8hBMbMWUqXsRcJcbY+rwK1AGf7ny3S92JYlQ3JE=',
  'src/js/ui/quickHighlight.js': 'sha256-rAd5jqr99WOdL3AuCHepCGk+MjReRIqO8u35fofRPiQ=',
  'src/js/ui/recentsView.js': 'sha256-C6ZVRTmlf+F3U96rfj+UqrcehlnXbrZRXw9TvZL7eo4=',
  'src/js/ui/searchPanel.js': 'sha256-kaPGl0gYkrXjc/yVdhNJyzUij12NHrRoTiTxLiH0rk4=',
  'src/js/ui/toast.js': 'sha256-av+wxHhO9W6S7WoFzZVPdKhQ7/Y8m+l6psKNQNbaY/0=',
  'src/js/ui/zoomMenu.js': 'sha256-1Kzh6Ec7h4FONaslAIk4S+YVUqK6iwIrxrHwanUXLTo=',
  'src/js/ui/zoomView.js': 'sha256-eeUe84YjQG+f3iDhHLXfGZ95twHseTBnVJRYC3oBJ9g=',
  'vendor/lucide/lucide.min.js': 'sha256-GyLGwEocabdaQcZMfqmSZX6PYo2r1jJJhP/GHDdhpWo=',
  'vendor/pdfjs/pdf.min.js': 'sha256-H8KU7v2mAuWRoGwdWvNhyuI3VrWjNPwkIdX5rMzgOOU=',
  'vendor/pdfjs/pdf.worker.min.js': 'sha256-mXMhMGA81JgPAJopo4qGNztD/7muIsNeyFRA8xHO3fw=',
};
// </gerado>

const PREFIX = 'divereader-'; // o domínio do GitHub Pages é dividido com outros projetos
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (event) => {
  const install = async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(
      Object.entries(FILES).map(async ([path, integrity]) => {
        // cache: 'reload' ignora o cache HTTP, que ainda pode ter o arquivo da versão anterior
        const response = await fetch(path, { cache: 'reload', integrity });
        if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
        await cache.put(path, response);
      }),
    );
  };
  event.waitUntil(
    install().catch(async (err) => {
      await caches.delete(CACHE);
      throw err;
    }),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n)))),
  );
});

// A versão nova espera: só assume quando a pessoa aceita ou quando todas as abas fecham
self.addEventListener('message', (event) => {
  if (event.data === 'activate') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { scope } = self.registration;
  const url = request.url.split(/[?#]/)[0];
  if (request.method !== 'GET' || !url.startsWith(scope)) return;

  const path = url.slice(scope.length) || 'index.html';
  if (!Object.hasOwn(FILES, path)) return;
  event.respondWith(
    caches
      .open(CACHE)
      .then((cache) => cache.match(path, { ignoreVary: true }))
      .then((cached) => cached || fetch(request)),
  );
});
