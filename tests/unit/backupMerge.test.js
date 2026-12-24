import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Storage } from '../../src/js/storage.js';
import { Highlight } from '../../src/js/models/Highlight.js';
import { HighlightService } from '../../src/js/services/highlightService.js';
import { NoteService } from '../../src/js/services/noteService.js';
import { BackupService } from '../../src/js/services/backupService.js';
import { appState } from '../../src/js/state.js';

const LIVRO = 'dr2_sha_livro';
const caixa = (y = 0.2) => [{ x: 0.1, y, width: 0.5, height: 0.02 }];

/** Dois aparelhos: cada um com o próprio localStorage, trocado inteiro ao mudar de aparelho */
const aparelhos = {};
let atual = null;
function usar(nome) {
  if (atual) aparelhos[atual] = Object.entries({ ...localStorage });
  localStorage.clear();
  (aparelhos[nome] || [['divereader_aparelho', nome]]).forEach(([key, value]) => localStorage.setItem(key, value));
  atual = nome;
  appState.set({ fileKey: LIVRO, highlights: Storage.loadHighlights(LIVRO), manualNotes: Storage.loadManualNotes(LIVRO) });
}
const recarregar = () => usar(atual);

function grifar(id, { page = 3, text = `trecho ${id}`, rects = caixa(), ...extra } = {}) {
  const highlights = appState.get('highlights');
  const novo = new Highlight({ id, pageNum: page, text, rects, ...extra });
  const updated = { ...highlights, [page]: [...(highlights[page] || []), novo] };
  appState.set({ highlights: updated });
  Storage.saveHighlights(LIVRO, updated);
}
const anotar = (id, note, page = 3) => HighlightService.updateHighlightNote(page, id, note, { silent: true });
const apagar = (id, page = 3) => HighlightService.deleteHighlight(page, id);
const grifos = () => Object.values(Storage.loadHighlights(LIVRO)).flat();
const nota = (id) => grifos().find((h) => h.id === id)?.note;
const sintese = (page) => {
  const saved = Storage.loadManualNotes(LIVRO)[page];
  return typeof saved === 'string' ? saved : saved?.content;
};
/** O File do JSDOM não tem text() */
const arquivo = (texto) => ({ text: async () => texto });
const exportar = () => JSON.parse(JSON.stringify(Storage.getAllDataForBackup()));
const juntar = (backup) => {
  const { summary } = Storage.planBackup(backup);
  Storage.restoreBackup(backup);
  recarregar();
  return summary;
};
const estado = () => JSON.stringify(Object.entries({ ...localStorage }).sort());
/** Leva o que há neste aparelho para o outro */
const copiarPara = (nome) => {
  const backup = exportar();
  usar(nome);
  return juntar(backup);
};

const antigo = (partes) => ({
  version: '2.0',
  format: 'divereader_backup',
  data: Object.fromEntries(Object.entries(partes).map(([fim, valor]) => [`${LIVRO}_${fim}`, JSON.stringify(valor)])),
});
const grifoAntigo = (id, extra = {}) => ({ id, pageNum: 3, text: `trecho ${id}`, rects: caixa(), color: 'yellow', note: '', ...extra });

beforeEach(() => {
  Object.keys(aparelhos).forEach((nome) => delete aparelhos[nome]);
  atual = null;
  localStorage.clear();
  document.body.innerHTML = '';
  usar('pc');
});

