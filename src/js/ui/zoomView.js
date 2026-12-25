/**
 * Zoom em torno de um ponto do documento. Pinça, roda, trackpad, botões, teclado e duplo toque
 * passam todos por aqui.
 *
 * Enquanto o gesto dura, só uma transformação muda, na camada #pdf-viewer: nada é medido de novo
 * nem redesenhado. No fim, o zoom vira layout de verdade (a variável --zoom) e a rolagem é ajustada
 * para o ponto continuar onde estava. Como páginas, espaços e margens internas escalam todos pelo
 * mesmo número, a tela antes e depois da troca é a mesma.
 */

import { ZOOM_LIMITS } from '../constants.js';
import { clamp, elasticEdge, elasticZoom, settleEdge } from '../models/zoomMath.js';
import { PageRenderer } from '../services/pageRenderer.js';
import { appState } from '../state.js';
import { DOM } from './dom.js';

const SETTLE_MS = 220;
/** Soltar a pinça a menos disso do ajuste à tela encaixa nele: senão sobraria uma rolagem de poucos pixels */
const SNAP = 0.03;
/** Os navegadores perdem a conta de posições depois de alguns milhões de pixels */
const MAX_CONTENT_PIXELS = 16e6;

const prefersReducedMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
const easeOut = (t) => 1 - (1 - t) ** 3;

/** Página sob um ponto da janela, ou a mais próxima dele */
export function pageAt(x, y) {
  const near = PageRenderer.pagesNear(0);
  const candidates = near.length ? near : [...(DOM.pdfViewer?.querySelectorAll('.page-wrapper') || [])];
  let best = null;
  let shortest = Infinity;
  candidates.forEach((wrapper) => {
    const r = wrapper.getBoundingClientRect();
    const distance = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    if (distance < shortest) {
      shortest = distance;
      best = wrapper;
    }
  });
  return best;
}

/**
 * Prende um ponto da janela ao documento: página e fração dela. Fora das páginas a fração passa de
 * 0 ou 1, e continua valendo, porque os espaços escalam junto.
 * @returns {{ page: string, fx: number, fy: number, x: number, y: number }|null}
 */
export function captureAnchor(x, y) {
  const wrapper = pageAt(x, y);
  const rect = wrapper?.getBoundingClientRect();
  if (!rect?.width || !rect.height) return null;
  return { page: wrapper.dataset.page, fx: (x - rect.left) / rect.width, fy: (y - rect.top) / rect.height, x, y };
}

/** Rola até o ponto do documento ficar de novo na posição da janela em que foi capturado */
export function restoreAnchor(anchor) {
  const container = DOM.bookContainer;
  const wrapper = anchor && DOM.pdfViewer?.querySelector(`.page-wrapper[data-page="${anchor.page}"]`);
  if (!wrapper || !container?.scrollTo) return;
  const rect = wrapper.getBoundingClientRect();
  container.scrollTo({
    left: container.scrollLeft + rect.left + anchor.fx * rect.width - anchor.x,
    top: container.scrollTop + rect.top + anchor.fy * rect.height - anchor.y,
    behavior: 'instant',
  });
}

