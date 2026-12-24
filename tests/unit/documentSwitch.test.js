import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { appState } from '../../src/js/state.js';
import { App } from '../../src/js/app.js';
import { PdfService } from '../../src/js/services/pdfService.js';
import { DOM } from '../../src/js/ui/dom.js';

const novoPdf = (numPages) => ({ numPages, getOutline: async () => null, destroy: vi.fn() });

describe('Troca de documento', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = `
      <div id="book-container"><div id="pdf-viewer"></div></div>
      <div id="empty-state"></div><div id="loading-msg"></div><textarea id="notepad"></textarea>`;
    DOM.bookContainer = document.getElementById('book-container');
    DOM.pdfViewer = document.getElementById('pdf-viewer');
    DOM.notepad = document.getElementById('notepad');
    appState.set({ pdfDoc: null, fileKey: null, fileName: 'Nenhum arquivo' });
    vi.spyOn(App, 'renderPages').mockResolvedValue(undefined);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {}); // JSDOM não tem IndexedDB
  });

  afterEach(() => vi.restoreAllMocks());

  it('arquivo inválido não desvia as anotações do documento que continua aberto', async () => {
    const aberto = novoPdf(5);
    vi.spyOn(PdfService, 'loadDocument').mockResolvedValueOnce(aberto);
    await App.loadPdfBuffer(new ArrayBuffer(8), 'bom.pdf', 8);
    const fileKey = appState.get('fileKey');

    PdfService.loadDocument.mockRejectedValueOnce(new Error('Invalid PDF structure'));
    await App.loadPdfBuffer(new ArrayBuffer(9), 'ruim.pdf', 9);

    expect(appState.get('fileKey')).toBe(fileKey);
    expect(appState.get('fileName')).toBe('bom.pdf');
    expect(appState.get('pdfDoc')).toBe(aberto);
    expect(aberto.destroy).not.toHaveBeenCalled();
  });

  it('o documento anterior é encerrado e suas páginas saem da tela', async () => {
    const primeiro = novoPdf(5);
    vi.spyOn(PdfService, 'loadDocument').mockResolvedValueOnce(primeiro).mockResolvedValueOnce(novoPdf(5));
    await App.loadPdfBuffer(new ArrayBuffer(8), 'a.pdf', 8);
    DOM.pdfViewer.className = 'mode-continuous';
    DOM.pdfViewer.innerHTML = '<div class="page-wrapper"></div>'.repeat(5);

    await App.loadPdfBuffer(new ArrayBuffer(9), 'b.pdf', 9);

    expect(primeiro.destroy).toHaveBeenCalled();
    expect(DOM.pdfViewer.children.length).toBe(0);
    expect(DOM.pdfViewer.classList.contains('mode-continuous')).toBe(false);
  });

  it('se dois arquivos são escolhidos em seguida, vale o último', async () => {
    let liberar;
    const lento = novoPdf(3);
    // Pelo tamanho, e não pela ordem: o cálculo da chave do segundo arquivo pode terminar antes
    vi.spyOn(PdfService, 'loadDocument').mockImplementation(async (buffer) =>
      buffer.byteLength === 8 ? new Promise((resolve) => (liberar = () => resolve(lento))) : novoPdf(7),
    );
    const primeira = App.loadPdfBuffer(new ArrayBuffer(8), 'lento.pdf', 8);
    await App.loadPdfBuffer(new ArrayBuffer(9), 'rapido.pdf', 9);
    await vi.waitFor(() => expect(liberar).toBeTypeOf('function'));
    liberar();
    await primeira;

    expect(appState.get('fileName')).toBe('rapido.pdf');
    expect(lento.destroy).toHaveBeenCalled();
  });
});
