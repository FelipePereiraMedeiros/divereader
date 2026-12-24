/**
 * Resultados da busca do Caderno em todos os livros, agrupados por livro
 */

const MAX_RESULTS = 200;
const plural = (n, one, many) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;

function createResult(result, onOpen) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'search-result';
  button.onclick = onOpen;
  const where = document.createElement('span');
  where.className = 'search-result-page';
  where.textContent = `Pág. ${result.page} · ${result.kind}`;
  const text = document.createElement('span');
  text.className = 'search-result-text';
  const mark = document.createElement('mark');
  mark.className = 'search-match';
  mark.textContent = result.snippet.hit;
  text.append(result.snippet.before, mark, result.snippet.after);
  button.append(where, text);
  const li = document.createElement('li');
  li.append(button);
  return li;
}

/**
 * @param {Object} options
 * @param {HTMLElement} options.listEl
 * @param {HTMLElement} options.statusEl
 * @param {string} options.query
 * @param {Object} options.result saída de LibrarySearchService.search
 * @param {Set<string>} options.cached livros com o PDF guardado neste aparelho
 * @param {string|null} options.currentKey livro aberto
 * @param {(result: Object) => void} options.onOpen
 */
export function renderLibraryResults({ listEl, statusEl, query, result, cached, currentKey, onOpen }) {
  const { total, books } = result;
  let status = 'Digite um termo para procurar nos grifos, notas e sínteses de todos os livros deste aparelho.';
  if (query.trim()) {
    status = total ? `${plural(total, 'resultado', 'resultados')} em ${plural(books.length, 'livro', 'livros')}` : 'Nenhum resultado em nenhum livro.';
    if (total > MAX_RESULTS) status += `. Mostrando os primeiros ${MAX_RESULTS}: digite mais letras para reduzir.`;
  }
  statusEl.textContent = status;

  let room = MAX_RESULTS;
  const groups = [];
  for (const { key, title, results } of books) {
    if (room <= 0) break;
    const heading = document.createElement('h4');
    heading.textContent = title || 'Livro sem nome guardado';
    const note = document.createElement('small');
    if (key === currentKey) note.textContent = 'aberto agora';
    else if (!cached.has(key)) note.textContent = 'vai pedir o arquivo';
    if (note.textContent) heading.append(' ', note);
    const list = document.createElement('ol');
    const isCached = cached.has(key);
    list.append(
      ...results.slice(0, room).map((r) => createResult(r, () => onOpen({ key, title, isCached, page: r.page, highlightId: r.highlightId }))),
    );
    room -= results.length;
    groups.push(heading, list);
  }
  listEl.replaceChildren(...groups);
}
