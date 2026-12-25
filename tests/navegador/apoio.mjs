/** Servidor, navegador e toques para os testes que precisam de um navegador de verdade */

import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { PDFS } from './pdfs.mjs';

const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/json' };

/** O Playwright não é dependência do projeto: usa o que estiver instalado na máquina */
export function carregarPlaywright() {
  const locais = [process.cwd()];
  try {
    locais.push(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim());
  } catch (err) {
    // sem npm global: fica só com a pasta do projeto
  }
  for (const local of locais) {
    try {
      return createRequire(join(local, 'x.js'))('playwright');
    } catch (err) {
      // tenta o próximo local
    }
  }
  throw new Error('Playwright não encontrado. Instale com "npm install -g playwright" e "npx playwright install chromium".');
}

/** Com as barras de rolagem de sempre: o Playwright as esconde e a largura útil deixa de bater */
export const lancarNavegador = () => carregarPlaywright().chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });

/** Serve uma pasta; com raízes diferentes dá para medir duas versões do app */
export async function servir(raiz) {
  const servidor = createServer((req, res) => {
    const caminho = join(raiz, normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    const arquivo = existsSync(caminho) && statSync(caminho).isDirectory() ? join(caminho, 'index.html') : caminho;
    if (!arquivo.startsWith(raiz) || !existsSync(arquivo)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TIPOS[extname(arquivo)] || 'application/octet-stream', 'cache-control': 'no-store' });
    return createReadStream(arquivo).pipe(res);
  });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  return { url: `http://localhost:${servidor.address().port}/`, fechar: () => servidor.close() };
}

