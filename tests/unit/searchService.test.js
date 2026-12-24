import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  SearchService,
  buildSnippet,
  findMatches,
  foldQuery,
  foldText,
  matchRange,
} from '../../src/js/services/searchService.js';

const buscar = (texto, termo) => {
  const { folded, map } = foldText(texto);
  const q = foldQuery(termo);
  return findMatches(folded, q).map((at) => {
    const { start, end } = matchRange(texto, map, at, q.length);
    return texto.slice(start, end);
  });
};

/** PDF falso: uma linha por item; '' = página digitalizada */
const pdfFalso = (paginas) => ({
  numPages: paginas.length,
  getPage: vi.fn(async (n) => ({
    getViewport: () => ({ width: 600, height: 800, convertToViewportRectangle: (r) => r }),
    getTextContent: async () => ({
      styles: {},
      items: paginas[n - 1]
        .split('\n')
        .map((str, i) => ({ str, transform: [12, 0, 0, 12, 50, 700 - i * 15], width: str.length * 6, height: 12 })),
    }),
  })),
});

describe('Busca no documento: comparação de texto', () => {
  it('ignora maiúsculas e acentos e devolve o trecho como está no PDF', () => {
    expect(buscar('A JUSTIFICAÇÃO e a justificação', 'justificacao')).toEqual(['JUSTIFICAÇÃO', 'justificação']);
    expect(buscar('acao', 'ação')).toEqual(['acao']);
  });

  it('encontra texto com acento decomposto, ligadura e espaço repetido', () => {
    expect(buscar('a grac\u0327a de Deus', 'graça')).toEqual(['grac\u0327a']);
    expect(buscar('o ﬁm da\u00A0 lei', 'fim da lei')).toEqual(['ﬁm da\u00A0 lei']);
  });

  it('acha grego sem acentos nem sigma final e hebraico sem vogais', () => {
    expect(buscar('Ἐν ἀρχῇ ἦν ὁ λόγος', 'λογοσ')).toEqual(['λόγος']);
    expect(buscar('Ἐν ἀρχῇ ἦν', 'εν αρχη')).toEqual(['Ἐν ἀρχῇ']);
    expect(buscar('בְּרֵאשִׁית בָּרָא', 'ברא')).toHaveLength(2);
  });

  it('hífen entre letras não atrapalha, nem aspas e travessões tipográficos', () => {
    expect(buscar('o guarda-chuva', 'guardachuva')).toEqual(['guarda-chuva']);
    expect(buscar('o guardachuva', 'guarda-chuva')).toEqual(['guardachuva']);
    expect(buscar('de 1990–2000 “assim”', '1990-2000 "assim"')).toEqual(['1990–2000 “assim”']);
    expect(buscar('fé—obras', 'féobras')).toEqual([]);
  });

  it('trata o termo como texto literal, sem expressão regular', () => {
    expect(buscar('a.b (c) axb', 'a.b (c)')).toEqual(['a.b (c)']);
  });

  it('corta o trecho entre palavras', () => {
    const texto = `${'antes '.repeat(20)}ALVO${' depois'.repeat(20)}`;
    const start = texto.indexOf('ALVO');
    const s = buildSnippet(texto, { start, end: start + 4 });
    expect(s.hit).toBe('ALVO');
    expect(s.before).toMatch(/^…antes/);
    expect(s.after).toMatch(/depois…$/);
  });
});

describe('Busca no documento: leitura das páginas', () => {
  beforeEach(() => {
    SearchService.setDocument(null);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null); // JSDOM não tem canvas
  });

  it('começa pela página atual, dá a volta e mantém os resultados em ordem de página', async () => {
    const pdf = pdfFalso(['graça na primeira página', 'nada aqui de especial', 'graça na terceira página', 'graça no fim do livro']);
    SearchService.setDocument(pdf);
    SearchService.setQuery('graca');
    await SearchService.readPages(3, () => {});

    expect(pdf.getPage.mock.calls.map(([n]) => n)).toEqual([3, 4, 1, 2]);
    expect(SearchService.matches.map((m) => m.page)).toEqual([1, 3, 4]);
    expect(SearchService.isComplete()).toBe(true);
  });

  it('encontra palavra quebrada entre linhas', async () => {
    SearchService.setDocument(pdfFalso(['o desenvolvi-\nmento do argumento']));
    SearchService.setQuery('desenvolvimento');
    await SearchService.readPages(1, () => {});
    expect(SearchService.matches).toHaveLength(1);
    const [{ rects }] = await SearchService.pageHits(1);
    expect(rects).toHaveLength(2); // um retângulo em cada linha
  });

  it('cancelar interrompe; retomar lê só o que falta e trocar o termo não lê de novo', async () => {
    const pdf = pdfFalso(Array.from({ length: 6 }, (_, i) => `texto corrido da página ${i + 1}`));
    SearchService.setDocument(pdf);
    SearchService.setQuery('texto');
    await SearchService.readPages(1, () => SearchService.pagesRead === 2 && SearchService.cancel());
    expect(SearchService.pagesRead).toBe(2);

    await SearchService.readPages(1, () => {});
    expect(SearchService.matches).toHaveLength(6);
    const lidas = pdf.getPage.mock.calls.length;
    SearchService.setQuery('corrido');
    await SearchService.readPages(1, () => {});
    expect(SearchService.matches).toHaveLength(6);
    expect(pdf.getPage.mock.calls.length).toBe(lidas);
  });

  it('conta páginas sem texto (digitalizadas) e sobrevive a página danificada', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const pdf = pdfFalso(['', '12', 'esta página tem texto de verdade']);
    const getPage = pdf.getPage.getMockImplementation();
    pdf.getPage.mockImplementation((n) => (n === 1 ? Promise.reject(new Error('página ruim')) : getPage(n)));
    SearchService.setDocument(pdf);
    SearchService.setQuery('verdade');
    await SearchService.readPages(1, () => {});
    expect(SearchService.pagesWithoutText).toBe(2);
    expect(SearchService.matches).toHaveLength(1);
    vi.restoreAllMocks();
  });

  it('termo com uma letra só não busca', () => {
    SearchService.setDocument(pdfFalso(['aaaa']));
    SearchService.setQuery(' á ');
    expect(SearchService.foldedQuery).toBe('');
  });
});
