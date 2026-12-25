/**
 * Toques na página: pinça, arrasto depois da pinça, deslizar para virar a página e duplo toque.
 * Rolar com um dedo, com ou sem zoom, é do navegador, com a inércia do aparelho.
 */

import { HighlightService } from '../services/highlightService.js';
import { NotebookView } from '../ui/notebookView.js';
import { DialogService } from '../ui/dialogs.js';
import { QuickHighlightTooltip } from '../ui/quickHighlight.js';
import { showToast } from '../ui/toast.js';
import { ZoomView } from '../ui/zoomView.js';

const LONG_PRESS_MS = 450;
/** Um dedo que andou mais do que isso não deu um toque */
const TAP_TOLERANCE = 10;
const DOUBLE_TAP_MS = 350;
const SWIPE_DISTANCE = 70;

/**
 * O par de dedos que comanda o zoom. Um terceiro dedo não conta; se um dos dois sai, outro assume ou
 * o que ficou continua arrastando. A referência recomeça a cada troca, então nada salta.
 */
export function createFingerTracker() {
  let ids = [];
  let last = null;
  const read = (touches) => {
    const list = Array.from(touches);
    const kept = ids.map((id) => list.find((t) => t.identifier === id)).filter(Boolean);
    const pair = [...kept, ...list.filter((t) => !kept.includes(t))].slice(0, 2);
    const next = pair.map((t) => t.identifier);
    const changed = next.length !== ids.length || next.some((id, i) => id !== ids[i]);
    ids = next;
    if (!pair.length) return { changed, place: null };
    const [a, b = a] = pair;
    return {
      changed,
      place: {
        x: (a.clientX + b.clientX) / 2,
        y: (a.clientY + b.clientY) / 2,
        // Dedos colados fariam a escala explodir com um tremor
        distance: pair.length === 2 ? Math.max(24, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)) : 0,
      },
    };
  };
  return {
    /** Dedos entraram ou saíram: o próximo movimento conta a partir daqui */
    update(touches) {
      last = read(touches).place;
    },
    /** @returns {{ factor: number, from: Object, to: Object }|null} o passo desde o último movimento */
    step(touches) {
      const { changed, place } = read(touches);
      const from = last;
      last = place;
      if (changed || !from || !place) return null;
      return { factor: from.distance && place.distance ? place.distance / from.distance : 1, from, to: place };
    },
    reset() {
      ids = [];
      last = null;
    },
  };
}

/** Velocidade do último dedo ao soltar, em pixels por ms; null se ele já estava parado */
export function createVelocityMeter() {
  let samples = [];
  return {
    add(x, y, time) {
      samples = [...samples.filter((s) => time - s.time < 100), { x, y, time }];
    },
    read(time) {
      const recent = samples.filter((s) => time - s.time < 100);
      samples = [];
      if (recent.length < 2 || time - recent.at(-1).time > 40) return null;
      const span = recent.at(-1).time - recent[0].time;
      if (span < 8) return null;
      const velocity = { x: (recent.at(-1).x - recent[0].x) / span, y: (recent.at(-1).y - recent[0].y) / span };
      return Math.hypot(velocity.x, velocity.y) > 0.25 ? velocity : null;
    },
  };
}

/** Pergunta o que fazer com o grifo tocado duas vezes e faz */
async function askHighlightRemoval({ highlight, pageNum, highlightId }) {
  QuickHighlightTooltip.hide();
  window.getSelection()?.removeAllRanges();
  const choice = await DialogService.confirmHighlightDeletion({
    title: 'Remover Grifo',
    message: 'Deseja excluir este grifo?',
    quoteText: highlight.text,
    hasNote: !!(highlight.note && highlight.note.trim()),
    primaryActionText: 'Excluir do PDF e do Caderno',
    secondaryActionText: 'Remover do PDF, manter citação no Caderno',
  });
  if (choice === 'delete-all') {
    HighlightService.deleteHighlight(pageNum, highlightId);
    NotebookView.render();
    showToast('Grifo excluído do PDF e do Caderno.', 'eraser');
  } else if (choice === 'delete-one') {
    HighlightService.removeHighlightMarks(pageNum, highlightId);
    NotebookView.render();
    showToast('Marcação removida do PDF. A citação continua no Caderno.', 'bookmark-minus');
  }
}

const isInterface = (target) => Boolean(target.closest?.('#sidebar, dialog, #quick-highlight-tooltip, #zoom-hud'));

const hasSelection = () => {
  const selection = window.getSelection();
  return Boolean(selection && !selection.isCollapsed && selection.toString().trim());
};

