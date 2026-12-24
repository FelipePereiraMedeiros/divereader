import { cpSync } from 'node:fs';
import { defineConfig } from 'vite';

/** Arquivos que o build leva para dist/ como estão, sem passar pelo empacotador */
const copiarEstaticos = () => ({
  name: 'divereader-estaticos',
  apply: 'build',
  writeBundle({ dir }) {
    cpSync('vendor', `${dir}/vendor`, { recursive: true });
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
