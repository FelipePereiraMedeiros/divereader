/**
 * Formulário "Dados do livro", usado nas citações e no fichamento, e o botão que o abre no Caderno
 */

import { appState } from '../state.js';
import { NoteService } from '../services/noteService.js';
import {
  BOOK_FIELDS, canCite, cleanBookData, formatCitation, formatReference, fromRoman, printedPage, toRoman,
} from '../services/citationService.js';
import { NotebookView } from './notebookView.js';
import { copyRich } from './clipboard.js';
import { showToast } from './toast.js';
import { DOM } from './dom.js';

/** O botão mostra como o livro está sendo citado ou convida a preencher */
export function renderBookDataButton() {
  if (!DOM.btnBookData) return;
  const data = appState.get('bookData');
  const reference = formatReference(data);
  DOM.bookDataLabel.textContent = reference ? `Dados do livro: ${reference.text}` : 'Dados do livro: preencha para citar na ABNT';
  DOM.btnBookData.classList.toggle('is-empty', !canCite(data));
}

export const BookDataDialog = {
  init() {
    if (!DOM.bookDataDialog || !DOM.btnBookData) return;
    DOM.btnBookData.onclick = () => this.open();
    DOM.btnBookDataClose.onclick = () => DOM.bookDataDialog.close();
    DOM.bookDataForm.addEventListener('input', () => this.preview());
    DOM.bookDataForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (this.save()) showToast('Dados do livro salvos. As citações e o fichamento já usam.', 'check-circle-2', 4000);
    });
    DOM.btnCopyReference.onclick = () => this.copyReference();
  },

  field: (name) => DOM.bookDataForm.elements[name],

  open() {
    const { bookData, bookSuggestion, pageLabels, pageNum } = appState.get();
    const isSuggestion = !canCite(bookData) && canCite(bookSuggestion);
    const data = isSuggestion ? { ...bookData, ...bookSuggestion } : bookData;
    BOOK_FIELDS.forEach((name) => (this.field(name).value = data[name] || ''));
    this.field('institution').checked = Boolean(data.institution);
    // Oferece a folha que está na tela: basta olhar o número impresso nela
    this.field('pageSheet').value = data.pageSheet || (pageLabels ? '' : pageNum);
    this.field('pageNumber').value = data.pageNumber || '';
    this.field('romanSheet').value = data.romanSheet || '';
    this.field('romanNumber').value = data.romanNumber ? toRoman(data.romanNumber) : '';
    DOM.bookRoman.open = Boolean(data.romanSheet);
    DOM.bookDataSuggested.hidden = !isSuggestion;
    const label = printedPage(pageNum, {}, pageLabels);
    DOM.bookPagesHint.textContent = pageLabels
      ? `Este PDF já informa a numeração${label ? `: a folha ${pageNum}, que está na tela, é a página ${label}` : ''}. Preencha só se estiver errada.`
      : 'Olhe uma página numerada do livro e informe os dois números; as outras saem por conta.';
    this.showError('');
    this.preview();
    DOM.bookDataDialog.showModal();
  },

  /** @returns {{ data: Object, error: string, invalid: string[] }} o que está no formulário */
  read() {
    const raw = Object.fromEntries(BOOK_FIELDS.map((name) => [name, this.field(name).value]));
    raw.institution = this.field('institution').checked;
    const text = (name) => this.field(name).value.trim();
    const isNumber = (name) => /^[1-9]\d{0,4}$/.test(text(name));
    const invalid = [];
    let error = '';
    if (text('pageNumber')) {
      ['pageSheet', 'pageNumber'].filter((name) => !isNumber(name)).forEach((name) => invalid.push(name));
      if (invalid.length) error = 'Informe a folha do PDF e o número impresso nela, só com algarismos.';
    }
    if (text('romanSheet') || text('romanNumber')) {
      if (!isNumber('romanSheet')) invalid.push('romanSheet');
      if (!fromRoman(text('romanNumber'))) invalid.push('romanNumber');
      if (invalid.some((name) => name.startsWith('roman'))) {
        error ||= 'Nas primeiras páginas, informe a folha do PDF e o número romano impresso nela, como vii.';
      } else if (!text('pageNumber')) {
        invalid.push('pageNumber');
        error ||= 'Informe também uma folha com número comum, para saber onde os romanos terminam.';
      }
    }
    const data = cleanBookData({
      ...raw,
      pageSheet: text('pageSheet'),
      pageNumber: text('pageNumber'),
      romanSheet: text('romanSheet'),
      romanNumber: fromRoman(text('romanNumber')),
    });
    return { data, error, invalid };
  },

  preview() {
    const { data } = this.read();
    const { pageLabels: labels, pageNum, fileName } = appState.get();
    const put = (el, content) => (el.innerHTML = content); // HTML montado e escapado pelo citationService
    put(DOM.bookPreviewCitation, formatCitation('Trecho da página na tela', pageNum, { data, labels, fileName }).html);
    const reference = formatReference(data);
    DOM.bookPreviewReference.hidden = !reference;
    if (reference) put(DOM.bookPreviewReference, reference.html);
    if (DOM.bookDataError.textContent) this.showError('');
  },

  showError(message, invalid = []) {
    DOM.bookDataError.textContent = message;
    ['pageSheet', 'pageNumber', 'romanSheet', 'romanNumber'].forEach((name) => {
      if (invalid.includes(name)) this.field(name).setAttribute('aria-invalid', 'true');
      else this.field(name).removeAttribute('aria-invalid');
    });
    if (invalid.length) this.field(invalid[0]).focus();
  },

  /** @returns {boolean} false se há algo a corrigir */
  save() {
    const { data, error, invalid } = this.read();
    if (error) {
      if (invalid.some((name) => name.startsWith('roman'))) DOM.bookRoman.open = true;
      this.showError(error, invalid);
      return false;
    }
    NoteService.saveBookData(data);
    DOM.bookDataDialog.close();
    NotebookView.render();
    return true;
  },

  async copyReference() {
    if (!this.read().data.title) {
      this.showError('Para montar a referência, preencha ao menos o título.');
      this.field('title').focus();
      return;
    }
    if (!this.save()) return;
    const reference = formatReference(appState.get('bookData'));
    const copied = await copyRich({ text: reference.text, html: `<p>${reference.html}</p>` });
    showToast(copied ? 'Dados salvos e referência copiada!' : 'Dados salvos, mas não foi possível copiar.', copied ? 'copy-check' : 'alert-circle', 4000);
  },
};
