/**
 * Copia texto com formatação (itálico, recuo) para editores como Word e Google Docs, e em texto
 * puro para o resto
 * @param {{ text: string, html: string }} content
 * @returns {Promise<boolean>} se copiou
 */
export async function copyRich({ text, html }) {
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      }),
    ]);
    return true;
  } catch (err) {
    // Navegador sem cópia formatada
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (err) {
    console.error('Erro ao copiar:', err);
    return false;
  }
}
