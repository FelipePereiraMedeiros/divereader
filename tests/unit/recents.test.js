import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Storage } from '../../src/js/storage.js';
import { RecentsService, MAX_CACHED_BYTES, MAX_CACHED_PDFS } from '../../src/js/services/recentsService.js';
import { renderRecents } from '../../src/js/ui/recentsView.js';

// IndexedDB em memória, com um limite de espaço opcional
const db = vi.hoisted(() => ({ files: new Map(), capacity: Infinity }));
vi.mock('../../src/js/storage/indexedDB.js', () => ({
  listCachedKeys: async () => [...db.files.keys()].sort(),
  getCachedPdfByKey: async (key) => db.files.get(key) || null,
  deleteCachedPdf: async (key) => void db.files.delete(key),
  cachePdfDocument: async (key, fileName, fileSize, arrayBuffer) => {
    const used = [...db.files.values()].reduce((sum, f) => sum + f.fileSize, 0);
    if (used + fileSize > db.capacity) throw new DOMException('cheio', 'QuotaExceededError');
    db.files.set(key, { key, fileName, fileSize, arrayBuffer, updatedAt: Date.now() });
  },
}));

const guardar = async (n, fileSize = 10) => {
  const doc = { key: `dr2_sha_${n}`, fileName: `livro ${n}.pdf`, fileSize, totalPages: 100 };
  const ok = await RecentsService.savePdf(doc.key, doc.fileName, fileSize, new ArrayBuffer(1));
  RecentsService.touch(doc);
  vi.advanceTimersByTime(1000);
  return ok;
};

