/**
 * Constantes globais da aplicação DiveReader Pro
 */

export const STORAGE_PREFIX = 'dr2_';
export const STORAGE_VERSION = '2.0';

export const THEMES = {
  LIGHT: 'theme-light',
  SEPIA: 'theme-sepia',
  DARK: 'theme-dark',
};

export const POMODORO_DEFAULTS = {
  WORK_MINUTES: 20,
  BREAK_MINUTES: 5,
  SNOOZE_MINUTES: 5,
};

export const ZOOM_MODES = {
  FIT_WIDTH: 'fit-width',
  FIT_PAGE: 'fit-page',
  CUSTOM: 'custom',
};

/** Relativos ao ajuste em uso: 1 = página ajustada à largura (ou inteira) na tela */
export const ZOOM_LIMITS = {
  MIN: 0.25,
  MAX: 8.0,
};

export const READING_MODES = {
  PAGED: 'paged',
  CONTINUOUS: 'continuous',
};

export const EVENTS = {
  PAGE_CHANGED: 'page_changed',
  PAGE_RENDERED: 'page_rendered',
  HIGHLIGHTS_UPDATED: 'highlights_updated',
  NOTES_UPDATED: 'notes_updated',
  DOCUMENT_LOADED: 'document_loaded',
  THEME_CHANGED: 'theme_changed',
  READING_MODE_CHANGED: 'reading_mode_changed',
  POMODORO_TICK: 'pomodoro_tick',
  POMODORO_FINISHED: 'pomodoro_finished',
};

