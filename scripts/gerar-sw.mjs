/**
 * Preenche a lista de arquivos e hashes do sw.js.
 *
 *   npm run sw       atualiza o sw.js da raiz, usado quando o site é publicado sem build
 *   npm run build    gera o dist/sw.js com os arquivos do build (via vite.config.js)
 */

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** O que o site publicado a partir da raiz usa */
export const ROOT_ENTRIES = ['index.html', 'manifest.webmanifest', 'icons', 'src', 'vendor'];

const TEXT_FILES = /\.(html|js|css|svg|webmanifest)$/;
const GENERATED = /(\/\/ <gerado>.*\n)[\s\S]*?(\/\/ <\/gerado>)/;

const sha256 = (data) => createHash('sha256').update(data).digest('base64');

const listFiles = (root, path) =>
  statSync(join(root, path)).isDirectory()
    ? readdirSync(join(root, path)).flatMap((name) => listFiles(root, `${path}/${name}`))
    : [path];

/**
 * @param {string} template conteúdo do sw.js
 * @param {string} root pasta publicada
 * @param {string[]} entries arquivos e pastas dentro dela
 * @returns {string} sw.js com a lista preenchida
 */
export function buildServiceWorker(template, root, entries) {
  // Quebras de linha do Windows viram as do repositório, que são as que o site serve
  const code = template.replace(/\r\n/g, '\n');
  const files = entries
    .flatMap((entry) => listFiles(root, entry))
    .filter((path) => !path.endsWith('LICENSE') && path !== 'sw.js')
    .sort()
    .map((path) => {
      const data = readFileSync(join(root, path));
      return [path, `sha256-${sha256(TEXT_FILES.test(path) ? data.toString('utf8').replace(/\r\n/g, '\n') : data)}`];
    });
  // O código entra na conta para que mudar só o sw.js também crie um cache novo
  const version = sha256(JSON.stringify(files) + code.replace(GENERATED, '')).replace(/\W/g, '').slice(0, 12);
  const list = files.map(([path, hash]) => `  '${path}': '${hash}',\n`).join('');
  return code.replace(GENERATED, `$1const VERSION = '${version}';\nconst FILES = {\n${list}};\n$2`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const file = join(root, 'sw.js');
  writeFileSync(file, buildServiceWorker(readFileSync(file, 'utf8'), root, ROOT_ENTRIES));
  console.log('sw.js atualizado.');
}
