/**
 * Módulo de Armazenamento Local (LocalStorage) e Migrador Retrocompatível
 */

import { STORAGE_PREFIX } from './constants.js';
import { Highlight } from './models/Highlight.js';

const RECENTS_KEY = `${STORAGE_PREFIX}recentes`;
/** Chaves com o prefixo do app que não pertencem a um documento */
const GLOBAL_KEYS = [`${STORAGE_PREFIX}theme`, RECENTS_KEY, `${STORAGE_PREFIX}tts_voice`, `${STORAGE_PREFIX}tts_rate`];

export const Storage = {
  /**
   * Documentos recentes, do último aberto para o mais antigo. A lista também vem de backups, então
   * entradas malformadas são descartadas.
   * @returns {Array<{ key: string, fileName: string, fileSize: number, totalPages: number, openedAt: number }>}
   */
  loadRecents() {
    try {
      const list = JSON.parse(localStorage.getItem(RECENTS_KEY)) || [];
      return list
        .filter((e) => typeof e?.key === 'string' && e.key.startsWith(STORAGE_PREFIX) && typeof e.fileName === 'string')
        .map((e) => ({
          key: e.key,
          fileName: e.fileName,
          fileSize: Number(e.fileSize) || 0,
          totalPages: Number(e.totalPages) || 0,
          openedAt: Number(e.openedAt) || 0,
        }))
        .sort((a, b) => b.openedAt - a.openedAt);
    } catch (e) {
      return [];
    }
  },

  /** @param {Array} list */
  saveRecents(list) {
    try {
      localStorage.setItem(RECENTS_KEY, JSON.stringify(list));
    } catch (e) {
      console.warn('Erro ao salvar documentos recentes:', e);
    }
  },

  /**
   * Há grifos ou sínteses guardados sob esta chave?
   * @param {string} fileKey
   */
  hasStudyData(fileKey) {
    return ['_highlights_v2', '_notes_v2'].some((suffix) => {
      const raw = localStorage.getItem(`${fileKey}${suffix}`);
      return Boolean(raw) && raw !== '{}';
    });
  },

  /**
   * Gera a chave única para o documento PDF
   * @param {string} fileName
   * @param {number} fileSize
   * @returns {string}
   */
  generateFileKey(fileName, fileSize) {
    return `${STORAGE_PREFIX}${fileName}_${fileSize}`;
  },

  /**
   * Gera uma chave segura baseada no hash SHA-256 dos primeiros 64KB do arquivo,
   * permitindo ao leitor renomear o arquivo no disco sem perder anotações e histórico.
   * Suporta migração automática da chave legada (baseada em nome e tamanho).
   * @param {string} fileName
   * @param {number} fileSize
   * @param {ArrayBuffer} [arrayBuffer]
   * @returns {Promise<string>}
   */
  async resolveFileKey(fileName, fileSize, arrayBuffer) {
    const legacyKey = this.generateFileKey(fileName, fileSize);

    if (!arrayBuffer || typeof crypto === 'undefined' || !crypto.subtle) {
      return legacyKey;
    }

    try {
      // 1. Calcula hash legado (64KB puros) para checar se já há dados salvos nessa versão
      const slice64 = arrayBuffer.slice(0, 64 * 1024);
      const oldHashBuffer = await crypto.subtle.digest('SHA-256', slice64);
      const oldHashHex = Array.from(new Uint8Array(oldHashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 16);
      const oldHashKey = `${STORAGE_PREFIX}sha_${oldHashHex}`;

      // Se já existem dados sob o oldHashKey, mantém compatibilidade total
      if (
        localStorage.getItem(`${oldHashKey}_highlights_v2`) ||
        localStorage.getItem(`${oldHashKey}_notes_v2`) ||
        localStorage.getItem(`${oldHashKey}_page`)
      ) {
        return oldHashKey;
      }

      // 2. Cria hash composto blindado contra colisão (64KB iniciais + fileSize + fileName + 16KB finais)
      const meta = new TextEncoder().encode(`__size:${fileSize}__name:${fileName}__tail:`);
      const tailSlice = arrayBuffer.byteLength > 64 * 1024
        ? new Uint8Array(arrayBuffer.slice(Math.max(0, arrayBuffer.byteLength - 16 * 1024)))
        : new Uint8Array(0);
      const headSlice = new Uint8Array(slice64);

      const combined = new Uint8Array(headSlice.length + meta.length + tailSlice.length);
      combined.set(headSlice, 0);
      combined.set(meta, headSlice.length);
      combined.set(tailSlice, headSlice.length + meta.length);

      const hashBuffer = await crypto.subtle.digest('SHA-256', combined);
      const hashHex = Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 16);
      const hashKey = `${STORAGE_PREFIX}sha_${hashHex}`;

      // Migra dados caso a chave legada (ou oldHashKey) exista e a hashKey ainda não possua dados
      this.migrateLegacyKeyToHashKey(legacyKey, hashKey);
      this.migrateLegacyKeyToHashKey(oldHashKey, hashKey);

      return hashKey;
    } catch (e) {
      console.warn('Falha ao calcular hash SHA-256, utilizando chave padrão:', e);
      return legacyKey;
    }
  },

  /**
   * Migra os dados da chave legada para a chave persistente por hash
   * @param {string} legacyKey
   * @param {string} hashKey
   */
  migrateLegacyKeyToHashKey(legacyKey, hashKey) {
    if (!legacyKey || !hashKey || legacyKey === hashKey) return;

    try {
      const hashHighlights = localStorage.getItem(`${hashKey}_highlights_v2`);
      const hashNotes = localStorage.getItem(`${hashKey}_notes_v2`);
      const hashPage = localStorage.getItem(`${hashKey}_page`);

      // Se já existem dados associados à hashKey, não sobrescreve
      if (hashHighlights || hashNotes || hashPage) return;

      const suffixes = ['_page', '_highlights_v2', '_notes_v2', '_highlights', '_anotacoes'];
      for (const suffix of suffixes) {
        const val = localStorage.getItem(`${legacyKey}${suffix}`);
        if (val !== null) {
          localStorage.setItem(`${hashKey}${suffix}`, val);
        }
      }
    } catch (e) {
      console.warn('Erro na migração para hashKey:', e);
    }
  },

  /**
   * Salva a última página lida
   * @param {string} fileKey
   * @param {number} pageNum
   */
  savePage(fileKey, pageNum) {
    if (!fileKey) return;
    try {
      localStorage.setItem(`${fileKey}_page`, String(pageNum));
    } catch (e) {
      console.error('Erro ao salvar página no localStorage:', e);
    }
  },

  /**
   * Carrega a última página lida
   * @param {string} fileKey
   * @returns {number}
   */
  loadPage(fileKey) {
    if (!fileKey) return 1;
    try {
      const saved = localStorage.getItem(`${fileKey}_page`);
      return saved ? parseInt(saved, 10) : 1;
    } catch (e) {
      return 1;
    }
  },

  /**
   * Salva os grifos estruturados
   * @param {string} fileKey
   * @param {Object.<number, Highlight[]>} highlightsMap
   */
  saveHighlights(fileKey, highlightsMap) {
    if (!fileKey) return;
    try {
      const serialized = {};
      for (const [pageNum, list] of Object.entries(highlightsMap)) {
        if (Array.isArray(list) && list.length > 0) {
          serialized[pageNum] = list.map((h) => (h instanceof Highlight ? h.toJSON() : h));
        }
      }
      localStorage.setItem(`${fileKey}_highlights_v2`, JSON.stringify(serialized));
    } catch (e) {
      console.error('Erro ao salvar grifos no localStorage:', e);
    }
  },

  /**
   * Carrega os grifos estruturados (com suporte a migração de v1)
   * @param {string} fileKey
   * @returns {Object.<number, Highlight[]>}
   */
  loadHighlights(fileKey) {
    if (!fileKey) return {};
    try {
      // 1. Tenta carregar v2 estruturado
      const v2Data = localStorage.getItem(`${fileKey}_highlights_v2`);
      if (v2Data) {
        const parsed = JSON.parse(v2Data);
        const result = {};
        for (const [p, list] of Object.entries(parsed)) {
          result[Number(p)] = list.map((h) => Highlight.fromJSON(h));
        }
        return result;
      }

      // 2. Se não houver v2, executa migração dos dados legados v1
      return this.migrateLegacyData(fileKey).highlights;
    } catch (e) {
      console.error('Erro ao carregar grifos:', e);
      return {};
    }
  },

  /**
   * Salva as anotações manuais / síntese
   * @param {string} fileKey
   * @param {Object.<number, string>} notesMap
   */
  saveManualNotes(fileKey, notesMap) {
    if (!fileKey) return;
    try {
      localStorage.setItem(`${fileKey}_notes_v2`, JSON.stringify(notesMap));
    } catch (e) {
      console.error('Erro ao salvar anotações manuais:', e);
    }
  },

  /**
   * Carrega as anotações manuais / síntese
   * @param {string} fileKey
   * @returns {Object.<number, string>}
   */
  loadManualNotes(fileKey) {
    if (!fileKey) return {};
    try {
      // 1. Tenta carregar v2
      const v2Data = localStorage.getItem(`${fileKey}_notes_v2`);
      if (v2Data) {
        return JSON.parse(v2Data);
      }

      // 2. Se não houver v2, executa migração dos dados legados v1
      return this.migrateLegacyData(fileKey).notes;
    } catch (e) {
      console.error('Erro ao carregar anotações manuais:', e);
      return {};
    }
  },

  /**
   * Executa a migração transparente de dados legados (v1 -> v2) para um arquivo
   * Suporta formatos com prefixo `> *(pág. X)* "..."` e citações multilinhas
   * @param {string} fileKey
   * @returns {{ highlights: Object, notes: Object }}
   */
  migrateLegacyData(fileKey) {
    const migratedHighlights = {};
    const migratedNotes = {};

    try {
      const legacyHighlightsRaw = localStorage.getItem(`${fileKey}_highlights`);
      const legacyNotesRaw = localStorage.getItem(`${fileKey}_anotacoes`);
      const existingV2HighlightsRaw = localStorage.getItem(`${fileKey}_highlights_v2`);
      const existingV2NotesRaw = localStorage.getItem(`${fileKey}_notes_v2`);

      const legacyHighlights = legacyHighlightsRaw ? JSON.parse(legacyHighlightsRaw) : {};
      const legacyNotes = legacyNotesRaw ? JSON.parse(legacyNotesRaw) : {};
      const existingV2Highlights = existingV2HighlightsRaw ? JSON.parse(existingV2HighlightsRaw) : {};
      const existingV2Notes = existingV2NotesRaw ? JSON.parse(existingV2NotesRaw) : {};

      // 1. Extração Global de Citações e Notas Limpas
      // Mapeia citações para as suas páginas de destino (mesmo quando salvas na página esquerda com > *(pág. X)*)
      const quotesByTargetPage = {};

      for (const [pageKey, noteContent] of Object.entries(legacyNotes)) {
        if (!noteContent || typeof noteContent !== 'string') continue;

        const originalPageNum = parseInt(pageKey, 10);
        const remainingNoteLines = [];

        // Divide em blocos separados por quebras de linha duplas ou blocos '>'
        const rawBlocks = noteContent.split(/\n\s*\n/);

        rawBlocks.forEach((block) => {
          const trimmed = block.trim();
          if (!trimmed) return;

          // Detecta se o bloco é uma citação do tipo: > *(pág. 28)* "..." ou > "..."
          const quoteRegex = />\s*(?:\*\([Pp][áa]g\.?\s*(\d+)\)\*\s*)?["“]([\s\S]*?)["”]$/;
          const match = trimmed.match(quoteRegex);

          if (match) {
            const specifiedPage = match[1] ? parseInt(match[1], 10) : originalPageNum;
            const quoteText = match[2].trim();

            if (!quotesByTargetPage[specifiedPage]) {
              quotesByTargetPage[specifiedPage] = [];
            }
            quotesByTargetPage[specifiedPage].push(quoteText);
          } else if (trimmed.startsWith('>')) {
            // Citação flexível
            const simpleMatch = trimmed.match(/>\s*(?:\*\([Pp][áa]g\.?\s*(\d+)\)\*\s*)?([\s\S]*)/);
            if (simpleMatch) {
              const specifiedPage = simpleMatch[1] ? parseInt(simpleMatch[1], 10) : originalPageNum;
              let quoteText = simpleMatch[2].trim();
              if (
                (quoteText.startsWith('"') && quoteText.endsWith('"')) ||
                (quoteText.startsWith('“') && quoteText.endsWith('”'))
              ) {
                quoteText = quoteText.slice(1, -1).trim();
              }
              if (quoteText) {
                if (!quotesByTargetPage[specifiedPage]) quotesByTargetPage[specifiedPage] = [];
                quotesByTargetPage[specifiedPage].push(quoteText);
              }
            } else {
              remainingNoteLines.push(trimmed);
            }
          } else {
            // Nota pura / síntese manual do usuário
            remainingNoteLines.push(trimmed);
          }
        });

        const cleanNotes = remainingNoteLines.join('\n\n').trim();
        if (cleanNotes) {
          migratedNotes[originalPageNum] = cleanNotes;
        }
      }

      // Se já havia notes_v2 salvas, mescla preservando-as integralmente. As notas v2 são a
      // verdade atual e têm prioridade sobre as extraídas da v1. Sínteses no formato objeto
      // (PageSynthesis) devem ser mantidas como estão — nunca descartadas — para não apagar
      // anotações do usuário ao exportar/importar backup ou ao migrar um documento.
      for (const [pNum, noteText] of Object.entries(existingV2Notes)) {
        if (!noteText) continue;
        if (typeof noteText === 'string') {
          if (!noteText.trim().startsWith('>')) {
            migratedNotes[pNum] = noteText;
          }
        } else {
          // Objeto PageSynthesis (ou similar): preserva o registro existente
          migratedNotes[pNum] = noteText;
        }
      }

      // 2. Mapeia e Associa Grifos com as Coordenadas
      const allPages = new Set([
        ...Object.keys(legacyHighlights).map(Number),
        ...Object.keys(quotesByTargetPage).map(Number),
        ...Object.keys(existingV2Highlights).map(Number),
      ]);

      for (const pageNum of allPages) {
        if (isNaN(pageNum) || pageNum < 1) continue;

        const quotesForPage = quotesByTargetPage[pageNum] ? [...quotesByTargetPage[pageNum]] : [];
        const pageHighlightsList = [];

        // Se já existirem highlights na v2 para esta página
        const v2List = existingV2Highlights[pageNum] || [];
        if (Array.isArray(v2List) && v2List.length > 0) {
          v2List.forEach((h) => {
            let text = h.text || '';
            // Se o texto do grifo estava vazio, preenche com a citação correspondente da página
            if (!text.trim() && quotesForPage.length > 0) {
              text = quotesForPage.shift();
            }
            pageHighlightsList.push(
              new Highlight({
                id: h.id,
                pageNum,
                text,
                rects: h.rects || [],
                color: h.color || 'yellow',
                note: h.note || '',
                createdAt: h.createdAt || new Date().toISOString(),
              }),
            );
          });
        } else {
          // Processa os retângulos legados da v1
          const pageRects = legacyHighlights[pageNum] || [];
          const groupedById = {};

          pageRects.forEach((r, idx) => {
            const id = r.id || `legacy_${pageNum}_${idx}`;
            if (!groupedById[id]) groupedById[id] = [];
            groupedById[id].push({
              x: Number(r.x) || 0,
              y: Number(r.y) || 0,
              width: Number(r.width) || 0,
              height: Number(r.height) || 0,
            });
          });

          const groupIds = Object.keys(groupedById);

          // Associa citações aos grupos de retângulos
          groupIds.forEach((id) => {
            const matchedQuote = quotesForPage.length > 0 ? quotesForPage.shift() : '';
            pageHighlightsList.push(
              new Highlight({
                id,
                pageNum,
                text: matchedQuote,
                rects: groupedById[id],
              }),
            );
          });
        }

        // Se sobraram citações sem retângulos nesta página
        while (quotesForPage.length > 0) {
          const remainingQuote = quotesForPage.shift();
          const alreadyExists = pageHighlightsList.some(
            (h) => h.text.trim() === remainingQuote.trim(),
          );
          if (!alreadyExists && remainingQuote.trim()) {
            pageHighlightsList.push(
              new Highlight({
                id: `quote_legacy_${pageNum}_${Math.random().toString(36).substring(2, 6)}`,
                pageNum,
                text: remainingQuote,
                rects: [],
              }),
            );
          }
        }

        if (pageHighlightsList.length > 0) {
          migratedHighlights[pageNum] = pageHighlightsList;
        }
      }

      // Salva os dados migrados na v2 de forma consolidada e segura
      if (Object.keys(migratedHighlights).length > 0 || Object.keys(migratedNotes).length > 0) {
        this.saveHighlights(fileKey, migratedHighlights);
        this.saveManualNotes(fileKey, migratedNotes);
      }
    } catch (e) {
      console.warn('Aviso: Falha na migração automática de dados legados:', e);
    }

    return {
      highlights: migratedHighlights,
      notes: migratedNotes,
    };
  },

  /**
   * Salva preferência de tema
   * @param {string} theme
   */
  saveTheme(theme) {
    try {
      localStorage.setItem('dr2_theme', theme);
    } catch (e) {
      console.error(e);
    }
  },

  /**
   * Carrega preferência de tema
   * @returns {string}
   */
  loadTheme() {
    try {
      return localStorage.getItem('dr2_theme') || 'theme-light';
    } catch (e) {
      return 'theme-light';
    }
  },

  /**
   * Coleta todos os dados de estudo formatados para exportação
   * @returns {{ version: string, format: string, exportedAt: string, totalDocuments: number, data: Object.<string, string> }}
   */
  getAllDataForBackup() {
    const dataMap = {};
    const discoveredFileKeys = new Set();

    // 1. Coleta todas as chaves do DiveReader
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(STORAGE_PREFIX) && !GLOBAL_KEYS.includes(key)) {
        const val = localStorage.getItem(key);
        dataMap[key] = val;

        // Extrai a raiz do fileKey
        const baseKey = key
          .replace(/_highlights_v2$/, '')
          .replace(/_notes_v2$/, '')
          .replace(/_highlights$/, '')
          .replace(/_anotacoes$/, '')
          .replace(/_page$/, '')
          .replace(/_prefs$/, '');
        if (baseKey.startsWith(STORAGE_PREFIX)) {
          discoveredFileKeys.add(baseKey);
        }
      } else if (GLOBAL_KEYS.includes(key)) {
        dataMap[key] = localStorage.getItem(key);
      }
    }

    // 2. Garante que todos os documentos encontrados estejam sincronizados no padrão v2
    discoveredFileKeys.forEach((fileKey) => {
      this.migrateLegacyData(fileKey);
      const v2Hl = localStorage.getItem(`${fileKey}_highlights_v2`);
      const v2Notes = localStorage.getItem(`${fileKey}_notes_v2`);
      if (v2Hl) dataMap[`${fileKey}_highlights_v2`] = v2Hl;
      if (v2Notes) dataMap[`${fileKey}_notes_v2`] = v2Notes;
    });

    return {
      version: '2.0',
      format: 'divereader_backup',
      exportedAt: new Date().toISOString(),
      totalDocuments: discoveredFileKeys.size,
      data: dataMap,
    };
  },

  /**
   * Restaura e converte dados de backup de qualquer versão (v1 plana ou v2 envelopada)
   * @param {Object} backupPayload
   * @returns {{ count: number, documentsCount: number, fileKeys: string[] }}
   */
  restoreBackup(backupPayload) {
    let count = 0;
    const discoveredFileKeys = new Set();

    if (!backupPayload || typeof backupPayload !== 'object') {
      return { count: 0, documentsCount: 0, fileKeys: [] };
    }

    // Identifica se o backup está no formato envelopado ({ data: { ... } }) ou plano ({ "dr2_...": "..." })
    const sourceData =
      backupPayload.data && typeof backupPayload.data === 'object'
        ? backupPayload.data
        : backupPayload;

    // 1. Injeta todas as chaves no localStorage com tratamento de tipos
    for (const [key, val] of Object.entries(sourceData)) {
      if (key && key.startsWith(STORAGE_PREFIX)) {
        let stringValue = '';
        if (typeof val === 'string') {
          stringValue = val;
        } else if (typeof val === 'object' && val !== null) {
          stringValue = JSON.stringify(val);
        } else {
          stringValue = String(val);
        }

        if (key === RECENTS_KEY) {
          // Junta com os recentes deste aparelho em vez de substituí-los
          const local = this.loadRecents();
          localStorage.setItem(key, stringValue);
          const merged = new Map();
          [...this.loadRecents(), ...local].forEach((entry) => {
            const known = merged.get(entry.key);
            if (!known || known.openedAt < entry.openedAt) merged.set(entry.key, entry);
          });
          this.saveRecents([...merged.values()]);
        } else {
          localStorage.setItem(key, stringValue);
        }
        count++;

        // Descobre as chaves dos documentos importados
        if (!GLOBAL_KEYS.includes(key)) {
          const baseKey = key
            .replace(/_highlights_v2$/, '')
            .replace(/_notes_v2$/, '')
            .replace(/_highlights$/, '')
            .replace(/_anotacoes$/, '')
            .replace(/_page$/, '')
          .replace(/_prefs$/, '');
          if (baseKey.startsWith(STORAGE_PREFIX)) {
            discoveredFileKeys.add(baseKey);
          }
        }
      }
    }

    // 2. Executa a migração automática para cada documento importado para garantir a v2
    const fileKeysList = Array.from(discoveredFileKeys);
    fileKeysList.forEach((fileKey) => {
      this.migrateLegacyData(fileKey);
    });

    return {
      count,
      documentsCount: fileKeysList.length,
      fileKeys: fileKeysList,
    };
  },

  /**
   * Salva preferências específicas do documento (modo de leitura, zoom)
   * @param {string} fileKey
   * @param {Object} prefs
   */
  saveDocPreferences(fileKey, prefs) {
    if (!fileKey || !prefs) return;
    try {
      localStorage.setItem(`${fileKey}_prefs`, JSON.stringify(prefs));
    } catch (e) {
      console.warn('Erro ao salvar preferências do documento:', e);
    }
  },

  /**
   * Carrega preferências específicas do documento
   * @param {string} fileKey
   * @returns {Object|null}
   */
  loadDocPreferences(fileKey) {
    if (!fileKey) return null;
    try {
      const raw = localStorage.getItem(`${fileKey}_prefs`);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  },
};
