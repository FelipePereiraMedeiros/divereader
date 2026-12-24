import { describe, it, expect, beforeEach } from 'vitest';
import { Storage } from '../../src/js/storage.js';
import { Highlight } from '../../src/js/models/Highlight.js';
import { HighlightService } from '../../src/js/services/highlightService.js';
import { NoteService } from '../../src/js/services/noteService.js';
import { appState } from '../../src/js/state.js';

/**
 * Dois ou três aparelhos escrevendo, apagando e trocando backups em ordem sorteada (sempre a mesma,
 * pela semente). Cada texto escrito é uma palavra única, então dá para saber o que tem de sobrar:
 * só some a palavra que alguém substituiu ou apagou tendo-a na tela.
 */
const LIVRO = 'dr2_sha_livro';
const CASOS = 250;

function sorteio(seed) {
  let state = seed;
  return (n) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return (state >> 8) % n;
  };
}

class Simulacao {
  constructor(seed, comDadosAntigos) {
    this.sortear = sorteio(seed);
    this.nomes = ['a', 'b', 'c'].slice(0, 2 + this.sortear(2));
    this.memoria = {};
    this.atual = null;
    this.contador = 0;
    this.escritas = new Set();
    this.substituidas = new Set();
    if (comDadosAntigos) {
      for (const nome of this.nomes) {
        this.usar(nome);
        const nota = this.sortear(3) ? this.palavra() : '';
        const grifo = { id: 'antigo', pageNum: 1, text: 'trecho 9', note: nota, rects: this.caixa(9), color: 'yellow' };
        localStorage.setItem(`${LIVRO}_highlights_v2`, JSON.stringify({ 1: [grifo] }));
        localStorage.setItem(`${LIVRO}_notes_v2`, JSON.stringify({ 1: this.palavra() }));
        this.carregar();
      }
    }
  }

  caixa = (n) => [{ x: 0.1, y: 0.1 * n, width: 0.5, height: 0.02 }];

  usar(nome) {
    if (this.atual) this.memoria[this.atual] = Object.entries({ ...localStorage });
    localStorage.clear();
    (this.memoria[nome] || [['divereader_aparelho', nome]]).forEach(([key, value]) => localStorage.setItem(key, value));
    this.atual = nome;
    this.carregar();
  }

  carregar() {
    appState.set({ fileKey: LIVRO, highlights: Storage.loadHighlights(LIVRO), manualNotes: Storage.loadManualNotes(LIVRO) });
  }

  palavra() {
    const nova = `w${++this.contador}`;
    this.escritas.add(nova);
    return nova;
  }

  saiuDaTela(texto) {
    (texto || '').match(/w\d+/g)?.forEach((palavra) => this.substituidas.add(palavra));
  }

  grifos = () => Object.values(appState.get('highlights')).flat();

  exportar = () => JSON.parse(JSON.stringify(Storage.getAllDataForBackup()));

  importar(backup) {
    Storage.restoreBackup(backup);
    const depois = JSON.stringify({ ...localStorage });
    expect(Storage.planBackup(backup).summary.hasChanges).toBe(false);
    Storage.restoreBackup(backup);
    expect(JSON.stringify({ ...localStorage })).toBe(depois);
    this.carregar();
  }

  passo() {
    this.usar(this.nomes[this.sortear(this.nomes.length)]);
    const lista = this.grifos();
    const alvo = lista[this.sortear(lista.length || 1)];
    switch (this.sortear(6)) {
      case 0:
      case 1: {
        const page = 1 + this.sortear(2);
        this.saiuDaTela(NoteService.getPageSynthesis(page));
        NoteService.savePageSynthesis(page, this.palavra());
        break;
      }
      case 2: {
        const n = this.sortear(4);
        if (lista.some((h) => h.text === `trecho ${n}`)) break; // o app não grifa o mesmo trecho duas vezes
        const id = `hl_${this.atual}${this.contador}`;
        const novo = new Highlight({ id, pageNum: 1, text: `trecho ${n}`, note: this.palavra(), rects: this.caixa(n), v: { [`n:${id}`]: 1, [this.atual]: 1 } });
        appState.set({ highlights: { 1: [...lista, novo] } });
        Storage.saveHighlights(LIVRO, appState.get('highlights'));
        break;
      }
      case 3:
        if (!alvo) break;
        this.saiuDaTela(alvo.note);
        HighlightService.updateHighlightNote(1, alvo.id, this.palavra(), { silent: true });
        break;
      case 4:
        if (!alvo || this.sortear(2)) break;
        this.saiuDaTela(alvo.note);
        HighlightService.deleteHighlight(1, alvo.id);
        break;
      default: {
        const backup = this.exportar();
        this.usar(this.nomes[this.sortear(this.nomes.length)]);
        this.importar(backup);
      }
    }
  }

  /** Todos trocam com todos até não haver mais o que levar */
  trocarTudo() {
    for (let rodada = 0; rodada < 3; rodada++) {
      for (const de of this.nomes) {
        this.usar(de);
        const backup = this.exportar();
        for (const para of this.nomes.filter((nome) => nome !== de)) {
          this.usar(para);
          this.importar(backup);
        }
      }
    }
  }

  conteudo(nome) {
    this.usar(nome);
    return JSON.stringify([this.grifos().map((h) => [h.id, h.note]).sort(), NoteService.getPageSynthesis(1), NoteService.getPageSynthesis(2)]);
  }
}

describe('Juntar backups em ordem sorteada', () => {
  beforeEach(() => localStorage.clear());

  it.each([
    ['dados da 3.1', false],
    ['a partir de dados de antes da 3.1', true],
  ])('%s: nenhum texto se perde, repetir não muda nada e os aparelhos se igualam', (_, comDadosAntigos) => {
    for (let caso = 1; caso <= CASOS; caso++) {
      const s = new Simulacao(caso, comDadosAntigos);
      for (let i = 0; i < 14; i++) s.passo();
      s.trocarTudo();
      const finais = s.nomes.map((nome) => s.conteudo(nome));
      expect(new Set(finais).size, `caso ${caso}: ${finais.join('\n')}`).toBe(1);
      for (const palavra of s.escritas) {
        if (!s.substituidas.has(palavra)) expect(finais[0], `caso ${caso}`).toMatch(new RegExp(`${palavra}\\b`));
      }
    }
  }, 30000);
});
