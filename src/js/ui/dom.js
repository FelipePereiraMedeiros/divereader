/**
 * Cache centralizado de referências DOM e utilitários
 */

const SELECTOR_MAP = {
  // Contêineres Principais
  app: '.app-container',
  topMenu: 'top-menu',
  bookContainer: 'book-container',
  pdfViewer: 'pdf-viewer',
  emptyState: 'empty-state',
  btnEmptyOpen: 'btn-empty-open',
  btnEmptyShortcuts: 'btn-empty-shortcuts',
  emptyRecents: 'empty-recents',
  emptyRecentsList: 'empty-recents-list',
  documentsDialog: 'documents-dialog',
  documentsList: 'documents-list',
  btnCloseDocuments: 'btn-close-documents',
  btnDocumentsPick: 'btn-documents-pick',
  loadingText: 'loading-text',
  sidebar: 'sidebar',
  loading: 'loading-msg',
  dragOverlay: 'drag-overlay',
  toastContainer: 'toast-container',

  // Elementos do Top Bar
  fileInput: 'file-input',
  btnOpenFile: 'btn-open-file',
  btnImportBackup: 'btn-import-backup',
  btnShortcuts: 'btn-shortcuts',
  shortcutsDialog: 'shortcuts-dialog',
  btnCloseShortcuts: 'btn-close-shortcuts',
  fileTitle: 'file-title',
  themeSelector: 'theme-selector',
  btnThemeCycle: 'btn-theme-cycle',
  btnReadingMode: 'btn-reading-mode',
  readingModeLabel: 'reading-mode-label',
  btnZoomOut: 'btn-zoom-out',
  btnZoomIn: 'btn-zoom-in',
  btnPrev: 'btn-prev',
  btnNext: 'btn-next',
  pageInput: 'page-input',
  totalPages: 'total-pages',
  btnHighlight: 'btn-highlight',
  btnReadAloud: 'btn-read-aloud',
  btnTtsFromSelection: 'btn-tts-from-selection',
  ttsPlayer: 'tts-player',
  ttsBtnPrev: 'tts-btn-prev',
  ttsBtnPlay: 'tts-btn-play',
  ttsBtnNext: 'tts-btn-next',
  ttsBtnClose: 'tts-btn-close',
  ttsStatus: 'tts-status',
  ttsRate: 'tts-rate',
  ttsVoice: 'tts-voice',
  btnToggleSidebar: 'btn-toggle-sidebar',
  btnToggleFocus: 'btn-toggle-focus',
  btnExportBackup: 'btn-export-backup',
  importBackupInput: 'import-backup-input',

  // Busca no documento
  btnSearch: 'btn-search',
  searchPanel: 'search-panel',
  searchInput: 'doc-search-input',
  btnSearchPrev: 'btn-search-prev',
  btnSearchNext: 'btn-search-next',
  btnSearchClose: 'btn-search-close',
  btnSearchList: 'btn-search-list',
  btnSearchBefore: 'btn-search-before',
  btnSearchAfter: 'btn-search-after',
  searchStatus: 'doc-search-status',
  searchProgress: 'doc-search-progress',
  searchAnnouncer: 'doc-search-announcer',
  searchResults: 'doc-search-results',
  searchList: 'doc-search-list',

  // Indicador Discreto, Barra Flutuante & Barra de Progresso
  indicator: 'discreet-indicator',
  floatingBar: 'floating-focus-bar',
  btnFocusSidebar: 'btn-focus-sidebar',
  btnFocusHighlight: 'btn-focus-highlight',
  btnFocusToggle: 'btn-focus-toggle',
  readingProgressBar: 'reading-progress-bar',
  readingProgressBarContainer: 'reading-progress-bar-container',

  // Caderno de Estudos (Sidebar)
  tabBtnPage: 'tab-btn-page',
  tabBtnGlobal: 'tab-btn-global',
  tabBtnToc: 'tab-btn-toc',
  tabPage: 'tab-page',
  tabGlobal: 'tab-global',
  tabToc: 'tab-toc',
  highlightsContainer: 'page-highlights-list',
  notepad: 'notepad',
  notepadLabel: 'notepad-label',
  notepadRight: 'notepad-right',
  notepadRightLabel: 'notepad-right-label',
  globalView: 'global-view',
  tocList: 'toc-list',
  btnCopyGlobal: 'btn-copy-global',
  btnDownloadNotes: 'btn-download-notes',
  btnCloseSidebar: 'btn-close-sidebar',
  notebookSearchInput: 'notebook-search-input',
  btnClearSearch: 'btn-clear-search',
  colorFilterChips: 'color-filter-chips',
  notebookSearchAll: 'notebook-search-all',
  notebookLibrary: 'notebook-library',
  notebookLibraryStatus: 'notebook-library-status',
  notebookLibraryList: 'notebook-library-list',

  // Pomodoro
  pomodoroContainer: 'pomodoro-container',
  pomodoroWidget: 'pomodoro-widget',
  pomodoroText: 'pomodoro-text',
  pomodoroHand: 'clock-hand',
  pomodoroFace: 'clock-face',
  pomodoroControls: 'pomodoro-controls',
  pomodoroAlert: 'pomodoro-alert',

  // Mobile
  mobileNavBar: 'mobile-nav-bar',
  mobileBtnPrev: 'mobile-btn-prev',
  mobileBtnNext: 'mobile-btn-next',
  mobileBtnPage: 'mobile-btn-page',
  mobilePageText: 'mobile-page-text',
  mobileBtnHighlight: 'mobile-btn-highlight',
  mobileBtnFocus: 'mobile-btn-focus',
  mobileBtnSidebar: 'mobile-btn-sidebar',
  quickHighlightTooltip: 'quick-highlight-tooltip',

  // Zoom Controls & HUD
  btnZoomPreset: 'btn-zoom-preset',
  zoomPresetLabel: 'zoom-preset-label',
  zoomHud: 'zoom-hud',
  hudBtnZoomOut: 'hud-btn-zoom-out',
  hudBtnPreset: 'hud-btn-preset',
  hudZoomText: 'hud-zoom-text',
  hudBtnZoomIn: 'hud-btn-zoom-in',
  hudBtnFit: 'hud-btn-fit',
  zoomMenu: 'zoom-menu',
  zoomForm: 'zoom-form',
  zoomInput: 'zoom-input',

  // Salto de Página (Page Jump Bottom Sheet)
  pageJumpDialog: 'page-jump-dialog',
  btnClosePageJump: 'btn-close-page-jump',
  pjSlider: 'pj-slider',
  pjCurrentNum: 'pj-current-num',
  pjTotalNum: 'pj-total-num',
  pjPercent: 'pj-percent',
  pjForm: 'pj-form',
  pjNumberInput: 'pj-number-input',
  btnPjGo: 'btn-pj-go',
  btnPjFirst: 'btn-pj-first',
  btnPjReturn: 'btn-pj-return',
  pjReturnText: 'pj-return-text',
  btnPjLast: 'btn-pj-last',
  btnPjToc: 'btn-pj-toc',

  // Aviso de versão nova
  updateNotice: 'update-notice',
  btnUpdateApply: 'btn-update-apply',
  btnUpdateLater: 'btn-update-later',

  // Dados do livro para citação
  btnBookData: 'btn-book-data',
  bookDataLabel: 'book-data-label',
  bookDataDialog: 'book-data-dialog',
  bookDataForm: 'book-data-form',
  bookDataSuggested: 'book-data-suggested',
  bookDataError: 'book-data-error',
  bookPagesHint: 'book-pages-hint',
  bookRoman: 'book-roman',
  bookPreviewCitation: 'book-preview-citation',
  bookPreviewReference: 'book-preview-reference',
  btnBookDataClose: 'btn-book-data-close',
  btnCopyReference: 'btn-copy-reference',

  // Aviso de anotações que o navegador não guardou
  notices: 'notices',
  storageNotice: 'storage-notice',
  storageNoticeText: 'storage-notice-text',
  btnStorageExport: 'btn-storage-export',
  btnStorageRetry: 'btn-storage-retry',

  // Juntar backup
  backupNotice: 'backup-notice',
  backupNoticeText: 'backup-notice-text',
  btnBackupUndo: 'btn-backup-undo',
  btnBackupNoticeClose: 'btn-backup-notice-close',
  backupDialog: 'backup-dialog',
  backupIntro: 'backup-intro',
  backupTotals: 'backup-totals',
  backupBooks: 'backup-books',
  btnBackupMerge: 'btn-backup-merge',
  btnBackupCancel: 'btn-backup-cancel',

  // Diálogo de Confirmação
  confirmDialog: 'confirm-dialog',
};

const overrides = new Map();

/**
 * Proxy dinâmico que busca elementos sob demanda e suporta atribuição em testes
 */
export const DOM = new Proxy(SELECTOR_MAP, {
  get(target, prop) {
    if (overrides.has(prop)) {
      return overrides.get(prop);
    }
    const selectorOrId = target[prop];
    if (!selectorOrId || typeof document === 'undefined') return null;
    if (selectorOrId.startsWith('.')) {
      return document.querySelector(selectorOrId);
    }
    return document.getElementById(selectorOrId);
  },
  set(target, prop, value) {
    overrides.set(prop, value);
    return true;
  },
  has(target, prop) {
    return prop in target || overrides.has(prop);
  },
});

/**
 * Atualiza os ícones do Lucide em todo o documento ou dentro de um elemento específico
 * @param {HTMLElement} [root]
 */
export function refreshIcons(root) {
  if (typeof window !== 'undefined' && window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons(root ? { root } : undefined);
  }
}