export function setupTouchAndGestures({ container, onNextPage, onPrevPage, onDoubleTap }) {
  if (!container) return;

  const fingers = createFingerTracker();
  const speed = createVelocityMeter();
  let isZooming = false;
  /** Toque de um dedo em andamento: onde e quando começou, e o que ainda dava para rolar */
  let single = null;
  let lastTap = null;
  let longPressTimer = null;
  let isSelecting = false;

  /**
   * Os eventos de um dedo vão sempre para o elemento em que ele começou: pode ser um botão flutuante,
   * fora da página, ou uma página que já foi trocada e saiu do documento. Por isso, durante a pinça,
   * cada um desses elementos é ouvido diretamente.
   */
  const targets = new Set();
  const listenTo = (touches) =>
    Array.from(touches).forEach(({ target = container }) => {
      if (targets.has(target)) return;
      targets.add(target);
      target.addEventListener('touchmove', onZoomMove, { passive: false });
      target.addEventListener('touchend', onZoomEnd);
      target.addEventListener('touchcancel', onZoomEnd);
    });
  const heard = (touches) => Array.from(touches).filter(({ target = container }) => targets.has(target));

  const stopZoom = () => {
    isZooming = false;
    fingers.reset();
    targets.forEach((target) => {
      target.removeEventListener('touchmove', onZoomMove);
      target.removeEventListener('touchend', onZoomEnd);
      target.removeEventListener('touchcancel', onZoomEnd);
    });
    targets.clear();
  };

  const startZoom = (touches) => {
    clearTimeout(longPressTimer);
    single = lastTap = null;
    if (!ZoomView.begin({ byTouch: true })) return;
    isZooming = true;
    listenTo(touches);
    fingers.reset();
    fingers.update(heard(touches));
    QuickHighlightTooltip.hide();
  };

  function onZoomMove(e) {
    if (e.cancelable) e.preventDefault();
    const touches = heard(e.touches);
    // Recomeça se o gesto foi encerrado no meio (aparelho girado com os dedos na tela)
    if (!ZoomView.session && touches.length >= 2) startZoom(touches);
    const step = fingers.step(touches);
    if (!step) return;
    ZoomView.move(step.factor, step.from, step.to);
    if (touches.length === 1) speed.add(step.to.x, step.to.y, e.timeStamp);
  }

  function onZoomEnd(e) {
    const left = heard(e.touches);
    fingers.update(left);
    if (left.length) {
      speed.read(e.timeStamp);
      return;
    }
    stopZoom();
    ZoomView.end({ velocity: e.type === 'touchend' ? speed.read(e.timeStamp) : null });
  }

  container.addEventListener(
    'touchstart',
    (e) => {
      if (isInterface(e.target)) return;
      if (isZooming) {
        listenTo(e.touches);
        fingers.update(heard(e.touches));
        return;
      }
      if (e.touches.length >= 2) {
        startZoom(e.touches);
        return;
      }
      ZoomView.flush(); // o dedo vai rolar: a página não pode estar no meio de uma animação
      const touch = e.touches[0];
      const maxLeft = container.scrollWidth - container.clientWidth;
      isSelecting = hasSelection();
      single = {
        x: touch.clientX,
        y: touch.clientY,
        time: Date.now(),
        moved: false,
        left: container.scrollLeft,
        roomRight: maxLeft - container.scrollLeft,
      };
      clearTimeout(longPressTimer);
      // Dedo parado sobre o texto: vai marcar, não rolar nem virar a página
      if (e.target.closest('.textLayer')) longPressTimer = setTimeout(() => (isSelecting = true), LONG_PRESS_MS);
    },
    { passive: true },
  );

  container.addEventListener(
    'touchmove',
    (e) => {
      if (isZooming) {
        if (e.cancelable) e.preventDefault();
        return;
      }
      const touch = e.touches[0];
      if (single && Math.hypot(touch.clientX - single.x, touch.clientY - single.y) > TAP_TOLERANCE) {
        single.moved = true;
        clearTimeout(longPressTimer);
      }
    },
    // Precisa existir desde antes do toque: o Safari do iPhone ignora o preventDefault de um ouvinte
    // acrescentado com os dedos já na tela
    { passive: false },
  );

  container.addEventListener(
    'touchend',
    (e) => {
      if (isZooming) return;
      clearTimeout(longPressTimer);
      if (isInterface(e.target) || !single || e.touches.length) return;
      const start = single;
      single = null;
      const wasSelecting = isSelecting || hasSelection();
      isSelecting = false;
      if (wasSelecting) return;

      const { clientX: x, clientY: y } = e.changedTouches[0];
      const dx = x - start.x;
      const dy = y - start.y;
      // Vira a página só com o que o dedo andou depois de não haver mais o que rolar para aquele lado
      if (Math.abs(dx) > SWIPE_DISTANCE && Math.abs(dx) > Math.abs(dy) * 2) {
        const pulled = Math.abs(dx) - Math.max(0, dx < 0 ? start.roomRight : start.left);
        if (pulled < SWIPE_DISTANCE) return;
        // A página seguinte abre na coluna em que se estava lendo, não na borda para onde o dedo puxou
        container.scrollTo?.({ left: start.left, top: container.scrollTop, behavior: 'instant' });
        if (dx < 0) onNextPage();
        else onPrevPage();
        return;
      }
      if (start.moved || Math.hypot(dx, dy) > TAP_TOLERANCE || Date.now() - start.time > DOUBLE_TAP_MS) {
        lastTap = null;
        return;
      }
      const now = Date.now();
      if (!lastTap || now - lastTap.time > DOUBLE_TAP_MS || Math.hypot(x - lastTap.x, y - lastTap.y) > 30) {
        lastTap = { x, y, time: now };
        return;
      }
      lastTap = null;
      if (e.cancelable) e.preventDefault(); // sem isso o navegador ainda mandaria um dblclick
      const match = HighlightService.findHighlightAtPoint(x, y, e.target);
      if (match) askHighlightRemoval(match);
      else onDoubleTap(x, y);
    },
    { passive: false },
  );

  container.addEventListener('touchcancel', () => {
    clearTimeout(longPressTimer);
    single = lastTap = null;
    isSelecting = false;
  });

  // Duplo clique no computador: num grifo, oferece removê-lo; no texto, seleciona a palavra
  container.addEventListener('dblclick', (e) => {
    if (isInterface(e.target)) return;
    const match = HighlightService.findHighlightAtPoint(e.clientX, e.clientY, e.target);
    if (!match) return;
    e.preventDefault();
    e.stopPropagation();
    askHighlightRemoval(match);
  });
}
