/**
 * Mede o zoom num navegador de verdade: erro do ponto sob os dedos, salto ao soltar, clarão, tempo
 * por quadro, tempo até ficar nítido, nitidez e memória.
 *
 *   node tests/navegador/medir.mjs [pasta do app] [saida.json] [filtro]
 */

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { abrir, arrastar, assentar, esperar, lancarNavegador, pinca, servir, tocar } from './apoio.mjs';

const raiz = resolve(process.argv[2] || '.');
const saida = process.argv[3];
const filtro = process.argv[4] || '';
const servidor = await servir(raiz);
const navegador = await lancarNavegador();
const resultados = {};

const distancia = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const p95 = (v) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * 0.95))] ?? 0;
const n1 = (v) => Math.round(v * 10) / 10;

async function medida(nome, fazer) {
  if (filtro && !nome.includes(filtro)) return;
  const inicio = Date.now();
  try {
    resultados[nome] = await fazer();
  } catch (err) {
    resultados[nome] = { falhou: String(err).slice(0, 300) };
  }
  console.log(nome, JSON.stringify(resultados[nome]), `(${Math.round((Date.now() - inicio) / 1000)} s)`);
}

/** Trabalho da linha principal por quadro, entre dois instantes, pelo rastreamento do navegador */
async function rastrear(app, fazer) {
  const eventos = [];
  app.cdp.on('Tracing.dataCollected', ({ value }) => eventos.push(...value));
  await app.cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['toplevel', 'devtools.timeline', 'disabled-by-default-devtools.timeline'] } });
  await fazer();
  const fim = new Promise((r) => app.cdp.once('Tracing.tracingComplete', r));
  await app.cdp.send('Tracing.end');
  await fim;
  app.cdp.removeAllListeners('Tracing.dataCollected');
  const principal = eventos.find((e) => e.name === 'thread_name' && e.args?.name === 'CrRendererMain' && eventos.some((x) => x.name === 'FireAnimationFrame' && x.pid === e.pid && x.tid === e.tid));
  const na = (e) => principal && e.pid === principal.pid && e.tid === principal.tid;
  const tarefas = eventos.filter((e) => na(e) && e.ph === 'X' && e.name === 'RunTask').sort((a, b) => a.ts - b.ts);
  const quadros = eventos.filter((e) => na(e) && e.name === 'FireAnimationFrame').map((e) => e.ts).sort((a, b) => a - b);
  const marcos = quadros.filter((t, i) => !i || t - quadros[i - 1] > 4000);
  // Sem GPU, o navegador copia cada canvas para o compositor a cada quadro ("Commit"). Numa máquina
  // com GPU essa cópia não existe: os dois números saem separados.
  const copias = eventos.filter((e) => na(e) && e.ph === 'X' && e.name === 'Commit');
  const entre = (lista, a, b) => lista.reduce((soma, x) => soma + (x.ts + x.dur > a && x.ts + x.dur <= b ? x.dur : 0), 0) / 1000;
  return marcos.slice(1).map((t, i) => {
    const total = entre(tarefas, marcos[i], t);
    return { total, app: Math.max(0, total - entre(copias, marcos[i], t)) };
  });
}

/** Leva a página dada para o meio da tela, deslocada, com folga para arrastar em todas as direções */
const centralizar = (app, pagina) =>
  app.page.evaluate((p) => {
    const c = document.querySelector('#book-container');
    const w = document.querySelector(`.page-wrapper[data-page="${p}"]`);
    const a = c.getBoundingClientRect();
    const b = w.getBoundingClientRect();
    c.scrollTo({ left: c.scrollLeft + b.left + b.width * 0.5 - a.left - a.width / 2, top: c.scrollTop + b.top + b.height * 0.45 - a.top - a.height / 2, behavior: 'instant' });
  }, pagina);

