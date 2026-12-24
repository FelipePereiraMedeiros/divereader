/**
 * Lista de documentos recentes (tela inicial e diálogo "Abrir documento")
 */

import { refreshIcons } from './dom.js';

/**
 * @param {HTMLElement} listEl elemento <ul>
 * @param {Array} entries saída de RecentsService.list()
 * @param {{ currentKey?: string|null, onOpen: Function, onRemove: Function }} options
 */
export function renderRecents(listEl, entries, { currentKey = null, onOpen, onRemove }) {
  listEl.replaceChildren(
    ...entries.map((entry) => {
      const isCurrent = entry.key === currentKey;
      const li = document.createElement('li');
      li.className = 'recent-item';

      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'recent-open';
      if (isCurrent) open.setAttribute('aria-current', 'true');
      open.onclick = () => onOpen(entry);

      const title = document.createElement('span');
      title.className = 'recent-title';
      title.textContent = entry.title;
      title.title = entry.fileName;

      const meta = document.createElement('span');
      meta.className = 'recent-meta';
      const progress = entry.percent
        ? `Pág. ${entry.page} de ${entry.totalPages} (${entry.percent}%)`
        : `Pág. ${entry.page}`;
      let note = '';
      if (isCurrent) note = ' · aberto agora';
      else if (!entry.isCached) note = ' · escolha o arquivo de novo';
      meta.textContent = progress + note;

      open.append(title, meta);

      if (entry.percent) {
        const bar = document.createElement('span');
        bar.className = 'recent-bar';
        const fill = document.createElement('span');
        fill.style.width = `${entry.percent}%`;
        bar.append(fill);
        open.append(bar);
      }

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn-ghost btn-icon recent-remove';
      remove.setAttribute('aria-label', `Remover “${entry.title}” da lista`);
      remove.title = 'Remover da lista (grifos e anotações continuam)';
      remove.innerHTML = '<i data-lucide="x" style="width: 16px; height: 16px"></i>';
      remove.onclick = () => onRemove(entry);

      li.append(open, remove);
      return li;
    }),
  );
  refreshIcons(listEl);
}
