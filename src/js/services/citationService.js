/**
 * Citação e referência no padrão da ABNT, a partir dos dados do livro que a pessoa preencheu.
 *
 * Regras conferidas em 24/12/2026:
 *  - NBR 10520:2023 (citações, sistema autor-data):
 *    https://www.btu.unesp.br/Home/sobre/biblioteca/manual-abnt-10520.pdf (Unesp, Botucatu)
 *    https://www.fct.unesp.br/Home/Biblioteca/abnt/abnt-atualizado-dez-2023.pdf (Unesp, Pres. Prudente)
 *    https://repositorio.ufsc.br/xmlui/handle/123456789/180833 (UFSC)
 *  - NBR 6023:2018 (referências), texto da norma, seções 6.7, 7.1, 8.1 a 8.6:
 *    https://www.ccj.ufpb.br/cdjp/wp-content/uploads/sites/106/sites/242/2024/12/ABNT_NBR_6023._2018_REFERENCIAS.pdf
 *
 * Nada é inventado: o que falta aparece como lacuna ou na forma que a norma prevê para dado não
 * identificado ([S. l.], [s. n.]).
 */

/** Campos da ficha do livro; todos texto, uma linha cada, menos os autores (um por linha) */
export const BOOK_FIELDS = ['authors', 'title', 'subtitle', 'edition', 'place', 'publisher', 'year'];
/** Uma folha do PDF e o número impresso nela; as demais saem por conta */
const PAGE_FIELDS = ['pageSheet', 'pageNumber', 'romanSheet', 'romanNumber'];

export const MISSING_YEAR = '[ano não informado]';
/** Três linhas de um trabalho em A4, fonte 12 e margens da ABNT: cerca de 80 caracteres cada */
const LONG_QUOTE = 240;

const oneLine = (value, max = 300) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Ficha conferida: vem do formulário, do armazenamento ou de um backup */
export function cleanBookData(raw) {
  const data = {};
  if (!raw || typeof raw !== 'object') return data;
  const authors = typeof raw.authors === 'string' ? raw.authors.split(/[\n;]/).map((a) => oneLine(a, 200)).filter(Boolean) : [];
  if (authors.length) data.authors = authors.slice(0, 50).join('\n');
  BOOK_FIELDS.slice(1).forEach((field) => {
    const value = oneLine(raw[field]);
    if (value) data[field] = value;
  });
  if (raw.institution === true && authors.length) data.institution = true;
  for (const [sheet, number] of [PAGE_FIELDS.slice(0, 2), PAGE_FIELDS.slice(2)]) {
    const values = [Number(raw[sheet]), Number(raw[number])];
    if (values.every((n) => Number.isInteger(n) && n > 0 && n < 100000)) [data[sheet], data[number]] = values;
  }
  return data;
}

/** Dá para citar por esta ficha? Só com autor ou, na falta dele, com título */
export const canCite = (data) => Boolean(data?.authors || data?.title);

// ---------------------------------------------------------------------------
// Autores
// ---------------------------------------------------------------------------

const KINSHIP = /^(filho|neto|netto|júnior|junior|sobrinho)$/i;
const PARTICLE = /^(de|da|do|das|dos|e|del|della|di|du|van|von|der|den|ter)$/i;

