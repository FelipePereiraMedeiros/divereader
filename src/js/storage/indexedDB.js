/**
 * Módulo de Persistência em IndexedDB para Cache de Documentos PDF
 * Permite reabertura instantânea da sessão e contorna o limite de 5MB do localStorage
 */

const DB_NAME = 'divereader_db';
const DB_VERSION = 1;
const PDF_STORE = 'pdf_cache';

let dbInstance = null;

/**
 * Abre ou inicializa o banco de dados IndexedDB
 * @returns {Promise<IDBDatabase>}
 */
export async function getDB() {
  if (dbInstance) return dbInstance;

  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      return reject(new Error('IndexedDB não suportado neste ambiente.'));
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(PDF_STORE)) {
        const store = db.createObjectStore(PDF_STORE, { keyPath: 'key' });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
    };

    request.onsuccess = (event) => {
      dbInstance = event.target.result;
      resolve(dbInstance);
    };

    request.onerror = (event) => {
      console.warn('Erro ao abrir IndexedDB:', event.target.error);
      reject(event.target.error);
    };
  });
}

/**
 * Executa uma operação e espera a transação terminar. Falta de espaço costuma aparecer só no fim
 * da transação, depois de a escrita já ter respondido com sucesso.
 * @param {IDBTransactionMode} mode
 * @param {(store: IDBObjectStore) => IDBRequest} operation
 * @returns {Promise<any>} resultado da operação
 */
async function runInStore(mode, operation) {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PDF_STORE, mode);
    const request = operation(tx.objectStore(PDF_STORE));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error || request.error);
  });
}

/**
 * Guarda o PDF para reabrir sem pedir o arquivo
 * @param {string} key Identificador único do documento (dr2_sha_... ou dr2_nome_tam)
 * @param {string} fileName Nome original do arquivo
 * @param {number} fileSize Tamanho em bytes
 * @param {ArrayBuffer} arrayBuffer Dados brutos do PDF
 * @returns {Promise<void>} rejeita com QuotaExceededError se faltar espaço
 */
export async function cachePdfDocument(key, fileName, fileSize, arrayBuffer) {
  await runInStore('readwrite', (store) =>
    store.put({ key, fileName, fileSize, arrayBuffer, updatedAt: Date.now() }),
  );
}

/**
 * Chaves dos PDFs guardados (sem carregar os arquivos na memória)
 * @returns {Promise<string[]>}
 */
export async function listCachedKeys() {
  try {
    return await runInStore('readonly', (store) => store.getAllKeys());
  } catch (err) {
    return [];
  }
}

/**
 * Apaga um PDF guardado. Grifos e notas ficam no localStorage e não são tocados.
 * @param {string} key
 */
export async function deleteCachedPdf(key) {
  await runInStore('readwrite', (store) => store.delete(key));
}

/**
 * Obtém um PDF do cache pelo identificador único (chave)
 * @param {string} key
 * @returns {Promise<{ key: string, fileName: string, fileSize: number, arrayBuffer: ArrayBuffer }|null>}
 */
export async function getCachedPdfByKey(key) {
  try {
    const db = await getDB();
    return new Promise((resolve) => {
      const tx = db.transaction(PDF_STORE, 'readonly');
      const store = tx.objectStore(PDF_STORE);
      const req = store.get(key);

      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch (err) {
    return null;
  }
}

/**
 * Limpa todo o cache de PDFs locais
 * @returns {Promise<boolean>}
 */
export async function clearPdfCache() {
  try {
    const db = await getDB();
    return new Promise((resolve) => {
      const tx = db.transaction(PDF_STORE, 'readwrite');
      const store = tx.objectStore(PDF_STORE);
      const req = store.clear();

      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    });
  } catch (err) {
    return false;
  }
}
