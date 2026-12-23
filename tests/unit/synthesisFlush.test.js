import { describe, it, expect, beforeEach } from 'vitest';
import { NotebookView } from '../../src/js/ui/notebookView.js';
import { NoteService } from '../../src/js/services/noteService.js';
import { appState } from '../../src/js/state.js';
import { DOM } from '../../src/js/ui/dom.js';

describe('Flush da síntese pendente ao sair da página', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = `
      <div id="page-highlights-list"></div>
      <textarea id="notepad"></textarea>
      <div id="global-view"></div>
      <div id="toc-list"></div>
    `;
    DOM.notepad = document.getElementById('notepad');
    DOM.highlightsContainer = document.getElementById('page-highlights-list');
    DOM.globalView = document.getElementById('global-view');
    DOM.tocList = document.getElementById('toc-list');
    appState.set({
      fileKey: 'dr2_flush.pdf_1',
      pageNum: 7,
      highlights: {},
      manualNotes: {},
      activeTab: 'page',
      searchQuery: '',
      activeColorFilter: 'all',
    });
    NotebookView.notepadSaveTimeout = null;
    NotebookView.lastNotepadPage = null;
  });

  it('beforeunload grava a síntese ainda não descarregada pelo debounce', () => {
    NotebookView.init();
    DOM.notepad.value = 'texto digitado às pressas';
    DOM.notepad.dispatchEvent(new Event('input'));
    // Debounce (250ms) ainda pendente: nada foi salvo
    expect(NoteService.getPageSynthesis(7)).toBe('');

    window.dispatchEvent(new Event('beforeunload'));

    expect(NoteService.getPageSynthesis(7)).toBe('texto digitado às pressas');
    expect(NotebookView.notepadSaveTimeout).toBeNull();
  });
});
