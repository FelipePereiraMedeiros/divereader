/**
 * Modelo de Grifo (Highlight)
 */

export class Highlight {
  /**
   * @param {Object} params
   * @param {string} [params.id]
   * @param {number} params.pageNum
   * @param {string} params.text
   * @param {Array<{x: number, y: number, width: number, height: number}>} params.rects
   * @param {string} [params.color='yellow']
   * @param {string} [params.note='']
   * @param {string} [params.createdAt]
   * @param {string} [params.updatedAt]
   * @param {Object} [params.v] Versão para juntar backups (ver version.js)
   */
  constructor({
    id = `hl_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    pageNum,
    text = '',
    rects = [],
    color = 'yellow',
    note = '',
    tags = [],
    createdAt = new Date().toISOString(),
    updatedAt = new Date().toISOString(),
    v,
  }) {
    this.id = id;
    this.pageNum = Number(pageNum);
    this.text = text.trim();
    this.rects = Array.isArray(rects) ? rects : [];
    this.color = color;
    this.note = note;
    this.tags = Array.isArray(tags) ? tags : [];
    this.createdAt = createdAt;
    this.updatedAt = updatedAt;
    this.v = v;
  }

  /**
   * Verifica se um ponto percentual (px, py) colide com algum dos retângulos deste grifo
   * @param {number} px
   * @param {number} py
   * @param {number} [tolerance=0]
   * @returns {boolean}
   */
  containsPoint(px, py, tolerance = 0) {
    return this.rects.some(
      (r) =>
        px >= r.x - tolerance &&
        px <= r.x + r.width + tolerance &&
        py >= r.y - tolerance &&
        py <= r.y + r.height + tolerance,
    );
  }

  /**
   * Serializa o grifo para persistência
   */
  toJSON() {
    return {
      id: this.id,
      pageNum: this.pageNum,
      text: this.text,
      rects: this.rects,
      color: this.color,
      note: this.note,
      tags: this.tags,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
      ...(this.v && { v: this.v }),
    };
  }

  /**
   * Cria instância a partir de dados salvos
   * @param {Object} data
   * @returns {Highlight}
   */
  static fromJSON(data) {
    return new Highlight(data);
  }
}
