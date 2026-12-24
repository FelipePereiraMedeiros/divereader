/**
 * Serviço de Backup (Exportação e Importação de Dados de Estudo em JSON)
 */

import { Storage } from '../storage.js';
import { cleanBookData } from './citationService.js';
import { appState } from '../state.js';
import { EVENTS } from '../constants.js';
import { renewDeviceId } from '../models/version.js';

export const BackupService = {
  /**
   * Exporta todo o histórico de estudos do navegador em formato JSON
   * @returns {{ success: boolean, count?: number, totalDocuments?: number, message?: string }}
   */
  exportBackup() {
    const backupData = Storage.getAllDataForBackup();
    const keysCount = Object.keys(backupData.data || {}).length;

    if (keysCount === 0) {
      return { success: false, message: 'Não há dados de estudo para exportar.' };
    }

    const jsonStr = JSON.stringify(backupData, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    const dateStr = new Date().toLocaleDateString('pt-BR').replace(/\//g, '-');
    link.download = `DiveReader_Backup_${dateStr}.json`;

    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);

    return {
      success: true,
      count: keysCount,
      totalDocuments: backupData.totalDocuments || 1,
    };
  },

  /** Última importação, enquanto puder ser desfeita: { applied, previous } */
  lastImport: null,

  /**
   * Junta um arquivo de backup (qualquer versão) aos dados deste aparelho
   * @param {File} file
   * @param {(summary: Object) => Promise<boolean>} [confirm] mostra o resumo e diz se é para juntar
   * @returns {Promise<{ success: boolean, cancelled?: boolean, summary?: Object, message?: string }>}
   */
  async importBackup(file, confirm = async () => true) {
    if (!file) return { success: false, message: 'Nenhum arquivo selecionado.' };

    let payload;
    let plan;
    try {
      payload = JSON.parse(await file.text());
      plan = Storage.planBackup(payload);
    } catch (err) {
      console.error('Erro ao importar backup:', err);
      return { success: false, message: 'Arquivo de backup inválido ou corrompido. Nada foi alterado.' };
    }
    if (!plan.count) {
      return { success: false, message: 'O arquivo selecionado não contém dados válidos do DiveReader.' };
    }
    if (plan.summary.hasChanges) {
      if (!(await confirm(plan.summary))) return { success: false, cancelled: true };
      // Refaz a conta: outra aba pode ter gravado enquanto o resumo estava na tela
      plan = Storage.planBackup(payload);
    }

    try {
      const previous = Storage.applyWrites(plan.writes);
      if (plan.summary.hasChanges) this.lastImport = { applied: plan.writes, previous };
    } catch (err) {
      console.error('Erro ao gravar backup:', err);
      return {
        success: false,
        message: 'Não coube no armazenamento do navegador. Nada foi alterado.',
      };
    }
    this.reloadOpenDocument();
    return { success: true, summary: plan.summary };
  },

  /** Alguma anotação foi mudada depois da última importação? Desfazer também a apagaria. */
  hasEditsSinceImport() {
    return [...(this.lastImport?.applied || [])].some(
      ([key, value]) => /_(highlights_v2|notes_v2|dados)$/.test(key) && Storage.read(key) !== value,
    );
  },

  /**
   * Volta os dados ao que eram antes da última importação
   * @returns {boolean}
   */
  undoImport() {
    if (!this.lastImport) return false;
    const { applied, previous } = this.lastImport;
    // Página, zoom e recentes mudam com a leitura: o que mudou desde então fica como está
    const writes = [...previous].filter(
      ([key]) => /_(highlights_v2|notes_v2|excluidos|dados)$/.test(key) || Storage.read(key) === applied.get(key),
    );
    try {
      Storage.applyWrites(new Map(writes));
    } catch (err) {
      console.error('Erro ao desfazer importação:', err);
      return false;
    }
    renewDeviceId();
    this.lastImport = null;
    this.reloadOpenDocument();
    return true;
  },

  /** Leva para a tela o que mudou no documento aberto */
  reloadOpenDocument() {
    const fileKey = appState.get('fileKey');
    if (!fileKey) return;
    appState.set(
      {
        highlights: Storage.loadHighlights(fileKey),
        manualNotes: Storage.loadManualNotes(fileKey),
        bookData: cleanBookData(Storage.loadBookData(fileKey)),
      },
      EVENTS.HIGHLIGHTS_UPDATED,
    );
  },
};