export const APARELHOS = {
  celular: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  celularPequeno: { viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  celularGrande: { viewport: { width: 430, height: 932 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  celularDeitado: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  tablet: { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  computador: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  computadorDenso: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 },
};

const arquivos = new Map();
const pdf = (nome) => {
  if (!arquivos.has(nome)) arquivos.set(nome, PDFS[nome]());
  return arquivos.get(nome);
};

export const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Abre o app com um PDF, num modo e página dados
 * @param {{ aparelho: string, documento: string, modo?: 'paged'|'continuous', pagina?: number, zoom?: number, lentidao?: number }} opcoes
 */
export async function abrir(navegador, url, { aparelho, documento, modo = 'paged', pagina = 1, zoom = 1, lentidao = 1, contexto = {} }) {
  const ctx = await navegador.newContext({ ...APARELHOS[aparelho], ...contexto });
  const page = await ctx.newPage();
  const erros = [];
  page.on('pageerror', (e) => erros.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' || (m.type() === 'warning' && /Erro/.test(m.text()))) erros.push(m.text());
  });
  await page.addInitScript(gravador);
  await page.goto(url);
  await page.waitForFunction(() => window.app?.renderPages && document.querySelector('#file-input'));
  await page.evaluate(async () => {
    const { appState } = await import(new URL('src/js/state.js', document.baseURI).href);
    window.estado = appState;
  });
  await page.setInputFiles('#file-input', { name: `${documento}.pdf`, mimeType: 'application/pdf', buffer: pdf(documento) });
  await page.waitForFunction(() => window.estado.get('pdfDoc') && !window.estado.get('isRendering'), null, { timeout: 120000 });
  if (modo === 'continuous') {
    await page.evaluate(() => window.app.toggleReadingMode());
    await page.waitForFunction((n) => document.querySelectorAll('.page-wrapper').length === n, await page.evaluate(() => window.estado.get('totalPages')), { timeout: 120000 });
  }
  const cdp = await ctx.newCDPSession(page);
  const app = { page, cdp, ctx, erros, fechar: () => ctx.close() };
  await assentar(app);
  if (pagina > 1) {
    await page.evaluate((p) => {
      document.querySelector('#book-container').style.scrollBehavior = 'auto';
      return window.app.goToPage(p, false);
    }, pagina);
    await page.evaluate((p) => document.querySelector(`.page-wrapper[data-page="${p}"]`)?.scrollIntoView({ behavior: 'instant', block: 'start' }), pagina);
    await assentar(app);
  }
  if (zoom !== 1) {
    await page.evaluate((z) => window.app.setZoom(z), zoom);
    await assentar(app);
  }
  if (lentidao > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: lentidao });
  return app;
}

/** Espera o desenho terminar: nada mudando nas páginas por 250 ms */
export async function assentar({ page }, limite = 30000) {
  await page.evaluate(
    (max) =>
      new Promise((resolver) => {
        const inicio = performance.now();
        let ultimo = '';
        let desde = inicio;
        const olhar = () => {
          const agora = performance.now();
          const c = document.querySelector('#book-container');
          const v = document.querySelector('#pdf-viewer');
          const estado = `${[...v.querySelectorAll('canvas')].map((x) => `${x.width}x${x.height}`)}|${v.getBoundingClientRect().width}|${c.scrollTop}|${c.scrollLeft}|${v.querySelectorAll('.textLayer > span').length}|${window.estado.get('isRendering')}|${window.desenhando}`;
          if (estado !== ultimo || window.desenhando) {
            ultimo = estado;
            desde = agora;
          }
          if (agora - desde > 250 || agora - inicio > max) resolver();
          else setTimeout(olhar, 40);
        };
        olhar();
      }),
    limite,
  );
}

/**
 * Roda na página, antes do app. A cada quadro já pintado guarda onde está o ponto do documento que
 * estava sob os dedos e se as páginas visíveis têm imagem.
 */
function gravador() {
  window.dedos = null;
  const guardar = (e) => {
    const t = [...e.touches];
    if (t.length >= 2) window.dedos = { x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 };
    window.quantosDedos = t.length;
  };
  ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach((tipo) => window.addEventListener(tipo, guardar, { capture: true, passive: true }));

  // Conta desenhos do PDF.js em andamento, para saber quando a página ficou nítida
  window.desenhando = 0;
  document.addEventListener('DOMContentLoaded', () => {
    const original = window.pdfjsLib?.getDocument;
    if (!original) return;
    let trocado = false;
    window.pdfjsLib = { ...window.pdfjsLib };
    window.pdfjsLib.getDocument = (...args) => {
      const tarefa = original(...args);
      tarefa.promise.then(async (doc) => {
        if (trocado) return;
        trocado = true;
        const proto = Object.getPrototypeOf(await doc.getPage(1));
        const render = proto.render;
        proto.render = function (...a) {
          const t = render.apply(this, a);
          window.desenhando++;
          t.promise.catch(() => {}).finally(() => window.desenhando--);
          return t;
        };
      }).catch(() => {});
      return tarefa;
    };
  });

  window.pontoEm = (x, y) => {
    const paginas = [...document.querySelectorAll('.page-wrapper')];
    let melhor = null;
    let menor = Infinity;
    for (const p of paginas) {
      const r = p.getBoundingClientRect();
      const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      if (d < menor) {
        menor = d;
        melhor = { pagina: p.dataset.page, fx: (x - r.left) / r.width, fy: (y - r.top) / r.height };
      }
      if (!d) break;
    }
    return melhor;
  };
  window.ondeEsta = ({ pagina, fx, fy }) => {
    const r = document.querySelector(`.page-wrapper[data-page="${pagina}"]`)?.getBoundingClientRect();
    return r && { x: r.left + fx * r.width, y: r.top + fy * r.height, w: r.width };
  };
  const amostra = document.createElement('canvas');
  amostra.width = amostra.height = 24;
  /** A parte visível de cada página tem tinta? Uma página de texto em branco é um clarão. */
  window.emBranco = () => {
    const c = document.querySelector('#book-container').getBoundingClientRect();
    const ctx = amostra.getContext('2d', { willReadFrequently: true });
    return [...document.querySelectorAll('.page-wrapper')].filter((p) => {
      const r = p.getBoundingClientRect();
      const alto = Math.min(r.bottom, c.bottom) - Math.max(r.top, c.top);
      const largo = Math.min(r.right, c.right) - Math.max(r.left, c.left);
      if (alto < 40 || largo < 40) return false;
      const telas = [...p.querySelectorAll('canvas')].filter((x) => x.width > 0);
      return !telas.some((tela) => {
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, 24, 24);
        ctx.drawImage(tela, 0, 0, 24, 24);
        const d = ctx.getImageData(0, 0, 24, 24).data;
        for (let i = 0; i < d.length; i += 4) if (d[i] < 225) return true;
        return false;
      });
    }).map((p) => p.dataset.page);
  };

  window.gravar = (pontos, { branco = false } = {}) => {
    const quadros = [];
    let ligado = true;
    const canal = new MessageChannel();
    let doQuadro;
    canal.port1.onmessage = () => {
      quadros.push({
        ...doQuadro,
        pontos: pontos.map((p) => window.ondeEsta(p)),
        hud: document.querySelector('#hud-zoom-text')?.textContent,
        branco: branco ? window.emBranco() : [],
      });
    };
    const passo = (t) => {
      if (!ligado) return;
      doQuadro = { t, agora: performance.now(), dedos: window.dedos && { ...window.dedos }, n: window.quantosDedos };
      canal.port2.postMessage(0); // corre depois da pintura deste quadro
      requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
    window.pararGravacao = () => {
      ligado = false;
      return quadros;
    };
  };
}

/** Dedos na tela, pelo protocolo do navegador: passam pelo mesmo caminho de um toque real */
export function toques({ cdp }) {
  /** Cada ponto é [x, y] ou [x, y, id]; sem id, vale a ordem */
  const enviar = (type, pontos) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pontos.map(([x, y, id], i) => ({ x, y, id: id ?? i })) });
  return { enviar };
}

