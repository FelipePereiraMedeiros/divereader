/**
 * Versão de cada grifo, síntese ou ficha de livro, para juntar backups de aparelhos diferentes.
 *
 * Cada aparelho tem um identificador e conta as próprias edições: { pc: 3, celular: 1 }. Se uma
 * versão contém tudo o que a outra contém, ela é a mais recente, sem depender do relógio de
 * nenhum aparelho. Se cada uma tem algo que a outra não tem, as duas mudaram em separado.
 *
 * Dados gravados antes da 3.1 não têm essa contagem. A versão deles é uma etiqueta do conteúdo,
 * que continua no registro quando ele é editado: assim um backup antigo é reconhecido como a
 * versão de onde a edição partiu.
 *
 * Um grifo novo leva também uma marca com o próprio id (n:…). Sem ela, dois grifos do mesmo trecho,
 * um de cada aparelho, teriam contagens parecidas e um passaria por versão antiga do outro.
 */

/** Sem o prefixo do app para não ir em backup nenhum: dois aparelhos não podem ter o mesmo */
const DEVICE_KEY = 'divereader_aparelho';
let sessionDeviceId = null;

const randomId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function deviceId() {
  try {
    const saved = localStorage.getItem(DEVICE_KEY);
    if (saved) return saved;
  } catch (e) {}
  sessionDeviceId ??= randomId();
  try {
    localStorage.setItem(DEVICE_KEY, sessionDeviceId);
  } catch (e) {} // armazenamento cheio: vale enquanto a página estiver aberta
  return sessionDeviceId;
}

/**
 * Passa a contar como outro aparelho. Usado ao desfazer uma importação: edições feitas antes e
 * depois de desfazer são ramos diferentes e não podem parecer uma sequência.
 */
export function renewDeviceId() {
  sessionDeviceId = randomId();
  try {
    localStorage.setItem(DEVICE_KEY, sessionDeviceId);
  } catch (e) {}
}

/** Resumo curto de um texto (cyrb53): distingue conteúdos, não serve para segurança */
export function hashText(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** O que conta como edição de um grifo, em forma comparável */
export const highlightContent = (h) =>
  JSON.stringify([
    (h.text || '').trim(),
    h.note || '',
    h.color || 'yellow',
    (h.rects || []).map((r) => [r.x, r.y, r.width, r.height]),
  ]);

/** Texto de uma síntese, guardada como texto (até a 2.0) ou como objeto */
export const noteContent = (note) => (typeof note === 'string' ? note : note?.content || '').trim();

/**
 * @param {{ v?: Object }|string} item registro guardado
 * @param {string} content conteúdo dele, na forma comparável
 */
export const versionOf = (item, content) => item?.v || { [`c:${hashText(content)}`]: 1 };

/** Versão depois de mais uma edição neste aparelho */
export function nextVersion(version = {}) {
  const id = deviceId();
  return { ...version, [id]: (version[id] || 0) + 1 };
}

/** A versão que contém as duas */
export function joinVersions(a, b) {
  const joined = { ...a };
  for (const [id, count] of Object.entries(b)) joined[id] = Math.max(joined[id] || 0, count);
  return joined;
}

/** @returns {'equal'|'ahead'|'behind'|'apart'} situação de `a` em relação a `b` */
export function compareVersions(a, b) {
  const hasAll = (x, y) => Object.entries(y).every(([id, count]) => (x[id] || 0) >= count);
  const ahead = hasAll(a, b);
  const behind = hasAll(b, a);
  if (ahead && behind) return 'equal';
  if (ahead) return 'ahead';
  return behind ? 'behind' : 'apart';
}
