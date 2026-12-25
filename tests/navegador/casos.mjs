/**
 * Casos difíceis do zoom, num navegador de verdade. Cada um passa ou falha por número.
 *
 *   node tests/navegador/casos.mjs [pasta do app] [filtro]
 */

import { resolve } from 'node:path';
import { abrir, arrastar, assentar, esperar, lancarNavegador, pinca, servir, tocar, toques } from './apoio.mjs';

const raiz = resolve(process.argv[2] || '.');
const filtro = process.argv[3] || '';
const servidor = await servir(raiz);
const navegador = await lancarNavegador();
const casos = [];
const caso = (nome, opcoes, fazer) => casos.push({ nome, opcoes, fazer });

/* ---------- Leituras da página ---------- */
const ponto = (app, x, y) => app.page.evaluate(([a, b]) => window.pontoEm(a, b), [x, y]);
const onde = (app, p) => app.page.evaluate((q) => window.ondeEsta(q), p);
const zoom = (app) => app.page.evaluate(() => window.estado.get('zoomLevel'));
const rolagem = (app) => app.page.evaluate(() => [document.querySelector('#book-container').scrollLeft, document.querySelector('#book-container').scrollTop]);
const irPara = async (app, z, x, y) => {
  await app.page.evaluate(([v, a, b]) => window.app.setZoom(v, { clientX: a, clientY: b }), [z, x, y]);
  await esperar(350);
  await assentar(app);
};
const perto = (a, b, tolerancia, oque) => {
  const d = Math.hypot(a.x - b.x, a.y - b.y);
  if (!(d <= tolerancia)) throw new Error(`${oque}: ${d.toFixed(1)} px fora (até ${tolerancia})`);
};
const igual = (a, b, oque) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${oque}: ${JSON.stringify(a)}, esperado ${JSON.stringify(b)}`);
};
const entre = (v, min, max, oque) => {
  if (!(v >= min && v <= max)) throw new Error(`${oque}: ${v}, esperado entre ${min} e ${max}`);
};
/** Nada preso: sem transformação, sem trava de rolagem, sem gesto em andamento */
const emRepouso = async (app) => {
  await esperar(500);
  await assentar(app);
  igual(
    await app.page.evaluate(() => [document.querySelector('#pdf-viewer').style.transform, document.querySelector('#book-container').style.overflow]),
    ['', ''],
    'sobrou estado do gesto',
  );
};

const contínuo = { aparelho: 'celular', documento: 'livro', modo: 'continuous', pagina: 301, zoom: 2 };
const página = { ...contínuo, modo: 'paged' };

/* ---------- Pinça ---------- */
for (const [nome, base] of [['contínuo', contínuo], ['página', página]]) {
  caso(`pinça com arrasto, ${nome}: ponto sob os dedos, sem salto`, base, async (app) => {
    const p = await ponto(app, 195, 400);
    await pinca(app, { de: [195, 400, 100], ate: [235, 340, 180], soltar: false });
    perto(await onde(app, p), { x: 235, y: 340 }, 1, 'durante o gesto');
    await toques(app).enviar('touchEnd', []);
    await emRepouso(app);
    perto(await onde(app, p), { x: 235, y: 340 }, 1, 'depois de soltar');
  });
}

caso('pinça entre duas páginas', contínuo, async (app) => {
  const y = await app.page.evaluate(() => {
    const c = document.querySelector('#book-container');
    const r = document.querySelector('.page-wrapper[data-page="301"]').getBoundingClientRect();
    c.scrollBy({ top: r.bottom - 380, behavior: 'instant' });
    return document.querySelector('.page-wrapper[data-page="301"]').getBoundingClientRect().bottom + 10;
  });
  await assentar(app);
  const cima = await ponto(app, 195, y - 40);
  const baixo = await ponto(app, 195, y + 60);
  const antes = [await onde(app, cima), await onde(app, baixo)];
  await pinca(app, { de: [195, y, 100], ate: [195, y, 160] });
  await emRepouso(app);
  // Os dois lados do vão se afastam na mesma proporção do zoom
  perto(await onde(app, cima), { x: 195, y: y + (antes[0].y - y) * 1.6 }, 1.5, 'página de cima');
  perto(await onde(app, baixo), { x: 195, y: y + (antes[1].y - y) * 1.6 }, 1.5, 'página de baixo');
});

caso('pinça começando na borda da tela', contínuo, async (app) => {
  const p = await ponto(app, 40, 120);
  await pinca(app, { de: [40, 120, 60], ate: [60, 140, 110] });
  await emRepouso(app);
  perto(await onde(app, p), { x: 60, y: 140 }, 1, 'ponto');
});

caso('terceiro dedo não atrapalha; soltar um dedo continua arrastando', contínuo, async (app) => {
  const { enviar } = toques(app);
  const p = await ponto(app, 195, 400);
  await enviar('touchStart', [[145, 400, 1]]);
  await enviar('touchStart', [[145, 400, 1], [245, 400, 2]]);
  for (let i = 1; i <= 8; i++) await enviar('touchMove', [[145 - i * 3, 400, 1], [245 + i * 3, 400, 2]]);
  await enviar('touchStart', [[121, 400, 1], [269, 400, 2], [300, 650, 3]]);
  for (let i = 1; i <= 5; i++) await enviar('touchMove', [[121, 400, 1], [269, 400, 2], [300 - i * 20, 650 - i * 20, 3]]);
  await esperar(60);
  perto(await onde(app, p), { x: 195, y: 400 }, 1, 'com o terceiro dedo');
  await enviar('touchEnd', [[200, 550, 3]]); // no protocolo, os pontos do touchEnd são os que saem
  await enviar('touchEnd', [[269, 400, 2]]);
  await esperar(60);
  perto(await onde(app, p), { x: 195, y: 400 }, 1, 'ao soltar um dos dois');
  for (let i = 1; i <= 10; i++) {
    await enviar('touchMove', [[121 + i * 4, 400 - i * 5, 1]]);
    await esperar(16);
  }
  await esperar(150); // parado antes de soltar: sem deslize
  perto(await onde(app, p), { x: 235, y: 350 }, 1, 'arrastando com o que ficou');
  await enviar('touchEnd', []);
  await emRepouso(app);
  perto(await onde(app, p), { x: 235, y: 350 }, 1, 'no fim');
});

caso('segundo dedo entra com a página já rolando', contínuo, async (app) => {
  const { enviar } = toques(app);
  await enviar('touchStart', [[195, 520]]);
  for (let i = 1; i <= 8; i++) {
    await enviar('touchMove', [[195, 520 - i * 10]]);
    await esperar(16);
  }
  await enviar('touchStart', [[195, 440], [195, 300]]);
  await esperar(50);
  const p = await ponto(app, 195, 370);
  for (let i = 1; i <= 10; i++) {
    await enviar('touchMove', [[195, 440 + i * 5], [195, 300 - i * 5]]);
    await esperar(16);
  }
  await esperar(60);
  perto(await onde(app, p), { x: 195, y: 370 }, 1, 'durante');
  await enviar('touchEnd', []);
  await emRepouso(app);
  perto(await onde(app, p), { x: 195, y: 370 }, 1, 'depois');
});

caso('um dos dedos começa num botão flutuante: a pinça funciona e termina', contínuo, async (app) => {
  const { enviar } = toques(app);
  const hud = await app.page.evaluate(() => {
    const r = document.querySelector('#zoom-hud').getBoundingClientRect();
    return { x: r.left + 20, y: r.top + r.height / 2 };
  });
  const p = await ponto(app, (120 + hud.x) / 2, (300 + hud.y) / 2);
  await enviar('touchStart', [[hud.x, hud.y, 1]]);
  await enviar('touchStart', [[hud.x, hud.y, 1], [120, 300, 2]]);
  for (let i = 1; i <= 8; i++) {
    await enviar('touchMove', [[hud.x + i * 2, hud.y + i * 2, 1], [120 - i * 2, 300 - i * 2, 2]]);
    await esperar(16);
  }
  await enviar('touchEnd', [[104, 284, 2]]); // o da página sai antes
  await enviar('touchEnd', []);
  await emRepouso(app);
  perto(await onde(app, p), { x: (120 + hud.x) / 2, y: (300 + hud.y) / 2 }, 1, 'ponto');
  entre(await zoom(app), 2.05, 3, 'zoom');
});

caso('página trocada por baixo dos dedos: nada fica preso', { ...página, zoom: 1 }, async (app) => {
  const { enviar } = toques(app);
  await enviar('touchStart', [[120, 300, 1]]);
  await enviar('touchStart', [[120, 300, 1], [260, 420, 2]]);
  await enviar('touchMove', [[110, 290, 1], [270, 430, 2]]);
  await app.page.evaluate(() => window.app.goToPage(400));
  await esperar(300);
  for (let i = 1; i <= 4; i++) await enviar('touchMove', [[110 - i * 5, 290, 1], [270 + i * 5, 430, 2]]);
  await enviar('touchEnd', []);
  await emRepouso(app);
  igual(await app.page.evaluate(() => window.estado.get('pageNum')), 400, 'página');
  await tocar(app, [195, 300], 2); // e o próximo toque já vale
  await emRepouso(app);
  entre(await zoom(app), 1, 1, 'duplo toque voltou ao ajuste');
});

caso('touchcancel no meio da pinça', contínuo, async (app) => {
  const p = await ponto(app, 195, 400);
  await pinca(app, { de: [195, 400, 100], ate: [195, 400, 150], soltar: false });
  await toques(app).enviar('touchCancel', []);
  await emRepouso(app);
  perto(await onde(app, p), { x: 195, y: 400 }, 1, 'ponto');
  entre(await zoom(app), 2.9, 3.1, 'zoom');
});

caso('aparelho girado com os dedos na tela', contínuo, async (app) => {
  await pinca(app, { de: [195, 300, 100], ate: [195, 300, 130], soltar: false });
  await app.page.setViewportSize({ width: 844, height: 390 });
  await esperar(500);
  const { enviar } = toques(app);
  for (let i = 1; i <= 6; i++) {
    await enviar('touchMove', [[150 - i * 4, 250], [250 + i * 4, 250]]);
    await esperar(16);
  }
  await enviar('touchEnd', []);
  await emRepouso(app);
  const estado = await app.page.evaluate(() => {
    const c = document.querySelector('#book-container');
    const w = document.querySelector(`.page-wrapper[data-page="${window.estado.get('pageNum')}"]`).getBoundingClientRect();
    return { pagina: window.estado.get('pageNum'), larga: Math.round((w.width / c.clientWidth) * 100) / 100 };
  });
  entre(estado.pagina, 300, 302, 'página');
  // A página ajustada deixa até 32 px de margem na tela deitada
  entre(estado.larga / (await zoom(app)), 0.95, 1, 'largura ajustada à tela nova');
});

caso('além dos limites resiste e volta', { ...página, pagina: 1, zoom: 1 }, async (app) => {
  const largura = () => app.page.evaluate(() => document.querySelector('.page-wrapper').getBoundingClientRect().width / document.querySelector('#book-container').clientWidth);
  await pinca(app, { de: [195, 300, 340], ate: [195, 300, 30], soltar: false });
  entre(await largura(), 0.1, 0.249, 'encolheu com resistência');
  await toques(app).enviar('touchEnd', []);
  await emRepouso(app);
  entre(await zoom(app), 0.25, 0.25, 'zoom mínimo');
  await irPara(app, 6, 195, 300);
  await pinca(app, { de: [195, 300, 60], ate: [195, 300, 340], soltar: false });
  entre(await largura(), 8.01, 10, 'esticou com resistência');
  await toques(app).enviar('touchEnd', []);
  await emRepouso(app);
  entre(await zoom(app), 8, 8, 'zoom máximo');
});

caso('arrastar além da borda volta sozinho', { ...página, pagina: 1, zoom: 1 }, async (app) => {
  const antes = await onde(app, { pagina: '1', fx: 0, fy: 0 });
  await pinca(app, { de: [195, 300, 120], ate: [300, 520, 120], soltar: false });
  const longe = await onde(app, { pagina: '1', fx: 0, fy: 0 });
  entre(longe.y - antes.y, 30, 200, 'puxou com resistência');
  await toques(app).enviar('touchEnd', []);
  await emRepouso(app);
  perto(await onde(app, { pagina: '1', fx: 0, fy: 0 }), antes, 0.5, 'voltou');
});

caso('pinça sobre grifo e com texto selecionado: a seleção continua', { ...página, pagina: 1 }, async (app) => {
  await app.page.evaluate(async () => {
    const { HighlightService } = await import(new URL('src/js/services/highlightService.js', document.baseURI).href);
    const spans = [...document.querySelectorAll('.textLayer > span')].filter((s) => /\w{5}/.test(s.textContent));
    const range = document.createRange();
    range.selectNodeContents(spans[60]);
    HighlightService.createFromSelection(range, 'green');
    getSelection().selectAllChildren(spans[70]);
  });
  const texto = await app.page.evaluate(() => getSelection().toString());
  const g = await app.page.evaluate(() => {
    document.querySelector('.highlight-rect').scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = document.querySelector('.highlight-rect').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await assentar(app);
  await pinca(app, { de: [g.x, g.y, 90], ate: [g.x, g.y, 140] });
  await emRepouso(app);
  igual(await app.page.evaluate(() => getSelection().toString()), texto, 'seleção');
  igual(await app.page.evaluate(() => document.querySelectorAll('dialog[open]').length), 0, 'diálogos abertos');
  const depois = await app.page.evaluate(() => {
    const r = document.querySelector('.highlight-rect').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  perto(depois, g, 1, 'grifo');
});

caso('nenhum quadro em branco ao afastar no contínuo', { ...contínuo, zoom: 1 }, async (app) => {
  await app.page.evaluate(() => window.gravar([{ pagina: '301', fx: 0.5, fy: 0.5 }], { branco: true }));
  await pinca(app, { de: [195, 400, 200], ate: [195, 400, 90], passos: 30 });
  await esperar(800);
  const quadros = await app.page.evaluate(() => window.pararGravacao());
  igual(quadros.filter((q) => q.branco.includes('301')).length, 0, 'quadros com a página lida em branco');
});

/* ---------- Roda, trackpad e Safari ---------- */
const pc = { aparelho: 'computador', documento: 'livro', modo: 'continuous', pagina: 599 };
caso('Ctrl+roda: foco no cursor e zoom proporcional', pc, async (app) => {
  await app.page.mouse.move(520, 300);
  const p = await ponto(app, 520, 300);
  await app.page.keyboard.down('Control');
  for (const dy of [-100, -100, -100, -100, -100]) {
    await app.page.mouse.wheel(0, dy);
    await esperar(40);
  }
  await app.page.keyboard.up('Control');
  await emRepouso(app);
  perto(await onde(app, p), { x: 520, y: 300 }, 1, 'cursor');
  entre(await zoom(app), 1.7, 1.95, 'zoom após 5 estalos rápidos');
});

caso('pinça de trackpad: contínua, com foco no cursor', { ...pc, modo: 'paged', zoom: 1.5 }, async (app) => {
  const p = await ponto(app, 500, 420);
  const passos = await app.page.evaluate(async () => {
    const c = document.querySelector('#book-container');
    const lidos = [];
    for (let i = 0; i < 30; i++) {
      c.dispatchEvent(new WheelEvent('wheel', { deltaY: -2, ctrlKey: true, clientX: 500, clientY: 420, bubbles: true, cancelable: true }));
      await new Promise((r) => requestAnimationFrame(r));
      lidos.push(document.querySelector('.page-wrapper').getBoundingClientRect().width);
    }
    return lidos.slice(1).map((v, i) => v / lidos[i]);
  });
  entre(Math.max(...passos), 1.01, 1.03, 'maior passo');
  igual(passos.filter((v) => v < 1.001).length <= 2, true, 'andou em todos os quadros');
  await emRepouso(app);
  entre(await zoom(app), 1.5 * Math.exp(0.6) - 0.01, 1.5 * Math.exp(0.6) + 0.01, 'zoom');
  perto(await onde(app, p), { x: 500, y: 420 }, 1, 'cursor');
});

caso('gestos do Safari no Mac: seguem a escala, sem somar com a roda', { ...pc, modo: 'paged', zoom: 1.5 }, async (app) => {
  const p = await ponto(app, 500, 420);
  const impedidos = await app.page.evaluate(async () => {
    const c = document.querySelector('#book-container');
    const lancar = (tipo, scale) => {
      const e = Object.assign(new Event(tipo, { bubbles: true, cancelable: true }), { scale, clientX: 500, clientY: 420 });
      c.dispatchEvent(e);
      return e.defaultPrevented;
    };
    const r = [lancar('gesturestart', 1)];
    for (let i = 1; i <= 20; i++) {
      r.push(lancar('gesturechange', 1 + i * 0.05));
      c.dispatchEvent(new WheelEvent('wheel', { deltaY: -3, ctrlKey: true, clientX: 500, clientY: 420, bubbles: true, cancelable: true }));
      await new Promise((ok) => requestAnimationFrame(ok));
    }
    r.push(lancar('gestureend', 2));
    return r.every(Boolean);
  });
  igual(impedidos, true, 'zoom da página do navegador impedido');
  await emRepouso(app);
  entre(await zoom(app), 2.99, 3.01, 'zoom');
  perto(await onde(app, p), { x: 500, y: 420 }, 1, 'cursor');
});

caso('gestos do iPhone: os toques mandam, gesture* não duplica', contínuo, async (app) => {
  await app.page.evaluate(() => {
    const c = document.querySelector('#book-container');
    let base = 0;
    c.addEventListener('touchmove', (e) => {
      if (e.touches.length < 2) return;
      const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      const lancar = (tipo, scale) => c.dispatchEvent(Object.assign(new Event(tipo, { bubbles: true, cancelable: true }), { scale, clientX: 195, clientY: 400 }));
      if (!base) lancar('gesturestart', 1);
      base ||= d;
      lancar('gesturechange', d / base);
    });
  });
  await pinca(app, { de: [195, 400, 100], ate: [195, 400, 150] });
  await emRepouso(app);
  entre(await zoom(app), 2.97, 3.03, 'zoom');
});

/* ---------- Duplo toque ---------- */
caso('duplo toque no texto enquadra a coluna e volta', { aparelho: 'celular', documento: 'colunas' }, async (app) => {
  for (const [x, lado] of [[110, 'esquerda'], [290, 'direita']]) {
    await tocar(app, [x, 300], 2);
    await emRepouso(app);
    const margens = await app.page.evaluate(() => {
      const r = [...document.querySelectorAll('.textLayer > span')].map((s) => s.getBoundingClientRect()).filter((b) => b.width > 30 && b.top > 250 && b.bottom < 350 && b.left > -40 && b.right < innerWidth + 40);
      return [Math.min(...r.map((b) => b.left)), innerWidth - Math.max(...r.map((b) => b.right))];
    });
    entre(margens[0], 2, 22, `margem esquerda, coluna da ${lado}`);
    entre(margens[1], 2, 40, `margem direita, coluna da ${lado}`);
    await tocar(app, [195, 300], 2);
    await emRepouso(app);
    entre(await zoom(app), 1, 1, 'volta');
  }
});

caso('duplo toque em página digitalizada amplia no ponto', { aparelho: 'celular', documento: 'digitalizado' }, async (app) => {
  const p = await ponto(app, 200, 300);
  await tocar(app, [200, 300], 2);
  await emRepouso(app);
  entre(await zoom(app), 2, 2, 'zoom');
  perto(await onde(app, p), { x: 200, y: 300 }, 1, 'ponto');
});

caso('duplo toque no grifo abre a remoção uma vez só', { aparelho: 'celular', documento: 'livro' }, async (app) => {
  const g = await app.page.evaluate(async () => {
    const { HighlightService } = await import(new URL('src/js/services/highlightService.js', document.baseURI).href);
    const { DialogService } = await import(new URL('src/js/ui/dialogs.js', document.baseURI).href);
    const original = DialogService.confirmHighlightDeletion.bind(DialogService);
    window.perguntas = 0;
    DialogService.confirmHighlightDeletion = (...a) => (window.perguntas++, original(...a));
    const span = [...document.querySelectorAll('.textLayer > span')].filter((s) => /\w{6}/.test(s.textContent))[40];
    const range = document.createRange();
    range.selectNodeContents(span);
    HighlightService.createFromSelection(range, 'green');
    const r = document.querySelector('.highlight-rect').getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  });
  await tocar(app, g, 2);
  await esperar(500);
  igual(await app.page.evaluate(() => [window.perguntas, document.querySelectorAll('dialog[open]').length]), [1, 1], 'perguntas e diálogos');
  entre(await zoom(app), 1, 1, 'zoom');
});

caso('duplo clique no computador seleciona a palavra', { aparelho: 'computador', documento: 'livro' }, async (app) => {
  const alvo = await app.page.evaluate(() => {
    const s = [...document.querySelectorAll('.textLayer > span')].filter((x) => /^\w{6,}$/.test(x.textContent.trim()))[20];
    const r = s.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, texto: s.textContent.trim() };
  });
  await app.page.mouse.dblclick(alvo.x, alvo.y);
  await esperar(300);
  igual(await app.page.evaluate(() => getSelection().toString().trim()), alvo.texto, 'seleção');
  entre(await zoom(app), 1, 1, 'zoom');
});

/* ---------- Botões, teclado e menu ---------- */
caso('botões e teclado: foco no centro, degraus e volta', { ...pc, zoom: 1.5 }, async (app) => {
  const centro = await app.page.evaluate(() => {
    const c = document.querySelector('#book-container');
    const r = c.getBoundingClientRect();
    return { x: r.left + c.clientWidth / 2, y: r.top + c.clientHeight / 2 };
  });
  const p = await ponto(app, centro.x, centro.y);
  await app.page.click('#hud-btn-zoom-in');
  await app.page.click('#hud-btn-zoom-in'); // o segundo clique chega no meio da animação
  await emRepouso(app);
  entre(await zoom(app), 2, 2, 'dois cliques a partir de 150%');
  perto(await onde(app, p), centro, 1.5, 'centro');
  await app.page.keyboard.press('Control+-');
  await emRepouso(app);
  entre(await zoom(app), 1.75, 1.75, 'Ctrl −');
  perto(await onde(app, p), centro, 2, 'centro');
  igual(await app.page.textContent('#hud-zoom-text'), '175%', 'número mostrado');
  await app.page.keyboard.press('Control+0');
  await emRepouso(app);
  entre(await zoom(app), 1, 1, 'Ctrl 0');
});

caso('menu: página inteira, tamanho real, porcentagem digitada e Esc', { ...pc, modo: 'continuous' }, async (app) => {
  await app.page.click('#hud-btn-preset');
  await app.page.click('[data-zoom="fit-page"]');
  await emRepouso(app);
  const cabe = await app.page.evaluate(() => document.querySelector('.page-wrapper').getBoundingClientRect().height / document.querySelector('#book-container').clientHeight);
  entre(cabe, 0.85, 1, 'altura da página na tela');
  await app.page.click('#hud-btn-preset');
  await app.page.click('[data-zoom="actual"]');
  await emRepouso(app);
  entre(await app.page.evaluate(() => document.querySelector('.page-wrapper').getBoundingClientRect().width), 575, 577, 'largura de 432 pt em tamanho real');
  await app.page.click('#hud-btn-preset');
  await app.page.fill('#zoom-input', '130');
  await app.page.keyboard.press('Enter');
  await emRepouso(app);
  igual(await app.page.textContent('#hud-zoom-text'), '130%', 'número mostrado');
  const larga = await app.page.evaluate(() => document.querySelector('.page-wrapper').getBoundingClientRect().width / (document.querySelector('#book-container').clientWidth - 32));
  entre(larga, 1.29, 1.31, '130% da largura da tela');
  await app.page.click('#hud-btn-preset');
  await app.page.keyboard.press('Escape');
  igual(await app.page.evaluate(() => [document.querySelector('#zoom-menu').hidden, document.activeElement.id]), [true, 'hud-btn-preset'], 'Esc fecha e devolve o foco');
});

caso('menos movimento: o zoom vai direto', { ...pc, contexto: { reducedMotion: 'reduce' } }, async (app) => {
  igual(
    await app.page.evaluate(() => {
      window.app.setZoom(2);
      return [window.estado.get('zoomLevel'), document.querySelector('#pdf-viewer').style.transform];
    }),
    [2, ''],
    'na mesma hora',
  );
});

/* ---------- Rolagem ---------- */
caso('com zoom, rolar é do navegador e a coluna não escapa', contínuo, async (app) => {
  const antes = await rolagem(app);
  await app.page.evaluate(() => {
    window.impedidos = 0;
    window.addEventListener('touchmove', (e) => (window.impedidos += e.defaultPrevented), { passive: true });
  });
  await arrastar(app, { de: [195, 600], ate: [180, 400] });
  await esperar(300);
  const depois = await rolagem(app);
  entre(depois[1] - antes[1], 150, 1000, 'rolou na vertical');
  entre(Math.abs(depois[0] - antes[0]), 0, 1, 'escapou na horizontal');
  igual(await app.page.evaluate(() => window.impedidos), 0, 'movimentos tomados pelo JS');
});

caso('deslizar vira a página só depois de chegar à borda', página, async (app) => {
  const n = () => app.page.evaluate(() => window.estado.get('pageNum'));
  await app.page.evaluate(() => document.querySelector('#book-container').scrollTo({ left: 100, behavior: 'instant' }));
  await arrastar(app, { de: [300, 400], ate: [200, 405] });
  await emRepouso(app);
  igual(await n(), 301, 'no meio da página só rola');
  await app.page.evaluate(() => document.querySelector('#book-container').scrollTo({ left: 9999, behavior: 'instant' }));
  await arrastar(app, { de: [300, 400], ate: [150, 405] });
  await emRepouso(app);
  igual(await n(), 302, 'na borda vira');
  // Coluna enquadrada pelo duplo toque: sobra pouco dos lados, e um gesto só vira a página
  await irPara(app, 1.2, 195, 300);
  const [coluna] = await rolagem(app);
  await arrastar(app, { de: [330, 400], ate: [120, 405] });
  await emRepouso(app);
  igual(await n(), 303, 'com pouca sobra, um gesto basta');
  entre(Math.abs((await rolagem(app))[0] - coluna), 0, 1, 'mesma coluna na página seguinte');
});

/* ---------- Leitura continua no lugar ---------- */
for (const documento of ['livro', 'misturado']) {
  caso(`girar o aparelho não perde a linha (${documento})`, { aparelho: 'celular', documento, modo: 'continuous', pagina: documento === 'livro' ? 301 : 6 }, async (app) => {
    await app.page.evaluate(() => document.querySelector('#book-container').scrollBy({ top: 200, behavior: 'instant' }));
    await assentar(app);
    const topo = await app.page.evaluate(() => {
      const r = document.querySelector('#book-container').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top };
    });
    const p = await ponto(app, topo.x, topo.y);
    await app.page.setViewportSize({ width: 844, height: 390 });
    await emRepouso(app);
    const y = await app.page.evaluate(() => document.querySelector('#book-container').getBoundingClientRect().top);
    entre(Math.abs((await onde(app, p)).y - y), 0, 1.5, 'linha do topo, deitado');
    await app.page.setViewportSize({ width: 390, height: 844 });
    await emRepouso(app);
    entre(Math.abs((await onde(app, p)).y - topo.y), 0, 2, 'linha do topo, de volta');
  });
}

caso('trocar de modo mantém a página e o trecho', { ...contínuo, zoom: 3 }, async (app) => {
  const p = await ponto(app, 195, 60);
  await app.page.evaluate(() => window.app.toggleReadingMode());
  await emRepouso(app);
  entre(Math.abs((await onde(app, p)).y - 60), 0, 14, 'indo para páginas');
  await app.page.evaluate(() => window.app.toggleReadingMode());
  await emRepouso(app);
  entre(Math.abs((await onde(app, p)).y - 60), 0, 14, 'voltando ao contínuo');
});

caso('páginas giradas e de tamanhos diferentes: foco e texto', { aparelho: 'celular', documento: 'misturado', modo: 'continuous', pagina: 3 }, async (app) => {
  for (const pagina of [3, 5, 7]) {
    await app.page.evaluate((n) => document.querySelector(`.page-wrapper[data-page="${n}"]`).scrollIntoView({ block: 'center', behavior: 'instant' }), pagina);
    await assentar(app);
    const p = await ponto(app, 180, 420);
    await pinca(app, { de: [180, 420, 80], ate: [200, 400, 200] });
    await emRepouso(app);
    perto(await onde(app, p), { x: 200, y: 400 }, 1, `página ${pagina}`);
    await irPara(app, 1, 195, 400);
  }
});

caso('busca: o destaque continua sobre a palavra', { ...pc, pagina: 1 }, async (app) => {
  await app.page.keyboard.press('Control+f');
  await app.page.fill('#doc-search-input', 'capitulo 1');
  await app.page.waitForSelector('.search-hit');
  const erro = () =>
    app.page.evaluate(() => {
      const h = document.querySelector('.search-hit').getBoundingClientRect();
      const s = [...document.querySelectorAll('.page-wrapper[data-page="1"] .textLayer > span')].find((x) => /capitulo 1/.test(x.textContent)).getBoundingClientRect();
      // Posição do destaque dentro do trecho de texto, em fração dele
      return [(h.left - s.left) / s.width, (h.top + h.height / 2 - s.top) / s.height];
    });
  const antes = await erro();
  for (const z of [1.7, 3.3, 0.6]) {
    await irPara(app, z, 700, 200);
    const depois = await erro();
    entre(Math.abs(depois[0] - antes[0]), 0, 0.01, `horizontal em ${z}×`);
    entre(Math.abs(depois[1] - antes[1]), 0, 0.05, `vertical em ${z}×`);
  }
});

caso('leitura em voz alta: o destaque acompanha o zoom', { ...pc, pagina: 1 }, async (app) => {
  await app.page.evaluate(async () => {
    window.fala = (await import(new URL('src/js/services/ttsService.js', document.baseURI).href)).TtsService;
    await window.fala.start({ pageNum: 1 });
  });
  await app.page.waitForSelector('.tts-layer', { state: 'attached' });
  await app.page.evaluate(() => window.fala.pause()); // parada numa frase, para comparar
  await esperar(400);
  const medir = () =>
    app.page.evaluate(() => {
      const w = document.querySelector('.tts-layer').closest('.page-wrapper').getBoundingClientRect();
      const r = document.querySelector('.tts-layer').firstElementChild.getBoundingClientRect();
      return { frase: window.fala.sentenceIdx, x: (r.left - w.left) / w.width, y: (r.top - w.top) / w.height };
    });
  const antes = await medir();
  await irPara(app, 2.4, 700, 200);
  const depois = await medir();
  igual(depois.frase, antes.frase, 'frase');
  entre(Math.abs(depois.x - antes.x) + Math.abs(depois.y - antes.y), 0, 0.001, 'posição na página');
});

caso('zoom salvo na 3.1 abre igual', { aparelho: 'celular', documento: 'livro' }, async (app) => {
  const chave = await app.page.evaluate(() => {
    const k = `${window.estado.get('fileKey')}_prefs`;
    localStorage.setItem(k, JSON.stringify({ fileName: 'livro.pdf', zoomLevel: 1.35, zoomMode: 'fit-width', readingMode: 'paged' }));
    return k;
  });
  await app.page.reload();
  await app.page.waitForFunction(() => document.querySelector('.page-wrapper canvas'));
  const lido = await app.page.evaluate((k) => {
    const c = document.querySelector('#book-container');
    return { razao: document.querySelector('.page-wrapper').getBoundingClientRect().width / (c.clientWidth - 4), hud: document.querySelector('#hud-zoom-text').textContent, salvo: JSON.parse(localStorage.getItem(k)).zoomLevel };
  }, chave);
  entre(lido.razao, 1.345, 1.355, 'largura da página');
  igual([lido.hud, lido.salvo], ['135%', 1.35], 'HUD e valor guardado');
});

/* ---------- Nitidez ---------- */
for (const z of [1, 3, 8]) {
  caso(`nítido na densidade da tela a ${z * 100}%`, { aparelho: 'celular', documento: 'livro', modo: 'paged' }, async (app) => {
    await irPara(app, z, 195, 400);
    const r = await app.page.evaluate(() => {
      const telas = [...document.querySelectorAll('.page-wrapper canvas')].map((t) => t.width / (t.getBoundingClientRect().width * devicePixelRatio));
      return { densidade: Math.max(...telas), maior: Math.max(...[...document.querySelectorAll('canvas')].map((c) => c.width * c.height)) };
    });
    entre(await zoom(app), z, z, 'zoom');
    entre(r.densidade, 0.999, 1.01, 'pontos do canvas por ponto da tela');
    entre(r.maior, 0, 5.3e6, 'maior canvas');
  });
}

/* ---------- Execução ---------- */
let falhas = 0;
let feitos = 0;
for (const { nome, opcoes, fazer } of casos) {
  if (filtro && !nome.includes(filtro)) continue;
  feitos++;
  let app;
  try {
    app = await abrir(navegador, servidor.url, opcoes);
    await fazer(app);
    igual(app.erros, [], 'erros no console');
    console.log(`✓ ${nome}`);
  } catch (err) {
    falhas++;
    console.log(`✗ ${nome}\n    ${String(err.message).split('\n')[0]}`);
  }
  await app?.fechar();
}
console.log(`\n${feitos - falhas} de ${feitos} casos passaram`);
await navegador.close();
servidor.fechar();
process.exitCode = falhas ? 1 : 0;