describe('Documentos recentes', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    localStorage.clear();
    db.files.clear();
    db.capacity = Infinity;
  });
  afterEach(() => vi.useRealTimers());

  it('PDFs guardados pela versão 2.0 entram na lista, do último para o mais antigo', async () => {
    db.files.set('dr2_sha_a', { key: 'dr2_sha_a', fileName: 'Antigo.pdf', fileSize: 5, updatedAt: 100 });
    db.files.set('dr2_sha_b', { key: 'dr2_sha_b', fileName: 'Novo.PDF', fileSize: 6, updatedAt: 200 });
    localStorage.setItem('dr2_sha_a_page', '42');

    await RecentsService.syncWithCache();

    const lista = await RecentsService.list();
    expect(lista.map((e) => e.title)).toEqual(['Novo', 'Antigo']);
    expect(lista[1]).toMatchObject({ page: 42, percent: null, isCached: true });
    expect(db.files.size).toBe(2);
  });

  it('mostra página e progresso, e avisa quando o arquivo não está mais guardado', async () => {
    await guardar(1);
    localStorage.setItem('dr2_sha_1_page', '25');
    db.files.clear();
    expect((await RecentsService.list())[0]).toMatchObject({ page: 25, percent: 25, isCached: false });
  });

  it('remover apaga só o PDF e a entrada; grifos, notas e página ficam', async () => {
    await guardar(1);
    localStorage.setItem('dr2_sha_1_highlights_v2', '{"3":[]}');
    localStorage.setItem('dr2_sha_1_notes_v2', '{"3":"síntese"}');
    localStorage.setItem('dr2_sha_1_page', '3');

    await RecentsService.remove('dr2_sha_1');

    expect(await RecentsService.list()).toEqual([]);
    expect(db.files.size).toBe(0);
    expect(localStorage.getItem('dr2_sha_1_highlights_v2')).toBe('{"3":[]}');
    expect(localStorage.getItem('dr2_sha_1_notes_v2')).toBe('{"3":"síntese"}');
    expect(localStorage.getItem('dr2_sha_1_page')).toBe('3');
  });

  it('acima do limite sai o PDF lido há mais tempo, mas a entrada continua na lista', async () => {
    for (let n = 0; n < MAX_CACHED_PDFS; n++) await guardar(n);
    RecentsService.touch({ key: 'dr2_sha_0', fileName: 'livro 0.pdf', fileSize: 10, totalPages: 100 }); // relido
    vi.advanceTimersByTime(1000);
    await guardar(99);

    expect(db.files.size).toBe(MAX_CACHED_PDFS);
    expect(db.files.has('dr2_sha_0')).toBe(true);
    expect(db.files.has('dr2_sha_1')).toBe(false);
    expect((await RecentsService.list()).find((e) => e.key === 'dr2_sha_1').isCached).toBe(false);
  });

  it('respeita o limite em bytes e recusa um arquivo maior que ele sem apagar os outros', async () => {
    await guardar(1, MAX_CACHED_BYTES * 0.6);
    await guardar(2, MAX_CACHED_BYTES * 0.6);
    expect([...db.files.keys()]).toEqual(['dr2_sha_2']);
    expect(await guardar(3, MAX_CACHED_BYTES + 1)).toBe(false);
    expect([...db.files.keys()]).toEqual(['dr2_sha_2']);
  });

  it('sem espaço no aparelho, libera os mais antigos; se ainda assim não couber, avisa', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    db.capacity = 100;
    await guardar(1, 60);
    await guardar(2, 30);
    expect(await guardar(3, 50)).toBe(true);
    expect([...db.files.keys()]).toEqual(['dr2_sha_2', 'dr2_sha_3']);
    expect(await guardar(4, 101)).toBe(false);
    vi.restoreAllMocks();
  });

  it('reconhece o mesmo arquivo baixado com outro nome', async () => {
    const pdf = new TextEncoder().encode('conteúdo do livro').buffer;
    const key = await Storage.resolveFileKey('livro.pdf', pdf.byteLength, pdf);
    RecentsService.touch({ key, fileName: 'livro.pdf', fileSize: pdf.byteLength, totalPages: 9 });
    expect(await RecentsService.knownFileName('livro (1).pdf', pdf.byteLength, pdf)).toBe('livro.pdf');

    const outro = new TextEncoder().encode('conteúdo do outro').buffer; // mesmo tamanho
    expect(outro.byteLength).toBe(pdf.byteLength);
    expect(await RecentsService.knownFileName('outro.pdf', outro.byteLength, outro)).toBe('outro.pdf');
  });

  it('se a cópia renomeada já tem anotações próprias, elas valem', async () => {
    const pdf = new TextEncoder().encode('conteúdo do livro').buffer;
    const key = await Storage.resolveFileKey('livro.pdf', pdf.byteLength, pdf);
    RecentsService.touch({ key, fileName: 'livro.pdf', fileSize: pdf.byteLength, totalPages: 9 });
    const daCopia = await Storage.resolveFileKey('livro (1).pdf', pdf.byteLength, pdf);
    Storage.saveManualNotes(daCopia, { 1: 'nota da cópia' });
    expect(await RecentsService.knownFileName('livro (1).pdf', pdf.byteLength, pdf)).toBe('livro (1).pdf');
  });

  it('backup leva a lista; restaurar junta com a do aparelho e não conta como documento', async () => {
    RecentsService.touch({ key: 'dr2_sha_pc', fileName: 'do PC.pdf', fileSize: 1, totalPages: 10 });
    localStorage.setItem('dr2_sha_pc_page', '7');
    const backup = Storage.getAllDataForBackup();
    expect(backup.totalDocuments).toBe(1);

    localStorage.clear();
    vi.advanceTimersByTime(1000);
    RecentsService.touch({ key: 'dr2_sha_cel', fileName: 'do celular.pdf', fileSize: 1, totalPages: 10 });
    expect(Storage.restoreBackup(backup).documentsCount).toBe(1);

    expect((await RecentsService.list()).map((e) => [e.title, e.page])).toEqual([['do celular', 1], ['do PC', 7]]);
  });

  it('lista corrompida ou de outra origem não quebra a tela', async () => {
    localStorage.setItem('dr2_recentes', '{oi');
    expect(await RecentsService.list()).toEqual([]);
    localStorage.setItem('dr2_recentes', '[null, 3, {"key":"x","fileName":"fora.pdf"}, {"key":"dr2_a","fileName":"ok.pdf","totalPages":"abc"}]');
    expect((await RecentsService.list()).map((e) => [e.title, e.percent])).toEqual([['ok', null]]);
  });

  it('nome do arquivo entra escapado e os botões têm rótulo próprio', () => {
    const ul = document.createElement('ul');
    const title = '<img src=x onerror=alert(1)>';
    const onOpen = vi.fn();
    const onRemove = vi.fn();
    const entry = { key: 'dr2_x', title, fileName: `${title}.pdf`, page: 2, totalPages: 4, percent: 50, isCached: false };
    renderRecents(ul, [entry], { onOpen, onRemove });
    expect(ul.querySelector('img')).toBeNull();
    expect(ul.querySelector('.recent-title').textContent).toBe(title);
    expect(ul.querySelector('.recent-meta').textContent).toBe('Pág. 2 de 4 (50%) · escolha o arquivo de novo');
    expect(ul.querySelector('.recent-remove').getAttribute('aria-label')).toContain(title);
    ul.querySelector('.recent-open').click();
    ul.querySelector('.recent-remove').click();
    expect(onOpen).toHaveBeenCalledWith(entry);
    expect(onRemove).toHaveBeenCalledWith(entry);
  });
});