describe('Juntar backup: um lado só ou versão mais recente', () => {
  it('o que só existe num lado permanece, nos grifos e nas sínteses', () => {
    grifar('a');
    NoteService.savePageSynthesis(1, 'síntese do PC');
    usar('celular');
    grifar('b', { rects: caixa(0.6) });
    NoteService.savePageSynthesis(2, 'síntese do celular');

    const resumo = copiarPara('pc');

    expect(grifos().map((h) => h.id).sort()).toEqual(['a', 'b']);
    expect([sintese(1), sintese(2)]).toEqual(['síntese do PC', 'síntese do celular']);
    expect(resumo).toMatchObject({ highlights: 1, notes: 1, updated: 0, both: 0, removed: 0 });
  });

  it('backup velho do celular não apaga nem duplica o que foi editado depois no PC', () => {
    grifar('a');
    anotar('a', 'rascunho');
    NoteService.savePageSynthesis(1, 'primeira ideia');
    copiarPara('celular');
    const velho = exportar();
    usar('pc');
    anotar('a', 'nota revista');
    NoteService.savePageSynthesis(1, 'texto final, bem diferente');
    grifar('novo', { rects: caixa(0.5) });
    const antes = estado();

    const resumo = juntar(velho);

    expect(resumo.hasChanges).toBe(false);
    expect(estado()).toBe(antes);
    expect(nota('a')).toBe('nota revista');
  });

  it('a edição mais nova do outro aparelho entra, mesmo com o relógio dele atrasado', () => {
    grifar('a');
    NoteService.savePageSynthesis(1, 'antes');
    copiarPara('celular');
    vi.useFakeTimers({ now: new Date('2001-01-01'), toFake: ['Date'] });
    anotar('a', 'do celular');
    HighlightService.updateHighlightColor(3, 'a', 'blue');
    NoteService.savePageSynthesis(1, 'depois');
    const resumo = copiarPara('pc');
    vi.useRealTimers();

    expect(resumo).toMatchObject({ updated: 2, both: 0 });
    expect(grifos()[0]).toMatchObject({ note: 'do celular', color: 'blue' });
    expect(sintese(1)).toBe('depois');
  });

  it('síntese esvaziada num aparelho sai do outro, mas não se o outro escreveu depois', () => {
    NoteService.savePageSynthesis(1, 'provisória');
    NoteService.savePageSynthesis(2, 'provisória');
    copiarPara('celular');
    NoteService.savePageSynthesis(1, '');
    NoteService.savePageSynthesis(2, '');
    usar('pc');
    NoteService.savePageSynthesis(2, 'agora definitiva');
    usar('celular');
    copiarPara('pc');
    expect(sintese(1)).toBe('');
    expect(sintese(2)).toBe('agora definitiva');
  });
});

describe('Juntar backup: os dois lados mudaram', () => {
  it('guarda os dois textos, e os dois aparelhos chegam ao mesmo resultado', () => {
    grifar('a');
    NoteService.savePageSynthesis(1, 'base');
    copiarPara('celular');
    anotar('a', 'visto no celular');
    NoteService.savePageSynthesis(1, 'versão do celular');
    const doCelular = exportar();
    usar('pc');
    anotar('a', 'visto no PC');
    NoteService.savePageSynthesis(1, 'versão do PC');
    const doPc = exportar();

    const resumo = juntar(doCelular);
    expect(resumo.both).toBe(2);
    const noPc = [nota('a'), sintese(1)];
    usar('celular');
    juntar(doPc);
    expect([nota('a'), sintese(1)]).toEqual(noPc);

    expect(noPc[0]).toMatch(/^visto no (PC|celular) \| Outra versão: visto no (PC|celular)$/);
    expect(noPc[1]).toMatch(/versão do (PC|celular)\n\n— Outra versão, de \d\d\/\d\d\/\d{4} —\nversão do (PC|celular)/);
    ['PC', 'celular'].forEach((lado) => noPc.forEach((texto) => expect(texto).toContain(`do ${lado}`.slice(3))));
  });

  it('depois de juntar, trocar backups outra vez não repete texto', () => {
    NoteService.savePageSynthesis(1, 'um');
    usar('celular');
    NoteService.savePageSynthesis(1, 'dois');
    copiarPara('pc');
    const texto = sintese(1);
    copiarPara('celular');
    expect(sintese(1)).toBe(texto);
    expect(copiarPara('pc').hasChanges).toBe(false);
    NoteService.savePageSynthesis(1, 'resolvida');
    copiarPara('celular');
    expect(sintese(1)).toBe('resolvida');
  });

  it('o mesmo trecho grifado nos dois aparelhos vira um grifo só, com as duas notas', () => {
    grifar('do-pc', { text: 'No princípio era o Verbo', note: 'nota A' });
    usar('celular');
    grifar('do-celular', { text: 'No princípio era o Verbo', note: 'nota B', rects: caixa(0.203) });
    grifar('outro-lugar', { text: 'No princípio era o Verbo', rects: caixa(0.8) });
    copiarPara('pc');
    expect(grifos()).toHaveLength(2);
    expect(nota('do-celular')).toMatch(/nota A.*nota B|nota B.*nota A/);
    const antes = estado();
    usar('celular');
    copiarPara('pc');
    expect(estado()).toBe(antes);
  });
});

