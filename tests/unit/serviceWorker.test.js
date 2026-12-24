import { readFileSync, existsSync } from 'node:fs';
import { describe, it, expect, vi } from 'vitest';
import { ROOT_ENTRIES, buildServiceWorker } from '../../scripts/gerar-sw.mjs';

const source = readFileSync('sw.js', 'utf8').replace(/\r\n/g, '\n');
const SCOPE = 'https://exemplo.github.io/divereader/';

/** Executa o sw.js com um navegador falso e devolve os eventos que ele registrou */
function runWorker({ stored = {}, fetch = vi.fn() } = {}) {
  const handlers = {};
  const cache = { match: vi.fn(async (path) => stored[path]), put: vi.fn(async () => {}) };
  const caches = {
    open: vi.fn(async () => cache),
    keys: vi.fn(async () => ['divereader-antigo', 'outro-projeto-v1']),
    delete: vi.fn(async () => true),
  };
  const self = {
    registration: { scope: SCOPE },
    addEventListener: (type, fn) => (handlers[type] = fn),
    skipWaiting: vi.fn(),
  };
  new Function('self', 'caches', 'fetch', source)(self, caches, fetch);
  const request = (path, extra = {}) => {
    const event = { request: { method: 'GET', url: SCOPE + path, ...extra }, respondWith: vi.fn() };
    handlers.fetch(event);
    return event.respondWith.mock.calls[0]?.[0];
  };
  const wait = (type) => {
    let promise;
    handlers[type]({ waitUntil: (p) => (promise = p) });
    return promise;
  };
  return { self, caches, cache, fetch, handlers, request, wait };
}

describe('Service worker', () => {
  it('lista e hashes do sw.js batem com os arquivos (se falhar, rode "npm run sw")', () => {
    expect(source).toBe(buildServiceWorker(source, '.', ROOT_ENTRIES));
  });

  it('index.html, manifest e módulos não pedem nada a outros sites, e o que citam existe', () => {
    const html = readFileSync('index.html', 'utf8');
    const refs = [...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
    expect(refs.length).toBeGreaterThan(5);
    refs.forEach((ref) => {
      expect(ref).toMatch(/^\.\//);
      expect(existsSync(ref)).toBe(true);
      expect(source).toContain(`'${ref.slice(2)}'`);
    });
    JSON.parse(readFileSync('manifest.webmanifest', 'utf8')).icons.forEach(({ src }) => expect(existsSync(src)).toBe(true));
  });

  it('serve do cache só os arquivos do app; o resto vai direto para a rede', async () => {
    const sw = runWorker({ stored: { 'index.html': 'página', 'src/js/app.js': 'app' } });
    await expect(sw.request('')).resolves.toBe('página');
    await expect(sw.request('?x=1')).resolves.toBe('página');
    await expect(sw.request('src/js/app.js')).resolves.toBe('app');
    expect(sw.request('dist/index.html')).toBeUndefined();
    expect(sw.request('constructor')).toBeUndefined();
    expect(sw.request('index.html', { method: 'POST' })).toBeUndefined();
    expect(sw.request('', { url: 'https://exemplo.github.io/outro/' })).toBeUndefined();
  });

  it('confere o hash de cada arquivo e descarta a instalação incompleta', async () => {
    const ok = runWorker({ fetch: vi.fn(async () => ({ ok: true })) });
    await ok.wait('install');
    ok.fetch.mock.calls.forEach(([, options]) => {
      expect(options.cache).toBe('reload');
      expect(options.integrity).toMatch(/^sha256-/);
    });
    expect(ok.self.skipWaiting).not.toHaveBeenCalled();

    const falha = runWorker({
      fetch: vi.fn(async (path) => {
        if (path === 'src/js/state.js') throw new TypeError('integrity');
        return { ok: true };
      }),
    });
    await expect(falha.wait('install')).rejects.toThrow('integrity');
    expect(falha.caches.delete).toHaveBeenCalledTimes(1);
  });

  it('ao ativar, apaga só os caches antigos do DiveReader; troca de versão só a pedido', async () => {
    const sw = runWorker();
    await sw.wait('activate');
    expect(sw.caches.delete.mock.calls).toEqual([['divereader-antigo']]);
    sw.handlers.message({ data: 'outra coisa' });
    expect(sw.self.skipWaiting).not.toHaveBeenCalled();
    sw.handlers.message({ data: 'activate' });
    expect(sw.self.skipWaiting).toHaveBeenCalled();
  });
});
