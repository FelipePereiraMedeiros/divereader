import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Storage } from '../../src/js/storage.js';
import { NoteService } from '../../src/js/services/noteService.js';
import { HighlightService } from '../../src/js/services/highlightService.js';
import { Highlight } from '../../src/js/models/Highlight.js';
import { App } from '../../src/js/app.js';
import { appState } from '../../src/js/state.js';

const LIVRO = 'dr2_sha_livro';
const setItem = globalThis.Storage.prototype.setItem;
let livre = Infinity;

/** Navegador com espaço para `livre` caracteres por valor gravado */
const encher = (limite, erro = 'QuotaExceededError') => {
  livre = limite;
  vi.spyOn(globalThis.Storage.prototype, 'setItem').mockImplementation(function (key, value) {
    if (value.length > livre) throw new DOMException('recusado', erro);
    setItem.call(this, key, value);
  });
};

describe('Navegador não guarda as anotações', () => {
  const aviso = () => document.getElementById('storage-notice');

  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = readFileSync('index.html', 'utf8').match(/<div id="notices">[\s\S]*?\n    <\/div>/)[0];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    appState.set({ fileKey: LIVRO, pageNum: 1, highlights: {}, manualNotes: {} });
    App.setupStorageNotice();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Storage.retryUnsaved();
    Storage.onUnsavedChange = null;
  });

  it('avisa, mantém o texto e o leva no backup, até conseguir salvar', () => {
    NoteService.savePageSynthesis(1, 'curta');
    expect(aviso().hidden).toBe(true);
    encher(60);
    const longa = 'síntese longa que não cabe mais '.repeat(5);
    NoteService.savePageSynthesis(1, longa);

    expect(aviso().hidden).toBe(false);
    expect(aviso().textContent).toContain('não foram salvas');
    expect(aviso().textContent).toContain('espaço');
    expect(JSON.parse(localStorage.getItem(`${LIVRO}_notes_v2`))[1].content).toBe('curta');
    // Voltar ao livro ou exportar usa o que está na tela, e não a versão antiga
    expect(Storage.loadManualNotes(LIVRO)[1].content).toBe(longa);
    expect(JSON.parse(Storage.getAllDataForBackup().data[`${LIVRO}_notes_v2`])[1].content).toBe(longa);

    document.getElementById('btn-storage-retry').click();
    expect(aviso().hidden).toBe(false);
    livre = Infinity;
    document.getElementById('btn-storage-retry').click();
    expect(aviso().hidden).toBe(true);
    expect(JSON.parse(localStorage.getItem(`${LIVRO}_notes_v2`))[1].content).toBe(longa);
  });

  it('vale para grifo, nota de grifo e exclusão, e a gravação seguinte leva as pendentes', () => {
    encher(0);
    const grifo = new Highlight({ id: 'a', pageNum: 1, text: 'trecho' });
    appState.set({ highlights: { 1: [grifo] } });
    HighlightService.updateHighlightNote(1, 'a', 'nota', { silent: true });
    expect(aviso().hidden).toBe(false);
    expect(Storage.loadHighlights(LIVRO)[1][0].note).toBe('nota');
    HighlightService.deleteHighlight(1, 'a');
    livre = Infinity;
    NoteService.savePageSynthesis(1, 'outra coisa');
    expect(aviso().hidden).toBe(true);
    expect(localStorage.getItem(`${LIVRO}_highlights_v2`)).toBe('{}');
    expect(localStorage.getItem(`${LIVRO}_excluidos`)).toContain('"a"');
  });

  it('gravação bloqueada por outro motivo não é chamada de falta de espaço', () => {
    encher(0, 'SecurityError');
    NoteService.savePageSynthesis(1, 'x');
    expect(aviso().textContent).toContain('recusou a gravação');
  });

  it('fechar a página com algo por salvar pede confirmação', () => {
    const fechar = () => {
      const evento = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(evento);
      return evento.defaultPrevented;
    };
    expect(fechar()).toBe(false);
    encher(0);
    NoteService.savePageSynthesis(1, 'x');
    expect(fechar()).toBe(true);
  });

  it('juntar um backup inclui o que ainda não foi salvo e tira a pendência', () => {
    encher(200);
    NoteService.savePageSynthesis(1, 'não salva '.repeat(30));
    expect(Storage.hasUnsaved()).toBe(true);
    livre = Infinity;
    Storage.restoreBackup({ data: { [`${LIVRO}_notes_v2`]: '{"2":"do backup"}' } });
    expect(Storage.hasUnsaved()).toBe(false);
    const notas = Storage.loadManualNotes(LIVRO);
    expect(notas[1].content).toContain('não salva');
    expect(notas[2]).toBe('do backup');
  });
});
