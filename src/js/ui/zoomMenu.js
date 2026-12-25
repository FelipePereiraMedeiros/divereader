/**
 * Menu de zoom: ajustes prontos e porcentagem digitada. Abre pelo número do controle flutuante ou
 * da barra de cima.
 */

import { DOM } from './dom.js';

export const ZoomMenu = {
  onClose: null,
  opener: null,

  /** @param {{ onSelectMode: Function, onActualSize: Function, onPercent: Function, onClose: Function }} callbacks */
  init({ onSelectMode, onActualSize, onPercent, onClose }) {
    this.onClose = onClose;
    if (!DOM.zoomMenu) return;
    [DOM.hudBtnPreset, DOM.btnZoomPreset].forEach((button) => {
      if (button) button.onclick = () => (this.isOpen() ? this.close() : this.open(button));
    });
    DOM.zoomMenu.addEventListener('click', (e) => {
      const button = e.target.closest('button[data-zoom]');
      if (!button) return;
      this.close();
      if (button.dataset.zoom === 'actual') onActualSize();
      else onSelectMode(button.dataset.zoom);
    });
    DOM.zoomForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const percent = parseFloat(DOM.zoomInput.value.replace(',', '.'));
      if (!(percent > 0)) {
        DOM.zoomInput.select();
        return;
      }
      this.close();
      onPercent(percent);
    });
    DOM.zoomMenu.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      const { opener } = this;
      this.close();
      opener?.focus();
    });
    document.addEventListener('pointerdown', (e) => {
      if (this.isOpen() && !DOM.zoomMenu.contains(e.target) && !this.opener?.contains(e.target)) this.close();
    });
    window.addEventListener('resize', () => this.isOpen() && this.place());
  },

  isOpen() {
    return Boolean(DOM.zoomMenu && !DOM.zoomMenu.hidden);
  },

  open(opener) {
    this.opener = opener;
    DOM.zoomMenu.hidden = false;
    opener.setAttribute('aria-expanded', 'true');
    this.place();
    // Foco num botão, não no campo: no celular ele abriria o teclado virtual
    (DOM.zoomMenu.querySelector('[aria-pressed="true"]') || DOM.zoomMenu.querySelector('button')).focus({ preventScroll: true });
  },

  close() {
    if (!this.isOpen()) return;
    const hadFocus = DOM.zoomMenu.contains(document.activeElement);
    DOM.zoomMenu.hidden = true;
    this.opener?.setAttribute('aria-expanded', 'false');
    this.opener = null;
    if (hadFocus) this.onClose?.();
  },

  /** Encostado no botão que o abriu, para cima ou para baixo conforme o espaço */
  place() {
    if (!this.opener) return;
    const anchor = this.opener.getBoundingClientRect();
    const { offsetWidth, offsetHeight, style } = DOM.zoomMenu;
    const fitsBelow = anchor.bottom + 8 + offsetHeight < window.innerHeight;
    style.top = `${Math.max(8, fitsBelow ? anchor.bottom + 8 : anchor.top - 8 - offsetHeight)}px`;
    style.left = `${Math.max(8, Math.min(window.innerWidth - offsetWidth - 8, anchor.left + anchor.width / 2 - offsetWidth / 2))}px`;
  },

  /** @param {{ percent: number, mode: string|null }} current mode é null com zoom fora do ajuste */
  update({ percent, mode }) {
    if (!DOM.zoomMenu) return;
    if (document.activeElement !== DOM.zoomInput) DOM.zoomInput.value = String(percent);
    DOM.zoomMenu.querySelectorAll('button[data-zoom]').forEach((button) => {
      if (button.dataset.zoom !== 'actual') button.setAttribute('aria-pressed', String(button.dataset.zoom === mode));
    });
  },
};