/** Uma pinça gravada quadro a quadro */
async function pincaGravada(app, gesto, { branco = true, depois = 1500 } = {}) {
  const { page } = app;
  const tamanho = page.viewportSize();
  const alvo = await page.evaluate(
    ([x, y, w, h]) => {
      const pontos = [window.pontoEm(x, y), window.pontoEm(w * 0.2, h * 0.3), window.pontoEm(w * 0.8, h * 0.3), window.pontoEm(w * 0.5, h * 0.75)];
      window.dedos = null;
      return pontos;
    },
    [gesto.de[0], gesto.de[1], tamanho.width, tamanho.height],
  );
  await page.evaluate(([p, b]) => window.gravar(p, { branco: b }), [alvo, branco]);
  await pinca(app, gesto);
  await esperar(depois);
  await assentar(app);
  const quadros = await page.evaluate(() => window.pararGravacao());
  const durante = quadros.filter((q) => q.n === 2 && q.dedos && q.pontos[0]);
  const ultimo = durante.at(-1);
  const posteriores = quadros.slice(quadros.indexOf(ultimo) + 1);
  const visiveis = (q) => q.pontos.map((p, i) => [p, ultimo.pontos[i]]).filter(([, u]) => u && u.x > 0 && u.x < tamanho.width && u.y > 0 && u.y < tamanho.height);
  return {
    erroDurante: n1(Math.max(...durante.map((q) => distancia(q.pontos[0], q.dedos)))),
    erroFinal: n1(distancia(quadros.at(-1).pontos[0], ultimo.dedos)),
    salto: n1(Math.max(0, ...posteriores.flatMap((q) => visiveis(q).map(([p, u]) => (p ? distancia(p, u) : 999))))),
    quadrosEmBranco: posteriores.filter((q) => q.branco.length).length + durante.filter((q) => q.branco.length).length,
    msEmBranco: Math.round(quadros.reduce((s, q, i) => s + (q.branco.length && i ? q.t - quadros[i - 1].t : 0), 0)),
    quadros: durante.length,
  };
}

/* ---------- 1. Ponto focal e salto, em todos os modos, no início, meio e fim ---------- */
for (const [modo, aparelho] of [['paged', 'celular'], ['continuous', 'celular'], ['paged', 'tablet'], ['continuous', 'tablet']]) {
  for (const pagina of [1, 301, 599]) {
    const nome = `foco/${modo === 'paged' ? (aparelho === 'tablet' ? 'duas-páginas' : 'página') : `contínuo-${aparelho}`}/p${pagina}`;
    await medida(nome, async () => {
      const app = await abrir(navegador, servidor.url, { aparelho, documento: 'livro', modo, pagina, zoom: 2 });
      const { width: w, height: h } = app.page.viewportSize();
      await centralizar(app, pagina);
      await assentar(app);
      const abrindo = await pincaGravada(app, { de: [w * 0.5, h * 0.45, 110], ate: [w * 0.5 + 45, h * 0.45 - 70, 190] });
      const fechando = await pincaGravada(app, { de: [w * 0.45, h * 0.5, 190], ate: [w * 0.45 - 30, h * 0.5 + 50, 120] });
      await app.fechar();
      const pior = {};
      Object.keys(abrindo).forEach((k) => (pior[k] = Math.max(abrindo[k], fechando[k])));
      return { ...pior, erros: app.erros.length };
    });
  }
}

/* ---------- 2. Tempo por quadro ---------- */
for (const [modo, lentidao, afastando] of [['paged', 1], ['continuous', 1], ['continuous', 1, true], ['paged', 4], ['continuous', 4], ['continuous', 4, true], ['continuous', 6]]) {
  await medida(`quadro/${modo}/cpu${lentidao}x${afastando ? '/afastando' : ''}`, async () => {
    const app = await abrir(navegador, servidor.url, { aparelho: 'celular', documento: 'livro', modo, pagina: 301, zoom: 1.5, lentidao });
    await centralizar(app, 301);
    await assentar(app);
    const tempos = await rastrear(app, async () => {
      const passos = 60;
      await app.page.evaluate(() => {
        const passo = () => (window.rodando ? requestAnimationFrame(passo) : 0);
        window.rodando = true;
        requestAnimationFrame(passo);
      });
      if (afastando) await pinca(app, { de: [215, 370, 240], ate: [195, 400, 80], passos, soltar: false });
      else await pinca(app, { de: [195, 400, 100], ate: [215, 370, 240], passos, soltar: false });
      await app.page.evaluate(() => (window.rodando = false));
    });
    await app.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await app.fechar();
    const app95 = tempos.map((t) => t.app);
    const total = tempos.map((t) => t.total);
    return { p95: n1(p95(app95)), max: n1(Math.max(...app95)), p95ComCopiaDoCanvas: n1(p95(total)), quadros: tempos.length };
  });
}