const mistura = (a, b, t) => a + (b - a) * t;

/**
 * Pinça com dois dedos, do centro e abertura iniciais aos finais
 * @param {{ de: [number, number, number], ate: [number, number, number], passos?: number, angulo?: number, soltar?: boolean }} gesto
 *   `de` e `ate`: x e y do centro e distância entre os dedos
 */
export async function pinca(app, { de, ate, passos = 24, angulo = 0.9, soltar = true, intervalo = 16 }) {
  const { enviar } = toques(app);
  const dedos = (t) => {
    const [x, y, d] = de.map((v, i) => mistura(v, ate[i], t));
    const dx = (Math.cos(angulo) * d) / 2;
    const dy = (Math.sin(angulo) * d) / 2;
    return [[x - dx, y - dy], [x + dx, y + dy]];
  };
  const [a, b] = dedos(0);
  await enviar('touchStart', [a]);
  await enviar('touchStart', [a, b]);
  for (let i = 1; i <= passos; i++) {
    const antes = Date.now();
    await enviar('touchMove', dedos(i / passos));
    await esperar(Math.max(0, intervalo - (Date.now() - antes)));
  }
  await esperar(60);
  if (soltar) await enviar('touchEnd', []);
}

export async function arrastar(app, { de, ate, passos = 12, intervalo = 16 }) {
  const { enviar } = toques(app);
  await enviar('touchStart', [de]);
  for (let i = 1; i <= passos; i++) {
    await enviar('touchMove', [[mistura(de[0], ate[0], i / passos), mistura(de[1], ate[1], i / passos)]]);
    await esperar(intervalo);
  }
  await enviar('touchEnd', []);
}

export async function tocar(app, [x, y], vezes = 1) {
  const { enviar } = toques(app);
  for (let i = 0; i < vezes; i++) {
    if (i) await esperar(90);
    await enviar('touchStart', [[x, y]]);
    await esperar(30);
    await enviar('touchEnd', []);
  }
}
