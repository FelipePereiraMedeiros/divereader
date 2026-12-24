import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NotebookView } from '../../src/js/ui/notebookView.js';
import { NoteService } from '../../src/js/services/noteService.js';
import { App } from '../../src/js/app.js';
import { Highlight } from '../../src/js/models/Highlight.js';
import { Storage } from '../../src/js/storage.js';
import { appState } from '../../src/js/state.js';
import { DOM } from '../../src/js/ui/dom.js';

const LIVRO = 'dr2_livro.pdf_1';
const digitar = (campo, texto) => {
  campo.value = texto;
  campo.dispatchEvent(new Event('input'));
};
const salva = (page) => Storage.loadManualNotes(LIVRO)[page]?.content;

describe('Síntese com duas páginas abertas', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = `
      <div id="page-highlights-list"></div><div id="global-view"></div>
      <label id="notepad-label"></label><textarea id="notepad"></textarea>
      <label id="notepad-right-label"></label><textarea id="notepad-right"></textarea>`;
    ['notepad', 'notepadRight', 'notepadLabel', 'notepadRightLabel'].forEach((name) => {
      DOM[name] = document.getElementById(name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`));
    });
    DOM.highlightsContainer = document.getElementById('page-highlights-list');
    DOM.globalView = document.getElementById('global-view');
    appState.set({ fileKey: LIVRO, pageNum: 3, totalPages: 5, highlights: {}, manualNotes: {}, activeTab: 'page', searchQuery: '', activeColorFilter: 'all' });
    vi.spyOn(appState, 'isSinglePageMode').mockReturnValue(false);
    NotebookView.init();
    NotebookView.render();
  });
  afterEach(() => vi.restoreAllMocks());

  it('cada página tem o próprio campo e grava na página certa', () => {
    expect([DOM.notepadLabel.textContent, DOM.notepadRightLabel.textContent]).toEqual(['Página 3', 'Página 4']);
    digitar(DOM.notepad, 'da esquerda');
    digitar(DOM.notepadRight, 'da direita');
    NotebookView.flushPendingSynthesis();
    expect([salva(3), salva(4)]).toEqual(['da esquerda', 'da direita']);
    expect(NoteService.generateMarkdown()).toMatch(/Página 4[\s\S]*da direita/);
  });

  it('virar a página logo depois de digitar não leva o texto para a página nova', async () => {
    appState.set({ pdfDoc: { numPages: 5 } });
    vi.spyOn(App, 'renderPagedMode').mockImplementation(async () => NotebookView.render());
    digitar(DOM.notepadRight, 'era da 4');
    digitar(DOM.notepad, 'era da 3');
    await App.renderPages(1);
    expect([salva(3), salva(4)]).toEqual(['era da 3', 'era da 4']);
    expect([DOM.notepad.value, DOM.notepadRight.value]).toEqual(['', '']);
    appState.set({ pdfDoc: null });
  });

  it('síntese já gravada continua na página em que estava', () => {
    appState.set({ manualNotes: { 3: 'texto antigo sobre as duas' } });
    NotebookView.render();
    expect([DOM.notepad.value, DOM.notepadRight.value]).toEqual(['texto antigo sobre as duas', '']);
  });

  it('última página sozinha e página única não mostram o segundo campo', () => {
    appState.set({ pageNum: 5 });
    NotebookView.render();
    expect(DOM.notepadRight.hidden).toBe(true);
    appState.isSinglePageMode.mockReturnValue(true);
    appState.set({ pageNum: 3 });
    NotebookView.render();
    expect(DOM.notepadRight.hidden).toBe(true);
  });

  it('id e cor de um grifo guardado não escapam para o HTML', () => {
    appState.set({ highlights: { 3: [new Highlight({ id: '"><img id="injetado">', pageNum: 3, text: 't', color: '"><i id="injetado">' })] } });
    NotebookView.render();
    NotebookView.renderGlobalDossier();
    expect(document.getElementById('injetado')).toBeNull();
  });
});