/* ---------- 3. Até ficar nítido, e quão nítido ---------- */
const nitidez = (app) =>
  app.page.evaluate(() => {
    // Densidade real no centro da tela: pontos do canvas por ponto da tela
    const c = document.querySelector('#book-container').getBoundingClientRect();
    const x = c.left + c.width / 2;
    const y = c.top + c.height / 2;
    const telas = [...document.querySelectorAll('.page-wrapper canvas')].map((t) => ({ t, r: t.getBoundingClientRect() })).filter(({ r }) => r.left <= x && r.right >= x && r.top <= y && r.bottom >= y);
    return Math.round(Math.max(0, ...telas.map(({ t, r }) => t.width / (r.width * devicePixelRatio))) * 1000) / 1000;
  });

for (const [documento, aparelho, zoom, lentidao] of [
  ['livro', 'celular', 1, 1],
  ['livro', 'celular', 2, 1],
  ['livro', 'celular', 4, 1],
  ['livro', 'celular', 4, 4],
  ['livro', 'computadorDenso', 4, 1],
  ['digitalizado', 'celular', 4, 1],
  ['digitalizado', 'celular', 4, 4],
]) {
  await medida(`nítido/${documento}/${aparelho}/${zoom}x/cpu${lentidao}x`, async () => {
    const app = await abrir(navegador, servidor.url, { aparelho, documento, modo: 'continuous', lentidao });
    if (zoom !== 1) {
      await app.page.evaluate((z) => {
        window.inicioDoZoom = performance.now();
        window.app.setZoom(z, { clientX: innerWidth / 2, clientY: innerHeight / 2 });
      }, zoom);
    }
    const ms = await app.page.evaluate(
      (z) =>
        new Promise((r) => {
          const inicio = window.inicioDoZoom || performance.now();
          let quieto = 0;
          const ver = () => {
            quieto = window.desenhando || Math.abs(window.estado.get('zoomLevel') - z) > 0.001 ? 0 : quieto || performance.now();
            if (quieto && performance.now() - quieto > 400) r(Math.round(quieto - inicio));
            else setTimeout(ver, 8);
          };
          ver();
        }),
      zoom,
    );
    const densidade = await nitidez(app);
    const pixels = await app.page.evaluate(() => [...document.querySelectorAll('.page-wrapper canvas')].reduce((s, c) => s + c.width * c.height, 0));
    await app.fechar();
    return { ms: zoom === 1 ? 0 : ms, densidade, megapixels: n1(pixels / 1e6) };
  });
}