describe('Juntar backup: exclusões', () => {
  it('grifo apagado aqui não volta com um backup velho', () => {
    grifar('a');
    copiarPara('celular');
    const velho = exportar();
    usar('pc');
    apagar('a');
    const resumo = juntar(velho);
    expect(grifos()).toEqual([]);
    expect(resumo).toMatchObject({ keptDeleted: 1, hasChanges: false });
  });

  it('grifo apagado no outro aparelho sai daqui, e o resumo avisa', () => {
    grifar('a');
    copiarPara('celular');
    apagar('a');
    expect(copiarPara('pc')).toMatchObject({ removed: 1, hasChanges: true });
    expect(grifos()).toEqual([]);
  });

  it('se o grifo foi editado depois, a edição vence a exclusão nos dois sentidos', () => {
    grifar('a');
    copiarPara('celular');
    anotar('a', 'importante para a prova');
    usar('pc');
    apagar('a');
    const exclusao = exportar();
    usar('celular');
    const edicao = exportar();

    expect(juntar(exclusao)).toMatchObject({ removed: 0, keptEdited: 1 });
    expect(nota('a')).toBe('importante para a prova');
    usar('pc');
    expect(juntar(edicao)).toMatchObject({ highlights: 1, restored: 1 });
    expect(nota('a')).toBe('importante para a prova');
    // E a exclusão antiga não derruba o grifo numa próxima troca
    expect(copiarPara('celular').hasChanges).toBe(false);
    expect(nota('a')).toBe('importante para a prova');
  });

  it('exportar não traz de volta grifos da v1 apagados depois', () => {
    localStorage.setItem(`${LIVRO}_highlights`, JSON.stringify({ 3: [{ id: 'v1', x: 0.1, y: 0.2, width: 0.4, height: 0.02 }] }));
    localStorage.setItem(`${LIVRO}_anotacoes`, JSON.stringify({ 3: '> "Trecho da v1"\n\nminha nota' }));
    recarregar();
    expect(grifos()).toHaveLength(1);
    apagar('v1');
    const backup = exportar();
    expect(grifos()).toEqual([]);
    expect(JSON.parse(backup.data[`${LIVRO}_highlights_v2`])).toEqual({});
  });
});

