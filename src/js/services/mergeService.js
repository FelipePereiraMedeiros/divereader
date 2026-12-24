/**
 * Junta um backup aos dados deste aparelho.
 *
 * Aqui só se calcula o que gravar e o resumo para a pessoa conferir; quem grava é o Storage. As
 * regras, por grifo e por síntese de página:
 *
 *  - o que só existe num lado permanece;
 *  - se um lado já contém as edições do outro, fica o mais recente (ver models/version.js);
 *  - se os dois mudaram em separado, ou se são dados antigos em que não dá para saber, os dois
 *    textos ficam no mesmo campo;
 *  - grifo apagado num lado sai do outro, a não ser que lá ele tenha sido editado depois.
 *
 * O resultado é o mesmo nos dois sentidos, então dois aparelhos que trocam backups se igualam.
 * O conteúdo do arquivo não é confiável: nada passa sem ser conferido pelas funções clean….
 */

import { READING_MODES, STORAGE_PREFIX, THEMES, ZOOM_LIMITS, ZOOM_MODES } from '../constants.js';
import { cleanBookData } from './citationService.js';
import { compareVersions, hashText, highlightContent, joinVersions, noteContent, versionOf } from '../models/version.js';

const COLORS = ['yellow', 'green', 'pink', 'blue', 'purple'];
/** Formato dos ids do app; nomes como "constructor" confundiriam os objetos usados como mapa */
const isSafeId = (id) => /^[A-Za-z0-9][\w.:-]{0,79}$/.test(id) && !(id in {});

// ---------------------------------------------------------------------------
// Conferência do conteúdo do arquivo
// ---------------------------------------------------------------------------

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const cleanDate = (value) => {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
};

