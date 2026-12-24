/**
 * Modelo de Anotação Manual / Síntese de Página
 */

export class PageSynthesis {
  /**
   * @param {Object} params
   * @param {number} params.pageNum
   * @param {string} [params.content='']
   * @param {string} [params.updatedAt]
   * @param {Object} [params.v] Versão para juntar backups (ver version.js)
   */
  constructor({
    pageNum,
    content = '',
    updatedAt = new Date().toISOString(),
    v,
  }) {
    this.pageNum = Number(pageNum);
    this.content = content;
    this.updatedAt = updatedAt;
    this.v = v;
  }

  /**
   * Retorna o conteúdo textual da síntese para interoperabilidade
   * @returns {string}
   */
  toString() {
    return this.content;
  }

  toJSON() {
    return {
      pageNum: this.pageNum,
      content: this.content,
      updatedAt: this.updatedAt,
      ...(this.v && { v: this.v }),
    };
  }

  static fromJSON(data) {
    if (!data) return null;
    if (typeof data === 'string') {
      return new PageSynthesis({ pageNum: 0, content: data });
    }
    return new PageSynthesis(data);
  }
}
