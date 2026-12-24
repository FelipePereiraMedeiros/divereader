import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { App } from '../../src/js/app.js';
import { PdfService } from '../../src/js/services/pdfService.js';
import { appState } from '../../src/js/state.js';
import { DOM } from '../../src/js/ui/dom.js';
import { READING_MODES } from '../../src/js/constants.js';

/**
 * O JSDOM não calcula layout: aqui cada página tem uma altura dada e o contêiner mostra 600px dela,
 * com rolagem que respeita os limites, como no navegador.
 */
const TELA = 600;
let altura = 1500;
let container;

const montarPagina = async (pageNum) => {
  const wrapper = document.createElement('div');
  wrapper.className = 'page-wrapper';
  wrapper.dataset.page = String(pageNum);
  const propria = altura;
  wrapper.getBoundingClientRect = () => ({ top: -container.scrollTop, bottom: propria - container.scrollTop, height: propria });
  return wrapper;
};

describe('Posição na página ao navegar, no modo páginas', () => {
  beforeEach(() => {
    localStorage.clear();
    altura = 1500;
    document.body.innerHTML = '<div id="book-container"><div id="pdf-viewer"></div></div><textarea id="notepad"></textarea>';
    container = document.getElementById('book-container');
    container.getBoundingClientRect = () => ({ top: 0, bottom: TELA, height: TELA });
    Object.defineProperty(container, 'scrollHeight', { get: () => altura });
    container.scrollTo = ({ top, left }) => {
      container.scrollTop = Math.min(Math.max(0, top), altura - TELA);
      container.scrollLeft = left;
    };
    DOM.bookContainer = container;
    DOM.pdfViewer = document.getElementById('pdf-viewer');
    DOM.notepad = document.getElementById('notepad');
    vi.spyOn(PdfService, 'buildPageWrapper').mockImplementation(montarPagina);
    vi.spyOn(appState, 'isSinglePageMode').mockReturnValue(true);
    appState.set({ pdfDoc: { numPages: 10 }, totalPages: 10, pageNum: 1, zoomLevel: 1.5, readingMode: READING_MODES.PAGED, isRendering: false });
  });

  afterEach(() => vi.restoreAllMocks());
  const pronto = () => vi.waitFor(() => expect(appState.get('isRendering')).toBe(false));

  it('avançar abre a página no topo; voltar uma página abre no fim dela', async () => {
    await App.renderPages(4);
    container.scrollTop = 900;
    App.onNextPage();
    await pronto();
    expect([appState.get('pageNum'), container.scrollTop]).toEqual([5, 0]);
    App.onPrevPage();
    await pronto();
    expect([appState.get('pageNum'), container.scrollTop]).toEqual([4, 900]);
  });

  it('ir direto a uma página abre no topo, também se ela já estiver na tela', async () => {
    await App.renderPages(4);
    container.scrollTop = 700;
    await App.goToPage(2);
    expect(container.scrollTop).toBe(0);
    container.scrollTop = 300;
    await App.goToPage(2);
    expect(container.scrollTop).toBe(0);
  });

  it('redesenhar a mesma página em outro tamanho mantém o ponto da leitura', async () => {
    await App.renderPages(4);
    container.scrollTop = 750; // metade da página
    altura = 3000;
    await App.renderPages(4);
    expect(container.scrollTop).toBe(1500);
  });

  it('reduzir o zoom não joga a leitura para o topo', async () => {
    await App.renderPages(4);
    container.scrollTop = 750;
    altura = 1000;
    App.setZoom(1);
    await pronto();
    await new Promise((r) => setTimeout(r, 0));
    expect(container.scrollTop).toBeGreaterThan(300);
  });
});
