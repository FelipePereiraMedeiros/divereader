/**
 * Serviço de Integração com o Motor PDF.js e Renderização de Páginas
 */

import { appState } from '../state.js';
import { EVENTS, ZOOM_MODES } from '../constants.js';
import { cleanPageLabels, suggestBookData } from './citationService.js';

/**
 * O que cada página montada guarda, fora do DOM:
 * { pageNum, page, width, height, base: { canvas, scale }, detail: { canvas, scale, region } }
 * `width` e `height` são da página do PDF em escala 1; `scale` é em pontos do canvas por ponto do PDF.
 */
const views = new WeakMap();

/** Desenhos em andamento, para cancelar todos ao trocar de página ou de documento */
const activeDrawings = new Set();

/** Tamanho de cada página em escala 1, por documento: evita voltar ao worker a cada mudança de layout */
const pageSizes = new WeakMap();

export const PdfService = {
  /**
   * Inicializa o worker do PDF.js, servido pelo próprio site. O endereço é relativo à página
   * porque o app roda na raiz do repositório, num subcaminho (GitHub Pages) e a partir do build.
   */
  initWorker() {
    if (typeof window !== 'undefined' && window.pdfjsLib) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
        'vendor/pdfjs/pdf.worker.min.js',
        document.baseURI,
      ).href;
    }
  },

  /**
   * Carrega um documento PDF a partir de um ArrayBuffer
   * @param {ArrayBuffer} arrayBuffer
   * @returns {Promise<any>} pdfDoc
   */
  async loadDocument(arrayBuffer) {
    this.initWorker();
    if (!window.pdfjsLib) {
      throw new Error('PDF.js não está carregado no ambiente global.');
    }
    // isEvalSupported: false desliga a compilação de glifos via `new Function`, fechando o
    // vetor da CVE-2024-4367 (execução de código a partir do FontMatrix de uma fonte do PDF)
    // sem precisar trocar a versão do PDF.js. A renderização segue pelo caminho sem eval.
    const loadingTask = window.pdfjsLib.getDocument({ data: arrayBuffer, isEvalSupported: false });
    try {
      return await loadingTask.promise;
    } catch (error) {
      loadingTask.destroy?.(); // encerra o worker criado para o arquivo que não abriu
      throw error;
    }
  },

  /**
   * Calcula a escala apropriada para a página no container (suportando Fit to Width e Fit to Page)
   * @param {Object} viewport Viewport em escala 1.0
   * @param {boolean} forceSingle
   * @param {HTMLElement} container
   * @param {number} zoomLevel
   * @param {string} [zoomMode]
   * @returns {number}
   */
  getScale(viewport, forceSingle, container, zoomLevel = 1.0, zoomMode = null) {
    if (!container) return 1.0 * zoomLevel;
    const containerWidth = container.clientWidth || 800;
    const containerHeight = container.clientHeight || 600;
    const isMobile = typeof window !== 'undefined' && window.innerWidth <= 820;
    const effectiveMode = zoomMode || appState.get('zoomMode') || ZOOM_MODES.FIT_WIDTH;

    // No modo mobile
    if (isMobile && forceSingle) {
      const mobileTargetWidth = containerWidth - (containerWidth < 480 ? 4 : 12);
      const scaleX = mobileTargetWidth / viewport.width;

      if (effectiveMode === ZOOM_MODES.FIT_PAGE) {
        // Enquadra a página inteira na tela útil (ótimo para mangás, quadrinhos e diagramas)
        const mobileTargetHeight = containerHeight - 16;
        const scaleY = mobileTargetHeight / viewport.height;
        return Math.min(scaleX, scaleY) * zoomLevel;
      }

      // FIT_WIDTH padrão: aproveita toda a largura para texto nítido e legível
      return scaleX * zoomLevel;
    }

    const widthTarget = forceSingle
      ? containerWidth - 32
      : containerWidth / 2 - 32;
    const heightTarget = containerHeight - 32;

    const scaleX = widthTarget / viewport.width;
    const scaleY = heightTarget / viewport.height;

    if (effectiveMode === ZOOM_MODES.FIT_WIDTH) {
      // Ajuste à largura confortável: texto com boa leitura contínua
      return scaleX * zoomLevel;
    }

    // FIT_PAGE ou padrão: enquadra a página inteira no campo de visão
    const baseScale = Math.min(scaleX, scaleY) * 0.98;
    return baseScale * zoomLevel;
  },

  /**
   * Desenha uma página, ou parte dela, num canvas novo. Quem chama decide quando ele entra na tela:
   * até lá a imagem anterior continua visível, sem clarão.
   * @param {any} page Instância da página do PDF.js
   * @param {number} scale pontos do canvas por ponto do PDF
   * @param {{ x: number, y: number, width: number, height: number }} [region] em pontos do canvas
   * @returns {{ promise: Promise<HTMLCanvasElement|null>, cancel: Function }} null se foi cancelado
   */
  drawPage(page, scale, region = null) {
    const size = page.getViewport({ scale });
    const { x, y, width, height } = region || { x: 0, y: 0, width: this.wholePixels(size.width), height: this.wholePixels(size.height) };
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    const task = page.render({
      canvasContext: canvas.getContext('2d', { alpha: false }),
      viewport: x || y ? page.getViewport({ scale, offsetX: -x, offsetY: -y }) : size,
    });
    const drawing = { cancel: () => task.cancel?.() };
    activeDrawings.add(drawing);
    drawing.promise = task.promise
      .then(() => canvas)
      .catch((error) => {
        canvas.width = canvas.height = 0;
        if (error?.name !== 'RenderingCancelledException') throw error;
        return null;
      })
      .finally(() => activeDrawings.delete(drawing));
    return drawing;
  },

  /**
   * Arredonda para cima até um número de pontos do canvas que dá pixels inteiros no CSS. Com três
   * pontos por pixel, 1592 seriam 530,67 px, que o navegador não representa exatamente.
   */
  wholePixels(points) {
    const ratio = window.devicePixelRatio || 1;
    const step = Number.isInteger(ratio) ? ratio : 1;
    return Math.ceil(points / step - 1e-6) * step;
  },

  /** Dados da página montada num wrapper */
  viewOf(wrapper) {
    return views.get(wrapper);
  },

  /**
   * Coloca um canvas pronto na página, no lugar do anterior do mesmo tipo. As medidas são múltiplos
   * da largura da página, então ele acompanha qualquer zoom até ser trocado por um mais nítido.
   *
   * No zoom em que foi desenhado, cada ponto do canvas precisa cair num ponto da tela: um centésimo
   * a menos e o navegador arredonda o tamanho para baixo e borra a página toda. Daí a sobra.
   * @param {HTMLElement} wrapper
   * @param {'base'|'detail'} kind a página inteira ou só a região visível, por cima dela
   * @param {{ canvas: HTMLCanvasElement, scale: number, region?: Object }} image
   */
  placeCanvas(wrapper, kind, { canvas, scale, region = null }) {
    const view = views.get(wrapper);
    const measure = (pixels) => `calc(var(--page-w) * var(--zoom) * ${pixels ? (pixels + 0.01) / (view.width * scale) : 0}px)`;
    canvas.className = `page-canvas-${kind}`;
    canvas.style.width = measure(canvas.width);
    canvas.style.height = measure(canvas.height);
    canvas.style.left = measure(region?.x || 0);
    canvas.style.top = measure(region?.y || 0);
    const previous = view[kind];
    view[kind] = { canvas, scale, region };
    const layer = wrapper.querySelector('.canvas-layer');
    if (previous) previous.canvas.replaceWith(canvas);
    else if (kind === 'base') layer.prepend(canvas);
    else layer.append(canvas);
    this.freeCanvas(previous);
  },

  /** Zerar o canvas libera a memória na hora, sem esperar o coletor de lixo (Safari/iOS) */
  freeCanvas(image) {
    if (!image) return;
    image.canvas.remove();
    image.canvas.width = 0;
    image.canvas.height = 0;
  },

  removeDetail(wrapper) {
    const view = views.get(wrapper);
    this.freeCanvas(view?.detail);
    if (view) view.detail = null;
  },

  /**
   * Maior escala em que a página inteira cabe num canvas. O Safari do iPhone recusa telas acima de
   * 16 megapixels e limita a soma delas; o visualizador do PDF.js usa 5 em aparelhos móveis.
   */
  maxPageScale({ width, height }) {
    return Math.min(Math.sqrt(this.maxCanvasPixels() / (width * height)), 16000 / Math.max(width, height));
  },

  maxCanvasPixels() {
    const isMobile = window.innerWidth <= 820 || window.matchMedia?.('(pointer: coarse)').matches;
    return isMobile ? 5 * 1024 * 1024 : 16 * 1024 * 1024;
  },

  /** Pontos do canvas por ponto do PDF para a página ficar na densidade da tela */
  sharpScale(wrapper) {
    const view = views.get(wrapper);
    return view.fit * (appState.get('zoomLevel') || 1) * (window.devicePixelRatio || 1);
  },

  /**
   * Cancela todas as tarefas de renderização pendentes (ao trocar de documento ou redimensionar)
   */
  cancelAllPendingRenders() {
    activeDrawings.forEach((drawing) => drawing.cancel());
    activeDrawings.clear();
  },

  /**
   * Esvazia uma página que saiu de vista e devolve a memória dela: o canvas e as imagens que o
   * PDF.js guarda decodificadas (vários MB por página em livros digitalizados).
   * @param {HTMLElement} wrapper
   */
  releasePageWrapper(wrapper) {
    const pageNum = parseInt(wrapper.dataset.page, 10);
    const view = views.get(wrapper);
    view?.drawing?.cancel();
    if (view) view.base = view.detail = null;
    wrapper.querySelectorAll('canvas').forEach((canvas) => {
      canvas.width = 0;
      canvas.height = 0;
    });
    wrapper.replaceChildren();
    wrapper.dataset.rendered = 'false';
    wrapper.classList.add('page-placeholder');
    appState
      .get('pdfDoc')
      ?.getPage?.(pageNum)
      .then((page) => page.cleanup?.())
      .catch(() => {});
  },

  /** Tamanho da página em escala 1, pedido ao worker só na primeira vez */
  async getPageSize(pdfDoc, pageNum) {
    if (!pageSizes.has(pdfDoc)) pageSizes.set(pdfDoc, new Map());
    const sizes = pageSizes.get(pdfDoc);
    if (!sizes.has(pageNum)) {
      const { width, height } = (await pdfDoc.getPage(pageNum)).getViewport({ scale: 1 });
      sizes.set(pageNum, { width, height });
    }
    return sizes.get(pageNum);
  },

  /**
   * Ajusta o tamanho da página à área de leitura. O wrapper guarda a medida em zoom 1 e o CSS
   * multiplica por --zoom: mudar o zoom é trocar um número, com 6 ou 600 páginas.
   * @param {HTMLElement} wrapper
   * @param {boolean} forceSingle
   * @param {HTMLElement} container
   */
  fitPage(wrapper, forceSingle, container) {
    const view = views.get(wrapper);
    if (!view) return;
    view.fit = this.getScale(view, forceSingle, container, 1);
    wrapper.style.setProperty('--page-w', String(view.width * view.fit));
    wrapper.style.setProperty('--page-h', String(view.height * view.fit));
  },

  /**
   * Constrói placeholder com dimensões exatas da página para layout rápido e scroll virtualizado
   * @param {number} pageNum
   * @param {boolean} forceSingle
   * @param {HTMLElement} container
   * @returns {Promise<HTMLElement>}
   */
  async buildPageWrapperPlaceholder(pageNum, forceSingle, container) {
    const pdfDoc = appState.get('pdfDoc');
    if (!pdfDoc) throw new Error('Nenhum documento PDF aberto.');
    const { width, height } = await this.getPageSize(pdfDoc, pageNum);
    const wrapper = document.createElement('div');
    wrapper.className = 'page-wrapper page-placeholder';
    wrapper.dataset.page = String(pageNum);
    views.set(wrapper, { pageNum, width, height, base: null, detail: null });
    this.fitPage(wrapper, forceSingle, container);
    return wrapper;
  },

  /**
   * Preenche o wrapper DOM com Canvas, TextLayer e Grifos. Só entra no DOM quando a imagem está
   * pronta; até lá fica o aviso de carregamento.
   * @param {HTMLElement} wrapper
   * @param {Function} [onDrawHighlights]
   * @param {number} [scale] pontos do canvas por ponto do PDF; sem isso, a densidade da tela
   * @returns {Promise<boolean>} false se foi cancelado
   */
  async populatePageWrapper(wrapper, onDrawHighlights, scale = null) {
    const view = views.get(wrapper);
    const { pageNum } = view;
    const pdfDoc = appState.get('pdfDoc');
    view.page = await pdfDoc.getPage(pageNum);
    const baseScale = scale || Math.min(this.sharpScale(wrapper), this.maxPageScale(view));
    view.drawing = this.drawPage(view.page, baseScale);
    const canvas = await view.drawing.promise;
    if (!canvas || appState.get('pdfDoc') !== pdfDoc) return false;

    // 1. Imagem da página. O filtro do tema fica na camada, que pode ter dois canvas sobrepostos
    const canvasLayer = document.createElement('div');
    canvasLayer.className = 'canvas-layer';

    // 2. Camada de Grifos (Marca-texto amarelo)
    const highlightLayer = document.createElement('div');
    highlightLayer.className = 'highlight-layer';

    // 3. Camada de Texto Nível PDF.js (Invisível, selecionável)
    const textLayer = document.createElement('div');
    textLayer.className = 'textLayer';

    wrapper.prepend(canvasLayer, highlightLayer, textLayer);
    this.placeCanvas(wrapper, 'base', { canvas, scale: baseScale });
    wrapper.dataset.rendered = 'true';
    wrapper.classList.remove('page-placeholder');
    onDrawHighlights?.(pageNum, highlightLayer);

    await this.fillTextLayer(textLayer, view);
    appState.emit(EVENTS.PAGE_RENDERED, { pageNum, wrapper });
    return true;
  },

  /**
   * Monta o texto selecionável uma vez só, no tamanho atual. Daí em diante o CSS o escala junto com
   * a página: a seleção sobrevive ao zoom e nada é refeito.
   */
  async fillTextLayer(textLayer, { page, fit }) {
    const viewport = page.getViewport({ scale: fit * (appState.get('zoomLevel') || 1) });
    textLayer.style.width = `${viewport.width}px`;
    textLayer.style.height = `${viewport.height}px`;
    textLayer.style.setProperty('--text-w', String(viewport.width));
    const textContent = await page.getTextContent();
    if (typeof window.pdfjsLib?.renderTextLayer !== 'function') {
      this.renderManualTextLayer(textContent, textLayer, viewport);
      return;
    }
    try {
      await window.pdfjsLib.renderTextLayer({ textContent, container: textLayer, viewport, textDivs: [] }).promise;
    } catch (err) {
      this.renderManualTextLayer(textContent, textLayer, viewport);
    }
  },

  /**
   * Constrói o wrapper DOM completo para uma página PDF (Canvas + Highlights + TextLayer)
   * @param {number} pageNum
   * @param {boolean} forceSingle
   * @param {HTMLElement} container
   * @param {Function} [onDrawHighlights]
   * @returns {Promise<HTMLElement>}
   */
  async buildPageWrapper(pageNum, forceSingle, container, onDrawHighlights) {
    const wrapper = await this.buildPageWrapperPlaceholder(pageNum, forceSingle, container);
    await this.populatePageWrapper(wrapper, onDrawHighlights);
    return wrapper;
  },

  /**
   * Renderizador manual de fallback para a TextLayer com alinhamento sub-pixel de baseline
   * @param {Object} textContent
   * @param {HTMLElement} textLayer
   * @param {Object} viewport
   */
  renderManualTextLayer(textContent, textLayer, viewport) {
    if (!window.pdfjsLib?.Util?.transform || !textContent?.items) return;

    textContent.items.forEach((item) => {
      const span = document.createElement('span');
      span.textContent = item.str + (item.hasEOL ? '\n' : '');

      const tx = window.pdfjsLib.Util.transform(viewport.transform, item.transform);
      const fontHeight = Math.hypot(tx[2], tx[3]) || Math.hypot(tx[0], tx[1]) || 12;

      // Compensa a baseline Y do PDF para a caixa superior do span no DOM
      span.style.left = `${tx[4]}px`;
      span.style.top = `${tx[5] - fontHeight * 0.85}px`;
      span.style.fontSize = `${fontHeight}px`;
      span.style.fontFamily = item.fontName || 'sans-serif';

      if (item.width > 0) {
        span.style.width = `${item.width * viewport.scale}px`;
      }

      textLayer.appendChild(span);
    });
  },

  /**
   * O que o PDF informa sobre o livro: numeração das páginas e sugestões para a ficha de citação
   * @param {any} pdfDoc
   * @returns {Promise<{ pageLabels: Array|null, bookSuggestion: Object }>}
   */
  async getBookInfo(pdfDoc) {
    const [labels, metadata] = await Promise.all(
      ['getPageLabels', 'getMetadata'].map(async (name) => {
        try {
          return await pdfDoc[name]?.();
        } catch (err) {
          return null; // metadado danificado não impede a leitura
        }
      }),
    );
    return { pageLabels: cleanPageLabels(labels), bookSuggestion: suggestBookData(metadata?.info) };
  },

  /**
   * Extrai a árvore do sumário (outline/bookmarks) com páginas resolvidas
   * @param {any} pdfDoc
   * @returns {Promise<Array<{ title: string, pageNum: number|null, items: Array }>>}
   */
  async getOutline(pdfDoc) {
    if (!pdfDoc || typeof pdfDoc.getOutline !== 'function') return [];
    try {
      const rawOutline = await pdfDoc.getOutline();
      if (!rawOutline || rawOutline.length === 0) return [];

      const resolveItems = async (items) => {
        const resolved = [];
        for (const item of items) {
          let pageNum = null;
          if (item.dest) {
            try {
              let destRef = item.dest;
              if (typeof destRef === 'string') {
                destRef = await pdfDoc.getDestination(destRef);
              }
              if (Array.isArray(destRef) && destRef.length > 0) {
                const pageIndex = await pdfDoc.getPageIndex(destRef[0]);
                pageNum = pageIndex + 1;
              }
            } catch (err) {
              console.warn('Não foi possível resolver destino:', item.title, err);
            }
          }

          const children = item.items && item.items.length > 0 ? await resolveItems(item.items) : [];
          resolved.push({
            title: item.title,
            pageNum,
            items: children,
          });
        }
        return resolved;
      };

      return await resolveItems(rawOutline);
    } catch (e) {
      console.warn('Erro ao extrair sumário do PDF:', e);
      return [];
    }
  },
};
