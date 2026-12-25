/**
 * Uso sorteado: milhares de ações misturadas, com conferência depois de cada uma. A mesma semente
 * repete a mesma sequência.
 *
 *   node tests/navegador/sorteio.mjs [pasta do app] [semente] [passos] [aparelho] [documento]
 */

import { resolve } from 'node:path';
import { abrir, arrastar, assentar, esperar, lancarNavegador, pinca, servir, tocar, toques } from './apoio.mjs';
import { sorteador } from './pdfs.mjs';

const [pasta = '.', semente = '1', passos = '500', aparelho = 'celular', documento = 'livro'] = process.argv.slice(2);
const rnd = sorteador(Number(semente));
const entre = (a, b) => a + (b - a) * rnd();
const inteiro = (a, b) => Math.floor(entre(a, b + 1));
const um = (lista) => lista[inteiro(0, lista.length - 1)];

const servidor = await servir(resolve(pasta));
const navegador = await lancarNavegador();
const app = await abrir(navegador, servidor.url, { aparelho, documento, modo: um(['paged', 'continuous']), pagina: 1 });
const { page } = app;
const temToque = !aparelho.startsWith('computador');
const historico = [];
// Últimos toques recebidos pela página, para entender uma falha
await page.evaluate(() => {
  window.recebidos = [];
  ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach((tipo) =>
    window.addEventListener(tipo, (e) => {
      window.recebidos.push(`${tipo.slice(5)} ${[...e.touches].map((t) => `${t.identifier}@${Math.round(t.clientX)},${Math.round(t.clientY)}`).join(' ')} em ${e.target.id || e.target.className || e.target.tagName}`);
      if (window.recebidos.length > 40) window.recebidos.shift();
    }, { capture: true, passive: true }),
  );
});
let tela = page.viewportSize();

const area = () =>
  page.evaluate(() => {
    const r = document.querySelector('#book-container').getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  });
const lugar = async (margem = 60) => {
  const a = await area();
  return [entre(a.x + margem, a.x + a.w - margem), entre(a.y + margem, a.y + a.h - margem - 60)];
};
const clicar = (seletor) => page.evaluate((s) => document.querySelector(s)?.click(), seletor);