describe('Juntar backup: dados de antes da 3.1', () => {
  it('sem saber qual é a versão mais nova, ficam os dois textos', () => {
    Storage.saveHighlights(LIVRO, { 3: [grifoAntigo('a', { note: 'nota do PC', color: 'green' })] });
    Storage.saveManualNotes(LIVRO, { 1: 'síntese do PC', 2: 'igual' });
    recarregar();
    const resumo = juntar(
      antigo({
        highlights_v2: { 3: [grifoAntigo('a', { note: 'nota do celular', color: 'pink' })] },
        notes_v2: { 1: { pageNum: 1, content: 'síntese do celular', updatedAt: '2026-12-01T10:00:00.000Z' }, 2: 'igual' },
      }),
    );
    expect(resumo).toMatchObject({ both: 2, updated: 0 });
    expect(nota('a')).toBe('nota do PC | Outra versão: nota do celular');
    expect(grifos()[0].color).toBe('green');
    expect(sintese(1)).toBe('síntese do celular\n\n— Outra versão —\nsíntese do PC');
    expect(sintese(2)).toBe('igual');
  });

  it('nota que só foi continuada não duplica; vazia não apaga', () => {
    Storage.saveHighlights(LIVRO, { 3: [grifoAntigo('a', { note: 'ver Calvino' }), grifoAntigo('b', { note: 'fica', rects: caixa(0.5) })] });
    recarregar();
    juntar(antigo({ highlights_v2: { 3: [grifoAntigo('a', { note: 'ver Calvino, Institutas II' }), grifoAntigo('b', { rects: caixa(0.5) })] } }));
    expect([nota('a'), nota('b')]).toEqual(['ver Calvino, Institutas II', 'fica']);
    juntar(antigo({ highlights_v2: { 3: [grifoAntigo('b', { note: 'não fica', rects: caixa(0.5) })] } }));
    expect(nota('b')).toBe('fica | Outra versão: não fica');
  });

  it('o que foi editado na 3.1 a partir do dado antigo vence o backup antigo', () => {
    const velho = antigo({ highlights_v2: { 3: [grifoAntigo('a', { note: 'antes' }), grifoAntigo('b', { rects: caixa(0.5) })] }, notes_v2: { 1: 'antes' } });
    juntar(velho);
    anotar('a', 'depois');
    apagar('b');
    NoteService.savePageSynthesis(1, 'reescrita');
    expect(juntar(velho).hasChanges).toBe(false);
    expect(nota('a')).toBe('depois');
    expect(grifos()).toHaveLength(1);
    expect(sintese(1)).toBe('reescrita');
  });

  it('sem registro de exclusão, um grifo que só está no backup antigo entra', () => {
    expect(juntar(antigo({ highlights_v2: { 3: [grifoAntigo('a')] } })).highlights).toBe(1);
  });

  it('backup da v1 entra na chave atual do livro já aberto aqui e não duplica ao repetir', () => {
    Storage.saveRecents([{ key: LIVRO, fileName: 'machen.pdf', fileSize: 99, totalPages: 200, openedAt: 5 }]);
    NoteService.savePageSynthesis(7, 'síntese do PC');
    const v1 = {
      'dr2_machen.pdf_99_page': '12',
      'dr2_machen.pdf_99_highlights': JSON.stringify({ 8: [{ id: 'r1', x: 0.1, y: 0.1, width: 0.4, height: 0.02 }] }),
      'dr2_machen.pdf_99_anotacoes': JSON.stringify({ 7: '> *(pág. 8)* "Trecho A"\n\n> *(pág. 8)* "Trecho B"\n\nsíntese da v1' }),
    };
    juntar(v1);
    expect(grifos().map((h) => h.text).sort()).toEqual(['Trecho A', 'Trecho B']);
    expect(sintese(7)).toContain('síntese da v1');
    expect(sintese(7)).toContain('síntese do PC');
    const antes = estado();
    expect(juntar(v1).hasChanges).toBe(false);
    expect(estado()).toBe(antes);
  });
});

describe('Juntar backup: dados do livro para citação', () => {
  const ficha = () => {
    const { v, updatedAt, ...campos } = Storage.loadBookData(LIVRO) || {};
    return campos;
  };

  it('entra se não havia, a mais recente vale, e a diferença nos dois lados se completa', () => {
    NoteService.saveBookData({ authors: 'Stott', title: 'A cruz' });
    expect(copiarPara('celular')).toMatchObject({ bookData: 1, hasChanges: true });
    NoteService.saveBookData({ authors: 'John Stott', title: 'A cruz de Cristo' });
    expect(copiarPara('pc').bookData).toBe(1);
    expect(ficha()).toEqual({ authors: 'John Stott', title: 'A cruz de Cristo' });
    NoteService.saveBookData({ ...ficha(), year: '2006' });
    const doPc = exportar();
    usar('celular');
    NoteService.saveBookData({ ...ficha(), publisher: 'Vida' });
    juntar(doPc);
    expect(ficha()).toEqual({ authors: 'John Stott', title: 'A cruz de Cristo', year: '2006', publisher: 'Vida' });
    expect(juntar(doPc).hasChanges).toBe(false);
  });

  it('campo com tipo errado no arquivo não passa', () => {
    juntar(antigo({ dados: { title: { a: 1 }, authors: '<b>x</b>', pageSheet: 'x', outro: 'y' } }));
    expect(ficha()).toEqual({ authors: '<b>x</b>' });
  });
});

