import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { setupMouseEvents } from '../../src/js/events/mouse.js';
import { appState } from '../../src/js/state.js';
import { ZoomView } from '../../src/js/ui/zoomView.js';

describe('Zoom pela roda, pelo trackpad e pelos gestos do Safari', () => {
  let container;
  const roda = (opcoes) => {
    const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: 30, clientY: 40, ...opcoes });
    container.dispatchEvent(e);
    return e;
  };
  const gesto = (tipo, scale) => {
    const e = Object.assign(new Event(tipo, { bubbles: true, cancelable: true }), { scale, clientX: 30, clientY: 40 });
    container.dispatchEvent(e);
    return e;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="book-container"></div>';
    container = document.getElementById('book-container');
    ZoomView.session = null;
    vi.spyOn(ZoomView, 'begin').mockImplementation(() => {
      ZoomView.session ??= {};
      return true;
    });
    vi.spyOn(ZoomView, 'move').mockImplementation(() => {});
    vi.spyOn(ZoomView, 'zoomTo').mockImplementation(() => {});
    vi.spyOn(ZoomView, 'end').mockImplementation(() => (ZoomView.session = null));
    appState.set({ pdfDoc: { numPages: 3 }, zoomLevel: 1.5 });
    setupMouseEvents({ container, onFileDrop: vi.fn(), onNextPage: vi.fn(), onPrevPage: vi.fn() });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    ZoomView.session = null;
  });

  it('a pinça de trackpad usa todos os eventos, no ponto do cursor, e termina sozinha', () => {
    for (let i = 0; i < 10; i++) expect(roda({ deltaY: -2, ctrlKey: true }).defaultPrevented).toBe(true);
    const fator = ZoomView.move.mock.calls.reduce((total, [f]) => total * f, 1);
    expect(fator).toBeCloseTo(Math.exp(0.2), 9);
    expect(ZoomView.move.mock.calls[0][1]).toEqual({ x: 30, y: 40 });
    expect(ZoomView.end).not.toHaveBeenCalled();
    vi.advanceTimersByTime(400);
    expect(ZoomView.end).toHaveBeenCalledTimes(1);
  });

  it('com a tecla Ctrl apertada, cada estalo da roda vai a um novo alvo', () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }));
    roda({ deltaY: -100, ctrlKey: true });
    roda({ deltaY: -100, ctrlKey: true });
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control', ctrlKey: false }));
    expect(ZoomView.zoomTo).toHaveBeenCalledTimes(2);
    expect(ZoomView.zoomTo.mock.calls[0][0]).toBeGreaterThan(1.5 * 1.08);
    expect(ZoomView.move).not.toHaveBeenCalled();
  });

  it('no Safari do Mac, gesturechange segue a escala e a roda simultânea não soma', () => {
    gesto('gesturestart', 1);
    expect(gesto('gesturechange', 1.2).defaultPrevented).toBe(true);
    roda({ deltaY: -10, ctrlKey: true });
    gesto('gesturechange', 1.5);
    gesto('gestureend', 1.5);
    expect(ZoomView.move).toHaveBeenCalledTimes(2);
    expect(ZoomView.move.mock.calls.reduce((t, [f]) => t * f, 1)).toBeCloseTo(1.5, 9);
    expect(ZoomView.end).toHaveBeenCalledTimes(1);
  });

  it('no iPhone, com a pinça já vindo dos toques, os gestos só impedem o zoom da página', () => {
    ZoomView.session = { byTouch: true };
    expect(gesto('gesturestart', 1).defaultPrevented).toBe(true);
    expect(gesto('gesturechange', 1.4).defaultPrevented).toBe(true);
    gesto('gestureend', 1.4);
    expect(ZoomView.move).not.toHaveBeenCalled();
    expect(ZoomView.end).not.toHaveBeenCalled();
  });
});