function cleanVersion(raw) {
  if (!isObject(raw)) return undefined;
  const entries = Object.entries(raw).filter(([id, count]) => isSafeId(id) && Number.isSafeInteger(count) && count > 0);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function cleanHighlight(raw, pageNum) {
  if (!isObject(raw)) return null;
  const text = typeof raw.text === 'string' ? raw.text.trim() : '';
  const note = typeof raw.note === 'string' ? raw.note : '';
  const rects = (Array.isArray(raw.rects) ? raw.rects : [])
    .map((r) => ({ x: r?.x, y: r?.y, width: r?.width, height: r?.height }))
    .filter((r) => Object.values(r).every((n) => Number.isFinite(n) && Math.abs(n) <= 2));
  if (!text && !note && !rects.length) return null;
  const id = String(raw.id ?? '');
  const v = cleanVersion(raw.v);
  return {
    // O id vai para atributos HTML e seletores: fora do formato esperado, troca por um próprio
    id: isSafeId(id) ? id : `imp_${hashText(id + pageNum + text)}`,
    pageNum,
    text,
    rects,
    color: COLORS.includes(raw.color) ? raw.color : 'yellow',
    note,
    tags: Array.isArray(raw.tags) ? raw.tags.filter((tag) => typeof tag === 'string') : [],
    createdAt: cleanDate(raw.createdAt),
    updatedAt: cleanDate(raw.updatedAt),
    ...(v && { v }),
  };
}

function cleanNote(raw, pageNum) {
  if (typeof raw === 'string') return raw;
  if (!isObject(raw) || typeof raw.content !== 'string') return null;
  const v = cleanVersion(raw.v);
  return { pageNum, content: raw.content, updatedAt: cleanDate(raw.updatedAt), ...(v && { v }) };
}

function cleanPrefs(raw) {
  if (!isObject(raw)) return null;
  const { zoomLevel, zoomMode, readingMode, fileName } = raw;
  return {
    ...(zoomLevel >= ZOOM_LIMITS.MIN && zoomLevel <= ZOOM_LIMITS.MAX && { zoomLevel: Number(zoomLevel) }),
    ...(Object.values(ZOOM_MODES).includes(zoomMode) && { zoomMode }),
    ...(Object.values(READING_MODES).includes(readingMode) && { readingMode }),
    ...(typeof fileName === 'string' && { fileName }),
  };
}

/** Preferências do app aceitas de um backup; só valem se este aparelho ainda não tem a dele */
const GLOBALS = {
  [`${STORAGE_PREFIX}theme`]: (v) => Object.values(THEMES).includes(v),
  [`${STORAGE_PREFIX}tts_voice`]: (v) => v.length < 200,
  [`${STORAGE_PREFIX}tts_rate`]: (v) => Number(v) >= 0.5 && Number(v) <= 3,
};

// ---------------------------------------------------------------------------
// Junção
// ---------------------------------------------------------------------------

/** Como cada campo guarda duas versões: a nota de grifo tem uma linha só; a síntese, várias */
const IN_NOTE = { split: / \| Outra versão: /, join: () => ' | Outra versão: ' };
const IN_SYNTHESIS = {
  split: /\n\n— Outra versão[^\n]*—\n/,
  join: (date) => `\n\n— Outra versão${date ? `, de ${date.slice(0, 10).split('-').reverse().join('/')}` : ''} —\n`,
};

/** Fica com os dois textos, a não ser que um já contenha o outro ou seja a continuação dele */
function mergeTexts(first, second, separator, secondDate) {
  const contains = (texts, part) =>
    texts.some((text) => text === part || (text.startsWith(part) && !/^[\p{L}\p{N}]/u.test(text.slice(part.length))));
  const ofFirst = first.trim().split(separator.split).filter(Boolean);
  const ofSecond = second.trim().split(separator.split).filter(Boolean);
  if (ofSecond.every((part) => contains(ofFirst, part))) return first;
  if (ofFirst.every((part) => contains(ofSecond, part))) return second;
  const missing = ofSecond.filter((part) => !contains(ofFirst, part));
  return first.trimEnd() + missing.map((part) => separator.join(secondDate) + part).join('');
}

/**
 * Regra comum a grifos e sínteses
 * @returns {{ item: Object, outcome: 'same'|'updated'|'both' }} outcome do ponto de vista deste aparelho
 */
function mergeItem(local, remote, { content, dateOf, combine }) {
  const localVersion = versionOf(local, content(local));
  const remoteVersion = versionOf(remote, content(remote));
  const order = compareVersions(localVersion, remoteVersion);
  if (order === 'ahead') return { item: local, outcome: 'same' };
  if (content(local) === content(remote)) {
    return { item: order === 'equal' ? local : { ...local, v: joinVersions(localVersion, remoteVersion) }, outcome: 'same' };
  }
  if (order === 'behind') return { item: remote, outcome: 'updated' };

  // O mais recente primeiro. Sem data que decida, vale a ordem alfabética, igual nos dois aparelhos.
  const dates = [dateOf(local), dateOf(remote)];
  const localFirst = dates[0] === dates[1] ? content(local) <= content(remote) : dates[0] > dates[1];
  const [first, second] = localFirst ? [local, remote] : [remote, local];
  const item = {
    ...first,
    ...combine(first, second),
    updatedAt: first.updatedAt || second.updatedAt,
    v: joinVersions(localVersion, remoteVersion),
  };
  const merged = content(item);
  if (merged === content(local)) return { item, outcome: 'same' };
  return { item, outcome: merged === content(remote) ? 'updated' : 'both' };
}

const mergeNote = (local, remote) =>
  mergeItem(local, remote, {
    content: noteContent,
    dateOf: (note) => note.updatedAt || '',
    combine: (first, second) => ({ content: mergeTexts(first.content, second.content, IN_SYNTHESIS, second.updatedAt) }),
  });

function mergeHighlight(local, remote) {
  const { item, outcome } = mergeItem(local, remote, {
    content: highlightContent,
    // Até a 3.0, exportar um backup trocava a data de todos os grifos: ela só vale com versão.
    // Entre dois grifos antigos, a cor que já está neste aparelho fica.
    dateOf: (h) => (h.v ? h.updatedAt || '' : h === local && !remote.v ? '0' : ''),
    combine: (first, second) => ({
      text: first.text || second.text,
      rects: first.rects?.length ? first.rects : second.rects,
      note: mergeTexts(first.note || '', second.note || '', IN_NOTE),
    }),
  });
  // O mesmo trecho grifado nos dois aparelhos fica com um id só, igual nos dois
  const id = local.id < remote.id ? local.id : remote.id;
  // "Os dois textos ficam" só interessa à pessoa quando as notas são mesmo diferentes
  const bothNotes = outcome === 'both' && ![local.note || '', remote.note || ''].includes(item.note);
  return { item: { ...item, id }, outcome: outcome === 'both' && !bothNotes ? 'updated' : outcome };
}

/** Ficha do livro para citação: mudou nos dois lados, vale a mais recente, completada pela outra */
const mergeBookData = (local, remote) =>
  mergeItem(local, remote, {
    content: (data) => JSON.stringify(cleanBookData(data)),
    dateOf: (data) => data.updatedAt || '',
    combine: (first, second) => ({ ...cleanBookData(second), ...cleanBookData(first) }),
  });

/** Mesmo trecho da página: mesmo texto e marcação no mesmo lugar (ou sem marcação) */
function isSamePassage(a, b) {
  if (!a.text || (a.text || '').trim() !== (b.text || '').trim()) return false;
  const [ra] = a.rects || [];
  const [rb] = b.rects || [];
  if (!ra || !rb) return true;
  return Math.abs(ra.y + ra.height / 2 - rb.y - rb.height / 2) < 0.012 && ra.x < rb.x + rb.width && rb.x < ra.x + ra.width;
}

/**
 * @param {Object} local { highlights: {página: []}, deleted: {id: {v}} }
 * @param {Object} remote idem, já conferido
 * @param {Object} counts resumo, atualizado aqui
 */
function mergeHighlights(local, remote, counts) {
  const pages = Object.fromEntries(Object.entries(local.highlights).map(([page, list]) => [page, [...list]]));
  const deleted = { ...local.deleted };
  const find = (test) => {
    for (const [page, list] of Object.entries(pages)) {
      const index = list.findIndex((h) => test(h, Number(page)));
      if (index !== -1) return { list, index, page };
    }
    return null;
  };
  const inFile = new Set();

  for (const [page, list] of Object.entries(remote.highlights)) {
    for (let h of list) {
      let found = find((l) => l.id === h.id);
      const text = found && (found.list[found.index].text || '').trim();
      if (text && h.text && text !== h.text) {
        // Ids da v1 podiam se repetir entre aparelhos: é outro grifo, não outra versão
        h = { ...h, id: `${h.id.slice(0, 60)}_${hashText(h.text)}` };
        found = find((l) => l.id === h.id);
      }
      found ??= find((l, localPage) => localPage === Number(page) && isSamePassage(l, h));
      inFile.add(h.id);

      if (found) {
        const { item, outcome } = mergeHighlight(found.list[found.index], h);
        found.list[found.index] = item;
        inFile.add(item.id);
        if (outcome !== 'same') counts[outcome]++;
        continue;
      }
      const version = versionOf(h, highlightContent(h));
      const deletion = deleted[h.id];
      if (deletion) {
        if (['ahead', 'equal'].includes(compareVersions(deletion.v, version))) {
          counts.keptDeleted++;
          continue;
        }
        // Foi editado no outro aparelho sem saber da exclusão: volta, e a exclusão perde o efeito
        h = { ...h, v: joinVersions(version, deletion.v) };
        delete deleted[h.id];
        counts.restored++;
      }
      (pages[page] ??= []).push(h);
      counts.highlights++;
    }
  }

  for (const [id, { v }] of Object.entries(remote.deleted)) {
    if (inFile.has(id)) continue;
    const found = find((l) => l.id === id);
    if (!found) {
      deleted[id] = { v: joinVersions(deleted[id]?.v || {}, v) };
      continue;
    }
    const h = found.list[found.index];
    const version = versionOf(h, highlightContent(h));
    if (['behind', 'equal'].includes(compareVersions(version, v))) {
      found.list.splice(found.index, 1);
      deleted[id] = { v };
      counts.removed++;
    } else if (compareVersions(version, v) === 'apart') {
      found.list[found.index] = { ...h, v: joinVersions(version, v) };
      counts.keptEdited++;
    }
  }

  for (const [page, list] of Object.entries(pages)) if (!list.length) delete pages[page];
  return { highlights: pages, deleted };
}

function mergeNotes(local, remote, counts) {
  const notes = { ...local };
  const asObject = (note, page) => (typeof note === 'string' ? { pageNum: Number(page), content: note } : note);
  for (const [page, note] of Object.entries(remote)) {
    if (notes[page] === undefined) {
      if (!noteContent(note)) continue;
      notes[page] = note;
      counts.notes++;
      continue;
    }
    const current = asObject(notes[page], page);
    const { item, outcome } = mergeNote(current, asObject(note, page));
    if (item === current) continue;
    notes[page] = item;
    if (outcome !== 'same') counts[outcome]++;
  }
  return notes;
}

// ---------------------------------------------------------------------------
// Plano
// ---------------------------------------------------------------------------

/** Lê do arquivo um documento, já conferido. O que estiver danificado é contado e fica de fora. */
function cleanDocument(raw, counts) {
  const highlights = {};
  const notes = {};
  const deleted = {};
  const eachPage = (map, use) => {
    for (const [page, value] of Object.entries(isObject(map) ? map : {})) {
      if (/^[1-9]\d{0,5}$/.test(page)) use(Number(page), value);
      else counts.damaged++;
    }
  };
  eachPage(raw.highlights, (page, list) => {
    for (const item of Array.isArray(list) ? list : [list]) {
      const h = cleanHighlight(item, page);
      if (h) (highlights[page] ??= []).push(h);
      else counts.damaged++;
    }
  });
  eachPage(raw.notes, (page, value) => {
    const note = cleanNote(value, page);
    if (note) notes[page] = note;
    else counts.damaged++;
  });
  for (const [id, value] of Object.entries(isObject(raw.deleted) ? raw.deleted : {})) {
    const v = cleanVersion(value?.v);
    if (isSafeId(id) && v) deleted[id] = { v };
  }
  return { highlights, notes, deleted };
}

const parse = (text) => {
  try {
    return JSON.parse(text);
  } catch (e) {
    return undefined;
  }
};

/**
 * Compara o arquivo com o que há neste aparelho
 * @param {Object} payload conteúdo do arquivo: envelope { data: {…} } ou, na v1, as chaves soltas
 * @param {Object} store
 * @param {(key: string) => string|null} store.read valor guardado neste aparelho
 * @param {RegExp} store.docKey separa a chave do documento do final que diz o que é
 * @param {string} store.recentsKey
 * @param {(raw: any) => Array} store.cleanRecents
 * @param {(fileKey: string, read: Function) => { highlights: Object, notes: Object }} store.readStudyData
 *   lê grifos e sínteses, convertendo os da v1
 * @returns {{ writes: Map<string, string>, count: number, fileKeys: string[], summary: Object }}
 */
export function planMerge(payload, { read, docKey, recentsKey, cleanRecents, readStudyData }) {
  const writes = new Map();
  const source = isObject(payload?.data) ? payload.data : isObject(payload) ? payload : {};
  const file = new Map();
  for (const [key, value] of Object.entries(source)) {
    if (!key.startsWith(STORAGE_PREFIX) || value === null || value === undefined) continue;
    file.set(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
  }
  const put = (key, value) => {
    const text = JSON.stringify(value);
    if (text !== read(key)) writes.set(key, text);
  };
  let count = 0;

  // Recentes: a abertura mais nova de cada documento
  const localRecents = cleanRecents(parse(read(recentsKey) || '[]'));
  const fileRecents = file.has(recentsKey) ? cleanRecents(parse(file.get(recentsKey))) : [];
  const recents = new Map();
  for (const entry of [...fileRecents, ...localRecents]) {
    const known = recents.get(entry.key);
    if (!known || known.openedAt < entry.openedAt) recents.set(entry.key, entry);
  }
  if (file.has(recentsKey)) {
    count++;
    if (fileRecents.length) put(recentsKey, [...recents.values()].sort((a, b) => b.openedAt - a.openedAt));
  }
  const openedAt = (list, key) => list.find((entry) => entry.key === key)?.openedAt || 0;

  for (const [key, isValid] of Object.entries(GLOBALS)) {
    if (!file.has(key) || !isValid(file.get(key))) continue;
    count++;
    if (read(key) === null) writes.set(key, file.get(key));
  }

  // Chaves do arquivo agrupadas por documento
  const documents = new Map();
  for (const key of file.keys()) {
    const [, fileKey, part] = key.match(docKey) || [];
    if (!fileKey) continue;
    count++;
    if (!documents.has(fileKey)) documents.set(fileKey, new Set());
    documents.get(fileKey).add(part);
  }

  const books = [];
  let damaged = 0;
  for (const [fileKey, parts] of documents) {
    const counts = { highlights: 0, notes: 0, updated: 0, both: 0, removed: 0, restored: 0, keptDeleted: 0, keptEdited: 0, bookData: 0, damaged: 0 };
    // Backup da v1 identifica o livro por nome e tamanho; se ele já foi aberto aqui, vai para a
    // chave atual. Se o arquivo traz as duas, a antiga é só a sobra de uma conversão.
    const current = [...recents.values()].find((e) => `${STORAGE_PREFIX}${e.fileName}_${e.fileSize}` === fileKey)?.key;
    if (current && current !== fileKey && documents.has(current)) continue;
    const target = current || fileKey;
    const fileRead = (key) => file.get(key) ?? null;
    const has = (part) => parts.has(part);

    if (['highlights_v2', 'notes_v2', 'highlights', 'anotacoes', 'excluidos'].some(has)) {
      let raw = {};
      try {
        raw = readStudyData(fileKey, fileRead);
      } catch (e) {
        counts.damaged++;
      }
      const remote = cleanDocument({ ...raw, deleted: parse(fileRead(`${fileKey}_excluidos`) || '{}') }, counts);
      // Dados locais ilegíveis interrompem tudo aqui: melhor não importar do que gravar por cima
      const local = readStudyData(target, read);
      const localDeleted = JSON.parse(read(`${target}_excluidos`) || '{}');
      const merged = mergeHighlights({ highlights: local.highlights, deleted: localDeleted }, remote, counts);
      const notes = mergeNotes(local.notes, remote.notes, counts);
      if (Object.keys(merged.highlights).length || read(`${target}_highlights_v2`) !== null) put(`${target}_highlights_v2`, merged.highlights);
      if (Object.keys(notes).length || read(`${target}_notes_v2`) !== null) put(`${target}_notes_v2`, notes);
      if (Object.keys(merged.deleted).length || read(`${target}_excluidos`) !== null) put(`${target}_excluidos`, merged.deleted);
    }

    const rawBook = has('dados') && parse(fileRead(`${fileKey}_dados`));
    if (isObject(rawBook)) {
      const v = cleanVersion(rawBook.v);
      const remote = { ...cleanBookData(rawBook), updatedAt: cleanDate(rawBook.updatedAt), ...(v && { v }) };
      const local = JSON.parse(read(`${target}_dados`) || 'null');
      const { item, outcome } = local ? mergeBookData(local, remote) : { item: remote, outcome: 'updated' };
      put(`${target}_dados`, item);
      if (outcome !== 'same') counts.bookData++;
    }

    if (has('page')) {
      const page = parseInt(fileRead(`${fileKey}_page`), 10);
      const isNewer = openedAt(fileRecents, fileKey) > openedAt(localRecents, target);
      if (page > 0 && page < 1e6 && (read(`${target}_page`) === null || isNewer)) writes.set(`${target}_page`, String(page));
    }
    const prefs = has('prefs') && cleanPrefs(parse(fileRead(`${fileKey}_prefs`)));
    if (prefs && read(`${target}_prefs`) === null) put(`${target}_prefs`, prefs);

    damaged += counts.damaged;
    if (Object.entries(counts).some(([name, n]) => n && name !== 'damaged')) {
      const fileName = recents.get(target)?.fileName || prefs?.fileName || '';
      books.push({ key: target, title: fileName.replace(/\.pdf$/i, ''), ...counts });
    }
  }

  const sum = (name) => books.reduce((total, book) => total + book[name], 0);
  const total = Object.fromEntries(
    ['highlights', 'notes', 'updated', 'both', 'removed', 'restored', 'keptDeleted', 'keptEdited', 'bookData'].map((name) => [name, sum(name)]),
  );
  return {
    writes,
    count,
    fileKeys: [...documents.keys()],
    summary: {
      ...total,
      damaged,
      books,
      exportedAt: cleanDate(payload?.exportedAt),
      hasChanges: ['highlights', 'notes', 'updated', 'both', 'removed', 'bookData'].some((name) => total[name] > 0),
    },
  };
}
