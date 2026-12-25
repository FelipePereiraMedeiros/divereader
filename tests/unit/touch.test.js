import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createFingerTracker, createVelocityMeter, setupTouchAndGestures } from '../../src/js/events/touch.js';
import { HighlightService } from '../../src/js/services/highlightService.js';
import { DialogService } from '../../src/js/ui/dialogs.js';
import { ZoomView } from '../../src/js/ui/zoomView.js';

const dedo = (identifier, clientX, clientY) => ({ identifier, clientX, clientY });

describe('Toques e gestos', () => {
  let container;
  let span;
  let onNextPage;
  let onPrevPage;
  let onDoubleTap;

  const tocar = (tipo, dedos, mudados = dedos, alvo = container) => {
    const evento = new Event(tipo, { bubbles: true, cancelable: true });
    evento.touches = dedos;
    evento.changedTouches = mudados;
    alvo.dispatchEvent(evento);
    return evento;
  };
  const toque = (x, y, alvo) => {
    tocar('touchstart', [dedo(1, x, y)], undefined, alvo);
    return tocar('touchend', [], [dedo(1, x, y)], alvo);
  };
  const deslizar = (de, ate) => {
    tocar('touchstart', [dedo(1, ...de)]);
    tocar('touchmove', [dedo(1, ...ate)]);
    tocar('touchend', [], [dedo(1, ...ate)]);
  };
  /** Largura total e posição da rolagem horizontal */
  const rolagem = (largura, esquerda) => {
    Object.defineProperty(container, 'scrollWidth', { value: largura, configurable: true });
    Object.defineProperty(container, 'clientWidth', { value: 400, configurable: true });
    container.scrollLeft = esquerda;
  };

  beforeEach(() => {
    document.body.innerHTML = `
      <div id="book-container"><div id="page-stage"><div id="pdf-viewer">
        <div class="textLayer"><span>Palavra selecionável</span></div>
      </div></div></div>
      <div id="sidebar" class="hidden"></div>`;
    container = document.getElementById('book-container');
    span = container.querySelector('span');
    rolagem(400, 0);
    onNextPage = vi.fn();
    onPrevPage = vi.fn();
    onDoubleTap = vi.fn();
    ZoomView.session = null;
    vi.spyOn(ZoomView, 'begin').mockImplementation(({ byTouch } = {}) => {
      ZoomView.session = { byTouch };
      return true;
    });
    vi.spyOn(ZoomView, 'move').mockImplementation(() => {});
    vi.spyOn(ZoomView, 'end').mockImplementation(() => (ZoomView.session = null));
    vi.spyOn(ZoomView, 'flush').mockImplementation(() => (ZoomView.session = null));
    vi.spyOn(HighlightService, 'findHighlightAtPoint').mockReturnValue(null);
    setupTouchAndGestures({ container, onNextPage, onPrevPage, onDoubleTap });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    ZoomView.session = null;
  });

  it('deslizar para os lados vira a página; na vertical, não', () => {
    deslizar([200, 100], [100, 100]);
    expect([onNextPage.mock.calls.length, onPrevPage.mock.calls.length]).toEqual([1, 0]);
    deslizar([100, 100], [200, 100]);
    expect([onNextPage.mock.calls.length, onPrevPage.mock.calls.length]).toEqual([1, 1]);
    deslizar([100, 100], [70, 250]);
    expect([onNextPage.mock.calls.length, onPrevPage.mock.calls.length]).toEqual([1, 1]);
  });

  it('com zoom, só vira a página quando não havia mais o que rolar para aquele lado', () => {
    rolagem(900, 200); // no meio: rola
    deslizar([300, 100], [100, 100]);
    deslizar([100, 100], [300, 100]);
    expect(onNextPage).not.toHaveBeenCalled();
    expect(onPrevPage).not.toHaveBeenCalled();
    rolagem(900, 460); // faltam 40: puxar 60 não basta, puxar 200 passa da borda
    deslizar([300, 100], [220, 100]);
    expect(onNextPage).not.toHaveBeenCalled();
    deslizar([300, 100], [100, 100]);
    expect(onNextPage).toHaveBeenCalledTimes(1);
    onNextPage.mockClear();
    rolagem(900, 500); // encostada à direita
    deslizar([100, 100], [300, 100]);
    expect(onPrevPage).not.toHaveBeenCalled();
    deslizar([300, 100], [100, 100]);
    expect(onNextPage).toHaveBeenCalledTimes(1);
  });

  it('rolar com um dedo é do navegador: o app não impede o toque nem mexe na rolagem', () => {
    rolagem(900, 50);
    tocar('touchstart', [dedo(1, 100, 100)]);
    const movimento = tocar('touchmove', [dedo(1, 70, 80)]);
    expect(movimento.defaultPrevented).toBe(false);
    expect(container.scrollLeft).toBe(50);
    expect(ZoomView.begin).not.toHaveBeenCalled();
  });

  it('a pinça informa escala e arrasto juntos, a cada movimento', () => {
    tocar('touchstart', [dedo(1, 100, 100)]);
    tocar('touchstart', [dedo(1, 100, 100), dedo(2, 200, 100)]);
    const movimento = tocar('touchmove', [dedo(1, 80, 140), dedo(2, 280, 140)]);
    expect(movimento.defaultPrevented).toBe(true);
    const [fator, de, para] = ZoomView.move.mock.calls[0];
    expect(fator).toBe(2);
    expect([de.x, de.y, para.x, para.y]).toEqual([150, 100, 180, 140]);
    tocar('touchend', [], [dedo(1, 80, 140), dedo(2, 280, 140)]);
    expect(ZoomView.end).toHaveBeenCalledTimes(1);
    expect(onNextPage).not.toHaveBeenCalled();
    expect(onPrevPage).not.toHaveBeenCalled();
  });

  it('soltar um dedo continua arrastando com o outro, sem salto, e só o último encerra', () => {
    tocar('touchstart', [dedo(1, 100, 100), dedo(2, 200, 100)]);
    tocar('touchmove', [dedo(1, 90, 100), dedo(2, 210, 100)]);
    tocar('touchend', [dedo(2, 210, 100)], [dedo(1, 90, 100)]);
    expect(ZoomView.end).not.toHaveBeenCalled();
    ZoomView.move.mockClear();
    tocar('touchmove', [dedo(2, 215, 120)]);
    const [fator, de, para] = ZoomView.move.mock.calls[0];
    expect([fator, de.x, de.y, para.x, para.y]).toEqual([1, 210, 100, 215, 120]);
    tocar('touchend', [], [dedo(2, 215, 120)]);
    expect(ZoomView.end).toHaveBeenCalledTimes(1);
  });

  it('touchcancel encerra o gesto: nada fica preso', () => {
    tocar('touchstart', [dedo(1, 100, 100), dedo(2, 200, 100)]);
    tocar('touchcancel', []);
    expect(ZoomView.end).toHaveBeenCalledTimes(1);
    deslizar([200, 100], [100, 100]);
    expect(onNextPage).toHaveBeenCalledTimes(1);
  });

  it('se a tela gira no meio, a pinça recomeça do ponto em que está', () => {
    tocar('touchstart', [dedo(1, 100, 100), dedo(2, 200, 100)]);
    ZoomView.session = null; // o ajuste ao novo tamanho encerrou o gesto
    tocar('touchmove', [dedo(1, 90, 100), dedo(2, 210, 100)]);
    expect(ZoomView.begin).toHaveBeenCalledTimes(2);
    expect(ZoomView.session).not.toBeNull();
  });

  it('duplo toque vale também sobre o texto', () => {
    toque(180, 220, span);
    expect(onDoubleTap).not.toHaveBeenCalled();
    const segundo = toque(182, 221, span);
    expect(onDoubleTap).toHaveBeenCalledWith(182, 221);
    expect(segundo.defaultPrevented).toBe(true); // sem dblclick depois
    toque(182, 221, span);
    expect(onDoubleTap).toHaveBeenCalledTimes(1);
  });

  it('duas roladas rápidas não são um duplo toque', () => {
    deslizar([180, 300], [180, 220]);
    deslizar([180, 300], [180, 220]);
    expect(onDoubleTap).not.toHaveBeenCalled();
    for (let i = 0; i < 2; i++) {
      tocar('touchstart', [dedo(1, 180, 300)]);
      tocar('touchmove', [dedo(1, 180, 240)]); // foi e voltou: rolou a página
      tocar('touchend', [], [dedo(1, 180, 300)]);
    }
    expect(onDoubleTap).not.toHaveBeenCalled();
  });

  it('duplo toque num grifo abre a remoção, sem mexer no zoom', async () => {
    HighlightService.findHighlightAtPoint.mockReturnValue({ highlight: { text: 'x', note: '' }, pageNum: 1, highlightId: 'a' });
    const perguntar = vi.spyOn(DialogService, 'confirmHighlightDeletion').mockResolvedValue(null);
    toque(180, 220, span);
    toque(180, 220, span);
    expect(perguntar).toHaveBeenCalledTimes(1);
    expect(onDoubleTap).not.toHaveBeenCalled();
  });

  it('dedo parado sobre o texto marca: não vira a página nem conta como toque', () => {
    vi.useFakeTimers();
    tocar('touchstart', [dedo(1, 200, 100)], undefined, span);
    vi.advanceTimersByTime(500);
    tocar('touchmove', [dedo(1, 90, 100)], undefined, span);
    tocar('touchend', [], [dedo(1, 90, 100)], span);
    vi.useRealTimers();
    expect(onNextPage).not.toHaveBeenCalled();
  });
});

