import { cpSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { buildServiceWorker } from './scripts/gerar-sw.mjs';

/** Leva para dist/ o que não passa pelo empacotador e gera o service worker do build */
const copiarEstaticos = () => ({
  name: 'divereader-estaticos',
  apply: 'build',
  writeBundle({ dir }) {
    ['vendor', 'icons', 'manifest.webmanifest'].forEach((path) => cpSync(path, `${dir}/${path}`, { recursive: true }));
    writeFileSync(`${dir}/sw.js`, buildServiceWorker(readFileSync('sw.js', 'utf8'), dir, readdirSync(dir)));
  },
});

export default defineConfig({
  root: './',
  // Caminhos relativos: o build funciona na raiz de um domínio ou num subcaminho (/divereader/)
  base: './',
  plugins: [copiarEstaticos()],
  server: {
    port: 5173,
    open: false,
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./tests/setup.js'],
  },
});
