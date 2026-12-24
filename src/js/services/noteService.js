/**
 * Serviço de Anotações, Fichamento e Exportação em Markdown
 */

import { appState } from '../state.js';
import { Storage } from '../storage.js';
import { EVENTS } from '../constants.js';
import { PageSynthesis } from '../models/Note.js';
import { canCite, cleanBookData, formatCitation, formatReference, pageHeading } from './citationService.js';
import { nextVersion, noteContent, versionOf } from '../models/version.js';

export const NoteService = {
  /**
   * Salva a síntese manual da página atual utilizando o modelo PageSynthesis
   * @param {number} pageNum
   * @param {string|PageSynthesis} content
   */
  savePageSynthesis(pageNum, content) {
    const allNotes = appState.get('manualNotes') || {};
    const textContent = typeof content === 'string' ? content : (content?.content || '');
    const previous = allNotes[pageNum];
    if (this.getPageSynthesis(pageNum) === textContent) return;
    const instance = new PageSynthesis({
      pageNum: Number(pageNum),
      content: textContent,
      updatedAt: new Date().toISOString(),
      v: nextVersion(previous ? versionOf(previous, noteContent(previous)) : {}),
    });

    const updated = {
      ...allNotes,
      [pageNum]: instance.toJSON(),
    };

    appState.set({ manualNotes: updated }, EVENTS.NOTES_UPDATED);
    Storage.saveManualNotes(appState.get('fileKey'), updated);
  },

  /**
   * Obtém a síntese manual de uma página
   * @param {number} pageNum
   * @returns {string}
   */
  getPageSynthesis(pageNum) {
    const allNotes = appState.get('manualNotes') || {};
    const note = allNotes[pageNum];
    if (!note) return '';
    return typeof note === 'string' ? note : (note.content || '');
  },

  /** Citação de um grifo do documento aberto, na ABNT */
  citation(highlight, pageNum) {
    const { bookData: data, pageLabels: labels, fileName } = appState.get();
    return formatCitation(highlight.text, pageNum, { data, labels, fileName });
  },

  /**
   * Salva a ficha do livro aberto, usada nas citações e no fichamento
   * @param {Object} fields
   */
  saveBookData(fields) {
    const fileKey = appState.get('fileKey');
    const data = cleanBookData(fields);
    const saved = Storage.loadBookData(fileKey);
    if (JSON.stringify(cleanBookData(saved)) === JSON.stringify(data)) return;
    appState.set({ bookData: data });
    Storage.saveBookData(fileKey, { ...data, updatedAt: new Date().toISOString(), v: nextVersion(saved?.v) });
  },

  /**
   * Compila o fichamento global estruturado de todas as páginas
   * @returns {string} Texto compilado formatado
   */
  compileGlobalDossier() {
    const fileName = appState.get('fileName') || 'Documento';
    const highlights = appState.get('highlights') || {};
    const manualNotes = appState.get('manualNotes') || {};

    // Coleta todas as páginas com grifos ou anotações
    const pageSet = new Set([
      ...Object.keys(highlights).map(Number),
      ...Object.keys(manualNotes).map(Number),
    ]);

    const pages = Array.from(pageSet).sort((a, b) => a - b);
    const { bookData, pageLabels } = appState.get();
    const reference = formatReference(bookData);
    let output = reference ? `Referência: ${reference.text}\n\n` : '';
    let hasContent = false;

    for (const p of pages) {
      const pageHighlights = highlights[p] || [];
      const rawSynthesis = manualNotes[p];
      const pageSynthesis = (typeof rawSynthesis === 'string' ? rawSynthesis : (rawSynthesis?.content || '')).trim();

      if (pageHighlights.length === 0 && !pageSynthesis) continue;

      hasContent = true;
      output += `==============================\n`;
      output += `📄 ${pageHeading(p, bookData, pageLabels).toUpperCase()}\n`;
      output += `==============================\n\n`;

      // 1. Grifos da página
      if (pageHighlights.length > 0) {
        output += `📌 Citações Grifadas:\n`;
        pageHighlights.forEach((h, idx) => {
          output += `  [${idx + 1}] ${canCite(bookData) ? this.citation(h, p).text : `"${h.text}"`}\n`;
          if (h.note && h.note.trim()) {
            output += `      💬 Anotação: ${h.note.trim()}\n`;
          }
        });
        output += '\n';
      }

      // 2. Síntese manual
      if (pageSynthesis) {
        output += `✍️ Síntese / Anotações:\n`;
        output += `${pageSynthesis}\n\n`;
      }
    }

    return hasContent ? output.trim() : 'Nenhuma anotação ou grifo feito ainda.';
  },

  /**
   * Gera o arquivo Markdown formatado para download
   * @returns {string}
   */
  generateMarkdown() {
    const fileName = appState.get('fileName') || 'Documento';
    const highlights = appState.get('highlights') || {};
    const manualNotes = appState.get('manualNotes') || {};

    const pageSet = new Set([
      ...Object.keys(highlights).map(Number),
      ...Object.keys(manualNotes).map(Number),
    ]);

    const pages = Array.from(pageSet).sort((a, b) => a - b);

    // Frontmatter padrão para interoperabilidade (Obsidian / Zettelkasten / PKM)
    let md = `---\n`;
    md += `title: "${fileName.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"\n`;
    md += `type: reading-notes\n`;
    md += `source: DiveReader\n`;
    md += `export_date: ${new Date().toISOString()}\n`;
    md += `total_annotated_pages: ${pages.length}\n`;
    const { bookData, pageLabels } = appState.get();
    const reference = formatReference(bookData);
    if (reference) md += `reference: "${reference.text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"\n`;
    md += `---\n\n`;

    md += `# 📖 Fichamento de Leitura: ${fileName}\n\n`;
    if (reference) md += `**Referência:** ${reference.markdown}\n\n`;

    for (const p of pages) {
      const pageHighlights = highlights[p] || [];
      const rawSynthesis = manualNotes[p];
      const pageSynthesis = (typeof rawSynthesis === 'string' ? rawSynthesis : (rawSynthesis?.content || '')).trim();

      if (pageHighlights.length === 0 && !pageSynthesis) continue;

      md += `## 📄 ${pageHeading(p, bookData, pageLabels)}\n\n`;

      if (pageHighlights.length > 0) {
        md += `### 📌 Citações & Grifos\n\n`;
        pageHighlights.forEach((h) => {
          const tag = h.color ? ` #${h.color}` : '';
          md += `> ${canCite(bookData) ? this.citation(h, p).markdown : `"${h.text}"`}${tag}\n`;
          if (h.note && h.note.trim()) {
            md += `>\n> **Nota:** *${h.note.trim()}*\n`;
          }
          md += `\n`;
        });
      }

      if (pageSynthesis) {
        md += `### ✍️ Síntese da Página\n\n`;
        md += `${pageSynthesis}\n\n`;
      }

      md += `---\n\n`;
    }

    return md;
  },

  /**
   * Dispara o download do Fichamento em formato .md
   * @returns {boolean}
   */
  downloadMarkdownDossier() {
    const md = this.generateMarkdown();
    const fileName = appState.get('fileName') || 'Anotacoes';
    const cleanName = fileName.replace(/\.[^/.]+$/, '').replace(/[^\p{L}\p{N}_-]+/gu, '_');

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `Fichamento_${cleanName}_${new Date().toISOString().slice(0, 10)}.md`;

    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    return true;
  },

  /**
   * Copia o fichamento compilado para a área de transferência
   * @returns {Promise<boolean>}
   */
  async copyToClipboard() {
    const text = this.compileGlobalDossier();
    if (text.includes('Nenhuma anotação')) return false;

    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    return false;
  },
};
