import { describe, it, expect } from 'vitest';
import {
  cleanBookData, cleanPageLabels, formatCitation, formatReference, fromRoman, pageHeading, parseAuthor, printedPage, suggestBookData, toRoman,
} from '../../src/js/services/citationService.js';

const livro = {
  authors: 'John Stott',
  title: 'A cruz de Cristo',
  edition: '2',
  place: 'São Paulo',
  publisher: 'Vida',
  year: '2006',
  pageSheet: 15,
  pageNumber: 9,
};
const citar = (data, texto = 'Texto citado.', folha = 20) => formatCitation(texto, folha, { data: { ...livro, ...data }, fileName: 'stott.pdf' });
const referencia = (data) => formatReference({ ...livro, ...data }).text;

describe('Citação autor-data (NBR 10520:2023)', () => {
  it('um, dois, três e quatro autores ou mais', () => {
    expect(citar().text).toBe('"Texto citado" (Stott, 2006, p. 14).');
    expect(citar({ authors: 'Kostek\nPoremski' }).text).toContain('(Kostek; Poremski, 2006, p. 14)');
    expect(citar({ authors: 'A. Landau\nB. Cunha\nC. Hanguenauer' }).text).toContain('(Landau; Cunha; Hanguenauer, 2006, p. 14)');
    const quatro = citar({ authors: 'Jacques Ferlay\nB Dois\nC Três\nD Quatro' });
    expect(quatro.text).toContain('(Ferlay et al., 2006, p. 14)');
    expect(quatro.html).toContain('(Ferlay <em>et al.</em>, 2006, p. 14)');
    expect(quatro.markdown).toBe('"Texto citado" (Ferlay *et al.*, 2006, p. 14).');
  });

  it('sobrenome em maiúsculas e minúsculas, mesmo digitado em caixa alta; sigla de instituição não muda', () => {
    expect(citar({ authors: 'STOTT, John' }).text).toContain('(Stott, 2006');
    expect(citar({ authors: "UBIRATAN D'AMBROSIO" }).text).toContain("(D'Ambrosio, 2006");
    expect(citar({ authors: 'Alister McGrath' }).text).toContain('(McGrath, 2006');
    expect(citar({ authors: 'IBGE', institution: true }).text).toContain('(IBGE, 2006');
    expect(citar({ authors: 'Igreja Presbiteriana do Brasil', institution: true }).text).toContain('(Igreja Presbiteriana do Brasil, 2006');
  });

  it('sem autor, entra pelo começo do título', () => {
    const semAutor = (title) => citar({ authors: '', title }).text.match(/\((.*), 2006/)[1];
    expect(semAutor('Anteprojeto de lei')).toBe('Anteprojeto [...]');
    expect(semAutor('A flor prometida')).toBe('A flor [...]');
    expect(semAutor('Nos canaviais, mutilação')).toBe('Nos canaviais [...]');
    expect(semAutor('Inglês')).toBe('Inglês');
    expect(semAutor('A Bíblia')).toBe('A Bíblia');
    expect(citar({ authors: '' }).missing).toEqual(['autor']);
  });

  it('sem ano, deixa a lacuna à vista e avisa; a data provável entre colchetes passa como foi escrita', () => {
    expect(citar({ year: '' }).text).toBe('"Texto citado" (Stott, [ano não informado], p. 14).');
    expect(citar({ year: '' }).missing).toEqual(['ano']);
    expect(citar({ year: '[19--]' }).text).toContain('(Stott, [19--], p. 14)');
  });

  it('citação curta entre aspas, com as internas simples; o ponto vem depois da chamada', () => {
    expect(citar({}, 'Ele disse: “está consumado”.').text).toBe('"Ele disse: ‘está consumado’" (Stott, 2006, p. 14).');
    expect(citar({}, 'o termo "graça" aqui').text).toBe('"o termo \'graça\' aqui" (Stott, 2006, p. 14).');
    expect(citar({}, 'Quem dizeis que eu sou?').text).toBe('"Quem dizeis que eu sou?" (Stott, 2006, p. 14).');
    expect(citar({}, 'E então...').text).toBe('"E então..." (Stott, 2006, p. 14).');
  });

  it('citação longa, com mais de três linhas: sem aspas e com recuo de 4 cm', () => {
    const longa = `${'palavra '.repeat(31)}"fim".`;
    const c = citar({}, longa);
    expect(c.isLong).toBe(true);
    expect(c.text).toBe(`${'palavra '.repeat(31)}"fim" (Stott, 2006, p. 14).`);
    expect(c.html).toMatch(/^<p style="margin:0 0 0 4cm;font-size:10pt;line-height:1;/);
    expect(citar({}, 'a'.repeat(240)).isLong).toBe(false);
  });

  it('sem ficha nenhuma, o resultado ainda diz de onde veio e o que falta', () => {
    const c = formatCitation('Texto.', 12, { fileName: 'livro.pdf' });
    expect(c.text).toBe('"Texto" (livro, folha 12 do PDF).');
    expect(c.missing).toEqual(['autor', 'ano', 'página impressa']);
    expect(formatReference({})).toBeNull();
  });

  it('texto do PDF e da ficha entram escapados no HTML', () => {
    const c = citar({ authors: '<img src=x>, A' }, '<script>alert(1)</script>');
    expect(c.html).not.toMatch(/<(script|img)/);
    expect(formatReference({ title: '<b>x</b>', authors: '<i>' }).html).not.toMatch(/<(b|i)>/);
  });
});

describe('Referência (NBR 6023:2018)', () => {
  it('ordem, pontuação e destaque do título', () => {
    expect(referencia()).toBe('STOTT, John. A cruz de Cristo. 2. ed. São Paulo: Vida, 2006.');
    const r = formatReference({ ...livro, subtitle: 'estudo' });
    expect(r.html).toBe('STOTT, John. <strong>A cruz de Cristo</strong>: estudo. 2. ed. São Paulo: Vida, 2006.');
    expect(r.markdown).toContain('**A cruz de Cristo**: estudo.');
    expect(referencia({ title: 'Quem é Jesus?' })).toContain('Quem é Jesus? 2. ed.');
  });

  it('dois, três e quatro autores ou mais: todos entram', () => {
    expect(referencia({ authors: 'D. A. Carson\nDouglas J. Moo' })).toMatch(/^CARSON, D\. A\.; MOO, Douglas J\. A cruz/);
    expect(referencia({ authors: 'A Um\nB Dois\nC Três\nD Quatro' })).toMatch(/^UM, A; DOIS, B; TRÊS, C; QUATRO, D\. /);
  });

  it('sobrenomes com parentesco, partícula, hífen e instituição', () => {
    expect(parseAuthor('Waldyr Grisard Filho')).toEqual({ surname: 'Grisard Filho', given: 'Waldyr' });
    expect(referencia({ authors: 'João Ferreira de Almeida' })).toMatch(/^ALMEIDA, João Ferreira de\. /);
    expect(referencia({ authors: 'Martyn Lloyd-Jones' })).toMatch(/^LLOYD-JONES, Martyn\. /);
    expect(referencia({ authors: 'Van Til, Cornelius' })).toMatch(/^VAN TIL, Cornelius\. /);
    expect(referencia({ authors: 'Agostinho' })).toMatch(/^AGOSTINHO\. /);
    expect(referencia({ authors: 'Igreja Presbiteriana do Brasil', institution: true })).toMatch(/^IGREJA PRESBITERIANA DO BRASIL\. /);
  });

  it('sem autor, título na entrada com o começo em maiúsculas e sem destaque', () => {
    const r = formatReference({ ...livro, authors: '', title: 'Os grandes clássicos' });
    expect(r.html).toMatch(/^OS GRANDES clássicos\. 2\. ed\./);
    expect(referencia({ authors: '', title: 'Pequena biblioteca do vinho' })).toMatch(/^PEQUENA biblioteca do vinho\. /);
  });

  it('dado que falta usa a forma da norma; o ano fica como lacuna', () => {
    expect(referencia({ place: '' })).toContain('[S. l.]: Vida, 2006.');
    expect(referencia({ publisher: '' })).toContain('São Paulo: [s. n.], 2006.');
    expect(referencia({ place: '', publisher: '', year: '', edition: '' })).toBe('STOTT, John. A cruz de Cristo. [S. l.: s. n.], [ano não informado].');
  });

  it('edição digitada de vários jeitos', () => {
    for (const edition of ['3', '3.', '3ª', '3a ed', '3. ed.', '3ª edição']) expect(referencia({ edition })).toContain('Cristo. 3. ed. São');
    expect(referencia({ edition: '2. ed. rev. e ampl.' })).toContain(' 2. ed. rev. e ampl. São');
  });
});

describe('Página impressa', () => {
  it('uma folha informada resolve as outras; antes da página 1, romano ou folha', () => {
    expect(printedPage(15, livro)).toBe('9');
    expect(printedPage(7, livro)).toBe('1');
    expect(printedPage(6, livro)).toBeNull();
    const comRomano = { ...livro, romanSheet: 3, romanNumber: 2 };
    expect([1, 2, 5, 6, 7].map((f) => printedPage(f, comRomano))).toEqual([null, 'i', 'iv', 'v', '1']);
    expect(formatCitation('x', 5, { data: comRomano }).text).toContain('(Stott, 2006, p. iv)');
    expect(formatCitation('x', 1, { data: comRomano }).text).toContain('(Stott, 2006, folha 1 do PDF)');
  });

  it('os rótulos do PDF valem se a pessoa não informou nada e se não são só a contagem das folhas', () => {
    const labels = cleanPageLabels(['Capa', 'i', 'ii', '1', '2']);
    expect(labels).toEqual([null, 'i', 'ii', '1', '2']);
    expect(printedPage(3, {}, labels)).toBe('ii');
    expect(printedPage(1, {}, labels)).toBeNull();
    expect(printedPage(4, { pageSheet: 4, pageNumber: 7 }, labels)).toBe('7');
    expect(cleanPageLabels(['1', '2', '3'])).toBeNull();
    expect(cleanPageLabels(['A-1', '<b>'])).toBeNull();
    expect(cleanPageLabels(null)).toBeNull();
  });

  it('título da página no fichamento', () => {
    expect(pageHeading(5, {})).toBe('Página 5');
    expect(pageHeading(15, livro)).toBe('Página 9 (folha 15 do PDF)');
    expect(pageHeading(2, livro)).toBe('Folha 2 do PDF');
    expect(pageHeading(8, { pageSheet: 1, pageNumber: 1 })).toBe('Página 8');
  });

  it('romanos', () => {
    expect([1, 4, 9, 14, 40, 99].map(toRoman)).toEqual(['i', 'iv', 'ix', 'xiv', 'xl', 'xcix']);
    expect(['i', 'XIV', 'xcix', 'iiii', 'abc', '', 'vx'].map(fromRoman)).toEqual([1, 14, 99, null, null, null, null]);
  });
});

describe('Ficha do livro', () => {
  it('sugere título e autor do PDF, nunca o ano, e descarta metadado sem valor', () => {
    expect(suggestBookData({ Title: 'Introdução ao Grego: gramática', Author: 'A & B', CreationDate: 'D:2026' })).toEqual({
      title: 'Introdução ao Grego', subtitle: 'gramática', authors: 'A\nB',
    });
    expect(suggestBookData({ Title: 'Microsoft Word - tese_final.doc', Author: 'Usuário' })).toEqual({});
    expect(suggestBookData(undefined)).toEqual({});
  });

  it('confere tipos e tamanhos', () => {
    expect(cleanBookData({ authors: ' A \n\n B;C', title: 'x\ny', year: 2006, pageSheet: '3', pageNumber: '1', romanSheet: 2, extra: 'z' })).toEqual({
      authors: 'A\nB\nC', title: 'x y', pageSheet: 3, pageNumber: 1,
    });
    expect(cleanBookData('x')).toEqual({});
    expect(cleanBookData({ pageSheet: -1, pageNumber: 1 })).toEqual({});
  });
});
