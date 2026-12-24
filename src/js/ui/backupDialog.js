/**
 * Resumo do que um backup traz, mostrado antes de juntar, e frase do aviso de depois
 */

import { DOM } from './dom.js';

const plural = (n, one, many) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;

/** Partes do resumo que valem tanto para o total quanto para um livro */
function describe(counts) {
  return [
    counts.highlights && plural(counts.highlights, 'grifo novo', 'grifos novos'),
    counts.notes && plural(counts.notes, 'síntese nova', 'sínteses novas'),
    counts.updated && plural(counts.updated, 'anotação atualizada', 'anotações atualizadas'),
    counts.both && plural(counts.both, 'anotação com as duas versões', 'anotações com as duas versões'),
    counts.removed && plural(counts.removed, 'grifo apagado', 'grifos apagados'),
    counts.bookData && 'dados do livro para citação',
  ].filter(Boolean);
}

/** Detalhe de cada total, para a pessoa entender antes de aceitar */
function describeTotals(s) {
  return [
    ...describe({ highlights: s.highlights, notes: s.notes }),
    s.updated && `${plural(s.updated, 'anotação daqui recebe', 'anotações daqui recebem')} a versão mais recente do arquivo`,
    s.both &&
      `${plural(s.both, 'anotação está diferente', 'anotações estão diferentes')} nos dois lados: os dois textos ficam, um depois do outro`,
    s.removed && `${plural(s.removed, 'grifo sai daqui', 'grifos saem daqui')}, porque foi apagado no outro aparelho`,
    s.restored && `${plural(s.restored, 'grifo apagado aqui volta', 'grifos apagados aqui voltam')}, porque mudou no outro aparelho`,
    s.keptEdited && `${plural(s.keptEdited, 'grifo apagado', 'grifos apagados')} no outro aparelho fica aqui, porque mudou neste`,
    s.keptDeleted && plural(s.keptDeleted, 'grifo que você apagou aqui continua apagado', 'grifos que você apagou aqui continuam apagados'),
    s.bookData && `Dados para citação de ${plural(s.bookData, 'livro', 'livros')}`,
    s.damaged && `${plural(s.damaged, 'item danificado', 'itens danificados')} no arquivo não entra`,
  ].filter(Boolean);
}

const fillList = (listEl, texts) =>
  listEl.replaceChildren(
    ...texts.map((text) => {
      const li = document.createElement('li');
      li.textContent = text;
      return li;
    }),
  );

/** Frase curta para o aviso com o botão Desfazer */
export const describeImport = (summary) => `Backup juntado: ${describe(summary).join(', ')}.`;

/**
 * Mostra o resumo e espera a decisão
 * @param {Object} summary saída de Storage.planBackup
 * @returns {Promise<boolean>}
 */
export function confirmBackup(summary) {
  const date = summary.exportedAt && new Date(summary.exportedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  DOM.backupIntro.textContent = `${date ? `Backup de ${date}. ` : ''}O que só existe neste aparelho continua como está.`;
  fillList(DOM.backupTotals, describeTotals(summary));
  fillList(
    DOM.backupBooks,
    summary.books
      .filter((book) => describe(book).length)
      .map((book) => `${book.title || 'Livro sem nome no backup'}: ${describe(book).join(', ')}`),
  );
  return new Promise((resolve) => {
    let accepted = false;
    DOM.btnBackupMerge.onclick = () => {
      accepted = true;
      DOM.backupDialog.close();
    };
    DOM.btnBackupCancel.onclick = () => DOM.backupDialog.close();
    DOM.backupDialog.onclose = () => resolve(accepted);
    DOM.backupDialog.showModal();
    DOM.btnBackupMerge.focus();
  });
}
