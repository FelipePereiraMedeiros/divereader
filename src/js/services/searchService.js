/**
 * Busca de texto no PDF inteiro.
 *
 * O texto é extraído página a página, a partir da que está sendo lida, e fica na memória enquanto
 * o documento estiver aberto. Mudar o termo não extrai nada de novo: só compara outra vez.
 */

import { buildPageText, sentenceRects } from './ttsService.js';

export const MIN_QUERY_LENGTH = 2;
/** Abaixo disso a página é tratada como imagem: digitalizações costumam ter só um carimbo */
const MIN_LETTERS_PER_PAGE = 10;

const foldCache = new Map();

/** Forma de comparação de um caractere: minúscula, sem acento, sinais tipográficos unificados */
function foldChar(ch) {
  let folded = foldCache.get(ch);
  if (folded === undefined) {
    if (/\s/.test(ch)) folded = ' ';
    // Acentos soltos (PDFs de LaTeX guardam "´e") e hífen condicional
    else if (/[\u00A8\u00AD\u00AF\u00B4\u00B8\u02C6-\u02DD\u1FC0\u1FC1\u1FCD-\u1FCF\u1FDD-\u1FDF\u1FED-\u1FEF\u1FFD\u1FFE]/.test(ch)) folded = '';
    else if (/[\u2018\u2019\u02BC\u1FBD\u1FBF]/.test(ch)) folded = "'";
    else if (/[\u201C-\u201E\u00AB\u00BB]/.test(ch)) folded = '"';
    else if (/[\u2010-\u2015]/.test(ch)) folded = '-';
    else {
      // NFKD também desfaz ligaduras ("ﬁ" → "fi"); \p{M} cobre acentos gregos e vogais hebraicas
      folded = ch.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/ς/g, 'σ');
    }
    foldCache.set(ch, folded);
  }
  return folded;
}

/**
 * Prepara um texto para comparação e guarda de onde veio cada caractere.
 * O hífen entre letras some dos dois lados: "guarda-chuva" partida no fim da linha vira
 * "guardachuva" na extração e ainda assim é encontrada.
 * @param {string} text
 * @returns {{ folded: string, map: number[] }} map[i] = posição, em `text`, do caractere i
 */
export function foldText(text) {
  let folded = '';
  const map = [];
  let i = 0;
  for (const ch of text) {
    let out = foldChar(ch);
    if (out === ' ' && (!folded || folded.endsWith(' '))) out = '';
    if (/[-\u2010\u2011]/.test(ch) && /\p{L}$/u.test(folded.slice(-2)) && /^\p{L}/u.test(text.slice(i + 1, i + 3))) out = '';
    for (let k = 0; k < out.length; k++) map.push(i);
    folded += out;
    i += ch.length;
  }
  return { folded, map };
}

/** Termo digitado, na mesma forma do texto indexado */
export function foldQuery(query) {
  return foldText(query || '').folded.trim().replace(/(\p{L})-$/u, '$1');
}

/** Posições (no texto dobrado) de cada ocorrência, sem sobreposição */
export function findMatches(folded, foldedQuery) {
  const found = [];
  if (!foldedQuery) return found;
  let at = folded.indexOf(foldedQuery);
  while (at !== -1) {
    found.push(at);
    at = folded.indexOf(foldedQuery, at + foldedQuery.length);
  }
  return found;
}

/** Converte uma ocorrência do texto dobrado para o intervalo no texto original da página */
export function matchRange(text, map, at, length) {
  const start = map[at];
  const next = map[at + length];
  const end = Math.max(map[at + length - 1] + 1, next === undefined ? text.length : next);
  return { start, end: start + text.slice(start, end).trimEnd().length };
}

/** Trecho em volta da ocorrência, cortado entre palavras */
export function buildSnippet(text, { start, end }, before = 36, after = 70) {
  let from = Math.max(0, start - before);
  if (from > 0) from = Math.min(start, text.indexOf(' ', from) + 1 || start);
  let to = Math.min(text.length, end + after);
  if (to < text.length) to = Math.max(end, text.lastIndexOf(' ', to));
  return {
    before: (from > 0 ? '…' : '') + text.slice(from, start),
    hit: text.slice(start, end),
    after: text.slice(end, to) + (to < text.length ? '…' : ''),
  };
}

let measureContext = null;

/** Largura relativa dos primeiros caracteres de um item, na fonte que o PDF.js usa como reserva */
function createMeasure(styles) {
  measureContext ??= document.createElement('canvas').getContext('2d');
  if (!measureContext) return null;
  return (item, itemText, offset) => {
    if (offset <= 0) return 0;
    if (offset >= itemText.length) return 1;
    measureContext.font = `100px ${styles?.[item.fontName]?.fontFamily || 'serif'}`;
    const full = measureContext.measureText(itemText).width;
    return full ? measureContext.measureText(itemText.slice(0, offset)).width / full : offset / itemText.length;
  };
}

