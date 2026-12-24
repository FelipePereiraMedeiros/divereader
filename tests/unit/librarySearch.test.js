import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NotebookView } from '../../src/js/ui/notebookView.js';
import { LibrarySearchService } from '../../src/js/services/librarySearchService.js';
import { PdfService } from '../../src/js/services/pdfService.js';
import { App } from '../../src/js/app.js';
import { Storage } from '../../src/js/storage.js';
import { Highlight } from '../../src/js/models/Highlight.js';
import { appState } from '../../src/js/state.js';
import { DOM } from '../../src/js/ui/dom.js';

vi.mock('../../src/js/storage/indexedDB.js', () => ({
  listCachedKeys: async () => ['dr2_sha_b'],
  getCachedPdfByKey: async (key) => (key === 'dr2_sha_b' ? { fileName: 'Institutas.pdf', fileSize: 2, arrayBuffer: new ArrayBuffer(2) } : null),
  cachePdfDocument: async () => {},
  deleteCachedPdf: async () => {},
}));

const grifo = (id, pageNum, text, extra) => new Highlight({ id, pageNum, text, ...extra });
const cadernoHtml = readFileSync('index.html', 'utf8').match(/<aside[\s\S]*?<\/aside>/)[0];

describe('Busca do Caderno', () => {
  beforeEach(() => {
    localStorage.clear();
    LibrarySearchService.cache.clear();
    document.body.innerHTML = `${cadernoHtml}<div id="book-container"><div id="pdf-viewer"></div></div><input type="file" id="file-input">`;
    ['sidebar', 'notebookSearchInput', 'btnClearSearch', 'colorFilterChips', 'highlightsContainer', 'notepad', 'notepadRight', 'notepadLabel', 'notepadRightLabel', 'globalView', 'tabBtnPage', 'tabBtnGlobal', 'tabPage', 'tabGlobal', 'tocList', 'pdfViewer', 'bookContainer'].forEach((name) => {
      const ids = { highlightsContainer: 'page-highlights-list', btnClearSearch: 'btn-clear-search' };
      DOM[name] = document.getElementById(ids[name] || name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`));
    });
    Storage.saveHighlights('dr2_sha_a', { 4: [grifo('a1', 4, 'A justificação pela fé', { note: 'ver Romanos' })] });
    Storage.saveHighlights('dr2_sha_b', { 9: [grifo('b1', 9, 'Outro assunto', { note: 'JUSTIFICACAO, cap. 11', color: 'blue' })], 2: [grifo('b2', 2, 'nada')] });
    Storage.saveManualNotes('dr2_sha_b', { 7: { pageNum: 7, content: 'síntese: Justificação e santificação' } });
    Storage.saveRecents([
      { key: 'dr2_sha_a', fileName: 'Romanos.pdf', fileSize: 1, totalPages: 9, openedAt: 1 },
      { key: 'dr2_sha_b', fileName: 'Institutas.pdf', fileSize: 2, totalPages: 900, openedAt: 2 },
    ]);
    appState.set({
      fileKey: 'dr2_sha_a', pdfDoc: { numPages: 9 }, pageNum: 4, totalPages: 9, searchQuery: '', activeColorFilter: 'all', activeTab: 'page',
      highlights: Storage.loadHighlights('dr2_sha_a'), manualNotes: {},
    });
  });
  afterEach(() => {
    appState.set({ pdfDoc: null });
    vi.restoreAllMocks();
  });

  it('no livro aberto, acentos e maiúsculas não fazem diferença, e o texto original aparece destacado', () => {
    for (const termo of ['justificacao', 'JUSTIFICAÇÃO', 'pela fe']) {
      appState.set({ searchQuery: termo });
      NotebookView.render();
      expect(DOM.highlightsContainer.querySelectorAll('.highlight-card')).toHaveLength(1);
      NotebookView.renderGlobalDossier();
      expect(DOM.globalView.querySelectorAll('.global-quote-item')).toHaveLength(1);
    }
    expect(NotebookView.highlightMatch('A justificação <b>', 'justificacao')).toBe('A <mark class="search-match">justificação</mark> &lt;b&gt;');
  });

  it('em todos os livros: acha em grifo, nota e síntese, com livro e página', () => {
    const { total, books } = LibrarySearchService.search('justificacao');
    expect(total).toBe(3);
    expect(books.map((b) => b.title)).toEqual(['Institutas', 'Romanos']);
    expect(books[0].results.map((r) => [r.page, r.kind, r.highlightId])).toEqual([[7, 'Síntese', null], [9, 'Nota de grifo', 'b1']]);
    expect(books[1].results[0].snippet.hit).toBe('justificação');
    expect(LibrarySearchService.search('justificacao', 'blue').books[0].results.map((r) => r.page)).toEqual([9]);
    expect(LibrarySearchService.search('  ').total).toBe(0);
  });

  it('o que acabou de ser escrito já é encontrado; cópia antiga de uma conversão não duplica', () => {
    expect(LibrarySearchService.search('predestinação').total).toBe(0);
    Storage.saveManualNotes('dr2_sha_a', { 1: 'sobre a predestinação' });
    Storage.saveManualNotes('dr2_Romanos.pdf_1', { 1: 'sobre a predestinação' });
    expect(LibrarySearchService.search('predestinacao').total).toBe(1);
  });

  it('livro fora dos recentes ainda aparece com o nome', () => {
    Storage.saveRecents([]);
    Storage.saveDocPreferences('dr2_sha_a', { zoomLevel: 1, fileName: 'Romanos.pdf' });
    Storage.saveManualNotes('dr2_antigo.pdf_33', { 1: 'justificação' });
    const titulos = LibrarySearchService.search('justificacao').books.map((b) => b.title);
    expect(titulos.sort()).toEqual(['', 'Romanos', 'antigo']);
  });

  it('clicar num resultado abre o livro certo na página e pisca o grifo', async () => {
    NotebookView.init({ onOpenLibraryResult: (r) => App.openLibraryResult(r) });
    vi.spyOn(PdfService, 'loadDocument').mockResolvedValue({ numPages: 900, destroy() {} });
    vi.spyOn(Storage, 'resolveFileKey').mockResolvedValue('dr2_sha_b');
    const render = vi.spyOn(App, 'renderPages').mockImplementation(async (page) => appState.set({ pageNum: page }));
    const reveal = vi.spyOn(App, 'revealHighlight').mockImplementation(() => {});
    Storage.savePage('dr2_sha_b', 100);
    appState.set({ searchQuery: 'justificacao' });
    const todos = document.getElementById('notebook-search-all');
    todos.checked = true;
    todos.dispatchEvent(new Event('change'));
    const itens = () => [...document.querySelectorAll('#notebook-library-list .search-result')];
    await vi.waitFor(() => expect(itens()).toHaveLength(3));
    expect(document.getElementById('notebook-library-status').textContent).toBe('3 resultados em 2 livros');
    expect(document.getElementById('sidebar').classList.contains('searching-library')).toBe(true);

    itens()[1].click();
    await vi.waitFor(() => expect(reveal).toHaveBeenCalledWith(9, 'b1'));
    expect(appState.get('fileKey')).toBe('dr2_sha_b');
    expect(render).toHaveBeenLastCalledWith(9);
    expect(appState.get('pageJumpHistory')).toBe(100);
  });

  it('livro sem o PDF guardado pede o arquivo e mostra onde vai abrir', async () => {
    const escolher = vi.spyOn(DOM.fileInput, 'click').mockImplementation(() => {});
    await App.openLibraryResult({ key: 'dr2_sha_c', title: 'Fora', page: 12, highlightId: 'x', isCached: false });
    expect(escolher).toHaveBeenCalled();
    expect(App.expectedDocument.title).toBe('Fora');
    expect(App.pendingPlace).toEqual({ key: 'dr2_sha_c', page: 12, highlightId: 'x' });
    App.pickFile();
    expect(App.pendingPlace).toBeNull();
  });

  it('título e texto dos resultados entram como texto puro', async () => {
    NotebookView.init();
    Storage.saveRecents([{ key: 'dr2_sha_a', fileName: '<img id="injetado">.pdf', fileSize: 1, totalPages: 9, openedAt: 1 }]);
    Storage.saveManualNotes('dr2_sha_a', { 1: 'xis <i id="injetado">xis</i>' });
    appState.set({ searchQuery: 'xis' });
    document.getElementById('notebook-search-all').checked = true;
    await NotebookView.renderLibrary();
    expect(document.querySelectorAll('.notebook-library .search-result')).toHaveLength(1);
    expect(document.getElementById('injetado')).toBeNull();
  });
});
