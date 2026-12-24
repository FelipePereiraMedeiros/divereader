import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeEach } from 'vitest';
import { Storage } from '../../src/js/storage.js';
import { NoteService } from '../../src/js/services/noteService.js';
import { HighlightService } from '../../src/js/services/highlightService.js';
import { appState } from '../../src/js/state.js';

/**
 * Arquivos exportados pelas versões 2.0 (main, 88ee203) e 3.0 (537d11e) de verdade, no Chromium, com
 * um grifo com nota na página 1 e outro na 3. O da 2.0 não tem a síntese: ela a apagava ao exportar.
 */
const backup = (versao) => JSON.parse(readFileSync(`tests/fixtures/backup-${versao}.json`, 'utf8'));
const LIVRO = 'dr2_sha_1beeb89a9149a9e0';
const grifos = () => Object.values(Storage.loadHighlights(LIVRO)).flat();
const estado = () => JSON.stringify(Object.entries({ ...localStorage }).sort());

describe('Backups reais da 2.0 e da 3.0', () => {
  beforeEach(() => localStorage.clear());

  it.each(['2.0', '3.0'])('o da %s entra inteiro num aparelho vazio, e repetir não muda nada', (versao) => {
    const { data } = backup(versao);
    const { summary } = Storage.planBackup(backup(versao));
    expect(summary).toMatchObject({ highlights: 2, notes: versao === '3.0' ? 1 : 0, both: 0, damaged: 0 });
    Storage.restoreBackup(backup(versao));
    expect(JSON.parse(localStorage.getItem(`${LIVRO}_highlights_v2`))).toEqual(JSON.parse(data[`${LIVRO}_highlights_v2`]));
    if (versao === '3.0') expect(localStorage.getItem(`${LIVRO}_notes_v2`)).toBe(data[`${LIVRO}_notes_v2`]);
    expect(Storage.loadPage(LIVRO)).toBe(3);
    const antes = estado();
    expect(Storage.planBackup(backup(versao)).summary.hasChanges).toBe(false);
    Storage.restoreBackup(backup(versao));
    expect(estado()).toBe(antes);
  });

  it('dados gravados pela 3.0 seguem iguais até serem editados, e a edição vence o backup de antes', () => {
    Object.entries(backup('3.0').data).forEach(([key, value]) => localStorage.setItem(key, value));
    const antes = estado();
    appState.set({ fileKey: LIVRO, highlights: Storage.loadHighlights(LIVRO), manualNotes: Storage.loadManualNotes(LIVRO) });
    Storage.getAllDataForBackup();
    expect(estado()).toBe(antes);

    const [h] = appState.get('highlights')[1];
    HighlightService.updateHighlightNote(1, h.id, 'editada na 3.1');
    NoteService.savePageSynthesis(1, 'reescrita na 3.1');
    HighlightService.deleteHighlight(3, appState.get('highlights')[3][0].id);
    expect(Storage.planBackup(backup('3.0')).summary).toMatchObject({ hasChanges: false, keptDeleted: 1 });
    Storage.restoreBackup(backup('3.0'));
    expect(grifos().map((g) => g.note)).toEqual(['editada na 3.1']);
    expect(Storage.loadManualNotes(LIVRO)[1].content).toBe('reescrita na 3.1');
  });

  it('os dois juntos: o mesmo trecho grifado duas vezes vira um, com as duas notas', () => {
    Storage.restoreBackup(backup('2.0'));
    Storage.restoreBackup(backup('3.0'));
    expect(grifos()).toHaveLength(2);
    expect(grifos()[0].note).toMatch(/nota da v2.*nota da v3|nota da v3.*nota da v2/);
  });
});