export const SearchService = {
  pdfDoc: null,
  /** Uma entrada por página já lida: { text, folded } (índice = número da página) */
  pages: [],
  pagesRead: 0,
  pagesWithoutText: 0,
  /** Ocorrências do termo atual em ordem de página: { page, at } (at = posição no texto dobrado) */
  matches: [],
  foldedQuery: '',
  token: 0,
  running: false,

  /** Esquece o documento anterior e prepara o atual */
  setDocument(pdfDoc) {
    this.cancel();
    this.pdfDoc = pdfDoc;
    this.pages = [];
    this.pagesRead = 0;
    this.pagesWithoutText = 0;
    this.matches = [];
    this.foldedQuery = '';
  },

  isComplete() {
    return Boolean(this.pdfDoc) && this.pagesRead >= this.pdfDoc.numPages;
  },

  /** Interrompe a leitura das páginas; o que já foi lido continua valendo */
  cancel() {
    this.token++;
    this.running = false;
  },

  /**
   * Troca o termo e refaz a comparação nas páginas já lidas
   * @param {string} query
   */
  setQuery(query) {
    this.foldedQuery = foldQuery(query);
    this.matches = [];
    if (this.foldedQuery.length < MIN_QUERY_LENGTH) {
      this.foldedQuery = '';
      return;
    }
    this.pages.forEach((page, pageNum) => this.matches.push(...this.matchesIn(page, pageNum)));
  },

  matchesIn(page, pageNum) {
    return findMatches(page.folded, this.foldedQuery).map((at) => ({ page: pageNum, at }));
  },

  /**
   * Lê o texto das páginas que faltam, da atual em diante e depois as anteriores. Cada página é
   * uma ida ao worker, então a interface continua respondendo entre uma e outra.
   * @param {number} fromPage
   * @param {(pageNum?: number) => void} onPage chamada após cada página, e no fim sem ela
   */
  async readPages(fromPage, onPage) {
    const { pdfDoc } = this;
    if (!pdfDoc || this.running || this.isComplete()) return;
    this.running = true;
    const token = ++this.token;
    const total = pdfDoc.numPages;

    for (let i = 0; i < total; i++) {
      const pageNum = ((fromPage - 1 + i) % total) + 1;
      if (this.pages[pageNum]) continue;
      let text = '';
      try {
        const page = await pdfDoc.getPage(pageNum);
        ({ text } = buildPageText((await page.getTextContent()).items));
      } catch (err) {
        // Página danificada conta como sem texto e não interrompe a busca nas demais
        if (token === this.token) console.warn('Erro ao ler o texto da página', pageNum, err);
      }
      if (token !== this.token) return;

      const { folded } = foldText(text);
      this.pages[pageNum] = { text, folded };
      this.pagesRead++;
      if ((folded.match(/\p{L}/gu) || []).length < MIN_LETTERS_PER_PAGE) this.pagesWithoutText++;

      if (this.foldedQuery) {
        const found = this.matchesIn(this.pages[pageNum], pageNum);
        if (found.length) {
          const next = this.matches.findIndex((m) => m.page > pageNum);
          this.matches.splice(next === -1 ? this.matches.length : next, 0, ...found);
        }
      }
      onPage(pageNum);
    }
    this.running = false;
    onPage();
  },

  /** Trecho do texto em volta de uma ocorrência */
  snippet(match) {
    const { text } = this.pages[match.page];
    return buildSnippet(text, this.rangeOf(match));
  },

  rangeOf(match) {
    const { text } = this.pages[match.page];
    return matchRange(text, foldText(text).map, match.at, this.foldedQuery.length);
  },

  /**
   * Retângulos normalizados (0..1) de cada ocorrência de uma página já lida
   * @param {number} pageNum
   * @returns {Promise<Array<{ match: Object, rects: Array }>>}
   */
  async pageHits(pageNum) {
    const matches = this.matches.filter((m) => m.page === pageNum);
    if (!matches.length) return [];
    const { pdfDoc, foldedQuery } = this;
    const page = await pdfDoc.getPage(pageNum);
    const content = await page.getTextContent();
    if (foldedQuery !== this.foldedQuery || pdfDoc !== this.pdfDoc) return [];

    const { text, spans } = buildPageText(content.items);
    const { map } = foldText(text);
    const pageData = { text, spans, viewport: page.getViewport({ scale: 1 }), measure: createMeasure(content.styles) };
    return matches.map((match) => ({
      match,
      rects: sentenceRects(pageData, matchRange(text, map, match.at, foldedQuery.length)),
    }));
  },
};
