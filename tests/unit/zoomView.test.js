import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { appState } from '../../src/js/state.js';
import { PageRenderer } from '../../src/js/services/pageRenderer.js';
import { DOM } from '../../src/js/ui/dom.js';
import { ZoomView, captureAnchor, restoreAnchor } from '../../src/js/ui/zoomView.js';
import { ZOOM_LIMITS } from '../../src/js/constants.js';

/**
 * O JSDOM não calcula layout. Aqui há um de mentira, com as mesmas regras do CSS: tudo dentro da
 * camada escala com --zoom, as margens de fora não, e a rolagem respeita os limites.
 */
const TELA = { left: 20, top: 50, width: 400, height: 700 };
const MARGEM = { left: 2, right: 2, top: 4, bottom: 64 };
let paginas;
let rolagem;

function layout() {
  const viewer = document.getElementById('pdf-viewer');
  const zoom = Number(viewer.style.getPropertyValue('--zoom') || 1);
  const largura = Math.max(...paginas.map((p) => p.w)) * zoom;
  let y = 16 * zoom;
  const caixas = paginas.map((p) => {
    const caixa = { x: (largura - p.w * zoom) / 2, y, w: p.w * zoom, h: p.h * zoom };
    y += (p.h + 24) * zoom;
    return caixa;
  });
  const altura = y + (80 - 24) * zoom;
  const palco = Math.max(TELA.width, largura + MARGEM.left + MARGEM.right);
  const maxX = palco - TELA.width;
  const maxY = Math.max(0, altura + MARGEM.top + MARGEM.bottom - TELA.height);
  rolagem.x = Math.min(Math.max(0, rolagem.x), maxX);
  rolagem.y = Math.min(Math.max(0, rolagem.y), maxY);
  const origem = {
    x: TELA.left + MARGEM.left + Math.max(0, (TELA.width - MARGEM.left - MARGEM.right - largura) / 2) - rolagem.x,
    y: TELA.top + MARGEM.top - rolagem.y,
  };
  const [, tx = 0, ty = 0, escala = 1] =
    viewer.style.transform.match(/translate\(([-\d.e]+)px, ([-\d.e]+)px\) scale\(([-\d.e]+)\)/)?.map(Number) || [];
  const caixaDe = ({ x, y: topo, w, h }) => {
    const left = origem.x + tx + x * escala;
    const top = origem.y + ty + topo * escala;
    return { left, top, width: w * escala, height: h * escala, right: left + w * escala, bottom: top + h * escala };
  };
  return { caixas, altura, caixaDe, viewer: { x: 0, y: 0, w: largura, h: altura } };
}

const rolarAte = (pagina, fracao) => {
  const caixa = layout().caixas[pagina - 1];
  rolagem.y = caixa.y + caixa.h * fracao;
  layout();
};
const zoom = () => appState.get('zoomLevel');
const onde = (ancora) => {
  const r = document.querySelector(`[data-page="${ancora.page}"]`).getBoundingClientRect();
  return { x: r.left + ancora.fx * r.width, y: r.top + ancora.fy * r.height };
};