/** Compara o centro da tela com o mesmo trecho desenhado direto pelo PDF.js, ponto a ponto */
async function compararComReferencia(app) {
  await app.page.addStyleTag({ content: '#toast-container,#pomodoro-container,#discreet-indicator{display:none!important}.canvas-layer,.page-wrapper canvas{filter:none!important;transition:none!important}' });
  await esperar(400);
  const { height } = app.page.viewportSize();
  const lado = 160;
  const meio = await app.page.evaluate(() => {
    const r = document.querySelector('.page-wrapper').getBoundingClientRect();
    return (Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2;
  });
  const clip = { x: Math.round(meio - lado / 2), y: Math.round(height / 2 - lado / 2), width: lado, height: lado };
  const foto = (await app.page.screenshot({ clip })).toString('base64');
  return app.page.evaluate(
    async ([dados, { x, y }, tamanho]) => {
      const wrapper = [...document.querySelectorAll('.page-wrapper')].find((w) => {
        const r = w.getBoundingClientRect();
        return r.top < y && r.bottom > y + tamanho && r.left < x && r.right > x + tamanho;
      });
      const r = wrapper.getBoundingClientRect();
      const pagina = await window.estado.get('pdfDoc').getPage(Number(wrapper.dataset.page));
      const escala = (r.width / pagina.getViewport({ scale: 1 }).width) * devicePixelRatio;
      const n = tamanho * devicePixelRatio;
      const folga = 4;
      const ref = document.createElement('canvas');
      ref.width = ref.height = n + folga * 2;
      const ox = Math.round((x - r.left) * devicePixelRatio) - folga;
      const oy = Math.round((y - r.top) * devicePixelRatio) - folga;
      await pagina.render({ canvasContext: ref.getContext('2d', { alpha: false }), viewport: pagina.getViewport({ scale: escala, offsetX: -ox, offsetY: -oy }) }).promise;
      const cinza = (d) => Float32Array.from({ length: d.length / 4 }, (_, i) => d[i * 4]);
      const a = cinza(ref.getContext('2d').getImageData(0, 0, ref.width, ref.height).data);
      const tela = document.createElement('canvas');
      tela.width = tela.height = n;
      const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${dados}`)).blob());
      tela.getContext('2d').drawImage(img, 0, 0);
      const b = cinza(tela.getContext('2d').getImageData(0, 0, n, n).data);
      const m = n + folga * 2;
      let melhor = { erro: Infinity };
      for (let dy = 0; dy <= folga * 2; dy++) {
        for (let dx = 0; dx <= folga * 2; dx++) {
          let erro = 0;
          for (let j = 0; j < n; j += 2) for (let i = 0; i < n; i += 2) erro += Math.abs(a[(j + dy) * m + i + dx] - b[j * n + i]);
          if (erro < melhor.erro) melhor = { erro, dx, dy };
        }
      }
      // Contraste entre pontos vizinhos: cai quando a imagem está borrada
      const { dx, dy } = melhor;
      let nitA = 0;
      let nitB = 0;
      for (let j = 0; j < n; j++) {
        for (let i = 1; i < n; i++) {
          nitA += (a[(j + dy) * m + i + dx] - a[(j + dy) * m + i + dx - 1]) ** 2;
          nitB += (b[j * n + i] - b[j * n + i - 1]) ** 2;
        }
      }
      return { diferencaMedia: Math.round((melhor.erro / (n * n / 4)) * 100) / 100, nitidezRelativa: Math.round((nitB / nitA) * 1000) / 1000 };
    },
    [foto, clip, lado],
  );
}

for (const [aparelho, documento, zoom] of [['celular', 'livro', 1], ['celular', 'livro', 2.37], ['celular', 'livro', 4], ['celular', 'livro', 8], ['celularPequeno', 'colunas', 3.1], ['computador', 'livro', 1.5], ['computadorDenso', 'colunas', 4], ['celular', 'digitalizado', 4]]) {
  await medida(`imagem/${documento}/${aparelho}/${zoom}x`, async () => {
    const app = await abrir(navegador, servidor.url, { aparelho, documento, modo: 'paged' });
    await app.page.evaluate((z) => window.app.setZoom(z, { clientX: innerWidth / 2, clientY: innerHeight / 2 }), zoom);
    await esperar(400);
    await assentar(app);
    const zoomReal = await app.page.evaluate(() => window.estado.get('zoomLevel'));
    const r = await compararComReferencia(app);
    await app.fechar();
    return { zoomReal, ...r };
  });
}

/* ---------- 4. Memória após 100 gestos ---------- */
await medida('memória/100-gestos', async () => {
  const app = await abrir(navegador, servidor.url, { aparelho: 'celular', documento: 'livro', modo: 'continuous', pagina: 300 });
  const ler = async () => {
    await assentar(app);
    await app.cdp.send('HeapProfiler.collectGarbage');
    const { usedSize } = await app.cdp.send('Runtime.getHeapUsage');
    const { nodes } = await app.cdp.send('Memory.getDOMCounters');
    const pixels = await app.page.evaluate(() => [...document.querySelectorAll('canvas')].reduce((s, c) => s + c.width * c.height, 0));
    return { heapMB: n1(usedSize / 1e6), nodes, canvasMP: n1(pixels / 1e6) };
  };
  const leituras = [await ler()];
  for (let i = 0; i < 100; i++) {
    const abre = i % 2 === 0;
    await pinca(app, { de: [195, 400, abre ? 90 : 220], ate: [200, 390, abre ? 220 : 90], passos: 6, intervalo: 8 });
    await esperar(120);
    if (i % 25 === 24) leituras.push(await ler());
  }
  await app.fechar();
  return { leituras, erros: app.erros.length };
});

/* ---------- 5. Roda e trackpad ---------- */
await medida('roda/ctrl-roda', async () => {
  const app = await abrir(navegador, servidor.url, { aparelho: 'computador', documento: 'livro', modo: 'continuous', pagina: 301 });
  const zoom = () => app.page.evaluate(() => window.estado.get('zoomLevel'));
  await app.page.mouse.move(700, 420);
  const antes = await app.page.evaluate(() => window.pontoEm(700, 420));
  await app.page.keyboard.down('Control');
  for (let i = 0; i < 4; i++) {
    await app.page.mouse.wheel(0, -100);
    await esperar(130);
  }
  await app.page.keyboard.up('Control');
  await esperar(500);
  await assentar(app);
  const onde = await app.page.evaluate((p) => window.ondeEsta(p), antes);
  const erroRoda = n1(distancia(onde, { x: 700, y: 420 }));
  const zoomRoda = await zoom();
  await app.fechar();
  return { erroFoco: erroRoda, zoomApos4: zoomRoda, erros: app.erros.length };
});

await medida('roda/trackpad', async () => {
  const app = await abrir(navegador, servidor.url, { aparelho: 'computador', documento: 'livro', modo: 'paged', pagina: 301, zoom: 1.5 });
  await app.page.mouse.move(500, 420);
  // Pinça de trackpad: ctrlKey sem a tecla, muitos deltas pequenos. 40 × −2,5 devem dar e¹ ≈ 2,72×
  const valores = await app.page.evaluate(async () => {
    const c = document.querySelector('#book-container');
    const lidos = [];
    const largura = () => document.querySelector('.page-wrapper').getBoundingClientRect().width;
    const inicio = largura();
    for (let i = 0; i < 40; i++) {
      c.dispatchEvent(new WheelEvent('wheel', { deltaY: -2.5, ctrlKey: true, clientX: 500, clientY: 420, bubbles: true, cancelable: true }));
      await new Promise((r) => requestAnimationFrame(r));
      lidos.push(largura() / inicio);
    }
    await new Promise((r) => setTimeout(r, 800));
    lidos.push(largura() / inicio);
    return lidos;
  });
  const passos = valores.slice(1).map((v, i) => v / valores[i]);
  await app.fechar();
  return { fatorFinal: Math.round(valores.at(-1) * 1000) / 1000, maiorPasso: Math.round(Math.max(...passos) * 1000) / 1000, quadrosParados: passos.slice(0, 38).filter((p) => Math.abs(p - 1) < 1e-4).length };
});

/* ---------- 6. Custo de um zoom em 600 páginas ---------- */
await medida('custo/600-páginas', async () => {
  const app = await abrir(navegador, servidor.url, { aparelho: 'celular', documento: 'livro', modo: 'continuous', pagina: 300 });
  const r = await app.page.evaluate(async () => {
    const doc = window.estado.get('pdfDoc');
    let chamadas = 0;
    const original = doc.getPage.bind(doc);
    doc.getPage = (n) => {
      chamadas++;
      return original(n);
    };
    const t = performance.now();
    window.app.setZoom(1.5, { clientX: 195, clientY: 400 });
    const larguras = () => document.querySelector('.page-wrapper[data-page="600"]').getBoundingClientRect().width;
    const antes = larguras();
    let ultimo = antes;
    let mudou = t;
    while (performance.now() - t < 1500) {
      await new Promise((ok) => setTimeout(ok, 10));
      if (larguras() !== ultimo) {
        ultimo = larguras();
        mudou = performance.now();
      }
    }
    return { getPage: chamadas, msAteAUltimaPagina: Math.round(mudou - t) };
  });
  await app.fechar();
  return r;
});

/* ---------- 7. Duplo toque sobre texto, grifo e inércia ---------- */
await medida('duplo-toque/texto', async () => {
  const app = await abrir(navegador, servidor.url, { aparelho: 'celular', documento: 'colunas', modo: 'paged' });
  await tocar(app, [120, 300], 2);
  await esperar(500);
  await assentar(app);
  const dentro = await app.page.evaluate(() => {
    const r = [...document.querySelectorAll('.textLayer > span')].map((s) => s.getBoundingClientRect()).filter((b) => b.width > 40 && b.left < innerWidth / 2 && b.top > 60 && b.bottom < innerHeight - 100);
    return { zoom: window.estado.get('zoomLevel'), esquerda: Math.min(...r.map((b) => b.left)), direita: Math.max(...r.map((b) => b.right)) };
  });
  await tocar(app, [120, 300], 2);
  await esperar(500);
  await assentar(app);
  const volta = await app.page.evaluate(() => window.estado.get('zoomLevel'));
  await app.fechar();
  return { zoom: n1(dentro.zoom), colunaDe: n1(dentro.esquerda), colunaAte: n1(dentro.direita), volta: n1(volta) };
});

await medida('rolagem/zoom-2x', async () => {
  // A inércia é do navegador e só existe se ele fizer a rolagem: basta o app não impedir o toque.
  // (O toque simulado pelo Chromium não gera inércia em página nenhuma, então ela não é medida.)
  const app = await abrir(navegador, servidor.url, { aparelho: 'celular', documento: 'livro', modo: 'continuous', pagina: 300, zoom: 2 });
  await app.page.evaluate(() => {
    window.impedidos = 0;
    window.addEventListener('touchmove', (e) => (window.impedidos += e.defaultPrevented ? 1 : 0), { passive: true });
  });
  const onde = () => app.page.evaluate(() => [document.querySelector('#book-container').scrollLeft, document.querySelector('#book-container').scrollTop]);
  await centralizar(app, 300);
  const antes = await onde();
  await arrastar(app, { de: [195, 600], ate: [180, 400] });
  await esperar(300);
  const depois = await onde();
  const impedidos = await app.page.evaluate(() => window.impedidos);
  await app.fechar();
  return { rolouNaVertical: depois[1] - antes[1], escapouNaHorizontal: depois[0] - antes[0], movimentosTomadosPeloJS: impedidos };
});

/* ---------- 8. Botões: foco no centro ---------- */
await medida('botões/foco', async () => {
  const piores = {};
  for (const modo of ['paged', 'continuous']) {
    const app = await abrir(navegador, servidor.url, { aparelho: 'computador', documento: 'livro', modo, pagina: 599, zoom: 1.5 });
    await centralizar(app, 599);
    await assentar(app);
    const c = await app.page.evaluate(() => {
      const el = document.querySelector('#book-container');
      const r = el.getBoundingClientRect();
      const centro = { x: r.left + el.clientWidth / 2, y: r.top + el.clientHeight / 2 };
      return { centro, ponto: window.pontoEm(centro.x, centro.y) };
    });
    for (let i = 0; i < 3; i++) {
      await app.page.click('#hud-btn-zoom-in');
      await esperar(400);
      await assentar(app);
    }
    const onde = await app.page.evaluate((p) => window.ondeEsta(p), c.ponto);
    piores[modo] = n1(distancia(onde, c.centro));
    await app.fechar();
  }
  return piores;
});

/* ---------- 9. Grifo e texto alinhados depois de vários zooms ---------- */
await medida('alinhamento/grifo-texto', async () => {
  let pior = 0;
  for (const documento of ['livro', 'misturado']) {
    const app = await abrir(navegador, servidor.url, { aparelho: 'celular', documento, modo: 'continuous', pagina: documento === 'livro' ? 1 : 3 });
    for (const zoom of [1, 1.37, 2.61, 4, 0.7]) {
      await app.page.evaluate((z) => window.app.setZoom(z), zoom);
      await esperar(400);
      await assentar(app);
      const erro = await app.page.evaluate(async (pagina) => {
        const { HighlightService } = await import(new URL('src/js/services/highlightService.js', document.baseURI).href);
        const w = document.querySelector(`.page-wrapper[data-page="${pagina}"]`);
        const span = [...w.querySelectorAll('.textLayer > span')].find((x) => /\w{6}/.test(x.textContent));
        if (!w.querySelector('.highlight-rect')) {
          const range = document.createRange();
          range.selectNodeContents(span);
          HighlightService.createFromSelection(range, 'yellow');
        }
        const g = w.querySelector('.highlight-rect').getBoundingClientRect();
        const t = span.getBoundingClientRect();
        // Compara o grifo com o texto que ele cobre: a posição relativa não pode mudar com o zoom
        const agora = [(g.left - t.left) / t.width, (g.right - t.left) / t.width, (g.top - t.top) / t.height, (g.bottom - t.top) / t.height];
        window.noPrimeiroZoom ??= agora;
        return Math.max(...agora.map((v, i) => Math.abs(v - window.noPrimeiroZoom[i]) * (i < 2 ? t.width : t.height)));
      }, documento === 'livro' ? 1 : 3);
      pior = Math.max(pior, erro);
    }
    await app.fechar();
  }
  return { piorPx: Math.round(pior * 100) / 100 };
});

await navegador.close();
servidor.fechar();
if (saida) writeFileSync(saida, JSON.stringify(resultados, null, 1));
