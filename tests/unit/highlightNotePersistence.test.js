import { describe, it, expect, beforeEach } from 'vitest';
import { NotebookView } from '../../src/js/ui/notebookView.js';
import { HighlightService } from '../../src/js/services/highlightService.js';
import { Storage } from '../../src/js/storage.js';
import { Highlight } from '../../src/js/models/Highlight.js';
import { appState } from '../../src/js/state.js';
import { DOM } from '../../src/js/ui/dom.js';

const fileKey = 'dr2_nota.pdf_1';

describe('Persistência da nota do grifo ao perder o foco', () => {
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
      fileKey,
      pageNum: 1,
      highlights: {
        1: [new Highlight({ id: 'hl_n', pageNum: 1, text: 'trecho', rects: [{ x: 0.1, y: 0.1, width: 0.3, height: 0.02 }] })],
      },
      manualNotes: {},
      activeTab: 'page',
      searchQuery: '',
      activeColorFilter: 'all',
    });
  });

  it('grava a nota imediatamente no blur, sem esperar o debounce de 400ms', () => {
    NotebookView.render();
    const input = DOM.highlightsContainer.querySelector('.highlight-card-note input');
    expect(input).not.toBeNull();

    input.value = 'nota rápida antes de trocar de documento';
    input.dispatchEvent(new Event('input')); // agenda o debounce, ainda não salvou
    input.dispatchEvent(new Event('blur'));

    expect(Storage.loadHighlights(fileKey)[1][0].note).toBe('nota rápida antes de trocar de documento');
    expect(HighlightService.getHighlight(1, 'hl_n').note).toBe('nota rápida antes de trocar de documento');
  });
});