describe('Par de dedos', () => {
  it('um terceiro dedo não muda nada; se um dos dois sai, ele assume sem salto', () => {
    const par = createFingerTracker();
    par.update([dedo(1, 0, 0), dedo(2, 100, 0)]);
    par.update([dedo(1, 0, 0), dedo(2, 100, 0), dedo(3, 300, 300)]);
    expect(par.step([dedo(1, 0, 0), dedo(2, 200, 0), dedo(3, 500, 500)]).factor).toBe(2);
    expect(par.step([dedo(2, 200, 0), dedo(3, 500, 500)])).toBeNull();
    const passo = par.step([dedo(2, 210, 0), dedo(3, 510, 500)]);
    expect(passo.factor).toBeCloseTo(1);
    expect(passo.to.x - passo.from.x).toBe(10);
  });

  it('dedos quase juntos não fazem o zoom explodir', () => {
    const par = createFingerTracker();
    par.update([dedo(1, 100, 100), dedo(2, 101, 100)]);
    expect(par.step([dedo(1, 98, 100), dedo(2, 103, 100)]).factor).toBe(1);
  });

  it('a velocidade só conta se o dedo saiu em movimento', () => {
    const medidor = createVelocityMeter();
    for (let t = 0; t <= 80; t += 16) medidor.add(t, 0, t);
    expect(medidor.read(84).x).toBeCloseTo(1);
    for (let t = 0; t <= 80; t += 16) medidor.add(t, 0, t);
    expect(medidor.read(300)).toBeNull();
    expect(medidor.read(300)).toBeNull();
  });
});