describe('Juntar backup: operação inteira', () => {
  it('importar o mesmo arquivo duas vezes não muda nada', () => {
    grifar('a', { note: 'x' });
    NoteService.savePageSynthesis(1, 'PC');
    Storage.savePage(LIVRO, 9);
    Storage.saveTheme('theme-dark');
    usar('celular');
    grifar('a', { note: 'y' });
    grifar('b', { rects: caixa(0.4) });
    apagar('b');
    NoteService.savePageSynthesis(1, 'celular');
    const backup = exportar();
    usar('pc');
    juntar(backup);
    const antes = estado();
    expect(juntar(backup).hasChanges).toBe(false);
    expect(estado()).toBe(antes);
    expect(Storage.loadPage(LIVRO)).toBe(9);
    expect(Storage.loadTheme()).toBe('theme-dark');
  });

  it('a página vem do aparelho em que o livro foi aberto por último', () => {
    const recente = (openedAt) => Storage.saveRecents([{ key: LIVRO, fileName: 'l.pdf', fileSize: 1, totalPages: 50, openedAt }]);
    recente(100);
    Storage.savePage(LIVRO, 10);
    usar('celular');
    recente(200);
    Storage.savePage(LIVRO, 30);
    const doCelular = exportar();
    usar('pc');
    const doPc = exportar();
    juntar(doCelular);
    expect(Storage.loadPage(LIVRO)).toBe(30);
    usar('celular');
    juntar(doPc);
    expect(Storage.loadPage(LIVRO)).toBe(30);
  });

  it('falta de espaço no meio da gravação deixa tudo como estava', async () => {
    grifar('a');
    usar('celular');
    grifar('b');
    NoteService.savePageSynthesis(1, 'nova');
    const backup = exportar();
    usar('pc');
    const antes = estado();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const setItem = globalThis.Storage.prototype.setItem;
    let gravacoes = 0;
    const cheio = vi.spyOn(globalThis.Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (++gravacoes === 2) throw new DOMException('cheio', 'QuotaExceededError');
      setItem.call(this, key, value);
    });
    const res = await BackupService.importBackup(arquivo(JSON.stringify(backup)));
    cheio.mockRestore();
    expect(res).toMatchObject({ success: false, message: expect.stringContaining('Nada foi alterado') });
    expect(gravacoes).toBeGreaterThan(2);
    expect(estado()).toBe(antes);
    vi.restoreAllMocks();
  });

  it('arquivo inválido, cancelar e dados locais ilegíveis não alteram nada', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    grifar('a');
    const antes = estado();
    const importar = (texto, confirm) => BackupService.importBackup(arquivo(texto), confirm);
    for (const texto of ['', '{"data":', 'null', '[]', '"oi"', '{"outro":1}', '{"data":{"dr2_x":"y"}}']) {
      expect((await importar(texto)).success).toBe(false);
    }
    const bom = JSON.stringify(antigo({ highlights_v2: { 3: [grifoAntigo('z', { rects: caixa(0.7) })] } }));
    const confirm = vi.fn(async () => false);
    expect(await importar(bom, confirm)).toMatchObject({ success: false, cancelled: true });
    expect(confirm.mock.calls[0][0]).toMatchObject({ highlights: 1 });
    expect(estado()).toBe(antes);

    localStorage.setItem(`${LIVRO}_highlights_v2`, '{"3":[{"id":"a"');
    expect((await importar(bom)).success).toBe(false);
    expect(localStorage.getItem(`${LIVRO}_highlights_v2`)).toBe('{"3":[{"id":"a"');
    vi.restoreAllMocks();
  });

  it('desfazer devolve tudo ao que era, e o que for escrito depois não esconde o que veio antes', async () => {
    grifar('a', { note: 'PC' });
    const antes = estado();
    usar('celular');
    grifar('a', { note: 'celular' });
    grifar('b', { rects: caixa(0.5) });
    const backup = exportar();
    usar('pc');
    const importar = () => BackupService.importBackup(arquivo(JSON.stringify(backup)));
    await importar();
    expect(grifos()).toHaveLength(2);
    expect(appState.get('highlights')[3]).toHaveLength(2);
    expect(BackupService.hasEditsSinceImport()).toBe(false);
    anotar('a', 'escrita entre importar e desfazer');
    const ramo = exportar();
    expect(BackupService.hasEditsSinceImport()).toBe(true);

    expect(BackupService.undoImport()).toBe(true);
    const semAparelho = (s) => s.replace(/\["divereader_aparelho","[^"]*"\],?/, '');
    expect(semAparelho(estado())).toBe(semAparelho(antes));
    expect(appState.get('highlights')[3]).toHaveLength(1);
    expect(BackupService.undoImport()).toBe(false);

    anotar('a', 'primeira depois de desfazer');
    anotar('a', 'segunda depois de desfazer');
    juntar(ramo);
    expect(nota('a')).toContain('escrita entre importar e desfazer');
    expect(nota('a')).toContain('segunda depois de desfazer');
  });

  it('conteúdo malicioso ou malformado não passa', () => {
    const backup = antigo({
      highlights_v2: {
        3: [
          { id: '"><img src=x onerror=alert(1)>', text: '<b>texto</b>', rects: [{ x: 'a' }, { x: 0.1, y: 0.1, width: 0.1, height: 0.1 }], color: 'red" onclick="x', note: 7 },
          { id: 'constructor', text: 'outro', v: { constructor: 5, ok: -1, x: 'y' } },
          null,
          { id: 'vazio' },
        ],
        '__proto__x': [grifoAntigo('p')],
        0: [grifoAntigo('q')],
      },
      notes_v2: { 1: { content: { a: 1 } }, 2: ['x'], 4: 'boa' },
      excluidos: { constructor: { v: { a: 1 } }, k: 'x' },
    });
    backup.data[`${LIVRO}_page`] = '-4';
    backup.data[`${LIVRO}_prefs`] = '{"zoomLevel":900,"zoomMode":"<b>","readingMode":"continuous"}';
    backup.data.dr2_theme = '" onload="x';
    backup.data.dr2_outra_coisa = 'x';
    const resumo = juntar(backup);
    expect(resumo).toMatchObject({ highlights: 2, notes: 1, damaged: 6 });
    const [malicioso, outro] = grifos();
    expect(malicioso.id).toMatch(/^imp_\w+$/);
    expect(malicioso).toMatchObject({ color: 'yellow', note: '', text: '<b>texto</b>' });
    expect(malicioso.rects).toHaveLength(1);
    expect(outro.id).toMatch(/^imp_\w+$/);
    expect(outro.v).toBeUndefined();
    expect(Storage.loadPage(LIVRO)).toBe(1);
    expect(Storage.loadDocPreferences(LIVRO)).toEqual({ readingMode: 'continuous' });
    expect(Storage.loadTheme()).toBe('theme-light');
    expect(localStorage.getItem('dr2_outra_coisa')).toBeNull();
  });

  it('documento com um pedaço ilegível no arquivo não impede os outros', () => {
    const backup = antigo({ highlights_v2: { 3: [grifoAntigo('a')] } });
    backup.data['dr2_sha_ruim_notes_v2'] = '{"1":';
    expect(juntar(backup)).toMatchObject({ highlights: 1, damaged: 1 });
    expect(localStorage.getItem('dr2_sha_ruim_notes_v2')).toBeNull();
  });

  it('o identificador do aparelho não vai no backup', () => {
    grifar('a');
    anotar('a', 'x');
    expect(localStorage.getItem('divereader_aparelho')).toBeTruthy();
    expect(Object.keys(exportar().data).some((key) => key.includes('aparelho'))).toBe(false);
  });
});
