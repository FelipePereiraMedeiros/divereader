import { describe, it, expect, beforeEach } from 'vitest';
import { Storage } from '../../src/js/storage.js';
import { NoteService } from '../../src/js/services/noteService.js';
import { appState } from '../../src/js/state.js';
import { Highlight } from '../../src/js/models/Highlight.js';

const fileKey = 'dr2_persistencia.pdf_1';

describe('Persistência de sínteses em backup e migração', () => {
  beforeEach(() => {
    localStorage.clear();
    appState.set({ fileKey, manualNotes: {}, highlights: {} });
  });

  it('getAllDataForBackup não apaga as sínteses quando a página também tem grifos', () => {
    // Síntese salva no formato atual (objeto PageSynthesis) + grifo na mesma página
    NoteService.savePageSynthesis(3, 'Minha síntese valiosa');
    Storage.saveHighlights(fileKey, {
      3: [new Highlight({ id: 'h1', pageNum: 3, text: 'trecho', rects: [{ x: 0.1, y: 0.1, width: 0.3, height: 0.02 }] })],
    });

    const backup = Storage.getAllDataForBackup();

    // A síntese deve continuar no localStorage e aparecer no backup gerado
    expect(NoteService.getPageSynthesis(3)).toBe('Minha síntese valiosa');
    const stored = JSON.parse(localStorage.getItem(`${fileKey}_notes_v2`));
    expect(stored['3']).toBeTruthy();
    const backupNotes = JSON.parse(backup.data[`${fileKey}_notes_v2`]);
    expect(backupNotes['3']).toBeTruthy();
  });

  it('restoreBackup preserva sínteses em objeto ao reimportar um backup v2', () => {
    NoteService.savePageSynthesis(5, 'Síntese da página 5');
    Storage.saveHighlights(fileKey, {
      5: [new Highlight({ id: 'h2', pageNum: 5, text: 'citação', rects: [{ x: 0.2, y: 0.2, width: 0.4, height: 0.03 }] })],
    });
    const backup = Storage.getAllDataForBackup();

    localStorage.clear();
    Storage.restoreBackup(backup);

    const notes = Storage.loadManualNotes(fileKey);
    const synthesis = typeof notes[5] === 'string' ? notes[5] : notes[5]?.content;
    expect(synthesis).toBe('Síntese da página 5');
  });
});
