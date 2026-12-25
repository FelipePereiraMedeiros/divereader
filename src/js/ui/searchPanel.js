/**
 * Painel de busca no documento: campo, lista de resultados e destaque nas páginas
 */

import { appState } from '../state.js';
import { EVENTS } from '../constants.js';
import { SearchService, MIN_QUERY_LENGTH, foldQuery } from '../services/searchService.js';
import { DOM } from './dom.js';

/** Resultados montados por vez na lista; buscas por "de" passam de dez mil ocorrências */
const LIST_SIZE = 100;
const TYPING_DELAY = 250;
const REFRESH_INTERVAL = 200;

const plural = (n, one, many) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
const matchKey = (match) => `${match.page}:${match.at}`;

export const SearchPanel = {
  /** Leva a leitura até a página da ocorrência */
  onGoToPage: null,
  onClose: null,
  active: null,
  /** Primeiro item montado na lista (null = começo) */
  listAnchor: null,
  /** Enter antes do primeiro resultado: vai até ele assim que aparecer */
  goWhenFound: false,
  /** A primeira ida a um resultado guarda a página de leitura para o "Voltar à pág." */
  originSaved: false,
  typingTimer: null,
  refreshTimer: null,

  /** @param {{ onGoToPage: Function, onClose: Function }} callbacks */
  init({ onGoToPage, onClose }) {
    this.onGoToPage = onGoToPage;
    this.onClose = onClose;
    if (!DOM.searchPanel) return;

    DOM.searchInput.addEventListener('input', () => {
      clearTimeout(this.typingTimer);
      this.typingTimer = setTimeout(() => this.applyQuery(), TYPING_DELAY);
    });
    DOM.searchPanel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      } else if (e.key === 'Enter' && e.target === DOM.searchInput) {
        e.preventDefault();
        this.step(e.shiftKey ? -1 : 1);
      }
    });
    DOM.btnSearchPrev.onclick = () => this.step(-1);
    DOM.btnSearchNext.onclick = () => this.step(1);
    DOM.btnSearchClose.onclick = () => this.close();
    DOM.btnSearchList.onclick = () => this.setListOpen(DOM.searchResults.hidden);
    DOM.btnSearchBefore.onclick = () => this.shiftList(-LIST_SIZE);
    DOM.btnSearchAfter.onclick = () => this.shiftList(LIST_SIZE);
    DOM.searchResults.addEventListener('click', (e) => {
      const key = e.target.closest('.search-result')?.dataset.key;
      const match = key && SearchService.matches.find((m) => matchKey(m) === key);
      if (match) this.goTo(match);
    });

    appState.on(EVENTS.PAGE_RENDERED, ({ pageNum, wrapper }) => this.drawHits(pageNum, wrapper));
  },

  isOpen() {
    return Boolean(DOM.searchPanel && !DOM.searchPanel.hidden);
  },

  open() {
    if (!DOM.searchPanel || !appState.get('pdfDoc')) return;
    if (SearchService.pdfDoc !== appState.get('pdfDoc')) SearchService.setDocument(appState.get('pdfDoc'));
    if (!this.isOpen()) {
      DOM.searchPanel.hidden = false;
      document.body.classList.add('search-open');
      DOM.btnSearch?.setAttribute('aria-expanded', 'true');
      this.originSaved = false;
      this.applyQuery();
    }
    DOM.searchInput.focus({ preventScroll: true });
    DOM.searchInput.select();
  },

  close() {
    if (!this.isOpen()) return;
    clearTimeout(this.typingTimer);
    SearchService.cancel();
    SearchService.setQuery('');
    this.active = null;
    DOM.searchPanel.hidden = true;
    document.body.classList.remove('search-open');
    DOM.btnSearch?.setAttribute('aria-expanded', 'false');
    this.redrawPages();
    this.onClose?.();
  },

  /** Documento trocado: fecha e esquece texto e termo */
  reset() {
    this.close();
    SearchService.setDocument(null);
    if (DOM.searchInput) DOM.searchInput.value = '';
  },

  applyQuery() {
    clearTimeout(this.typingTimer);
    this.typingTimer = null;
    SearchService.setQuery(DOM.searchInput.value);
    this.active = null;
    this.listAnchor = null;
    this.goWhenFound = false;
    this.setListOpen(true);
    this.redrawPages();
    if (SearchService.foldedQuery) {
      SearchService.readPages(appState.get('pageNum') || 1, (pageNum) => this.onPageRead(pageNum));
    }
    this.refresh();
  },

  onPageRead(pageNum) {
    const wrapper = pageNum && DOM.pdfViewer?.querySelector(`.page-wrapper[data-page="${pageNum}"][data-rendered="true"]`);
    if (wrapper) this.drawHits(pageNum, wrapper);
    if (this.goWhenFound && SearchService.matches.length) this.step(1);
    if (SearchService.isComplete()) {
      this.refresh();
    } else if (!this.refreshTimer) {
      this.refreshTimer = setTimeout(() => this.refresh(), REFRESH_INTERVAL);
    }
  },

  /**
   * Próxima (1) ou anterior (-1). Sem resultado ativo, parte da página que está sendo lida.
   * @param {1|-1} delta
   */
  step(delta) {
    if (this.typingTimer) this.applyQuery();
    const { matches } = SearchService;
    if (!matches.length) {
      this.goWhenFound = Boolean(SearchService.foldedQuery) && !SearchService.isComplete();
      return;
    }
    this.goWhenFound = false;
    let index = this.active ? matches.indexOf(this.active) : -1;
    if (index !== -1) {
      index += delta;
    } else {
      const here = matches.findIndex((m) => m.page >= (appState.get('pageNum') || 1));
      if (delta > 0) index = here === -1 ? 0 : here;
      else index = here === -1 ? matches.length - 1 : here - 1;
    }
    this.goTo(matches[(index + matches.length) % matches.length]);
  },

  async goTo(match) {
    this.active = match;
    const { matches } = SearchService;
    const index = matches.indexOf(match);
    const first = this.listAnchor ? matches.indexOf(this.listAnchor) : 0;
    if (index < first || index >= first + LIST_SIZE) this.listAnchor = matches[Math.max(0, index - 5)];
    // No celular a lista e o teclado virtual cobrem a página: recolhe os dois
    if (window.innerWidth <= 820) {
      this.setListOpen(false);
      DOM.bookContainer?.focus({ preventScroll: true });
    }
    this.refresh();

    await this.onGoToPage?.(match.page, !this.originSaved);
    this.originSaved = true;
    if (this.active !== match) return;
    this.redrawPages(match.page);
    const wrapper = DOM.pdfViewer?.querySelector(`.page-wrapper[data-page="${match.page}"]`);
    if (!wrapper) return;
    await this.drawHits(match.page, wrapper);
    if (this.active === match) this.revealActive(wrapper);
  },

  revealActive(wrapper) {
    const el = wrapper.querySelector('.search-hit.active');
    const container = DOM.bookContainer;
    if (!el || !container) return;
    const r = el.getBoundingClientRect();
    const c = container.getBoundingClientRect();
    const margin = c.height * 0.12;
    const visible =
      r.top >= c.top && r.bottom <= c.bottom - margin && r.left >= c.left && r.right <= c.right;
    if (!visible) el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'center' });
  },

  /** Desenha (ou limpa) as ocorrências das páginas que estão na tela */
  redrawPages(except = null) {
    const wrappers = new Set(DOM.pdfViewer?.querySelectorAll('.page-wrapper[data-rendered="true"]'));
    // Páginas do modo contínuo ainda por desenhar também podem ter recebido o destaque
    DOM.pdfViewer?.querySelectorAll('.search-layer').forEach((layer) => wrappers.add(layer.parentElement));
    wrappers.forEach((wrapper) => {
      const pageNum = parseInt(wrapper.dataset.page, 10);
      if (pageNum !== except) this.drawHits(pageNum, wrapper);
    });
  },

  async drawHits(pageNum, wrapper) {
    const hits = this.isOpen() ? await SearchService.pageHits(pageNum).catch(() => []) : [];
    wrapper.querySelectorAll('.search-layer').forEach((el) => el.remove());
    if (!hits.length) return;

    const layer = document.createElement('div');
    layer.className = 'search-layer';
    layer.setAttribute('aria-hidden', 'true');
    hits.forEach(({ match, rects }) => {
      rects.forEach((rect) => {
        const mark = document.createElement('div');
        mark.className = `search-hit${match === this.active ? ' active' : ''}`;
        mark.style.left = `${rect.x * 100}%`;
        mark.style.top = `${rect.y * 100}%`;
        mark.style.width = `${rect.width * 100}%`;
        mark.style.height = `${rect.height * 100}%`;
        layer.appendChild(mark);
      });
    });
    wrapper.appendChild(layer);
  },

  /* ---------------- Situação e lista ---------------- */

  statusText() {
    const { matches, foldedQuery, pagesWithoutText } = SearchService;
    if (!foldedQuery) {
      return foldQuery(DOM.searchInput.value)
        ? `Digite ao menos ${MIN_QUERY_LENGTH} letras.`
        : 'Maiúsculas e acentos não fazem diferença.';
    }
    const total = plural(matches.length, 'resultado', 'resultados');
    if (this.active) return `${(matches.indexOf(this.active) + 1).toLocaleString('pt-BR')} de ${total}`;
    if (matches.length || !SearchService.isComplete()) return total;

    const pages = SearchService.pdfDoc.numPages;
    if (pagesWithoutText === pages) {
      return 'Este PDF é digitalizado: as páginas são imagens, sem texto para buscar.';
    }
    if (pagesWithoutText) {
      return `Nenhum resultado. ${plural(pagesWithoutText, 'página não tem', 'páginas não têm')} texto e não ${
        pagesWithoutText === 1 ? 'pôde' : 'puderam'
      } ser lida${pagesWithoutText === 1 ? '' : 's'}.`;
    }
    return 'Nenhum resultado neste documento.';
  },

  refresh() {
    clearTimeout(this.refreshTimer);
    this.refreshTimer = null;
    if (!this.isOpen()) return;
    const { matches, foldedQuery, pagesRead, pdfDoc } = SearchService;
    const reading = Boolean(foldedQuery) && !SearchService.isComplete();

    const status = this.statusText();
    DOM.searchStatus.textContent = status;
    DOM.searchProgress.textContent = reading ? `Lendo ${pagesRead} de ${pdfDoc.numPages} páginas…` : '';
    // Leitores de tela só ouvem a situação final ou a troca de resultado, não cada página lida
    if (!reading || this.active) {
      const spoken = this.active ? `${status}, página ${this.active.page}` : status;
      if (DOM.searchAnnouncer.textContent !== spoken) DOM.searchAnnouncer.textContent = spoken;
    }
    DOM.btnSearchPrev.disabled = DOM.btnSearchNext.disabled = !matches.length;
    DOM.btnSearchList.hidden = !matches.length;
    this.renderList();
  },

  setListOpen(open) {
    DOM.searchResults.hidden = !open;
    DOM.btnSearchList.setAttribute('aria-expanded', String(open));
    DOM.btnSearchList.textContent = open ? 'Ocultar lista' : 'Ver lista';
  },

  shiftList(delta) {
    const { matches } = SearchService;
    const first = this.listAnchor ? matches.indexOf(this.listAnchor) : 0;
    this.listAnchor = matches[Math.max(0, Math.min(matches.length - 1, first + delta))];
    this.renderList();
    DOM.searchResults.scrollTop = 0;
    DOM.searchList.querySelector('.search-result')?.focus({ preventScroll: true });
  },

  /** Atualiza a lista sem recriar os itens que continuam: foco e rolagem ficam onde estavam */
  renderList() {
    const { matches } = SearchService;
    const first = this.listAnchor ? Math.max(0, matches.indexOf(this.listAnchor)) : 0;
    const visible = matches.slice(first, first + LIST_SIZE);
    const after = matches.length - first - visible.length;
    const list = DOM.searchList;

    const wanted = new Set(visible.map(matchKey));
    const existing = new Map();
    [...list.children].forEach((li) => {
      const button = li.firstElementChild;
      if (wanted.has(button.dataset.key) && li.dataset.query === SearchService.foldedQuery) existing.set(button.dataset.key, li);
      else li.remove();
    });
    let cursor = list.firstElementChild;
    visible.forEach((match) => {
      const li = existing.get(matchKey(match));
      if (li) cursor = li.nextElementSibling;
      else list.insertBefore(this.createItem(match), cursor);
    });

    const activeKey = this.active && matchKey(this.active);
    list.querySelectorAll('.search-result').forEach((button) => {
      const isActive = button.dataset.key === activeKey;
      if (isActive) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
      if (isActive) {
        const box = DOM.searchResults;
        const top = button.offsetTop;
        if (top < box.scrollTop || top + button.offsetHeight > box.scrollTop + box.clientHeight) {
          box.scrollTop = top - box.clientHeight / 3;
        }
      }
    });

    DOM.btnSearchBefore.hidden = first === 0;
    DOM.btnSearchBefore.textContent = `Mostrar anteriores (${first.toLocaleString('pt-BR')})`;
    DOM.btnSearchAfter.hidden = after <= 0;
    DOM.btnSearchAfter.textContent = `Mostrar seguintes (${after.toLocaleString('pt-BR')})`;
  },

  createItem(match) {
    const { before, hit, after } = SearchService.snippet(match);
    const li = document.createElement('li');
    li.dataset.query = SearchService.foldedQuery;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'search-result';
    button.dataset.key = matchKey(match);
    const page = document.createElement('span');
    page.className = 'search-result-page';
    page.textContent = `Pág. ${match.page}`;
    const text = document.createElement('span');
    text.className = 'search-result-text';
    const mark = document.createElement('mark');
    mark.className = 'search-match';
    mark.textContent = hit;
    text.append(before, mark, after);
    button.append(page, text);
    li.append(button);
    return li;
  },
};
