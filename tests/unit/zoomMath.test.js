import { describe, it, expect } from 'vitest';
import { ZOOM_LIMITS } from '../../src/js/constants.js';
import { elasticEdge, elasticZoom, findColumn, nextStep, settleEdge, wheelZoom, ZOOM_STEPS } from '../../src/js/models/zoomMath.js';

describe('Limites do zoom e da posição', () => {
  it('conteúdo menor que a tela fica centralizado; maior, não descola das bordas', () => {
    const axis = { view: 400, before: 10, after: 20, centered: true };
    expect(settleEdge(-50, { ...axis, size: 200 })).toBe(10 + (370 - 200) / 2);
    expect(settleEdge(80, { ...axis, size: 1000 })).toBe(10);
    expect(settleEdge(-900, { ...axis, size: 1000 })).toBe(400 - 20 - 1000);
    expect(settleEdge(-300, { ...axis, size: 1000 })).toBe(-300);
  });

  it('dentro dos limites o elástico não interfere; fora, resiste cada vez mais', () => {
    const axis = { size: 1000, view: 400, before: 0, after: 0 };
    expect(elasticEdge(-300, axis)).toBe(-300);
    const at50 = elasticEdge(50, axis);
    const at100 = elasticEdge(100, axis);
    expect(at50).toBeGreaterThan(10);
    expect(at50).toBeLessThan(50);
    expect(at100 - at50).toBeLessThan(at50);
    expect(elasticEdge(1e6, axis)).toBeLessThan(400);

    expect(elasticZoom(2)).toBe(2);
    expect(elasticZoom(100)).toBeGreaterThan(ZOOM_LIMITS.MAX);
    expect(elasticZoom(100)).toBeLessThan(ZOOM_LIMITS.MAX * 1.25);
    expect(elasticZoom(0.001)).toBeLessThan(ZOOM_LIMITS.MIN);
    expect(elasticZoom(0.001)).toBeGreaterThan(ZOOM_LIMITS.MIN / 1.25);
  });
});

describe('Roda e trackpad', () => {
  it('a pinça de trackpad é proporcional: muitos deltas pequenos somam o mesmo que poucos maiores', () => {
    const total = (delta, times) => wheelZoom({ deltaY: delta, deltaMode: 0 }, false).factor ** times;
    expect(total(-2.5, 40)).toBeCloseTo(Math.E, 6);
    expect(total(-10, 10)).toBeCloseTo(Math.E, 6);
    expect(total(-5, 20) * total(5, 20)).toBeCloseTo(1, 9);
  });

  it('um estalo da roda vale o mesmo em pixels, linhas ou páginas, e ida e volta se anulam', () => {
    const pixels = wheelZoom({ deltaY: -100, deltaMode: 0 }, true);
    expect(pixels.isPinch).toBe(false);
    expect(pixels.factor).toBeGreaterThan(1.08);
    expect(pixels.factor).toBeLessThan(1.2);
    expect(wheelZoom({ deltaY: -3, deltaMode: 1 }, true).factor).toBeCloseTo(pixels.factor, 9);
    expect(wheelZoom({ deltaY: -1, deltaMode: 2 }, true).factor).toBeCloseTo(pixels.factor, 9);
    expect(wheelZoom({ deltaY: 100, deltaMode: 0 }, true).factor * pixels.factor).toBeCloseTo(1, 9);
  });

  it('roda de passo fino com a tecla apertada não dispara como uma pinça', () => {
    const fine = wheelZoom({ deltaY: -10, deltaMode: 0 }, true);
    expect(fine.isPinch).toBe(false);
    expect(fine.factor ** 10).toBeCloseTo(wheelZoom({ deltaY: -100, deltaMode: 0 }, true).factor, 9);
  });

  it('um delta absurdo não leva ao limite de uma vez', () => {
    expect(wheelZoom({ deltaY: -9000, deltaMode: 0 }, true).factor).toBeLessThan(1.5);
    expect(wheelZoom({ deltaY: -9000, deltaMode: 0 }, false).factor).toBeLessThan(1.5);
  });
});

describe('Degraus dos botões', () => {
  it('sobem e descem pelos mesmos valores e param nas pontas', () => {
    const up = [100];
    for (let i = 0; i < 6; i++) up.push(nextStep(up.at(-1), 1));
    expect(up).toEqual([100, 110, 125, 150, 175, 200, 250]);
    expect(nextStep(250, -1)).toBe(200);
    expect(nextStep(800, 1)).toBe(800);
    expect(nextStep(1, -1)).toBe(ZOOM_STEPS[0]);
  });

  it('de um valor qualquer, vai ao vizinho; quase no degrau, não repete o mesmo', () => {
    expect(nextStep(137, 1)).toBe(150);
    expect(nextStep(137, -1)).toBe(125);
    expect(nextStep(149.6, 1)).toBe(175);
    expect(nextStep(100.4, -1)).toBe(90);
  });
});

describe('Coluna sob o toque', () => {
  const line = (x, y, width, words = 6) =>
    Array.from({ length: words }, (_, i) => ({ x: x + (i * width) / words, y, width: width / words - 0.008, height: 0.012 }));
  const block = (x, width, from = 0.12, to = 0.9) => {
    const boxes = [];
    for (let y = from; y < to; y += 0.018) boxes.push(...line(x, y, width));
    return boxes;
  };

  it('em duas colunas, enquadra só a tocada, mesmo com título atravessando', () => {
    const page = [{ x: 0.12, y: 0.06, width: 0.7, height: 0.02 }, ...block(0.12, 0.36), ...block(0.52, 0.36)];
    const left = findColumn(page, 0.2, 0.15);
    expect(left.left).toBeCloseTo(0.12, 2);
    expect(left.right).toBeCloseTo(0.47, 1);
    const right = findColumn(page, 0.8, 0.5);
    expect(right.left).toBeCloseTo(0.52, 2);
    expect(right.right).toBeCloseTo(0.87, 1);
  });

  it('em uma coluna, vai de margem a margem, também no fim curto do parágrafo', () => {
    const page = [...block(0.15, 0.7), ...line(0.15, 0.91, 0.2, 2)];
    for (const x of [0.16, 0.5, 0.84]) {
      const column = findColumn(page, x, 0.89);
      expect(column.left).toBeCloseTo(0.15, 2);
      expect(column.right).toBeCloseTo(0.84, 1);
    }
  });

  it('células de tabela não são coluna: enquadra a tabela inteira', () => {
    const page = [];
    for (let y = 0.3; y < 0.7; y += 0.03) {
      // Texto centralizado, de tamanhos variados, em três colunas de células
      const size = 0.02 + ((y * 1000) % 7) * 0.012;
      [0.2, 0.45, 0.75].forEach((middle) => page.push({ x: middle - size / 2, y, width: size, height: 0.014 }));
    }
    const table = findColumn(page, 0.45, 0.5);
    expect(table.left).toBeLessThan(0.2);
    expect(table.right).toBeGreaterThan(0.75);
  });

  it('sem texto por perto, não inventa coluna', () => {
    expect(findColumn([], 0.5, 0.5)).toBeNull();
    expect(findColumn(block(0.1, 0.3, 0.1, 0.2), 0.5, 0.8)).toBeNull();
    expect(findColumn(block(0.1, 0.3), 0.9, 0.5)).toBeNull();
  });
});