describe('Zoom em torno de um ponto do documento', () => {
  let quadros;

  /** Roda os quadros pendentes, 16 ms cada, até não haver mais */
  const rodar = (max = 200) => {
    let agora = 0;
    for (let i = 0; i < max && quadros.size; i++) {
      agora += 16;
      const [...atuais] = quadros;
      quadros.clear();
      atuais.forEach(([, fn]) => fn(agora));
    }
  };

  beforeEach(() => {
    rolagem = { x: 0, y: 0 };
    paginas = Array.from({ length: 60 }, (_, i) => ({ w: i % 7 === 3 ? 300 : 396, h: i % 5 === 2 ? 280 : 594 }));
    document.body.innerHTML = `<div id="book-container"><div id="page-stage" style="padding: 4px 2px 64px 2px">
      <div id="pdf-viewer" class="mode-continuous">${paginas.map((_, i) => `<div class="page-wrapper" data-page="${i + 1}"></div>`).join('')}</div>
    </div></div>`;
    const container = document.getElementById('book-container');
    const viewer = document.getElementById('pdf-viewer');
    DOM.bookContainer = container;
    DOM.pdfViewer = viewer;
    container.getBoundingClientRect = () => ({ ...TELA, right: TELA.left + TELA.width, bottom: TELA.top + TELA.height });
    Object.defineProperties(container, {
      clientWidth: { value: TELA.width },
      clientHeight: { value: TELA.height },
      scrollLeft: { get: () => (layout(), rolagem.x) },
      scrollTop: { get: () => (layout(), rolagem.y) },
    });
    // O Chrome só guarda posições inteiras
    container.scrollTo = ({ left, top }) => ((rolagem = { x: Math.round(left), y: Math.round(top) }), layout());
    viewer.getBoundingClientRect = () => layout().caixaDe(layout().viewer);
    Object.defineProperty(viewer, 'offsetHeight', { get: () => layout().altura });
    [...viewer.children].forEach((el, i) => (el.getBoundingClientRect = () => layout().caixaDe(layout().caixas[i])));

    quadros = new Map();
    let id = 0;
    vi.stubGlobal('requestAnimationFrame', (fn) => (quadros.set(++id, fn), id));
    vi.stubGlobal('cancelAnimationFrame', (n) => quadros.delete(n));
    vi.spyOn(PageRenderer, 'setMoving').mockImplementation(() => {});
    vi.spyOn(PageRenderer, 'work').mockResolvedValue(undefined);
    appState.set({ pdfDoc: { numPages: 60 }, zoomLevel: 1, totalPages: 60 });
    ZoomView.session = null;
    ZoomView.onChange = null;
    ZoomView.onCommit = () => ZoomView.applyLayout();
    ZoomView.applyLayout();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    ZoomView.session = null;
  });

  it.each([
    ['início', 1, 0.5],
    ['meio', 30, 0.2],
    ['fim', 58, 0.4],
  ])('pinça com arrasto no %s: o ponto segue os dedos e fica onde os dedos soltaram', (_, pagina, fracao) => {
    rolarAte(pagina, fracao);
    ZoomView.zoomTo(2, { animate: false });
    const de = { x: 210, y: 380 };
    const ancora = captureAnchor(de.x, de.y);
    ZoomView.begin({ byTouch: true });
    let antes = de;
    for (let i = 1; i <= 20; i++) {
      const dedos = { x: de.x + i * 2, y: de.y - i * 3 };
      ZoomView.move(1.03, antes, dedos);
      antes = dedos;
      rodar(1);
      const agora = onde(ancora);
      expect(Math.hypot(agora.x - dedos.x, agora.y - dedos.y)).toBeLessThan(0.01);
    }
    ZoomView.end();
    rodar();
    expect(ZoomView.session).toBeNull();
    expect(DOM.pdfViewer.style.transform).toBe('');
    expect(zoom()).toBeCloseTo(2 * 1.03 ** 20, 3);
    const depois = onde(ancora);
    expect(Math.abs(depois.x - antes.x)).toBeLessThanOrEqual(0.51);
    expect(Math.abs(depois.y - antes.y)).toBeLessThanOrEqual(0.51);
  });

  it('entre duas páginas de larguras diferentes o ponto também não sai do lugar', () => {
    rolarAte(4, 0.8);
    const vao = document.querySelector('[data-page="4"]').getBoundingClientRect().bottom + 10;
    const ancora = captureAnchor(200, vao);
    ZoomView.zoomTo(3, { focal: { x: 200, y: vao }, animate: false });
    const depois = onde(ancora);
    expect(Math.abs(depois.x - 200)).toBeLessThanOrEqual(0.51);
    expect(Math.abs(depois.y - vao)).toBeLessThanOrEqual(0.51);
  });

  it('trocar a transformação pelo layout não move nenhuma das páginas visíveis', () => {
    rolarAte(20, 0.7);
    ZoomView.begin({ byTouch: true });
    ZoomView.move(1.7, { x: 200, y: 300 }, { x: 190, y: 330 });
    rodar(1);
    const caixas = () => [20, 21].map((p) => document.querySelector(`[data-page="${p}"]`).getBoundingClientRect());
    const antes = caixas();
    ZoomView.end();
    rodar();
    caixas().forEach((caixa, i) => {
      expect(Math.abs(caixa.top - antes[i].top)).toBeLessThanOrEqual(0.6);
      expect(Math.abs(caixa.bottom - antes[i].bottom)).toBeLessThanOrEqual(0.6);
      expect(Math.abs(caixa.left - antes[i].left)).toBeLessThanOrEqual(0.6);
    });
  });

  it('além do limite há resistência, e ao soltar volta para dentro dele', () => {
    ZoomView.begin({ byTouch: true });
    ZoomView.move(20, { x: 200, y: 300 }, { x: 200, y: 300 });
    rodar(1);
    expect(ZoomView.session.shown.ratio).toBeGreaterThan(ZOOM_LIMITS.MAX);
    expect(ZoomView.session.shown.ratio).toBeLessThan(ZOOM_LIMITS.MAX * 1.25);
    ZoomView.end();
    rodar();
    expect(zoom()).toBe(ZOOM_LIMITS.MAX);
  });

  it('arrastar além da borda volta à borda', () => {
    ZoomView.begin({ byTouch: true });
    ZoomView.move(1, { x: 200, y: 200 }, { x: 260, y: 400 });
    rodar(1);
    const topo = document.querySelector('[data-page="1"]').getBoundingClientRect().top;
    expect(topo).toBeGreaterThan(TELA.top + 30);
    expect(topo).toBeLessThan(TELA.top + 200);
    ZoomView.end();
    rodar();
    expect(rolagem).toEqual({ x: 0, y: 0 });
    expect(DOM.pdfViewer.style.transform).toBe('');
  });

  it('soltar quase no ajuste encaixa nele; a roda não encaixa', () => {
    ZoomView.zoomTo(1.5, { animate: false });
    ZoomView.begin({ byTouch: true });
    ZoomView.move(1.02 / 1.5, { x: 200, y: 300 }, { x: 200, y: 300 });
    ZoomView.end();
    rodar();
    expect(zoom()).toBe(1);
    ZoomView.begin();
    ZoomView.move(1.02, { x: 200, y: 300 }, { x: 200, y: 300 });
    ZoomView.end();
    rodar();
    expect(zoom()).toBeCloseTo(1.02, 4);
  });

  it('toques seguidos no botão somam, mesmo no meio da animação', () => {
    ZoomView.zoomTo(1.25);
    rodar(3);
    expect(ZoomView.target).toBeCloseTo(1.25, 4);
    ZoomView.zoomTo(ZoomView.target * 1.2);
    rodar();
    expect(zoom()).toBeCloseTo(1.5, 3);
  });

  it('uma pinça assume a animação do ponto em que ela está, sem salto', () => {
    rolarAte(10, 0.3);
    ZoomView.zoomTo(3);
    rodar(4);
    const antes = document.querySelector('[data-page="10"]').getBoundingClientRect();
    ZoomView.begin({ byTouch: true });
    ZoomView.move(1, { x: 200, y: 300 }, { x: 200, y: 300 });
    rodar(1);
    const depois = document.querySelector('[data-page="10"]').getBoundingClientRect();
    expect(depois.top).toBeCloseTo(antes.top, 3);
    expect(depois.width).toBeCloseTo(antes.width, 3);
  });

  it('a rolagem nativa é travada durante a pinça e solta no fim, também se o gesto é interrompido', () => {
    ZoomView.begin({ byTouch: true });
    expect(DOM.bookContainer.style.overflow).toBe('hidden');
    ZoomView.move(1.4, { x: 200, y: 300 }, { x: 200, y: 300 });
    ZoomView.flush();
    expect(DOM.bookContainer.style.overflow).toBe('');
    expect(DOM.pdfViewer.style.transform).toBe('');
    expect(zoom()).toBeCloseTo(1.4, 4);
    rodar();
    expect(zoom()).toBeCloseTo(1.4, 4);
  });

  it('com "menos movimento" no sistema, vai direto ao zoom', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    ZoomView.zoomTo(2);
    expect(ZoomView.session).toBeNull();
    expect(zoom()).toBe(2);
  });

  it('trocar a transformação por layout custa uma variável, não uma escrita por página', () => {
    const escritas = [...DOM.pdfViewer.children].map((el) => vi.spyOn(el.style, 'setProperty'));
    ZoomView.zoomTo(2, { animate: false });
    escritas.forEach((espiao) => expect(espiao).not.toHaveBeenCalled());
    expect(DOM.pdfViewer.style.getPropertyValue('--zoom')).toBe('2');
  });

  it('restaurar a âncora vale para qualquer página do documento', () => {
    rolarAte(45, 0.5);
    const ancora = captureAnchor(150, 400);
    rolagem = { x: 0, y: 0 };
    restoreAnchor(ancora);
    expect(Math.abs(onde(ancora).y - 400)).toBeLessThanOrEqual(0.5);
  });
});