const acoes = {
  async pinca() {
    const [x, y] = await lugar();
    const d = entre(60, 200);
    const fim = { de: [x, y, d], ate: [x + entre(-60, 60), y + entre(-90, 90), Math.max(26, d * Math.exp(entre(-1.1, 1.1)))] };
    await pinca(app, { ...fim, passos: inteiro(3, 14), intervalo: inteiro(4, 20), angulo: entre(0, 3) });
  },
  async pincaComplicada() {
    const { enviar } = toques(app);
    const [x, y] = await lugar(100);
    await enviar('touchStart', [[x - 40, y, 1]]);
    await enviar('touchStart', [[x - 40, y, 1], [x + 40, y, 2]]);
    const s = entre(-3, 7);
    for (let i = 1; i <= 6; i++) await enviar('touchMove', [[x - 40 - i * s, y + i * 2, 1], [x + 40 + i * s, y + i * 2, 2]]);
    const dedos = [[x - 40 - 6 * s, y + 12, 1], [x + 40 + 6 * s, y + 12, 2]];
    const fim = um(['cancela', 'solta um', 'terceiro']);
    if (fim === 'cancela') return enviar('touchCancel', []);
    if (fim === 'terceiro') {
      await enviar('touchStart', [...dedos, [x, y + 80, 3]]);
      for (let i = 1; i <= 4; i++) await enviar('touchMove', [...dedos.map(([a, b, id]) => [a, b + i * 4, id]), [x + i * 9, y + 80, 3]]);
      return enviar('touchEnd', []);
    }
    const sai = um([0, 1]);
    await enviar('touchEnd', [dedos[sai]]);
    const [a, b, id] = dedos[1 - sai];
    const vx = entre(-9, 9);
    for (let i = 1; i <= 8; i++) {
      await enviar('touchMove', [[a + i * vx, b - i * 6, id]]);
      await esperar(10);
    }
    return enviar('touchEnd', []);
  },
  async rolar() {
    const [x, y] = await lugar(70);
    await arrastar(app, { de: [x, y], ate: [x + entre(-20, 20), y + entre(-250, 250)], passos: inteiro(3, 10), intervalo: 8 });
  },
  async deslizar() {
    const [, y] = await lugar();
    const a = await area();
    const [p, q] = um([[0.8, 0.2], [0.2, 0.8]]);
    await arrastar(app, { de: [a.x + a.w * p, y], ate: [a.x + a.w * q, y + entre(-15, 15)], passos: 6, intervalo: 8 });
  },
  duploToque: async () => tocar(app, await lugar(), 2),
  async roda() {
    await page.mouse.move(...(await lugar()));
    await page.keyboard.down('Control');
    for (let i = inteiro(1, 6), dy = um([-100, 100, -120, 53]); i > 0; i--) {
      await page.mouse.wheel(0, dy);
      await esperar(inteiro(0, 90));
    }
    await page.keyboard.up('Control');
  },
  async rodaSolta() {
    await page.mouse.move(...(await lugar()));
    for (let i = inteiro(1, 5); i > 0; i--) await page.mouse.wheel(entre(-30, 30), entre(-300, 300));
  },
  async trackpad() {
    await page.evaluate(
      async ([[x, y], n, dy, safari]) => {
        const c = document.querySelector('#book-container');
        const lancar = (tipo, scale) => c.dispatchEvent(Object.assign(new Event(tipo, { bubbles: true, cancelable: true }), { scale, clientX: x, clientY: y }));
        if (safari) lancar('gesturestart', 1);
        for (let i = 1; i <= n; i++) {
          if (safari) lancar('gesturechange', Math.exp((-dy * i) / 100));
          else c.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, ctrlKey: true, clientX: x + i, clientY: y, bubbles: true, cancelable: true }));
          await new Promise((r) => requestAnimationFrame(r));
        }
        if (safari) lancar('gestureend', 1);
      },
      [await lugar(), inteiro(2, 20), entre(-6, 6), rnd() < 0.4],
    );
  },
  async botoes() {
    for (let i = inteiro(1, 4), b = um(['#hud-btn-zoom-in', '#hud-btn-zoom-out']); i > 0; i--) {
      await clicar(b);
      await esperar(inteiro(0, 120));
    }
  },
  teclado: () => page.keyboard.press(um(['Control+=', 'Control+-', 'Control+0'])),
  async menu() {
    await clicar('#hud-btn-preset');
    const escolha = um(['fit-width', 'fit-page', 'actual', 'numero']);
    if (escolha !== 'numero') return clicar(`#zoom-menu [data-zoom="${escolha}"]`);
    await page.evaluate((v) => {
      document.querySelector('#zoom-input').value = v;
      document.querySelector('#zoom-form').requestSubmit();
    }, um(['5', '80', '137', '333,5', '1200', 'abc', '']));
    return page.evaluate(() => document.querySelector('#zoom-menu').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  },
  modo: () => page.evaluate(() => window.app.toggleReadingMode()),
  virar: () => page.evaluate((lado) => (lado ? window.app.onNextPage() : window.app.onPrevPage()), rnd() < 0.6),
  irAPagina: () => page.evaluate((f) => window.app.goToPage(Math.max(1, Math.ceil(f * window.estado.get('totalPages')))), rnd()),
  async girar() {
    tela = temToque ? { width: tela.height, height: tela.width } : { width: inteiro(700, 1500), height: inteiro(500, 950) };
    await page.setViewportSize(tela);
  },
  async busca() {
    if (await page.evaluate(() => document.querySelector('#search-panel').hidden)) {
      await clicar('#btn-search');
      await page.fill('#doc-search-input', um(['texto', 'capitulo', 'zzz']));
      await page.keyboard.press('Enter');
    } else if (rnd() < 0.5) await clicar('#btn-search-next');
    else await clicar('#btn-search-close');
  },
  grifar: () =>
    page.evaluate(async (f) => {
      const { HighlightService } = await import(new URL('src/js/services/highlightService.js', document.baseURI).href);
      const spans = [...document.querySelectorAll('.textLayer > span')].filter((s) => /\w{5}/.test(s.textContent));
      if (!spans.length) return;
      const range = document.createRange();
      range.selectNodeContents(spans[Math.floor(f * spans.length)]);
      HighlightService.createFromSelection(range, 'green');
    }, rnd()),
  tema: () => clicar('#btn-theme-cycle'),
};
const soToque = ['pinca', 'pincaComplicada', 'rolar', 'deslizar', 'duploToque'];
const pesos = { pinca: 8, pincaComplicada: 5, rolar: 5, deslizar: 3, duploToque: 4, roda: 4, rodaSolta: 2, trackpad: 4, botoes: 4, teclado: 3, menu: 2, modo: 2, virar: 3, irAPagina: 2, girar: 2, busca: 2, grifar: 1, tema: 0.5 };
const urna = Object.entries(pesos).filter(([nome]) => temToque || !soToque.includes(nome));
const total = urna.reduce((s, [, p]) => s + p, 0);
const sortearAcao = () => {
  let alvo = rnd() * total;
  return urna.find(([, p]) => (alvo -= p) < 0)?.[0] || urna[0][0];
};

