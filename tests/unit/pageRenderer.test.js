import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PageRenderer } from '../../src/js/services/pageRenderer.js';
import { PdfService } from '../../src/js/services/pdfService.js';
import { appState } from '../../src/js/state.js';
import { DOM } from '../../src/js/ui/dom.js';

const LIMITE = 5 * 1024 * 1024;

describe('O que desenhar em cada zoom', () => {
  let views;
  let wrappers;
  const TELA = { width: 390, height: 740 };

  /** Páginas de 6 × 9 pol. empilhadas; `topo` é onde a primeira começa na tela */
  const montar = (zoom, topo = 0, esquerda = 0) => {
    const w = 390 * zoom;
    const h = 585 * zoom;
    appState.set({ pdfDoc: { numPages: 3 }, zoomLevel: zoom });
    wrappers.forEach((el, i) => {
      const top = topo + i * (h + 24 * zoom);
      el.getBoundingClientRect = () => ({ left: esquerda, top, right: esquerda + w, bottom: top + h, width: w, height: h });
    });
  };

  beforeEach(() => {
    document.body.innerHTML = '<div id="book-container"><div id="pdf-viewer"></div></div>';
    const container = document.getElementById('book-container');
    DOM.bookContainer = container;
    DOM.pdfViewer = document.getElementById('pdf-viewer');
    container.getBoundingClientRect = () => ({ left: 0, top: 0 });
    Object.defineProperties(container, { clientWidth: { value: TELA.width }, clientHeight: { value: TELA.height } });
    wrappers = [1, 2, 3].map((n) => {
      const el = document.createElement('div');
      el.className = 'page-wrapper';
      el.dataset.page = String(n);
      DOM.pdfViewer.append(el);
      return el;
    });
    views = new Map(wrappers.map((el, i) => [el, { pageNum: i + 1, width: 432, height: 648, fit: 390 / 432, base: null, detail: null }]));
    vi.spyOn(PdfService, 'viewOf').mockImplementation((el) => views.get(el));
    vi.spyOn(PdfService, 'sharpScale').mockImplementation((el) => views.get(el).fit * appState.get('zoomLevel') * 3);
    vi.spyOn(PdfService, 'maxCanvasPixels').mockReturnValue(LIMITE);
    vi.stubGlobal('devicePixelRatio', 3);
    PageRenderer.isMoving = PageRenderer.isScrolling = false;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    PageRenderer.isMoving = PageRenderer.isScrolling = false;
  });

  const nitida = () => 3 * (390 / 432) * appState.get('zoomLevel');

  it('no ajuste à largura, a página inteira sai na densidade da tela, a visível primeiro', () => {
    montar(1, -500);
    expect(PageRenderer.next()).toMatchObject({ wrapper: wrappers[0], kind: 'first' });
    views.get(wrappers[0]).base = { scale: nitida() };
    const proximo = PageRenderer.next();
    expect(proximo).toMatchObject({ wrapper: wrappers[1], kind: 'first' });
    expect(proximo.scale).toBeCloseTo(nitida(), 6);
  });

  it('em zoom alto, desenha só a região visível, com folga e dentro do limite de memória', () => {
    montar(6, -900, -700);
    views.get(wrappers[0]).base = { scale: 2.7 };
    const { kind, scale, region } = PageRenderer.missing(wrappers[0]);
    expect(kind).toBe('detail');
    expect(scale).toBeCloseTo(nitida(), 6);
    expect(region.x).toBeLessThanOrEqual(2100);
    expect(region.x + region.width).toBeGreaterThanOrEqual(2100 + 1170);
    expect(region.y).toBeLessThanOrEqual(2700);
    expect(region.y + region.height).toBeGreaterThanOrEqual(2700 + 2220);
    expect(region.width * region.height).toBeLessThanOrEqual(LIMITE * 1.01);
    // Três pontos por pixel: medidas múltiplas de três caem em pixels inteiros
    Object.values(region).forEach((medida) => expect(medida % 3).toBe(0));
  });

  it('rolar pouco dentro da folga não redesenha; sair dela, sim', () => {
    montar(6, -900, -700);
    const view = views.get(wrappers[0]);
    view.base = { scale: 2.7 };
    const { scale, region } = PageRenderer.missing(wrappers[0]);
    view.detail = { scale, region };
    expect(PageRenderer.missing(wrappers[0])).toBeNull();
    montar(6, -920, -705);
    expect(PageRenderer.missing(wrappers[0])).toBeNull();
    montar(6, -1300, -700);
    expect(PageRenderer.missing(wrappers[0]).kind).toBe('detail');
  });

  it('durante o gesto, só desenha página sem imagem, e com menos pontos', () => {
    montar(1, -500);
    views.get(wrappers[0]).base = { scale: 1 }; // borrada, mas já tem imagem
    PageRenderer.isMoving = true;
    expect(PageRenderer.missing(wrappers[0])).toBeNull();
    const rapida = PageRenderer.missing(wrappers[1]);
    expect(rapida.kind).toBe('first');
    expect(rapida.scale ** 2 * 432 * 648).toBeLessThan(1e6);
  });

  it('página que falhou não é tentada para sempre', () => {
    montar(1);
    views.get(wrappers[0]).failed = true;
    expect(PageRenderer.missing(wrappers[0])).toBeNull();
  });

  it('um desenho que não serve mais é reconhecido como inútil', () => {
    montar(2);
    views.get(wrappers[0]).base = { scale: 1 };
    const trabalho = { wrapper: wrappers[0], ...PageRenderer.missing(wrappers[0]) };
    expect(PageRenderer.isUseful(trabalho)).toBe(true);
    montar(3);
    expect(PageRenderer.isUseful(trabalho)).toBe(false);
  });
});
