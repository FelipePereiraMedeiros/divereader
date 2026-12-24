/**
 * Busca nos grifos, notas e sínteses de todos os livros guardados neste aparelho
 */

import { Storage } from '../storage.js';
import { noteContent } from '../models/version.js';
import { buildSnippet, findMatches, foldQuery, foldText, matchRange } from './searchService.js';

/** Trecho em volta da primeira ocorrência do termo num texto que o contém */
function firstSnippet(text, foldedQuery) {
  const { folded, map } = foldText(text);
  return buildSnippet(text, matchRange(text, map, findMatches(folded, foldedQuery)[0], foldedQuery.length));
}

export const LibrarySearchService = {
  /** Textos já separados por livro; refeitos quando o que está gravado muda */
  cache: new Map(),

  /** Tudo o que há escrito num livro, em ordem de página, já na forma de comparação */
  entriesOf(key) {
    const read = (fullKey) => Storage.read(fullKey);
    const stamp = ['_highlights_v2', '_notes_v2', '_highlights', '_anotacoes'].map((part) => read(key + part)).join('\n');
    if (this.cache.get(key)?.stamp === stamp) return this.cache.get(key).entries;
    const entries = [];
    try {
      const { highlights, notes } = Storage.migrateLegacyData(key, read);
      for (const [page, list] of Object.entries(highlights)) {
        for (const h of list) entries.push({ page: Number(page), highlight: h, text: h.text || '', note: h.note || '' });
      }
      for (const [page, note] of Object.entries(notes)) entries.push({ page: Number(page), text: noteContent(note), note: '' });
      entries.forEach((e) => Object.assign(e, { foldedText: foldText(e.text).folded, foldedNote: foldText(e.note).folded }));
    } catch (e) {
      console.warn('Anotações ilegíveis:', key, e);
    }
    entries.sort((a, b) => a.page - b.page);
    this.cache.set(key, { stamp, entries });
    return entries;
  },

  /**
   * @param {string} query
   * @param {string} [color] 'all' ou a cor dos grifos; com uma cor escolhida, sínteses não entram
   * @returns {{ total: number, books: Array<{ key: string, title: string, results: Array }> }}
   *   cada resultado: { page, kind, highlightId, snippet }
   */
  search(query, color = 'all') {
    const foldedQuery = foldQuery(query);
    const books = [];
    let total = 0;
    if (foldedQuery) {
      for (const { key, title } of Storage.listStudyDocuments()) {
        const results = [];
        for (const { page, highlight, text, note, foldedText, foldedNote } of this.entriesOf(key)) {
          if (color !== 'all' && (highlight?.color || (highlight && 'yellow')) !== color) continue;
          const inText = foldedText.includes(foldedQuery);
          if (!inText && !foldedNote.includes(foldedQuery)) continue;
          const kind = !highlight ? 'Síntese' : inText ? 'Grifo' : 'Nota de grifo';
          const snippet = firstSnippet(inText ? text : note, foldedQuery);
          results.push({ page, kind, highlightId: highlight?.id || null, snippet });
        }
        if (results.length) books.push({ key, title, results });
        total += results.length;
      }
    }
    return { total, books };
  },
};