/** Nome todo em maiúsculas (comum em metadados) passa a maiúsculas e minúsculas; os demais ficam como estão */
const fixCase = (name) =>
  name.length > 1 && name === name.toLocaleUpperCase('pt-BR') && !/\./.test(name)
    ? name.toLocaleLowerCase('pt-BR').replace(/(^|[\s'’-])(\p{L}+)/gu, (all, before, word) =>
        before + (before && PARTICLE.test(word) ? word : word[0].toLocaleUpperCase('pt-BR') + word.slice(1)),
      )
    : name;

/**
 * Separa sobrenome e prenome. "Sobrenome, Nome" vale como foi escrito; em "Nome Sobrenome", o
 * último nome é o sobrenome, com Filho, Neto e Júnior junto dele (NBR 6023, 8.1.1.3).
 */
export function parseAuthor(line) {
  const [last, ...rest] = line.split(',');
  if (rest.length) return { surname: fixCase(last.trim()), given: fixCase(rest.join(',').trim()) };
  const words = line.split(' ');
  let at = words.length - 1;
  if (at > 1 && KINSHIP.test(words[at])) at--;
  return { surname: fixCase(words.slice(at).join(' ')), given: fixCase(words.slice(0, at).join(' ')) };
}

const authorsOf = (data) =>
  (data.authors || '')
    .split('\n')
    .filter(Boolean)
    .map((line) => (data.institution ? { surname: line, given: '' } : parseAuthor(line)));

// ---------------------------------------------------------------------------
// Página impressa
// ---------------------------------------------------------------------------

const ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];

export function toRoman(number) {
  let rest = number;
  return ROMAN.reduce((text, [value, letters]) => {
    const times = Math.floor(rest / value);
    rest -= times * value;
    return text + letters.repeat(times);
  }, '');
}

/** @returns {number|null} */
export function fromRoman(text) {
  const roman = String(text || '').trim().toLowerCase();
  let value = 0;
  let rest = roman;
  for (const [number, letters] of ROMAN) {
    while (rest.startsWith(letters)) {
      value += number;
      rest = rest.slice(letters.length);
    }
  }
  return value && !rest && toRoman(value) === roman ? value : null;
}

/** Rótulos que o PDF traz para as folhas; só servem se parecem número de página e não repetem a contagem das folhas */
export function cleanPageLabels(labels) {
  if (!Array.isArray(labels) || labels.every((label, i) => label === String(i + 1))) return null;
  const clean = labels.map((label) => (/^\d{1,5}$/.test(label) || fromRoman(label) ? label : null));
  return clean.some(Boolean) ? clean : null;
}

/**
 * Número impresso numa folha do PDF
 * @param {number} sheet
 * @param {Object} data ficha do livro: o que a pessoa informou vale mais que os rótulos do PDF
 * @param {Array<string|null>|null} labels
 * @returns {string|null} null se não dá para saber
 */
export function printedPage(sheet, data, labels = null) {
  const label = labels?.[sheet - 1] || null;
  if (!data?.pageSheet) return label;
  const number = sheet - data.pageSheet + data.pageNumber;
  if (number >= 1) return String(number);
  const roman = data.romanSheet ? sheet - data.romanSheet + data.romanNumber : 0;
  if (data.romanSheet) return roman >= 1 ? toRoman(roman) : null;
  return label && fromRoman(label) ? label : null;
}

const pageText = (sheet, data, labels) => {
  const page = printedPage(sheet, data, labels);
  return page ? `p. ${page}` : `folha ${sheet} do PDF`;
};

/** Como chamar uma folha no fichamento */
export function pageHeading(sheet, data, labels) {
  const page = printedPage(sheet, data, labels);
  if (!page) return data?.pageSheet || labels ? `Folha ${sheet} do PDF` : `Página ${sheet}`;
  return page === String(sheet) ? `Página ${page}` : `Página ${page} (folha ${sheet} do PDF)`;
}

// ---------------------------------------------------------------------------
// Montagem: pedaços de texto com ênfase, para sair em texto puro, HTML e Markdown
// ---------------------------------------------------------------------------

const escapeHtml = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const TAGS = { em: ['<em>', '</em>', '*'], strong: ['<strong>', '</strong>', '**'] };

const render = (parts) => ({
  text: parts.map((part) => part.text ?? part).join(''),
  html: parts.map((part) => (part.style ? TAGS[part.style][0] + escapeHtml(part.text) + TAGS[part.style][1] : escapeHtml(part))).join(''),
  markdown: parts.map((part) => (part.style ? TAGS[part.style][2] + part.text + TAGS[part.style][2] : part)).join(''),
});

const ET_AL = { text: 'et al.', style: 'em' };
/** Artigo ou monossílabo no começo do título leva junto a palavra seguinte */
const SHORT_WORD = /^(a|o|as|os|um|uma|uns|umas|à|às|ao|aos|e|é|em|na|no|nas|nos|da|de|do|das|dos|por|com|sem|sob|que|se|the|an)$/i;

const titleHead = (title) => {
  const words = title.split(' ');
  return [words.slice(0, SHORT_WORD.test(words[0]) ? 2 : 1).join(' '), words];
};

/** Quem abre a chamada: autores ou, sem eles, o começo do título (NBR 10520) */
function callEntry(data) {
  const names = authorsOf(data).map((author) => author.surname);
  if (names.length > 3) return [`${names[0]} `, ET_AL];
  if (names.length) return [names.join('; ')];
  const [head, words] = titleHead(data.title);
  return [head.split(' ').length < words.length ? `${head.replace(/[,:;]$/, '')} [...]` : head];
}

/**
 * Citação direta de um grifo, com a chamada entre parênteses
 * @param {string} quote
 * @param {number} sheet folha do PDF
 * @param {{ data?: Object, labels?: Array|null, fileName?: string }} book
 * @returns {{ text: string, html: string, markdown: string, isLong: boolean, missing: string[] }}
 *   missing: o que falta para a chamada ficar completa
 */
export function formatCitation(quote, sheet, { data = {}, labels = null, fileName = '' } = {}) {
  const source = [];
  const missing = [];
  if (canCite(data)) {
    source.push(...callEntry(data), `, ${data.year || MISSING_YEAR}, `);
    if (!data.authors) missing.push('autor');
    if (!data.year) missing.push('ano');
  } else {
    if (fileName) source.push(`${fileName.replace(/\.pdf$/i, '')}, `);
    missing.push('autor', 'ano');
  }
  source.push(pageText(sheet, data, labels));
  if (!printedPage(sheet, data, labels)) missing.push('página impressa');

  // O ponto final encerra a frase, depois da chamada; ?, ! e reticências são do trecho citado
  const body = oneLine(quote, Infinity).replace(/([^.])\.$/, '$1');
  const isLong = body.length > LONG_QUOTE;
  const open = isLong ? '' : '"';
  // Citação dentro da citação curta passa a aspas simples
  const shown = isLong ? body : body.replace(/“/g, '‘').replace(/”/g, '’').replace(/"/g, "'");
  const call = render(['(', ...source, ')']);
  return {
    text: `${open}${shown}${open} ${call.text}.`,
    html: isLong
      ? `<p style="margin:0 0 0 4cm;font-size:10pt;line-height:1;text-align:justify">${escapeHtml(shown)} ${call.html}.</p>`
      : `<p>${escapeHtml(open + shown + open)} ${call.html}.</p>`,
    markdown: `${open}${shown}${open} ${call.markdown}.`,
    isLong,
    missing,
  };
}

/** "3", "3ª edição" → "3. ed."; "2. ed. rev. e ampl." fica como está */
const editionText = (edition) => {
  const [, number] = edition.match(/^(\d+)\s*[ªaºo.]{0,2}\s*(?:ed(?:i[cç][aã]o|\.)?)?$/i) || [];
  return number ? `${number}. ed.` : edition;
};

const closed = (text) => (/[.?!]$/.test(text) ? text : `${text}.`);

/**
 * Referência do livro (NBR 6023, monografia no todo)
 * @param {Object} data
 * @returns {{ text: string, html: string, markdown: string }|null} null sem título
 */
export function formatReference(data) {
  if (!data?.title) return null;
  const upper = (text) => text.toLocaleUpperCase('pt-BR');
  const authors = authorsOf(data).map(({ surname, given }) => upper(surname) + (given ? `, ${given}` : ''));
  const parts = [];
  if (authors.length) {
    // Com quatro ou mais, convém indicar todos (8.1.1.2)
    parts.push(`${closed(authors.join('; '))} `, { text: data.title, style: 'strong' });
  } else {
    // Sem autoria, entra pelo título, sem destaque e com o começo em maiúsculas (6.7, 8.1.4, 8.2.1)
    const [head] = titleHead(data.title);
    parts.push(upper(head) + data.title.slice(head.length));
  }
  const lastOfTitle = data.subtitle || data.title;
  parts.push(`${data.subtitle ? `: ${data.subtitle}` : ''}${/[.?!]$/.test(lastOfTitle) ? '' : '.'} `);
  if (data.edition) parts.push(`${closed(editionText(data.edition))} `);
  const imprint = !data.place && !data.publisher ? '[S. l.: s. n.]' : `${data.place || '[S. l.]'}: ${data.publisher || '[s. n.]'}`;
  parts.push(`${imprint}, ${data.year || MISSING_YEAR}.`);
  return render(parts);
}

// ---------------------------------------------------------------------------
// Sugestões a partir do PDF
// ---------------------------------------------------------------------------

/**
 * O que os metadados do PDF sugerem para a ficha. Só preenche o formulário: não vai para citação
 * nenhuma sem a pessoa salvar. A data do arquivo não é a do livro, então o ano não é sugerido.
 * @param {{ Title?: string, Author?: string }} info
 */
export function suggestBookData(info) {
  let title = oneLine(info?.Title).replace(/^Microsoft Word - /i, '');
  if (/\.(pdf|docx?|indd|qxd|p65|rtf|tex)$/i.test(title) || /^(untitled|sem t[ií]tulo|document\d*|title)$/i.test(title)) title = '';
  const author = oneLine(info?.Author);
  const [main, ...rest] = title.split(/:\s+/);
  return cleanBookData({
    title: main,
    subtitle: rest.join(': '),
    authors: /^(unknown|desconhecido|user|usu[aá]rio|admin(istrador)?|owner|pc|author|anonymous|an[oô]nimo)$/i.test(author) ? '' : author.replace(/\s*&\s*/g, ';'),
  });
}
