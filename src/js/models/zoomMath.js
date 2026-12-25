/**
 * Contas do zoom, sem DOM: limites elásticos, roda, degraus e coluna sob o toque.
 */

import { ZOOM_LIMITS } from '../constants.js';

export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * Quanto um arrasto além do limite aparece na tela: cresce cada vez menos e nunca passa de `size`
 * @param {number} over quanto passou do limite
 * @param {number} size tamanho da área visível nesse eixo
 */
export const rubber = (over, size) => (size > 0 ? (1 - 1 / ((over * 0.55) / size + 1)) * size : 0);

/** Zoom mostrado durante a pinça: além dos limites a resistência aumenta, até uns 25% */
export function elasticZoom(zoom, min = ZOOM_LIMITS.MIN, max = ZOOM_LIMITS.MAX) {
  const limit = clamp(zoom, min, max);
  const over = Math.abs(Math.log(zoom / limit));
  return limit * Math.exp(Math.sign(zoom - limit) * rubber(over, 0.22));
}

/**
 * Onde a borda inicial do conteúdo pode ficar, num eixo. É o que o navegador faria com a rolagem:
 * conteúdo menor que a área fica parado (centralizado ou no começo) e o maior não descola das bordas.
 * @param {number} edge posição pedida, relativa ao começo da área visível
 * @param {{ size: number, view: number, before: number, after: number, centered?: boolean }} axis
 */
export function settleEdge(edge, { size, view, before, after, centered = false }) {
  const room = view - before - after;
  if (size <= room) return before + (centered ? (room - size) / 2 : 0);
  return clamp(edge, view - after - size, before);
}

/** O mesmo, com resistência em vez de parede: para enquanto os dedos estão na tela */
export function elasticEdge(edge, axis) {
  const settled = settleEdge(edge, axis);
  return settled + Math.sign(edge - settled) * rubber(Math.abs(edge - settled), axis.view);
}

/**
 * Quanto um evento de roda com Ctrl muda o zoom. A pinça de trackpad chega assim no Chrome, no Edge
 * e no Firefox, com ctrlKey mas sem a tecla apertada: segue os dedos, na escala que o Chromium e o
 * PDF.js usam (e^(−delta/100)). A roda do mouse anda ~12% por estalo.
 * @param {{ deltaY: number, deltaMode: number }} event
 * @param {boolean} keyPressed a tecla Ctrl ou Cmd está mesmo apertada
 * @returns {{ factor: number, isPinch: boolean }}
 */
export function wheelZoom({ deltaY, deltaMode = 0 }, keyPressed) {
  const isPinch = deltaMode === 0 && !keyPressed && Math.abs(deltaY) < 50;
  if (isPinch) return { factor: Math.exp(-clamp(deltaY, -25, 25) / 100), isPinch };
  const pixels = deltaMode === 1 ? (deltaY * 100) / 3 : deltaMode === 2 ? deltaY * 100 : deltaY;
  return { factor: Math.exp(-clamp(pixels, -300, 300) * 0.0012), isPinch };
}

/** Degraus dos botões e do teclado, em porcentagem */
export const ZOOM_STEPS = [10, 25, 33, 50, 67, 75, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500, 600, 800];

/**
 * Próximo degrau. Um valor a menos de 1% de um degrau conta como já estando nele.
 * @param {number} percent
 * @param {1|-1} direction
 */
export function nextStep(percent, direction) {
  if (direction > 0) return ZOOM_STEPS.find((step) => step > percent * 1.01) ?? ZOOM_STEPS.at(-1);
  return ZOOM_STEPS.findLast((step) => step < percent * 0.99) ?? ZOOM_STEPS[0];
}

/**
 * Coluna de texto sob um ponto. Conta, em cada faixa vertical da página, quantas linhas próximas do
 * toque passam por ela: o vão entre colunas quase não tem texto, mesmo que um título o atravesse.
 * @param {Array<{ x: number, y: number, width: number, height: number }>} boxes trechos de texto, em
 *   frações da página
 * @param {number} x
 * @param {number} y
 * @param {number} aspect altura da página dividida pela largura
 * @returns {{ left: number, right: number }|null}
 */
export function findColumn(boxes, x, y, aspect = 1.4) {
  const BINS = 200;
  const near = boxes.filter((b) => b.width > 0 && b.height > 0 && b.height < 0.12 && Math.abs(b.y + b.height / 2 - y) < 0.2);
  if (!near.length) return null;

  // Junta os trechos em linhas: um PDF pode trazer cada palavra separada
  const rows = [];
  [...near]
    .sort((a, b) => a.y + a.height / 2 - (b.y + b.height / 2))
    .forEach((box) => {
      const row = rows.at(-1);
      if (row && Math.abs(box.y + box.height / 2 - row.middle) < row.height * 0.5) row.boxes.push(box);
      else rows.push({ middle: box.y + box.height / 2, height: box.height, boxes: [box] });
    });

  const count = new Array(BINS).fill(0);
  rows.forEach((row) => {
    const covered = new Set();
    let reach = -1;
    row.boxes
      .sort((a, b) => a.x - b.x)
      .forEach((box) => {
        // O espaço entre palavras não abre vão; o entre colunas é maior que uma letra
        const wordGap = row.height * aspect * 0.8;
        const from = reach >= 0 && box.x - reach < wordGap ? Math.min(reach, box.x) : box.x;
        reach = Math.max(reach, box.x + box.width);
        for (let bin = Math.floor(from * BINS); bin < Math.min(BINS, (box.x + box.width) * BINS); bin++) covered.add(Math.max(0, bin));
      });
    covered.forEach((bin) => count[bin]++);
    row.bins = covered;
  });

  const threshold = Math.max(...count) * 0.2;
  const runs = [];
  count.forEach((lines, bin) => {
    if (lines <= threshold) return;
    const run = runs.at(-1);
    if (run && bin - run.to <= 2) run.to = bin;
    else runs.push({ from: bin, to: bin });
  });
  const distance = (run) => Math.max(run.from - x * BINS, 0, x * BINS - run.to - 1);
  let [best] = runs.filter((run) => run.to - run.from >= 8).sort((a, b) => distance(a) - distance(b));
  if (!best || distance(best) > BINS * 0.12) return null;

  // Numa tabela também há vãos, mas as células são quase vazias. Só conta como coluna o espaço entre
  // dois vãos com texto corrido; senão, vale tudo de ponta a ponta
  const at = runs.indexOf(best);
  const from = runs[at - 1]?.to ?? best.from;
  const to = runs[at + 1]?.from ?? best.to;
  const inSlot = rows.map(({ bins }) => [...bins].filter((bin) => bin >= from && bin <= to).length).filter(Boolean);
  const isText = inSlot.reduce((sum, bins) => sum + bins, 0) > 0.55 * (to - from + 1) * inSlot.length;
  if (!isText) best = { from: runs[0].from, to: runs.at(-1).to };

  // As bordas exatas vêm do texto: poucas linhas chegam ao fim da coluna quando ela não é justificada.
  // Ficam de fora os trechos que entram na coluna vizinha
  const others = isText ? runs.filter((run) => run !== best && run.to - run.from >= 8) : [];
  const inside = near.filter((b) => {
    const from = b.x * BINS;
    const to = (b.x + b.width) * BINS;
    return to > best.from && from < best.to + 1 && !others.some((run) => to > run.from + 1 && from < run.to);
  });
  return { left: Math.min(...inside.map((b) => b.x)), right: Math.max(...inside.map((b) => b.x + b.width)) };
}
