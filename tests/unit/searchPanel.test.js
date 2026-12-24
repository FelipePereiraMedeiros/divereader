import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { appState } from '../../src/js/state.js';
import { SearchPanel } from '../../src/js/ui/searchPanel.js';
import { setupKeyboardShortcuts } from '../../src/js/events/keyboard.js';
import { DOM } from '../../src/js/ui/dom.js';

const html = readFileSync('index.html', 'utf8');
const pdfCom = (paginas) => ({
  numPages: paginas.length,
  getPage: async (n) => ({
    getViewport: () => ({ width: 600, height: 800, convertToViewportRectangle: (r) => r }),
    getTextContent: async () => ({
      styles: {},
      items: [{ str: paginas[n - 1], transform: [12, 0, 0, 12, 50, 700], width: 300, height: 12 }],
    }),
  }),
});

const buscar = async (termo) => {
  DOM.searchInput.value = termo;
  SearchPanel.applyQuery();
  await vi.waitFor(() => expect(DOM.searchProgress.textContent).toBe(''));
};

describe('Painel de busca', () => {
  let irPara;

  beforeEach(() => {
    document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
    ['bookContainer', 'pdfViewer'].forEach((k) => (DOM[k] = document.getElementById(k === 'pdfViewer' ? 'pdf-viewer' : 'book-container')));
    irPara = vi.fn().mockResolvedValue(undefined);
    SearchPanel.reset();
    SearchPanel.init({ onGoToPage: irPara, onClose: vi.fn() });
    appState.set({ pageNum: 2, pdfDoc: pdfCom(['fé e obras do povo', 'sem o termo aqui mesmo', 'a FÉ que salva o povo', 'fé <img src=x onerror=alert(1)> povo']) });
    SearchPanel.open();
  });

  it('lista página e trecho, com o texto do PDF escapado', async () => {
    await buscar('fe');
    const itens = [...DOM.searchList.querySelectorAll('.search-result')];
    expect(itens.map((b) => b.querySelector('.search-result-page').textContent)).toEqual(['Pág. 1', 'Pág. 3', 'Pág. 4']);
    expect(itens[1].querySelector('mark').textContent).toBe('FÉ');
    expect(DOM.searchList.querySelector('img')).toBeNull();
    expect(itens[2].textContent).toContain('<img src=x onerror=alert(1)>');
    expect(DOM.searchStatus.textContent).toBe('3 resultados');
  });

  it('próximo parte da página atual e dá a volta; anterior volta', async () => {
    await buscar('fe');
    SearchPanel.step(1);
    SearchPanel.step(1);
    SearchPanel.step(1);
    SearchPanel.step(-1);
    expect(irPara.mock.calls.map(([p]) => p)).toEqual([3, 4, 1, 4]);
    expect(DOM.searchAnnouncer.textContent).toBe('3 de 3 resultados, página 4');
  });

  it('avisa quando o PDF é digitalizado', async () => {
    SearchPanel.reset();
    appState.set({ pdfDoc: pdfCom(['', '']) });
    SearchPanel.open();
    await buscar('graça');
    expect(DOM.searchStatus.textContent).toContain('digitalizado');
    expect(DOM.btnSearchNext.disabled).toBe(true);
  });

  it('Ctrl+F abre a busca só com documento aberto; Esc fecha', () => {
    SearchPanel.close();
    const onOpenSearch = vi.fn(() => SearchPanel.open());
    setupKeyboardShortcuts({ onOpenSearch, onSearchStep: vi.fn(), onToggleMenu: vi.fn() });
    const ctrlF = () => {
      const e = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true });
      document.dispatchEvent(e);
      return e;
    };
    expect(ctrlF().defaultPrevented).toBe(true);
    expect(SearchPanel.isOpen()).toBe(true);
    DOM.searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(SearchPanel.isOpen()).toBe(false);

    appState.set({ pdfDoc: null });
    expect(ctrlF().defaultPrevented).toBe(false);
    expect(onOpenSearch).toHaveBeenCalledTimes(1);
  });
});
