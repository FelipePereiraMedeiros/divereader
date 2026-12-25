/**
 * PDFs de teste, gerados na hora e sempre iguais: livro longo, duas colunas, digitalizado, páginas
 * de tamanhos diferentes, giradas e em paisagem. Escreve o formato direto, sem biblioteca.
 */

import { deflateSync } from 'node:zlib';

const PALAVRAS = (
  'leitura margem capitulo argumento texto antigo passagem sentido autor obra estudo nota folha ' +
  'palavra tese exemplo de a o em que com para por entre sobre quando mesmo assim ainda depois ' +
  'historia linguagem metodo critica fonte memoria tempo livro pagina citacao resumo caderno'
).split(' ');

/** Gerador pseudoaleatório com semente (mulberry32) */
export function sorteador(semente) {
  let s = semente >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Linhas de texto numa coluna, com a largura completada pelo espaço entre palavras */
function coluna(rnd, { x, topo, base, largura, corpo }) {
  const entrelinha = corpo * 1.35;
  const porLinha = Math.floor(largura / (corpo * 0.5));
  let saida = `/F1 ${corpo} Tf\n`;
  for (let y = topo; y > base; y -= entrelinha) {
    let linha = '';
    while (linha.length < porLinha - 8) linha += (linha ? ' ' : '') + PALAVRAS[Math.floor(rnd() * PALAVRAS.length)];
    // Largura média da Helvetica: basta para a linha ocupar quase toda a coluna
    const sobra = largura - linha.length * corpo * 0.49;
    const espacos = linha.split(' ').length - 1;
    saida += `${Math.max(-0.5, sobra / espacos).toFixed(2)} Tw 1 0 0 1 ${x} ${y.toFixed(2)} Tm (${linha}) Tj\n`;
  }
  return saida;
}

function paginaDeTexto(rnd, n, { w, h, colunas = 1, corpo = 10.5 }) {
  const margem = Math.round(w * 0.12);
  const vao = 24;
  const util = w - margem * 2;
  const largura = (util - vao * (colunas - 1)) / colunas;
  let c = `BT\n/F1 ${corpo + 5} Tf 1 0 0 1 ${margem} ${h - 50} Tm (Pagina ${n}: titulo do capitulo ${n}) Tj\n`;
  for (let i = 0; i < colunas; i++) {
    c += coluna(rnd, { x: margem + i * (largura + vao), topo: h - 80, base: 60, largura, corpo });
  }
  return `${c}0 Tw /F1 9 Tf 1 0 0 1 ${w / 2} 34 Tm (${n}) Tj\nET`;
}

/** Imagem de página digitalizada: letras de 5×7 pontos ampliadas, com ruído de papel */
function digitalizada(rnd, w, h) {
  const px = Buffer.alloc(w * h);
  for (let i = 0; i < px.length; i++) px[i] = 236 + ((i * 7919) % 13);
  const t = Math.round(w / 420);
  for (let y = Math.round(h * 0.08); y < h * 0.9; y += t * 11) {
    for (let x = Math.round(w * 0.12); x < w * 0.86; x += t * 6) {
      if (rnd() < 0.16) continue;
      const forma = Math.floor(rnd() * 2 ** 31);
      for (let gy = 0; gy < 7; gy++) {
        for (let gx = 0; gx < 5; gx++) {
          if (!((forma >> ((gy * 5 + gx) % 31)) & 1)) continue;
          for (let py = 0; py < t; py++) px.fill(40, (y + gy * t + py) * w + x + gx * t, (y + gy * t + py) * w + x + (gx + 1) * t);
        }
      }
    }
  }
  return px;
}

/**
 * @param {Array<{ w: number, h: number, rotate?: number, texto?: string, imagem?: { w, h, px } }>} paginas
 * @returns {Buffer}
 */
function montar(paginas) {
  const partes = [];
  const inicio = [];
  let tamanho = 0;
  const escrever = (dado) => {
    const b = Buffer.isBuffer(dado) ? dado : Buffer.from(dado, 'latin1');
    partes.push(b);
    tamanho += b.length;
  };
  const objeto = (num, dicionario, fluxo) => {
    inicio[num] = tamanho;
    if (!fluxo) return escrever(`${num} 0 obj\n${dicionario}\nendobj\n`);
    escrever(`${num} 0 obj\n${dicionario.replace(/>>$/, `/Length ${fluxo.length} >>`)}\nstream\n`);
    escrever(fluxo);
    escrever('\nendstream\nendobj\n');
  };
  escrever('%PDF-1.4\n');
  const idPagina = (i) => 4 + i * 3;
  objeto(1, '<< /Type /Catalog /Pages 2 0 R >>');
  objeto(2, `<< /Type /Pages /Count ${paginas.length} /Kids [${paginas.map((_, i) => `${idPagina(i)} 0 R`).join(' ')}] >>`);
  objeto(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  paginas.forEach((p, i) => {
    const id = idPagina(i);
    objeto(
      id,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.w} ${p.h}] /Rotate ${p.rotate || 0} /Contents ${id + 1} 0 R ` +
        `/Resources << /Font << /F1 3 0 R >> ${p.imagem ? `/XObject << /I1 ${id + 2} 0 R >>` : ''} >> >>`,
    );
    objeto(id + 1, '<< /Filter /FlateDecode >>', deflateSync(Buffer.from(p.texto || `q ${p.w} 0 0 ${p.h} 0 0 cm /I1 Do Q`, 'latin1')));
    if (p.imagem) {
      objeto(
        id + 2,
        `<< /Type /XObject /Subtype /Image /Width ${p.imagem.w} /Height ${p.imagem.h} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode >>`,
        deflateSync(p.imagem.px),
      );
    } else {
      objeto(id + 2, '<< >>');
    }
  });
  const total = 4 + paginas.length * 3;
  const xref = tamanho;
  let tabela = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let i = 1; i < total; i++) tabela += `${String(inicio[i]).padStart(10, '0')} 00000 n \n`;
  escrever(`${tabela}trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(partes);
}

const varias = (n, fabricar) => Array.from({ length: n }, (_, i) => fabricar(i + 1));
const texto = (rnd, n, medida) => ({ w: medida.w, h: medida.h, rotate: medida.rotate, texto: paginaDeTexto(rnd, n, medida) });

export const PDFS = {
  /** 600 páginas de 6 × 9 polegadas, uma coluna */
  livro: () => {
    const rnd = sorteador(1);
    return montar(varias(600, (n) => texto(rnd, n, { w: 432, h: 648 })));
  },
  /** A4 em duas colunas, corpo pequeno */
  colunas: () => {
    const rnd = sorteador(2);
    return montar(varias(12, (n) => texto(rnd, n, { w: 595, h: 842, colunas: 2, corpo: 8.5 })));
  },
  /** Digitalização a 300 dpi; na metade das páginas a folha é declarada em pixels (2480 × 3508 pt) */
  digitalizado: () => {
    const rnd = sorteador(3);
    return montar(
      varias(4, (n) => {
        const imagem = { w: 2480, h: 3508, px: digitalizada(rnd, 2480, 3508) };
        return n % 2 ? { w: 595, h: 842, imagem } : { w: 2480, h: 3508, imagem };
      }),
    );
  },
  /** Cada página de um tamanho, algumas giradas */
  misturado: () => {
    const rnd = sorteador(4);
    const medidas = [
      { w: 432, h: 648 },
      { w: 842, h: 595 },
      { w: 595, h: 842, rotate: 90 },
      { w: 300, h: 420, corpo: 8 },
      { w: 595, h: 842, rotate: 270 },
      { w: 1191, h: 842, colunas: 2 },
      { w: 595, h: 842, rotate: 180 },
    ];
    return montar(varias(28, (n) => texto(rnd, n, medidas[(n - 1) % medidas.length])));
  },
  /** Paisagem, como slides */
  paisagem: () => {
    const rnd = sorteador(5);
    return montar(varias(20, (n) => texto(rnd, n, { w: 720, h: 405, corpo: 14 })));
  },
};
