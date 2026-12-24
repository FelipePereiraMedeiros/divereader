/**
 * Documentos recentes.
 *
 * A lista (nome, tamanho, total de páginas, data) fica no localStorage e vai no backup. O arquivo
 * PDF fica no IndexedDB, dentro de um limite. Grifos, notas e página de cada documento têm chaves
 * próprias e nunca são apagados daqui.
 */

import { Storage } from '../storage.js';
import { cachePdfDocument, deleteCachedPdf, getCachedPdfByKey, listCachedKeys } from '../storage/indexedDB.js';

const MAX_RECENTS = 30;
export const MAX_CACHED_PDFS = 10;
export const MAX_CACHED_BYTES = 500 * 1024 * 1024;

export const RecentsService = {
  /**
   * Inclui na lista os PDFs guardados que não estão nela. É assim que os documentos salvos pela
   * versão 2.0, que não tinha lista, aparecem na 3.0.
   */
  async syncWithCache() {
    const list = Storage.loadRecents();
    const listed = new Set(list.map((entry) => entry.key));
    const missing = (await listCachedKeys()).filter((key) => !listed.has(key));
    for (const key of missing) {
      const record = await getCachedPdfByKey(key);
      if (!record) continue;
      const { fileName, fileSize, updatedAt } = record;
      list.push({ key, fileName, fileSize, totalPages: 0, openedAt: updatedAt || 0 });
    }
    if (missing.length) Storage.saveRecents(list);
  },

  /** Recentes com o que a interface mostra: página, progresso e se o arquivo está guardado */
  async list() {
    const cached = new Set(await listCachedKeys());
    return Storage.loadRecents().map((entry) => {
      const page = Storage.loadPage(entry.key) || 1;
      const percent = entry.totalPages
        ? Math.min(100, Math.max(1, Math.round((page / entry.totalPages) * 100)))
        : null;
      return {
        ...entry,
        title: entry.fileName.replace(/\.pdf$/i, ''),
        page,
        percent,
        isCached: cached.has(entry.key),
      };
    });
  },

  /** Registra a abertura de um documento, que passa ao topo da lista */
  touch({ key, fileName, fileSize, totalPages }) {
    const others = Storage.loadRecents().filter((entry) => entry.key !== key);
    Storage.saveRecents([{ key, fileName, fileSize, totalPages, openedAt: Date.now() }, ...others].slice(0, MAX_RECENTS));
  },

  /** Tira da lista e apaga o PDF guardado; grifos, notas e página continuam */
  async remove(key) {
    Storage.saveRecents(Storage.loadRecents().filter((entry) => entry.key !== key));
    await deleteCachedPdf(key).catch((err) => console.warn('Falha ao apagar PDF guardado:', err));
  },

  /**
   * Guarda o PDF para reabrir sem pedir o arquivo, abrindo espaço pelos lidos há mais tempo
   * @returns {Promise<boolean>} false se não coube
   */
  async savePdf(key, fileName, fileSize, arrayBuffer) {
    const cached = await listCachedKeys();
    if (cached.includes(key)) return true;

    const quota = (await navigator.storage?.estimate?.().catch(() => null))?.quota;
    if (fileSize > MAX_CACHED_BYTES || (quota && fileSize > quota)) return false;

    // Do lido há mais tempo para o mais recente; fora da lista conta como o mais antigo
    const recents = new Map(Storage.loadRecents().map((entry) => [entry.key, entry]));
    const oldest = cached.sort((a, b) => (recents.get(a)?.openedAt || 0) - (recents.get(b)?.openedAt || 0));
    const sizeOf = (k) => recents.get(k)?.fileSize || 0;
    let total = oldest.reduce((sum, k) => sum + sizeOf(k), fileSize);

    try {
      while (oldest.length && (oldest.length >= MAX_CACHED_PDFS || total > MAX_CACHED_BYTES)) {
        const removed = oldest.shift();
        total -= sizeOf(removed);
        await deleteCachedPdf(removed);
      }
      for (;;) {
        try {
          await cachePdfDocument(key, fileName, fileSize, arrayBuffer);
          break;
        } catch (err) {
          if (err?.name !== 'QuotaExceededError' || !oldest.length) throw err;
          await deleteCachedPdf(oldest.shift());
        }
      }
    } catch (err) {
      console.warn('Falha ao guardar o PDF:', err);
      return false;
    }

    // Pede que o navegador não descarte PDFs e anotações quando faltar espaço no aparelho
    navigator.storage?.persist?.().catch(() => {});
    return true;
  },

  /**
   * A identificação do documento inclui o nome do arquivo; um download repetido ("livro (1).pdf")
   * abriria sem as anotações. Se o conteúdo é o de um recente, devolve o nome com que ele foi salvo.
   * @returns {Promise<string>}
   */
  async knownFileName(fileName, fileSize, arrayBuffer) {
    const sameSize = Storage.loadRecents().filter((entry) => entry.fileSize === fileSize);
    if (!sameSize.length || sameSize.some((entry) => entry.fileName === fileName)) return fileName;
    if (Storage.hasStudyData(await Storage.resolveFileKey(fileName, fileSize, arrayBuffer))) return fileName;
    for (const entry of sameSize) {
      if ((await Storage.resolveFileKey(entry.fileName, fileSize, arrayBuffer)) === entry.key) return entry.fileName;
    }
    return fileName;
  },
};