export const ZoomView = {
  /** Gesto ou animação em andamento; null com o leitor parado */
  session: null,
  /** Ponto de leitura com a tela parada, para girar o aparelho ou redimensionar sem perdê-lo */
  place: null,
  onChange: null,
  onCommit: null,

  /** @param {{ onChange: (zoom: number) => void, onCommit: () => void }} callbacks */
  init({ onChange, onCommit }) {
    this.onChange = onChange;
    this.onCommit = onCommit;
    // A aba escondida não recebe quadros: termina já o que estiver no meio
    document.addEventListener('visibilitychange', () => document.hidden && this.flush());
  },

  /** Zoom para onde a tela está indo, mesmo no meio de uma animação */
  get target() {
    return this.session?.targetZoom ?? appState.get('zoomLevel') ?? 1;
  },

  maxZoom() {
    const height = (DOM.pdfViewer?.offsetHeight || 0) / (appState.get('zoomLevel') || 1);
    const limit = MAX_CONTENT_PIXELS / Math.max(1, (window.devicePixelRatio || 1) / 2);
    return height ? clamp(limit / height, 1, ZOOM_LIMITS.MAX) : ZOOM_LIMITS.MAX;
  },

  center() {
    const { left, top, right, bottom } = PageRenderer.viewBox();
    return { x: (left + right) / 2, y: (top + bottom) / 2 };
  },

  /**
   * Começa a mexer no zoom, ou assume o controle de uma animação do ponto em que ela está
   * @param {{ byTouch?: boolean }} [options] com toque, a rolagem nativa é travada até o fim
   */
  begin({ byTouch = false } = {}) {
    const container = DOM.bookContainer;
    const viewer = DOM.pdfViewer;
    if (!container || !viewer?.firstElementChild || !appState.get('pdfDoc')) return false;
    if (!this.session) {
      // Interrompe uma rolagem suave que ainda esteja andando
      container.scrollTo({ left: container.scrollLeft, top: container.scrollTop, behavior: 'instant' });
      const box = PageRenderer.viewBox();
      const rect = viewer.getBoundingClientRect();
      const stage = getComputedStyle(viewer.parentElement);
      const pad = (side) => parseFloat(stage[`padding${side}`]) || 0;
      const zoom = appState.get('zoomLevel') || 1;
      const start = { ratio: 1, x: rect.left - box.left, y: rect.top - box.top };
      this.session = {
        zoom,
        start,
        max: this.maxZoom(),
        left: box.left,
        top: box.top,
        horizontal: { size: rect.width, view: box.right - box.left, before: pad('Left'), after: pad('Right'), centered: true },
        vertical: { size: rect.height, view: box.bottom - box.top, before: pad('Top'), after: pad('Bottom') },
        raw: { ...start }, // onde os dedos levariam a página se não houvesse limite
        shown: { ...start }, // onde ela aparece
        focal: this.center(),
        targetZoom: zoom,
      };
      viewer.classList.add('is-zooming');
      PageRenderer.setMoving(true);
    }
    const { session } = this;
    cancelAnimationFrame(session.animation);
    session.animation = null;
    session.pendingMode = null;
    session.raw = { ...session.shown };
    session.targetZoom = session.zoom * session.shown.ratio;
    if (byTouch && !session.byTouch) {
      session.byTouch = true;
      container.style.overflow = 'hidden';
    }
    return true;
  },

  /**
   * Um passo do gesto: o que estava em `from` vai para `to`, `factor` vezes maior
   * @param {number} factor
   * @param {{ x: number, y: number }} from
   * @param {{ x: number, y: number }} to
   */
  move(factor, from, to) {
    const { session } = this;
    if (!session || !(factor > 0)) return;
    const { raw, left, top } = session;
    raw.x = to.x - left - (from.x - left - raw.x) * factor;
    raw.y = to.y - top - (from.y - top - raw.y) * factor;
    raw.ratio *= factor;
    session.focal = { ...to };
    if (!session.byTouch) session.raw = this.settled(raw, to); // sem dedos na tela não há elástico
    session.dirty = true;
    session.frame ??= requestAnimationFrame(() => {
      session.frame = null;
      if (this.session !== session || !session.dirty) return;
      session.dirty = false;
      this.show(this.elastic(session.raw, session.focal));
    });
  },

  /** Posição pedida, com o zoom dado e o que está sob o ponto focal preso a ele */
  scaleAround(place, focal, zoom) {
    const { session } = this;
    const x = focal.x - session.left;
    const y = focal.y - session.top;
    const ratio = zoom / session.zoom;
    const change = ratio / place.ratio;
    return { ratio, x: x - (x - place.x) * change, y: y - (y - place.y) * change };
  },

  withAxes(place, edge) {
    const { horizontal, vertical } = this.session;
    return {
      ratio: place.ratio,
      x: edge(place.x, { ...horizontal, size: horizontal.size * place.ratio }),
      y: edge(place.y, { ...vertical, size: vertical.size * place.ratio }),
    };
  },

  elastic(place, focal) {
    const { session } = this;
    const zoom = elasticZoom(session.zoom * place.ratio, ZOOM_LIMITS.MIN, session.max);
    return this.withAxes(this.scaleAround(place, focal, zoom), elasticEdge);
  },

  /** Onde a página pode ficar de verdade, mais perto do pedido */
  settled(place, focal, zoom = this.session.zoom * place.ratio) {
    const allowed = clamp(zoom, ZOOM_LIMITS.MIN, this.session.max);
    return this.withAxes(this.scaleAround(place, focal, allowed), settleEdge);
  },

  show(place) {
    const { session } = this;
    session.shown = place;
    const { start } = session;
    DOM.pdfViewer.style.transform = `translate(${place.x - start.x}px, ${place.y - start.y}px) scale(${place.ratio})`;
    this.onChange?.(session.zoom * place.ratio);
    // Ao afastar, páginas vizinhas entram na tela no meio do gesto
    if (place.ratio < 1) PageRenderer.work();
  },

  /**
   * Fim do gesto: volta aos limites, se passou deles, e fixa o zoom
   * @param {{ velocity?: { x: number, y: number } }} [options] em pixels por ms, para continuar
   *   deslizando quando o último dedo solta em movimento
   */
  end({ velocity = null } = {}) {
    const { session } = this;
    if (!session || session.animation) return;
    if (session.dirty) this.show(this.elastic(session.raw, session.focal));
    cancelAnimationFrame(session.frame);
    session.frame = null;
    session.dirty = false;
    const { raw, shown, focal } = session;
    const wanted = clamp(session.zoom * raw.ratio, ZOOM_LIMITS.MIN, session.max);
    const snaps = session.byTouch && Math.abs(wanted - 1) < SNAP && !velocity;
    const place = velocity ? { ...shown, x: shown.x + velocity.x * 260, y: shown.y + velocity.y * 260 } : shown;
    const to = velocity ? this.settled(place, focal) : this.settled(place, focal, snaps ? 1 : wanted);
    const distance = Math.max(Math.abs(to.x - shown.x), Math.abs(to.y - shown.y));
    if (distance < 0.5 && Math.abs(to.ratio / shown.ratio - 1) < 0.0005) {
      session.shown = to;
      this.commit();
    } else {
      this.animate(to, velocity ? 420 : SETTLE_MS);
    }
  },

  /**
   * Vai a um zoom, com animação curta
   * @param {number} zoom
   * @param {{ focal?: { x, y }, to?: { x, y }, mode?: string, animate?: boolean, duration?: number }} [options]
   *   `focal`: ponto da janela que fica parado (padrão: o centro); `to`: para onde ele vai;
   *   `mode`: ajuste que passa a valer no fim, quando o zoom volta a ser 1
   */
  zoomTo(zoom, { focal = this.center(), to = focal, mode = null, animate = true, duration = 180 } = {}) {
    if (!Number.isFinite(zoom) || !this.begin()) return;
    const { session } = this;
    const shift = { ...session.shown, x: session.shown.x + to.x - focal.x, y: session.shown.y + to.y - focal.y };
    const target = this.settled(shift, to, zoom);
    session.focal = { ...to };
    session.targetZoom = clamp(zoom, ZOOM_LIMITS.MIN, session.max);
    session.pendingMode = mode;
    if (animate && !prefersReducedMotion() && !document.hidden) {
      this.animate(target, duration);
    } else {
      session.shown = target;
      this.commit();
    }
  },

  animate(target, duration) {
    const { session } = this;
    if (prefersReducedMotion()) {
      session.shown = target;
      this.commit();
      return;
    }
    const from = session.shown;
    session.targetZoom = session.zoom * target.ratio;
    session.target = target;
    let start = null;
    // Interpolar os três números pela mesma fração mantém parado o ponto focal
    const step = (now) => {
      if (this.session !== session) return;
      start ??= now;
      const t = Math.min(1, (now - start) / duration);
      const k = easeOut(t);
      this.show({
        ratio: from.ratio + (target.ratio - from.ratio) * k,
        x: from.x + (target.x - from.x) * k,
        y: from.y + (target.y - from.y) * k,
      });
      if (t < 1) session.animation = requestAnimationFrame(step);
      else this.commit();
    };
    session.animation = requestAnimationFrame(step);
  },

  /** Fixa agora o que estiver em andamento, já dentro dos limites */
  flush() {
    const { session } = this;
    if (!session) return;
    session.shown = session.animation ? session.target : this.settled(session.raw, session.focal);
    this.commit();
  },

  /** Troca a transformação pelo layout correspondente, no mesmo quadro */
  commit() {
    const { session } = this;
    const { shown, focal, start } = session;
    cancelAnimationFrame(session.animation);
    cancelAnimationFrame(session.frame);
    const viewer = DOM.pdfViewer;
    // Mede com a transformação final aplicada: é o que está na tela
    viewer.style.transform = `translate(${shown.x - start.x}px, ${shown.y - start.y}px) scale(${shown.ratio})`;
    const anchor = captureAnchor(focal.x, focal.y);
    this.session = null;
    viewer.classList.remove('is-zooming');
    viewer.style.transform = '';
    if (session.byTouch) DOM.bookContainer.style.overflow = '';
    const zoom = Math.round(session.zoom * shown.ratio * 1e4) / 1e4;
    if (session.pendingMode) appState.set({ zoomMode: session.pendingMode, zoomLevel: 1 });
    else appState.set({ zoomLevel: zoom });
    this.onCommit?.({ refit: Boolean(session.pendingMode) });
    restoreAnchor(anchor);
    this.rememberPlace();
    PageRenderer.setMoving(false);
  },

  /** Escreve o zoom do estado no layout */
  applyLayout() {
    DOM.pdfViewer?.style.setProperty('--zoom', String(appState.get('zoomLevel') || 1));
  },

  /** Guarda a linha do topo e o meio da largura: é por onde a leitura continua */
  rememberPlace() {
    if (this.session || !DOM.bookContainer) return;
    const { left, right, top } = PageRenderer.viewBox();
    this.place = captureAnchor((left + right) / 2, top);
  },

  /** Depois de a área de leitura mudar de tamanho */
  returnToPlace() {
    if (!this.place) return;
    const { left, right, top } = PageRenderer.viewBox();
    restoreAnchor({ ...this.place, x: (left + right) / 2, y: top });
    this.rememberPlace();
  },
};