/** Tudo que precisa ser verdade com o leitor parado */
const conferir = (completo) =>
  page.evaluate(async (tudo) => {
    const { PdfService } = await import(new URL('src/js/services/pdfService.js', document.baseURI).href);
    const { ZoomView } = await import(new URL('src/js/ui/zoomView.js', document.baseURI).href);
    const problemas = [];
    const exigir = (ok, texto) => ok || problemas.push(texto);
    const c = document.querySelector('#book-container');
    const v = document.querySelector('#pdf-viewer');
    // Espera gesto, animação e desenho terminarem
    for (let i = 0; i < 400 && (ZoomView.session || window.estado.get('isRendering') || window.app.layoutChange().any); i++) await new Promise((r) => setTimeout(r, 15));
    exigir(!ZoomView.session, 'gesto preso');
    exigir(!v.style.transform && !c.style.overflow && !v.classList.contains('is-zooming'), `sobrou do gesto: ${v.style.transform} ${c.style.overflow}`);

    const z = window.estado.get('zoomLevel');
    exigir(z >= 0.25 && z <= 8, `zoom fora dos limites: ${z}`);
    const area = c.getBoundingClientRect();
    const visiveis = [...v.querySelectorAll('.page-wrapper')].filter((w) => {
      const r = w.getBoundingClientRect();
      return Math.min(r.right, area.right) - Math.max(r.left, area.left) > 8 && Math.min(r.bottom, area.bottom) - Math.max(r.top, area.top) > 8;
    });
    // Lado a lado, sob a página mais baixa sobra um vão que também é do documento
    const folha = v.getBoundingClientRect();
    const noVao = v.children.length === 2 && folha.left < area.right - 8 && folha.right > area.left + 8 && folha.top < area.bottom - 8 && folha.bottom > area.top + 8;
    exigir(visiveis.length || noVao, 'nenhuma página na tela');

    const n = window.estado.get('pageNum');
    const atual = v.querySelector(`.page-wrapper[data-page="${n}"]`);
    exigir(atual, `página atual ${n} não está montada`);
    if (atual) {
      const largura = atual.getBoundingClientRect().width;
      const dados = PdfService.viewOf(atual);
      const single = window.estado.isSinglePageMode();
      const cheia = PdfService.getScale(dados, single, c, 1, 'fit-width') * dados.width;
      const real = (largura / cheia) * 100;
      const hud = document.querySelector('#hud-zoom-text').textContent;
      if (/%/.test(hud)) exigir(Math.abs(parseInt(hud, 10) - real) <= 1 + real * 0.03, `HUD ${hud}, real ${real.toFixed(1)}%`);
      else exigir(z === 1, `HUD "${hud}" com zoom ${z}`);
    }
    const salvo = JSON.parse(localStorage.getItem(`${window.estado.get('fileKey')}_prefs`) || '{}');
    exigir(salvo.zoomLevel === z && salvo.zoomMode === window.estado.get('zoomMode'), `preferência salva ${salvo.zoomLevel}/${salvo.zoomMode}, atual ${z}/${window.estado.get('zoomMode')}`);
    visiveis.forEach((w) => {
      const t = w.querySelector('.textLayer')?.getBoundingClientRect();
      const r = w.getBoundingClientRect();
      if (t) exigir(Math.abs(t.width - r.width) < 1 && Math.abs(t.height - r.height) < 1 && Math.abs(t.left - r.left) < 1, `texto desalinhado na página ${w.dataset.page}: ${JSON.stringify([t, r])} ${w.getAttribute("style")} ${w.querySelector(".textLayer").getAttribute("style")}`);
    });
    if (tudo) {
      const telas = [...document.querySelectorAll('.page-wrapper canvas')];
      const megapixels = telas.reduce((s, t) => s + t.width * t.height, 0) / 1e6;
      exigir(megapixels < (innerWidth <= 820 || matchMedia('(pointer: coarse)').matches ? 60 : 160), `${megapixels.toFixed(0)} megapixels de canvas`);
      exigir(!window.emBranco().length, `página em branco: ${window.emBranco()}`);
      const x = area.left + c.clientWidth / 2;
      const y = area.top + c.clientHeight / 2;
      const noCentro = telas.map((t) => [t, t.getBoundingClientRect()]).filter(([, r]) => r.left < x && r.right > x && r.top < y && r.bottom > y);
      if (noCentro.length) {
        const densidade = Math.max(...noCentro.map(([t, r]) => t.width / (r.width * devicePixelRatio)));
        exigir(densidade > 0.995, `borrado: densidade ${densidade.toFixed(3)}`);
      }
    }
    return { problemas, resumo: `${window.estado.get("readingMode")} ${window.estado.get("zoomMode")} p${n} z${z} área ${c.clientWidth}×${c.clientHeight}, janela ${innerWidth}×${innerHeight}` };
  }, completo);

