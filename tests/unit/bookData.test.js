import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NotebookView } from '../../src/js/ui/notebookView.js';
import { BookDataDialog } from '../../src/js/ui/bookDataDialog.js';
import { NoteService } from '../../src/js/services/noteService.js';
import { PdfService } from '../../src/js/services/pdfService.js';
import { Storage } from '../../src/js/storage.js';
import { Highlight } from '../../src/js/models/Highlight.js';
import { appState } from '../../src/js/state.js';
import { DOM } from '../../src/js/ui/dom.js';

const LIVRO = 'dr2_livro.pdf_1';
const html = readFileSync('index.html', 'utf8');
const campo = (name) => DOM.bookDataForm.elements[name];
const preencher = (valores) => {
  Object.entries(valores).forEach(([name, value]) => (campo(name).value = value));
  DOM.bookDataForm.dispatchEvent(new Event('input'));
};
const enviar = () => DOM.bookDataForm.dispatchEvent(new Event('submit', { cancelable: true }));

describe('Dados do livro', () => {
  let copiado;

  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = html.match(/<aside[\s\S]*?<\/aside>/)[0] + html.match(/<dialog id="book-data-dialog"[\s\S]*?<\/dialog>/)[0];
    HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
    HTMLDialogElement.prototype.close ??= function () { this.open = false; };
    DOM.highlightsContainer = document.getElementById('page-highlights-list');
    DOM.globalView = document.getElementById('global-view');
    DOM.notepad = document.getElementById('notepad');
    copiado = null;
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (text) => (copiado = text) } });
    appState.set({
      fileKey: LIVRO, fileName: 'livro.pdf', pageNum: 15, totalPages: 300, activeTab: 'page', searchQuery: '', activeColorFilter: 'all',
      highlights: { 15: [new Highlight({ id: 'a', pageNum: 15, text: 'Texto citado.', color: 'blue' })] },
      manualNotes: {}, bookData: {}, pageLabels: null, bookSuggestion: { title: 'Do PDF', authors: 'Autor do PDF' },
    });
    BookDataDialog.init();
    NotebookView.render();
  });
  afterEach(() => vi.unstubAllGlobals());

  const copiar = async () => {
    document.querySelector('.btn-abnt').click();
    await vi.waitFor(() => expect(copiado).not.toBeNull());
    return copiado;
  };

  it('sem ficha: copia algo útil, sem usar a sugestão do PDF, e convida a preencher', async () => {
    expect(await copiar()).toBe('"Texto citado" (livro, folha 15 do PDF).');
    expect(document.getElementById('toast-container').textContent).toContain('Dados do livro');
    expect(DOM.bookDataLabel.textContent).toContain('preencha');
    expect(NoteService.generateMarkdown()).toContain('> "Texto citado." #blue');
  });

  it('a sugestão do PDF preenche o formulário; salva, a ficha vale na citação e no fichamento', async () => {
    DOM.btnBookData.click();
    expect(campo('title').value).toBe('Do PDF');
    expect(DOM.bookDataSuggested.hidden).toBe(false);
    expect(campo('pageSheet').value).toBe('15');
    preencher({ authors: 'John Stott', title: 'A cruz', year: '2006', place: 'São Paulo', publisher: 'Vida', pageNumber: '9' });
    expect(DOM.bookPreviewCitation.textContent).toContain('(Stott, 2006, p. 9)');
    expect(DOM.bookPreviewReference.innerHTML).toContain('<strong>A cruz</strong>');
    enviar();

    expect(Storage.loadBookData(LIVRO)).toMatchObject({ authors: 'John Stott', pageSheet: 15, pageNumber: 9 });
    expect(await copiar()).toBe('"Texto citado" (Stott, 2006, p. 9).');
    const md = NoteService.generateMarkdown();
    expect(md).toContain('**Referência:** STOTT, John. **A cruz**. São Paulo: Vida, 2006.');
    expect(md).toContain('## 📄 Página 9 (folha 15 do PDF)');
    expect(md).toContain('> "Texto citado" (Stott, 2006, p. 9). #blue');
    expect(NoteService.compileGlobalDossier()).toContain('[1] "Texto citado" (Stott, 2006, p. 9).');
    expect(NoteService.compileGlobalDossier()).toMatch(/^Referência: STOTT/);
  });

  it('número de página incompleto ou romano inválido não é salvo, e o campo é apontado', () => {
    DOM.btnBookData.click();
    preencher({ pageNumber: 'ix' });
    enviar();
    expect(DOM.bookDataError.textContent).toContain('algarismos');
    expect(campo('pageNumber').getAttribute('aria-invalid')).toBe('true');
    preencher({ pageNumber: '9', romanSheet: '3', romanNumber: 'iiii' });
    enviar();
    expect(DOM.bookDataError.textContent).toContain('romano');
    expect(Storage.loadBookData(LIVRO)).toBeNull();
    preencher({ romanNumber: 'II' });
    enviar();
    expect(Storage.loadBookData(LIVRO)).toMatchObject({ romanSheet: 3, romanNumber: 2 });
  });

  it('a numeração que o PDF informa é usada e anunciada', async () => {
    const pdfDoc = {
      getPageLabels: async () => ['i', 'ii', '1', '2'],
      getMetadata: async () => ({ info: { Title: 'T', Author: 'A B' } }),
    };
    const info = await PdfService.getBookInfo(pdfDoc);
    expect(info).toEqual({ pageLabels: ['i', 'ii', '1', '2'], bookSuggestion: { title: 'T', authors: 'A B' } });
    expect(await PdfService.getBookInfo({ getPageLabels: async () => { throw new Error('x'); } })).toEqual({ pageLabels: null, bookSuggestion: {} });
    appState.set({ ...info, pageNum: 3 });
    DOM.btnBookData.click();
    expect(DOM.bookPagesHint.textContent).toContain('folha 3, que está na tela, é a página 1');
    expect(campo('pageSheet').value).toBe('');
  });

  it('texto da ficha não vira HTML no formulário nem no Caderno', () => {
    NoteService.saveBookData({ title: '<img id="injetado">', authors: '<i id="injetado">' });
    NotebookView.render();
    DOM.btnBookData.click();
    expect(document.getElementById('injetado')).toBeNull();
    expect(DOM.bookPreviewReference.textContent).toContain('<img id="injetado">');
  });
});
