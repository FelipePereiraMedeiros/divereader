/**
 * Decide o que desenhar a cada momento: uma página de cada vez, a visível antes das vizinhas.
 *
 * Cada página tem uma imagem inteira, na densidade da tela enquanto couber na memória. Acima disso a
 * região visível ganha uma segunda imagem, nítida, por cima da inteira. O visualizador do PDF.js faz
 * o mesmo desde a versão 5.
 */

import { appState } from '../state.js';
import { DOM } from '../ui/dom.js';
import { HighlightService } from './highlightService.js';
import { PdfService } from './pdfService.js';

/** Páginas a mais de tantas telas de distância devolvem a memória */
const KEEP_SCREENS = 2;
const PRELOAD_DISTANCE = 250;
/** Uma página que aparece no meio da pinça é desenhada rápido, com menos pontos, e refeita depois */
const QUICK_PIXELS = 700 * 1000;
const SETTLE_MS = 120;

const sameScale = (a, b) => Math.abs(a / b - 1) < 0.002;
const drawHighlights = (pageNum, layer) => HighlightService.drawPageHighlights(pageNum, layer);

export const PageRenderer = {
  current: null,
  working: false,
  settleTimer: null,
  frame: null,
  /** Durante um gesto ou uma rolagem só se desenha página que ainda não tem imagem nenhuma */
  isMoving: false,
  isScrolling: false,

  /** Área visível do leitor, em coordenadas da janela */
  viewBox() {
    const container = DOM.bookContainer;
    const { left, top } = container.getBoundingClientRect();
    return { left, top, right: left + container.clientWidth, bottom: top + container.clientHeight };
  },

  /**
   * Páginas próximas da área visível, sem percorrer o documento
   * @param {number} distance
   * @returns {HTMLElement[]}
   */
  pagesNear(distance) {
    const wrappers = DOM.pdfViewer?.querySelectorAll('.page-wrapper') || [];
    if (wrappers.length <= 2) return [...wrappers];
    const { top, bottom } = this.viewBox();
    // Busca binária: primeira página cujo rodapé está abaixo do começo da área
    let lo = 0;
    let hi = wrappers.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (wrappers[mid].getBoundingClientRect().bottom < top - distance) lo = mid + 1;
      else hi = mid;
    }
    const near = [];
    for (let i = lo; i < wrappers.length && wrappers[i].getBoundingClientRect().top <= bottom + distance; i++) near.push(wrappers[i]);
    return near;
  },

  /** Parte visível da página, em pontos do canvas na escala dada; null se ela está fora da tela */
  visibleRegion(wrapper, view, scale) {
    const rect = wrapper.getBoundingClientRect();
    const box = this.viewBox();
    const left = Math.max(rect.left, box.left) - rect.left;
    const top = Math.max(rect.top, box.top) - rect.top;
    const right = Math.min(rect.right, box.right) - rect.left;
    const bottom = Math.min(rect.bottom, box.bottom) - rect.top;
    if (right - left < 1 || bottom - top < 1) return null;
    const k = (view.width * scale) / rect.width;
    return { left: left * k, top: top * k, right: right * k, bottom: bottom * k };
  },

  /**
   * O que falta desenhar numa página visível
   * @returns {{ kind: 'base'|'detail', scale: number, region?: Object }|null}
   */
  missing(wrapper) {
    const view = PdfService.viewOf(wrapper);
    if (!view || view.failed) return null;
    const sharp = PdfService.sharpScale(wrapper);
    const max = PdfService.maxPageScale(view);
    if (!view.base) {
      const quick = Math.sqrt(QUICK_PIXELS / (view.width * view.height));
      return { kind: 'first', scale: Math.min(sharp, max, this.isMoving ? quick : Infinity) };
    }
    if (this.isMoving || this.isScrolling) return null;
    if (sharp <= max * 1.001) return sameScale(view.base.scale, sharp) ? null : { kind: 'base', scale: sharp };

    const visible = this.visibleRegion(wrapper, view, sharp);
    if (visible) {
      const detail = this.detailRegion(view, sharp, visible);
      if (detail) return detail;
    }
    // A imagem inteira aparece ao rolar depressa: não pode ter ficado do tamanho de uma miniatura
    return view.base.scale < max * 0.6 ? { kind: 'base', scale: max } : null;
  },

  /** Região a desenhar em alta, com folga em volta para rolar; null se a atual ainda serve */
  detailRegion(view, scale, visible) {
    const width = visible.right - visible.left;
    const height = visible.bottom - visible.top;
    const slack = Math.min(0.6, Math.max(0, (Math.sqrt(PdfService.maxCanvasPixels() / (width * height)) - 1) / 2));
    const whole = (points) => PdfService.wholePixels(points);
    const around = (dx, dy) => {
      const x = Math.max(0, -whole(dx - visible.left));
      const y = Math.max(0, -whole(dy - visible.top));
      return {
        x,
        y,
        width: Math.min(whole(view.width * scale), whole(visible.right + dx)) - x,
        height: Math.min(whole(view.height * scale), whole(visible.bottom + dy)) - y,
      };
    };
    const { detail } = view;
    if (detail && sameScale(detail.scale, scale)) {
      const has = detail.region;
      const needs = around((width * slack) / 3, (height * slack) / 3);
      const covers =
        needs.x >= has.x - 1 && needs.y >= has.y - 1 && needs.x + needs.width <= has.x + has.width + 1 && needs.y + needs.height <= has.y + has.height + 1;
      if (covers) return null;
    }
    return { kind: 'detail', scale, region: around(width * slack, height * slack) };
  },

  /** Próximo desenho: páginas na tela primeiro, depois as vizinhas */
  next() {
    const box = this.viewBox();
    const near = this.pagesNear(this.isMoving ? 0 : PRELOAD_DISTANCE).map((wrapper) => {
      const { top, bottom } = wrapper.getBoundingClientRect();
      return { wrapper, distance: Math.max(0, top - box.bottom, box.top - bottom) };
    });
    // Quem não tem imagem vem antes de quem só precisa ficar nítido
    const jobs = near
      .map(({ wrapper, distance }) => ({ wrapper, distance, ...this.missing(wrapper) }))
      .filter((job) => job.kind)
      .sort((a, b) => a.distance - b.distance || (b.kind === 'first') - (a.kind === 'first'));
    return jobs[0] || null;
  },

  /** O desenho em andamento ainda interessa? */
  isUseful(job) {
    if (!job.wrapper.isConnected) return false;
    if (job.kind === 'first') return true;
    const wanted = this.missing(job.wrapper);
    if (!wanted || wanted.kind !== job.kind || !sameScale(wanted.scale, job.scale)) return false;
    if (job.kind === 'base') return true;
    const visible = this.visibleRegion(job.wrapper, PdfService.viewOf(job.wrapper), job.scale);
    const { x, y, width, height } = job.region;
    return Boolean(visible) && visible.left >= x - 1 && visible.top >= y - 1 && visible.right <= x + width + 1 && visible.bottom <= y + height + 1;
  },

  /** Atualiza as páginas em volta da área visível. Pode ser chamado à vontade. */
  refresh() {
    if (!appState.get('pdfDoc') || !DOM.bookContainer || !DOM.pdfViewer) return;
    if (this.current && !this.isUseful(this.current)) this.current.cancel?.();
    if (!this.isMoving) this.releaseFarPages();
    this.work();
  },

  /** Chamado a cada rolagem: páginas novas já, nitidez quando ela para */
  onScroll() {
    this.isScrolling = true;
    clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => {
      this.isScrolling = false;
      this.refresh();
    }, SETTLE_MS);
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.work();
    });
  },

  setMoving(isMoving) {
    this.isMoving = isMoving;
    this.refresh();
  },

  async work() {
    if (this.working) return;
    this.working = true;
    const pdfDoc = appState.get('pdfDoc');
    try {
      let job;
      while (appState.get('pdfDoc') === pdfDoc && pdfDoc && (job = this.next())) {
        this.current = job;
        await this.draw(job);
      }
    } finally {
      this.current = null;
      this.working = false;
    }
  },

  async draw(job) {
    const { wrapper, kind, scale, region } = job;
    const view = PdfService.viewOf(wrapper);
    try {
      if (kind === 'first') {
        job.cancel = () => view.drawing?.cancel();
        await PdfService.populatePageWrapper(wrapper, drawHighlights, scale);
        return;
      }
      const drawing = PdfService.drawPage(view.page, scale, region);
      job.cancel = drawing.cancel;
      const canvas = await drawing.promise;
      if (!canvas) return;
      if (!wrapper.isConnected || !view.base) {
        canvas.width = canvas.height = 0;
        return;
      }
      PdfService.placeCanvas(wrapper, kind, { canvas, scale, region });
      // Com a página inteira já nítida, a região em alta não serve para nada
      if (kind === 'base' && sameScale(scale, PdfService.sharpScale(wrapper))) PdfService.removeDetail(wrapper);
    } catch (error) {
      console.warn('Erro ao desenhar a página:', view.pageNum, error);
      view.failed = true; // sem isso, tentaria a mesma página para sempre
    }
  },

  /** Limita a memória em PDFs longos */
  releaseFarPages() {
    const rendered = DOM.pdfViewer.querySelectorAll('.page-wrapper[data-rendered="true"]');
    if (rendered.length <= 2) return;
    const { top, bottom } = this.viewBox();
    rendered.forEach((wrapper) => {
      const rect = wrapper.getBoundingClientRect();
      const distance = Math.max(rect.top - bottom, top - rect.bottom);
      if (distance > (bottom - top) * KEEP_SCREENS) PdfService.releasePageWrapper(wrapper);
      else if (distance > PRELOAD_DISTANCE) PdfService.removeDetail(wrapper);
    });
  },

  /** Documento fechado ou modo trocado */
  stop() {
    clearTimeout(this.settleTimer);
    this.isMoving = this.isScrolling = false;
    PdfService.cancelAllPendingRenders();
  },
};