let falhou = false;
for (let i = 1; i <= Number(passos) && !falhou; i++) {
  const nome = sortearAcao();
  historico.push(nome);
  let resultado;
  try {
    await acoes[nome]();
    if (rnd() < 0.3) continue; // a próxima ação chega sem esperar esta terminar
    const completo = i % 12 === 0;
    if (completo) await assentar(app);
    resultado = await conferir(completo);
    if (resultado.problemas.length) {
      // Pode ter sido fotografado no meio de um ajuste: confere de novo com calma
      await esperar(600);
      await assentar(app);
      resultado = await conferir(completo);
    }
  } catch (err) {
    resultado = { problemas: [`o roteiro parou: ${String(err).split('\n')[0]}`] };
  }
  const problemas = [...resultado.problemas, ...app.erros.splice(0)];
  if (problemas.length) {
    falhou = true;
    console.log(`✗ semente ${semente}, ${aparelho}, ${documento}, passo ${i}: ${problemas.join('; ')}\n  ${resultado.resumo}\n  últimas ações: ${historico.slice(-8).join(' → ')}`);
    if (temToque) console.log(`  ${(await page.evaluate(() => window.recebidos)).join('\n  ')}`);
    await page.screenshot({ path: process.env.FOTO || '/tmp/sorteio.png' }).catch(() => {});
  }
}
if (!falhou) console.log(`✓ semente ${semente}, ${aparelho}, ${documento}: ${passos} passos`);
await navegador.close();
servidor.fechar();
process.exitCode = falhou ? 1 : 0;
