import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { appState } from '../../src/js/state.js';
import { App } from '../../src/js/app.js';
import { PdfService } from '../../src/js/services/pdfService.js';
import { READING_MODES } from '../../src/js/constants.js';
import { DOM } from '../../src/js/ui/dom.js';

describe('Modo contínuo: navegação rápida e memória', () => {
  let page;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    document.body.innerHTML = '<div id="book-container"><div id="pdf-viewer"></div></div>';
    DOM.bookContainer = document.getElementById('book-container');
    DOM.pdfViewer = document.getElementById('pdf-viewer');
    Element.prototype.scrollIntoView = vi.fn();
    page = { cleanup: vi.fn() };
    appState.set({
      pdfDoc: { numPages: 20, getPage: vi.fn().mockResolvedValue(page) },
      fileKey: 'dr2_continuo.pdf_1',
      totalPages: 20,
      pageNum: 1,
      readingMode: READING_MODES.CONTINUOUS,
      isRendering: false,
      zoomLevel: 1,
    });
    // Páginas já montadas na escala atual: a navegação só rola
    DOM.pdfViewer.className = 'mode-continuous';
    for (let p = 1; p <= 20; p++) {
      const wrapper = document.createElement('div');
      wrapper.className = 'page-wrapper';
      wrapper.dataset.page = String(p);
      DOM.pdfViewer.appendChild(wrapper);
    }
    App.continuousZoomLevel = 1;
    App.continuousZoomMode = appState.get('zoomMode');
    App.continuousContainerWidth = 800;
    App.continuousTarget = null;
  });

  afterEach(() => vi.useRealTimers());

  it('cada toque em "próxima" avança uma página, mesmo com a rolagem ainda em andamento', async () => {
    for (let i = 0; i < 5; i++) {
      App.onNextPage();
      await Promise.resolve();
      await Promise.resolve();
      App.onContinuousPageVisible(2); // a animação ainda passa pela página 2
    }
    expect(appState.get('pageNum')).toBe(6);
  });

  it('volta a acompanhar a rolagem quando a animação termina', () => {
    App.holdContinuousTarget(8, 200);
    App.onContinuousPageVisible(5);
    expect(appState.get('pageNum')).toBe(1);
    vi.advanceTimersByTime(201);
    App.onContinuousPageVisible(5);
    expect(appState.get('pageNum')).toBe(5);
  });

  it('navegar não cancela o desenho das páginas em andamento (ficavam em branco)', async () => {
    const cancel = vi.spyOn(PdfService, 'cancelAllPendingRenders');
    await App.renderPages(4);
    expect(cancel).not.toHaveBeenCalled();
    cancel.mockRestore();
  });

  it('página que sai de vista devolve o canvas e as imagens decodificadas', async () => {
    const wrapper = DOM.pdfViewer.children[2];
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    wrapper.appendChild(canvas);
    wrapper.dataset.rendered = 'true';

    PdfService.releasePageWrapper(wrapper);
    await Promise.resolve();
    await Promise.resolve();

    expect(canvas.width).toBe(0);
    expect(wrapper.children.length).toBe(0);
    expect(wrapper.dataset.rendered).toBe('false');
    expect(page.cleanup).toHaveBeenCalled();
  });
});
