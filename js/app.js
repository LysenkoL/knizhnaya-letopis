// Книжная летопись — семейный читательский дневник.
import * as db from './db.js';
import * as sync from './sync.js';
import { normalizeIsbn, lookupIsbn, searchByTitle, downloadImage, shrinkPhoto, probeImage, sameWork } from './lookup.js';
import { startScanner, cameraAvailable } from './scanner.js';
import { readingStats, readingVoiceStatus } from './reading-stats.js';
import { editCover } from './cover-editor.js';
import { makeBackup, readBackup, decodeBackupMedia } from './backup.js';

// ===================== справочники =====================
const WHO = {
  alexandra: { label: 'Александра', short: 'А' },
  mama: { label: 'Мама', short: 'М' },
  together: { label: 'Вместе', short: 'М+А' },
};
const SOURCES = { library: 'Библиотека', own: 'Своя', gift: 'Подарок', school: 'Школа', other: 'Другое' };
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const FACES = [
  { v: 1, label: 'Не понравилось', mouth: 'M8.5 16.5c1.8-2 5.2-2 7 0' },
  { v: 2, label: 'Так себе', mouth: 'M8.5 15h7' },
  { v: 3, label: 'Понравилось', mouth: 'M8.5 14c1.8 2 5.2 2 7 0' },
  { v: 4, label: 'Очень понравилось', mouth: 'M7.5 13h9c-.6 3-2.4 4.5-4.5 4.5S8.1 16 7.5 13z' },
];
const COVER_COLORS = ['#3E7C6B', '#2D3E7A', '#B04A5A', '#8A6A2E', '#5B4A9E', '#2F6F8F', '#A0522D'];
const APP_VERSION = 'v12';
const SCRIPT_VERSION_NEEDED = 5;
const REC_MAX_SECONDS = 180;

const ICONS = {
  back: '<path d="M15 6l-6 6 6 6"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
  barcode: '<path d="M4 5v14M7 5v14M10.5 5v14M13 5v14M16.5 5v14M20 5v14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/>',
  cloud: '<path d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9a4.5 4.5 0 0 0 1 9z"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M3 3l18 18M10.6 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
};
const ic = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
const PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>';
const faceSvg = (f, attrs = 'aria-hidden="true"') => `<svg viewBox="0 0 24 24" ${attrs}><circle cx="12" cy="12" r="9"/><path d="${f.mouth}M9 9.5h.01M15 9.5h.01"/></svg>`;

// ===================== утилиты =====================
const view = document.getElementById('view');
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function todayStr(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function parseDate(s) {
  const [y, m, d] = String(s || '').split('-').map(Number);
  return { y, m, d };
}

function fmtDate(s) {
  const { y, m, d } = parseDate(s);
  if (!y) return '';
  return `${d} ${MONTHS_GEN[m - 1]} ${y}`;
}

function fmtShort(s) {
  const { m, d } = parseDate(s);
  if (!m) return '';
  return `${d} ${MONTHS_SHORT[m - 1]}`;
}

function plural(n, one, few, many) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
const nBooks = (n) => `${n} ${plural(n, 'книга', 'книги', 'книг')}`;
const nPages = (n) => `${n.toLocaleString('ru-RU')} ${plural(n, 'страница', 'страницы', 'страниц')}`;
const nMin = (n) => `${n} мин`;

function colorFor(str) {
  let h = 0;
  for (const ch of String(str || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COVER_COLORS[h % COVER_COLORS.length];
}

function mmss(sec) {
  sec = Math.max(0, Math.round(sec));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

let toastTimer = null;
function toast(msg, ms = 2600) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

function confirmModal({ title, text, ok = 'Да', cancel = 'Отмена', danger = false }) {
  const m = document.getElementById('modal');
  if (!m.hidden) return Promise.resolve(false);
  return new Promise((resolve) => {
    const opener = document.activeElement;
    m.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="mt">
      <h2 id="mt">${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}
      <div class="modal-btns"><button class="btn ghost" data-r="0">${esc(cancel)}</button>
      <button class="btn ${danger ? 'danger' : ''}" data-r="1">${esc(ok)}</button></div></div>`;
    m.hidden = false;
    const buttons = $$('[data-r]', m);
    const close = (v) => {
      m.hidden = true; m.innerHTML = ''; m.onclick = null;
      document.removeEventListener('keydown', onKey, true);
      if (opener?.isConnected) opener.focus({preventScroll:true});
      resolve(v);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(false); }
      if (e.key === 'Tab' && (e.shiftKey ? document.activeElement === buttons[0] : document.activeElement === buttons[1])) {
        e.preventDefault(); buttons[e.shiftKey ? 1 : 0].focus();
      }
    };
    m.onclick = e => {
      const button = e.target.closest('[data-r]');
      if (button) close(button.dataset.r === '1');
      else if (e.target === m) close(false);
    };
    document.addEventListener('keydown', onKey, true);
    buttons[danger ? 0 : 1].focus();
  });
}

function getPref(k, def) {
  try { const v = localStorage.getItem('letopis.' + k); return v == null ? def : v; } catch (e) { return def; }
}
function setPref(k, v) {
  try { localStorage.setItem('letopis.' + k, v); } catch (e) { /* ignore */ }
}

async function loadData() {
  const [books, sessions] = await Promise.all([db.getAll('books'), db.getAll('sessions')]);
  const live = books.filter(b => !b.deleted);
  live.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
  return { books: live, sessions };
}

const forWho = (b, who) => who === 'all' || b.who === who || b.who === 'together';

// ===================== обложки =====================
function coverHtml(b, { badge = false, cls = '' } = {}) {
  const who = WHO[b.who] || WHO.mama;
  const src = !b.coverFile && b.coverUrl ? esc(b.coverUrl) : '';
  return `<div class="cover ${cls}" style="background:${colorFor(b.title)}">
    <span class="ph">${esc(b.title || '')}</span>
    <img alt="" hidden ${b.coverFile ? `data-file="${esc(b.coverFile)}"` : ''} ${src ? `data-src="${src}"` : ''} referrerpolicy="no-referrer">
    ${badge ? `<span class="badge who-${esc(b.who)}" aria-label="${esc(who.label)}">${esc(who.short)}</span>` : ''}
  </div>`;
}

// Подставляем картинки после отрисовки.
async function hydrateCovers(root = view) {
  for (const img of $$('img[data-file], img[data-src]', root)) {
    const show = () => { img.hidden = false; const ph = img.parentElement.querySelector('.ph'); if (ph) ph.hidden = true; };
    img.onload = show;
    img.onerror = () => { img.remove(); };
    if (img.dataset.file) {
      const url = await db.fileUrl(img.dataset.file);
      if (url) { img.src = url; continue; }
    }
    if (img.dataset.src) img.src = img.dataset.src;
  }
}

// ===================== навигация =====================
let cleanups = [];
function onLeave(fn) { cleanups.push(fn); }

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  const parts = path.split('/');
  return { name: parts[0] || 'shelf', arg: parts[1] ? decodeURIComponent(parts[1]) : null, q: new URLSearchParams(qs || '') };
}

const routes = {};
let renderedHash = location.hash, decidingLeave = false, returnView = null;
const cardSources = new Map();
const sectionOf = hash => /^#\/(shelf|chronicle|check)(?:\?|$)/.exec(hash)?.[1];
document.addEventListener('click', e => {
  const link = e.target.closest?.('a[href^="#/book/"]');
  const source = sectionOf(location.hash);
  if (!link || !source || e.defaultPrevented) return;
  const match = /^#\/book\/([^?]+)/.exec(link.hash);
  if (match) cardSources.set(decodeURIComponent(match[1]), {hash: location.hash, y: window.scrollY, query: $('#chkIn')?.value || ''});
});
function draftFingerprint(d) {
  if (!d) return '';
  const c = d.cover, a = d.audio;
  return JSON.stringify([d.title,d.author,d.pages,d.isbn,d.isbnInput,d.publisher,d.year,d.who,d.date,d.source,d.rating,d.note,
    c?.objectUrl || c?.url || c?.fileId || '', a?.fileId || '', d.audioRemoved || false]);
}
function draftNeedsGuard() {
  if (!draft || draft.stage !== 'form') return false;
  return recordingBusy() || draft.audio?.type === 'blob' || draftFingerprint(draft) !== draft.baseline;
}
async function allowDraftLeave() {
  if (draft?.saving) return false;
  if (draftNeedsGuard() && !await confirmModal({title:'Уйти без сохранения?',text:'Несохранённые изменения и голосовой отзыв будут потеряны.',ok:'Уйти',cancel:'Остаться',danger:true})) return false;
  await stopRecording(true);
  if (draft?.cover?.objectUrl) URL.revokeObjectURL(draft.cover.objectUrl);
  return true;
}
async function route() {
  const next = location.hash;
  if (next !== renderedHash && /^#\/add(?:\?|$)/.test(renderedHash) && draft) {
    if (draft.saving || decidingLeave) { history.replaceState(null,'',renderedHash || location.pathname); return; }
    if (draftNeedsGuard()) {
      history.replaceState(null,'',renderedHash || location.pathname);
      decidingLeave = true;
      const ok = await allowDraftLeave();
      decidingLeave = false;
      if (!ok) return;
      draft = null;
      storedIsbn(null);
      location.hash = next || '#/shelf';
      return;
    }
    await stopRecording(true);
    draft = null;
  }
  renderedHash = next;
  stopPlayer();
  cleanups.forEach(f => { try { f(); } catch (e) { /* ignore */ } });
  cleanups = [];
  const r = parseHash();
  const fn = routes[r.name] || routes.shelf;
  const tab = r.name === 'book' ? (sectionOf(cardSources.get(r.arg)?.hash || '') || 'shelf') : r.name;
  $$('.tab').forEach(a => a.classList.toggle('active', a.dataset.tab === tab));
  $$('.tab').forEach(a => (a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  try {
    await fn(r);
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="card"><b>Что-то пошло не так</b><p class="muted small">${esc(e.message)}</p></div>`;
  }
  if (returnView && returnView.hash === next && next === location.hash) {
    const source = returnView; returnView = null;
    if (source.query && $('#chkIn')) {
      $('#chkIn').value = source.query;
      $('#chkForm')?.requestSubmit();
    }
    window.scrollTo(0, source.y);
  } else window.scrollTo(0, 0);
}

function syncDotHtml() {
  const s = sync.status;
  const map = {
    off: ['', 'Хранилище не подключено'],
    ok: ['ok', 'Очередь отправки пуста'],
    pending: ['pending', `Ждёт отправки: ${s.pending}`],
    syncing: ['pending', 'Сохраняю…'],
    error: ['error', 'Ошибка сохранения'],
  };
  const [cls, label] = map[s.state] || map.off;
  return `<a href="#/settings" class="sync-dot ${cls}" id="syncDot"><i></i>${esc(label)}</a>`;
}

window.addEventListener('sync-status', () => {
  const el = document.getElementById('syncDot');
  if (el) el.outerHTML = syncDotHtml();
});

// ===================== ПОЛКА =====================
routes.shelf = async () => {
  const { books } = await loadData();
  const filter = getPref('filter', 'all');
  const year = new Date().getFullYear();
  const yearBooks = books.filter(b => parseDate(b.date).y === year);
  const mama = readingStats(yearBooks.filter(b => forWho(b, 'mama')));
  const alex = readingStats(yearBooks.filter(b => forWho(b, 'alexandra')));
  const periodReadings = (n) => n + ' ' + plural(n, 'прочтение', 'прочтения', 'прочтений');
  const periodPages = (r) => r.pageEntries ? nPages(r.pages) + (r.pageEntries < r.total ? ' · указаны не все' : '') : 'Страницы не указаны';

  const shown = books.filter(b => forWho(b, filter));
  const groups = new Map();
  for (const b of shown) {
    const { y, m } = parseDate(b.date);
    const key = `${y}-${String(m).padStart(2, '0')}`;
    if (!groups.has(key)) groups.set(key, { y, m, list: [] });
    groups.get(key).list.push(b);
  }

  const now = parseDate(todayStr());
  const memories = books.filter(b => { const d = parseDate(b.date); return d.m === now.m && d.d === now.d && d.y < now.y; });
  const mem = memories[0];

  view.innerHTML = `
    <div class="top">
      <h1 class="title-hand">Наша книжная летопись</h1>
    </div>
    <div class="row between">${syncDotHtml()}</div>
    <div class="grid2">
      <div class="card stat"><span class="who">Мама · ${year}</span><span class="num">${periodReadings(mama.total)}</span><span class="sub">${periodPages(mama)}</span></div>
      <div class="card stat"><span class="who" style="color:var(--alex)">Александра · ${year}</span><span class="num">${periodReadings(alex.total)}</span><span class="sub">${periodPages(alex)}</span></div>
    </div>
    ${yearBooks.some(b => b.who === 'together') ? '<p class="small muted">В личных итогах учитываются и книги, прочитанные вместе.</p>' : ''}
    <div class="seg" role="group" aria-label="Чьи книги показать">
      ${[['all', 'Все'], ['mama', 'Мама'], ['alexandra', 'Александра']].map(([k, l]) => `<button data-f="${k}" aria-pressed="${filter === k}">${l}</button>`).join('')}
    </div>
    ${mem ? `<a class="card memory" href="#/book/${encodeURIComponent(mem.id)}">
        ${coverHtml(mem)}
        <div class="stack" style="gap:2px"><span class="small muted" style="font-weight:800">В этот день, ${fmtDate(mem.date)}</span>
        <span style="font-weight:800">${esc(WHO[mem.who].label)} ${mem.who === 'together' ? 'читали' : (mem.who === 'mama' ? 'читала' : 'читала')} «${esc(mem.title)}»</span>
        ${mem.note ? `<span class="small muted">«${esc(mem.note.slice(0, 80))}${mem.note.length > 80 ? '…' : ''}»</span>` : ''}</div></a>` : ''}
    ${shown.length ? [...groups.values()].map(g => `
      <section class="stack">
        <div class="row between"><h2 class="h2">${MONTHS[g.m - 1]} ${g.y}</h2><span class="small muted">${nBooks(g.list.length)}</span></div>
        <div class="grid3 shelf">${g.list.map(b => `
          <a class="book-tile" href="#/book/${encodeURIComponent(b.id)}">
            ${coverHtml(b, { badge: true })}
            <span class="tile-title">${esc(b.title)}</span>
            <span class="tile-date">${fmtShort(b.date)}</span>
          </a>`).join('')}</div>
      </section>`).join('') : `
      <div class="card empty">
        <span class="title-hand" style="font-size:32px">Здесь будет ваша полка</span>
        <p>Нажмите «Добавить», чтобы отсканировать ISBN или ввести название. Фото обложки и голосовой отзыв можно добавить потом.</p>
        <a class="btn accent" href="#/add">${ic('barcode')}Добавить первую книгу</a>
      </div>`}
  `;
  $$('[data-f]', view).forEach(b => b.onclick = () => { setPref('filter', b.dataset.f); route(); });
  hydrateCovers();
};

// ===================== ДОБАВЛЕНИЕ / ИЗМЕНЕНИЕ =====================
let draft = null;
let isbnAttempt = 0;
const SCANNED_ISBN = 'letopis.pending-isbn';
function storedIsbn(value) {
  try {
    if (value === undefined) return normalizeIsbn(sessionStorage.getItem(SCANNED_ISBN));
    if (value) sessionStorage.setItem(SCANNED_ISBN, value);
    else sessionStorage.removeItem(SCANNED_ISBN);
  } catch { /* Optional recovery on reload. */ }
  return null;
}
function newDraft() {
  return {
    stage: 'find', editId: null, fromCatalog: false,
    title: '', author: '', pages: '', isbn: '', publisher: '', year: '', notFound: '',
    who: getPref('lastWho', 'alexandra'), date: todayStr(), source: getPref('lastSource', 'library'),
    rating: 0, note: '',
    candidates: [], cover: null, audio: null, audioRemoved: false, dupInfo: '',
  };
}

routes.add = async (r) => {
  if (pendingIsbn) {
    const isbn = pendingIsbn;
    pendingIsbn = null;
    draft = newDraft();
    void findByIsbn(isbn, true);
    return;
  }
  const editId = r.q.get('edit');
  if (editId) {
    if (!draft || draft.editId !== editId) {
      const b = await db.get('books', editId);
      if (!b) { location.hash = '#/shelf'; return; }
      draft = {
        ...newDraft(), stage: 'form', editId,
        title: b.title || '', author: b.author || '', pages: b.pages || '', isbn: b.isbn || '',
        publisher: b.publisher || '', year: b.year || '',
        who: b.who, date: b.date, source: b.source || 'library', rating: b.rating || 0, note: b.note || '',
        cover: b.coverFile ? { type: 'file', fileId: b.coverFile } : (b.coverUrl ? { type: 'url', url: b.coverUrl } : null),
        audio: b.audioFile ? { type: 'file', fileId: b.audioFile, sec: b.audioSec || 0 } : null,
      };
      draft.baseline = draftFingerprint(draft);
    }
  } else if (!draft || draft.editId) {
    draft = newDraft();
    const isbn = storedIsbn();
    if (isbn) { findByIsbn(isbn, true); return; }
  }
  if (draft.stage === 'find') renderFind();
  else renderForm();
};

function renderFind() {
  view.innerHTML = `
    <div class="top"><h1 class="title-hand">Новая книга</h1></div>
    <div class="card find-actions">
      <button class="btn accent big" id="scanBtn">${ic('barcode')}Сканировать штрихкод</button>
      <p class="small muted camera-caption">${cameraAvailable() ? 'Штрихкод с ISBN обычно на обороте книги, внизу' : 'Камера здесь недоступна. Ниже можно ввести ISBN.'}</p>
    </div>
    <div class="or">или</div>
    <form class="card stack" id="isbnForm">
      <label class="field" for="isbnIn">Ввести ISBN вручную</label>
      <div class="input-row"><input class="input" id="isbnIn" inputmode="numeric" autocomplete="off" placeholder="978…">
      <button class="btn" type="submit">Найти</button></div>
    </form>
    <form class="card stack" id="titleForm">
      <label class="field" for="titleIn">Найти по названию или автору</label>
      <div class="input-row"><input class="input" id="titleIn" autocomplete="off" placeholder="Das kleine Gespenst">
      <button class="btn" type="submit" aria-label="Искать">${ic('search')}</button></div>
      <div class="results" id="results"></div>
    </form>
    <button class="btn dashed" id="manualBtn">${ic('pen')}Заполнить вручную</button>
  `;
  $('#scanBtn').onclick = () => openScanner();
  if (!cameraAvailable()) $('#scanBtn').disabled = true;
  $('#manualBtn').onclick = () => { draft.stage = 'form'; renderForm(); };
  $('#isbnForm').onsubmit = (e) => {
    e.preventDefault();
    const isbn = normalizeIsbn($('#isbnIn').value);
    if (!isbn) { toast('Проверьте номер: ISBN — это 10 или 13 цифр'); return; }
    findByIsbn(isbn);
  };
  $('#titleForm').onsubmit = async (e) => {
    e.preventDefault();
    const q = $('#titleIn').value.trim();
    if (q.length < 2) return;
    const box = $('#results');
    box.innerHTML = '<div class="row"><span class="spinner"></span><span class="muted small">Ищу…</span></div>';
    const list = await searchByTitle(q).catch(() => []);
    if (!box.isConnected || $('#titleIn')?.value.trim() !== q) return;
    if (!list.length) { box.innerHTML = '<p class="muted small">Ничего не нашлось. Попробуйте другое написание или заполните вручную.</p>'; return; }
    box.innerHTML = list.map((x, i) => `
      <button type="button" class="result" data-i="${i}">
        ${coverHtml({ title: x.title, coverUrl: x.cover || '' })}
        <div><b>${esc(x.title)}</b><span>${esc([x.author, x.year, x.pages ? x.pages + ' стр.' : '', x.workOnly ? 'издание не проверено' : ''].filter(Boolean).join(' · '))}</span></div>
      </button>`).join('');
    hydrateCovers(box);
    $$('.result', box).forEach(btn => btn.onclick = () => chooseResult(list[Number(btn.dataset.i)]));
  };
}

async function chooseResult(x) {
  const target = draft, routeId = location.hash, tick = ++isbnAttempt;
  Object.assign(target, {
    stage: 'form', fromCatalog: true, title: x.title, author: x.author, pages: x.pages || '', isbn: x.isbn || '',
    publisher: x.publisher || '', year: x.year || '', notFound: '',
    candidates: x.cover ? [x.cover] : [],
  });
  draft.cover = x.cover ? { type: 'url', url: x.cover } : null;
  await checkDuplicate(target);
  if (draft !== target || location.hash !== routeId || tick !== isbnAttempt) return;
  renderForm();
  if (x.isbn) {
    // Ищем обложки получше по ISBN
    const more = await lookupIsbn(x.isbn, sync.serverLookup).catch(() => null);
    if (more && draft === target && location.hash === routeId && tick === isbnAttempt && !target.saving && target.stage === 'form' && target.isbn === x.isbn) {
      draft.candidates = [...new Set([...more.covers, ...draft.candidates])];
      if (!draft.cover && draft.candidates[0]) draft.cover = { type: 'url', url: draft.candidates[0] };
      if (sameWork(target, more)) fillEmpty(more);
      renderCoverBlock();
    }
  }
}

async function checkDuplicate(target = draft) {
  if (!target) return;
  const isbn = normalizeIsbn(target.isbn);
  target.dupInfo = '';
  if (!isbn) return;
  const all = (await db.getAll('books')).filter(b => !b.deleted && normalizeIsbn(b.isbn) === isbn && b.id !== target.editId);
  if (draft !== target || normalizeIsbn(target.isbn) !== isbn) return;
  if (all.length) {
    const b = all[0];
    target.dupInfo = `Эта книга уже есть в летописи: ${WHO[b.who]?.label || ''}, ${fmtDate(b.date)}. Можно сохранить ещё раз как новое прочтение.`;
  }
  const msg = $('#duplicateMsg');
  if (msg) { msg.textContent = target.dupInfo; msg.hidden = !target.dupInfo; }
}

const editionFields = { title: '#fTitle', author: '#fAuthor', pages: '#fPages', publisher: '#fPublisher', year: '#fYear' };
function isbnMessage(target, text) {
  target.lookupMessage = text;
  const node = $('#isbnMsg');
  if (node) node.textContent = text;
}

async function findByIsbn(isbn, scanned = false) {
  const target = draft, routeId = location.hash;
  if (!target || target.saving) return;
  const tick = ++isbnAttempt;
  const before = normalizeIsbn(target.isbn);
  const conflict = before !== isbn && (before || target.title || target.author || target.cover || target.audio);
  const current = () => draft === target && location.hash === routeId && tick === isbnAttempt && !target.saving;
  target.isbnInput = isbn;
  if (conflict) {
    // Пока издание не подтверждено, исходные ISBN и поля не меняются.
    const input = $('#fIsbn');
    if (input) input.value = isbn;
    isbnMessage(target, isbn ? `Проверяю новое издание: ISBN ${isbn}…` : 'Подтвердите удаление ISBN.');
  } else {
    commitIsbn(target, isbn, scanned);
    renderForm();
  }
  if (scanned) {
    navigator.vibrate?.(60);
    window.scrollTo(0, 0);
    $('#isbnMsg')?.focus({ preventScroll: true });
  }
  if (!conflict) void checkDuplicate(target).catch(() => {});
  const res = isbn ? await lookupIsbn(isbn, sync.serverLookup, { onMetadata(part) {
    if (!current() || conflict) return;
    target.fromCatalog = true;
    fillEmpty(part);
    isbnMessage(target, `Книга найдена по ISBN ${isbn}. Ищу обложку…`);
  } }).catch(() => null) : null;
  if (!current()) return;
  const proposed = res?.found ? res : res?.suggestion;
  if (conflict || (proposed && !res.found)) {
    const title = proposed?.title;
    const label = [title, proposed?.author, proposed?.year].filter(Boolean).join(' · ');
    const ok = await confirmModal({
      title: isbn ? (res?.found ? 'Применить это издание?' : 'Подтвердить изменение ISBN?') : 'Убрать ISBN?',
      text: isbn
        ? `${label ? 'Найдено: «' + label + '». ' : 'Описание не найдено. '}${proposed && !res.found ? 'Каталог не подтвердил точный ISBN. ' : ''}${conflict && title ? 'Название, автор и сведения об издании будут заменены; фото, заметка и голос останутся.' : 'Введённые данные, фото, заметка и голос останутся.'}`
        : 'Номер будет удалён из этой записи. Остальные данные не изменятся.',
      ok: isbn ? (title ? 'Применить издание' : 'Применить только номер') : 'Убрать номер',
      cancel: 'Оставить как было',
    });
    if (!current()) return;
    if (!ok) {
      target.isbnInput = null;
      const input = $('#fIsbn');
      if (input) input.value = target.isbn;
      isbnMessage(target, 'Запись не изменена.');
      return;
    }
    commitIsbn(target, isbn, scanned);
    if (conflict && proposed) {
      for (const key of Object.keys(editionFields)) target[key] = proposed[key] || '';
      target.fromCatalog = true;
    }
    renderForm();
    void checkDuplicate(target).catch(() => {});
  }
  if (isbn) {
    applyCoverCandidates(target, res?.covers || []);
    if (proposed) {
      target.fromCatalog = true;
      fillEmpty(proposed);
    }
    const label = res?.found ? `Книга найдена по ISBN ${isbn}.`
      : proposed ? 'Данные каталога применены после подтверждения.' : `ISBN ${isbn} сохранён в форме, но каталоги не вернули название. Можно ввести его вручную или повторить поиск.`;
    isbnMessage(target, label + ((res?.covers || []).length ? ' Обложки доступны ниже.' : ''));
  } else {
    isbnMessage(target, 'ISBN убран из формы. Сохраните запись, чтобы применить изменение.');
  }
  renderCoverBlock();
}

function commitIsbn(target, isbn, scanned) {
  if (normalizeIsbn(target.isbn) !== isbn) {
    target.candidates = [];
    target.dupInfo = '';
    // Сохраняем даже прежнюю обложку; с предложением новой пользователь разберётся сам.
  }
  const wasScan = target.notFoundScanned || scanned;
  Object.assign(target, {
    stage: 'form', isbn: isbn || '', isbnInput: null, notFound: '', notFoundScanned: wasScan,
    lookupMessage: isbn ? (scanned ? `ISBN считан: ${isbn}. Ищу книгу…` : `Ищу ISBN ${isbn}…`) : '',
  });
  if (!target.editId && wasScan) storedIsbn(isbn);
}

function applyCoverCandidates(target, covers) {
  target.candidates = [...new Set([...(covers || []), ...(target.candidates || [])])];
  if (!target.cover && target.candidates[0]) target.cover = { type: 'url', url: target.candidates[0] };
}

// Заполнить только пустые поля без подмены данных читателя.
function fillEmpty(res) {
  for (const [k, sel] of Object.entries(editionFields)) {
    if (!draft[k] && res[k]) {
      draft[k] = res[k];
      const el = $(sel);
      if (el) el.value = res[k];
    }
  }
  updateSaveState();
}

async function refindFromForm() {
  const value = $('#fIsbn')?.value.trim();
  if (value === undefined) return;
  const isbn = normalizeIsbn(value);
  if (!isbn && value) {
    isbnMessage(draft, 'Проверьте ISBN: нужен действительный номер из 10 или 13 знаков.');
    return;
  }
  if (isbn || draft.isbn) await findByIsbn(isbn);
}

async function findCoverForDraft() {
  const target = draft;
  if (!target || target.saving) return;
  const isbn = normalizeIsbn(target.isbn);
  const report = text => {
    const node = $('#coverLookupMsg');
    if (node) node.textContent = text;
    else toast(text);
  };
  if (!isbn || normalizeIsbn($('#fIsbn')?.value) !== isbn) {
    report('Сначала подтвердите ISBN в поле номера.');
    return;
  }
  const button = $('#coverLookupBtn');
  const routeId = location.hash, tick = isbnAttempt;
  if (button) button.disabled = true;
  report('Ищу обложку по ISBN…');
  const res = await lookupIsbn(isbn, sync.serverLookup).catch(() => null);
  if (draft !== target || location.hash !== routeId || tick !== isbnAttempt || target.saving) {
    if (button?.isConnected) button.disabled = false;
    return;
  }
  applyCoverCandidates(target, res?.covers || []);
  renderCoverBlock();
  report(res?.covers?.length ? 'Найдены обложки этого издания.' : 'Обложка не найдена. Можно снять фото или выбрать из галереи.');
}

// ----- сканер -----
function openScanner(onIsbn = (isbn) => findByIsbn(isbn, true), manualSel = '#isbnIn', actionLabel = 'Добавить книгу') {
  if (!cameraAvailable() || $('.scanner')) return;
  const wrap = document.createElement('div');
  wrap.className = 'scanner';
  wrap.setAttribute('role','dialog');
  wrap.setAttribute('aria-modal','true');
  wrap.setAttribute('aria-label','Сканирование ISBN');
  wrap.innerHTML = `
    <video playsinline muted></video>
    <div class="scan-frame" aria-hidden="true"></div>
    <div class="scan-top"><button class="icon-btn" id="scanClose" aria-label="Закрыть сканер">${ic('back')}</button></div>
    <div class="scan-bottom">
      <p id="scanMsg" role="status">Наводите на ISBN 978 или 979. Если размыто, немного отодвиньте телефон.</p>
      <button class="btn ghost" id="scanNextCamera" type="button" hidden>Другая камера</button>
      <button class="btn ghost" id="scanManual" type="button">Ввести номер вручную</button>
    </div>`;
  document.body.appendChild(wrap);
  document.body.classList.add('scanning');
  const opener = document.activeElement;
  let closed = false, ctl, stop = () => {}, cameraId = '', cameras = [];
  let chosen = getPref('bookScanCamera','');
  const escClose = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(true); } };
  function close(restore = false) {
    if (closed) return;
    closed = true;
    ctl?.abort(); stop();
    document.removeEventListener('keydown', escClose);
    wrap.remove(); document.body.classList.remove('scanning');
    if (restore && opener?.isConnected) opener.focus();
  }
  onLeave(close);
  document.addEventListener('keydown', escClose);
  $('#scanClose', wrap).onclick = () => close(true);
  $('#scanClose', wrap).focus();
  $('#scanManual', wrap).onclick = () => { close(); $(manualSel)?.focus(); };
  const msg = $('#scanMsg', wrap), swap = $('#scanNextCamera', wrap);
  function showScanCard(isbn, error) {
    if (closed) return;
    ctl?.abort(); stop();
    wrap.classList.add('scanner-result');
    wrap.setAttribute('aria-labelledby', 'scanResultTitle');
    wrap.removeAttribute('aria-label');
    wrap.innerHTML = `<div class="card stack scan-receipt">
      <h2 class="h2" id="scanResultTitle" tabindex="-1">${isbn ? 'Штрихкод считан' : 'Камера недоступна'}</h2>
      ${isbn
        ? `<p class="scan-code">ISBN <b>${esc(isbn)}</b></p><button class="btn accent" id="scanUse" type="button">${esc(actionLabel)}</button>`
        : `<p>${error?.name === 'NotAllowedError' ? 'Браузер не разрешил доступ к камере.' : 'Не удалось запустить камеру.'}</p>`}
      <button class="btn ghost" id="scanAgain" type="button">Сканировать ещё раз</button>
      <button class="btn ghost" id="scanType" type="button">Ввести ISBN вручную</button>
      <button class="btn plain" id="scanCancel" type="button">Закрыть</button>
    </div>`;
    $('#scanResultTitle', wrap).focus();
    const use = $('#scanUse', wrap);
    if (use) use.onclick = () => { close(); void onIsbn(isbn); };
    $('#scanAgain', wrap).onclick = () => { close(true); openScanner(onIsbn, manualSel, actionLabel); };
    $('#scanType', wrap).onclick = () => { close(); $(manualSel)?.focus(); };
    $('#scanCancel', wrap).onclick = () => close(true);
  }
  const cameraError = (e) => showScanCard(null, e);
  async function launch(deviceId) {
    ctl?.abort(); stop();
    const local = ctl = new AbortController();
    const live = () => !closed && ctl === local && !local.signal.aborted;
    msg.textContent = 'Наводите на ISBN 978 или 979. Если размыто, немного отодвиньте телефон.';
    try {
      const dispose = await startScanner($('video', wrap), (isbn) => {
        if (!live()) return;
        if (chosen && cameraId) setPref('bookScanCamera', cameraId);
        showScanCard(isbn);
      }, (state) => {
        if (!live()) return;
        msg.textContent = state === 'reading' ? 'Вижу ISBN, подтверждаю номер…'
          : state === 'other' ? 'Нужен книжный штрихкод 978 или 979, не наклейка библиотеки.'
          : 'Ищу другим способом. Держите штрихкод в рамке и немного отодвиньте телефон.';
      }, { signal: local.signal, deviceId, onError: (e) => {
        if (!live()) return;
        if (deviceId && ['OverconstrainedError','NotFoundError','NotReadableError'].includes(e?.name)) {
          chosen = ''; setPref('bookScanCamera',''); void launch();
        } else cameraError(e);
      }, onCamera: (track) => {
        if (!live()) return;
        cameraId = track?.getSettings?.().deviceId || deviceId || '';
        Promise.resolve(navigator.mediaDevices.enumerateDevices?.()).then(list => {
          if (!live()) return;
          const all = (list || []).filter(d => d.kind === 'videoinput' && d.deviceId);
          const rear = all.filter(d => /back|rear|environment|rück|hinten|задн|тыл/i.test(d.label));
          cameras = rear.length >= 2 ? rear : [];
          swap.hidden = cameras.length < 2;
        }).catch(() => {});
      } });
      if (live()) stop = dispose; else dispose();
    } catch (e) { if (live()) cameraError(e); }
  }
  swap.onclick = () => {
    if (cameras.length < 2) return;
    const next = cameras[(cameras.findIndex(d => d.deviceId === cameraId) + 1) % cameras.length];
    if (next && next.deviceId !== cameraId) { chosen = next.deviceId; void launch(chosen); }
  };
  void launch(chosen || undefined);
}

// ----- форма -----
function renderForm() {
  const editing = !!draft.editId;
  if (!editing && draft.baseline === undefined) draft.baseline = draftFingerprint(newDraft());
  view.innerHTML = `
    <div class="top">
      <button class="icon-btn" id="formBack" aria-label="Назад">${ic('back')}</button>
      <h1 class="title-hand" style="flex:1">${editing ? 'Изменить книгу' : 'Новая книга'}</h1>
    </div>
    <div class="status warn" id="duplicateMsg" ${draft.dupInfo ? '' : 'hidden'}>${esc(draft.dupInfo)}</div>
    <p id="isbnMsg" class="lookup-status small" role="status" tabindex="-1">${esc(draft.lookupMessage || '')}</p>
    <div class="card stack">
      <label class="field">Название *<input class="input" id="fTitle" value="${esc(draft.title)}" autocomplete="off"></label>
      <label class="field">Автор<input class="input" id="fAuthor" value="${esc(draft.author)}" autocomplete="off"></label>
      <div class="grid2">
        <label class="field">Издательство<input class="input" id="fPublisher" value="${esc(draft.publisher)}" autocomplete="off"></label>
        <label class="field">Год издания<input class="input" id="fYear" inputmode="numeric" value="${esc(draft.year)}"></label>
      </div>
      <label class="field">Страниц<input class="input" id="fPages" inputmode="numeric" value="${esc(draft.pages)}" style="max-width:50%"></label>
      <label class="field" for="fIsbn">ISBN (с обратной стороны книги)</label>
      <div class="input-row">
        <input class="input" id="fIsbn" inputmode="numeric" value="${esc(draft.isbnInput ?? draft.isbn)}" autocomplete="off">
        <button class="btn" type="button" id="fIsbnFind">${ic('search')}Найти</button>
      </div>
      <button class="btn ghost" type="button" id="rescanBtn" ${cameraAvailable() ? '' : 'hidden'}>${ic('barcode')}Сканировать ISBN</button>
    </div>
    <div class="card stack">
      <span class="field">Голос: «О чём эта книжка?»</span>
      <div id="recBlock"></div>
    </div>
    <div class="card" id="coverBlock"></div>
    <div class="card stack">
      <span class="field">Кто читал</span>
      <div class="chips" id="whoChips">${Object.entries(WHO).map(([k, w]) => `<button class="chip who-${k}" data-who="${k}" aria-pressed="${draft.who === k}">${w.label}</button>`).join('')}</div>
      <label class="field">Когда дочитали<input class="input" type="date" id="fDate" value="${esc(draft.date)}" max="${todayStr()}"></label>
      <span class="field">Откуда книга</span>
      <div class="chips" id="srcChips">${Object.entries(SOURCES).map(([k, l]) => `<button class="chip" data-src="${k}" aria-pressed="${draft.source === k}">${l}</button>`).join('')}</div>
    </div>
    <div class="card stack">
      <span class="field">Понравилось?</span>
      <div class="faces" id="faces">${FACES.map(f => `<button class="face" data-r="${f.v}" aria-label="${f.label}" aria-pressed="${draft.rating === f.v}">${faceSvg(f)}</button>`).join('')}</div>
      <label class="field">Заметка<textarea class="input" id="fNote" placeholder="Что запомнилось, что рассмешило, какие слова были новыми…">${esc(draft.note)}</textarea></label>
    </div>
    <div class="form-footer">
      <p class="small muted" id="saveHint"></p>
      <button class="btn big" id="saveBtn">${ic('check')}Сохранить в летопись</button>
      ${editing ? `<button class="btn danger" id="delBtn">${ic('trash')}Удалить книгу</button>` : ''}
    </div>
    <input type="file" accept="image/*" capture="environment" id="photoCam" hidden>
    <input type="file" accept="image/*" id="photoGal" hidden>
  `;
  $('#formBack').onclick = async () => {
    const target = draft;
    if (!await allowDraftLeave() || draft !== target) return;
    storedIsbn(null);
    if (editing) { draft = null; location.hash = `#/book/${encodeURIComponent(target.editId)}`; return; }
    draft = newDraft();
    renderFind();
  };
  const bind = (id, key) => { $(id).oninput = (e) => { draft[key] = e.target.value; updateSaveState(); }; };
  bind('#fTitle', 'title'); bind('#fAuthor', 'author'); bind('#fPages', 'pages'); bind('#fNote', 'note'); bind('#fDate', 'date');
  bind('#fPublisher', 'publisher'); bind('#fYear', 'year');
  $('#fIsbnFind').onclick = refindFromForm;
  const rs = $('#rescanBtn');
  if (rs) rs.onclick = () => openScanner((isbn) => findByIsbn(isbn, true), '#fIsbn', 'Подставить ISBN');
  $('#fIsbn').oninput = (e) => {
    isbnAttempt++;
    draft.isbnInput = e.target.value;
    isbnMessage(draft, '');
    updateSaveState();
  };
  $('#fIsbn').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); refindFromForm(); } };
  $('#fIsbn').onchange = (e) => {
    // если название ещё пустое — ищем сразу, как только номер исправлен
    if (normalizeIsbn(e.target.value) && !draft.title.trim()) refindFromForm();
  };
  $$('[data-who]').forEach(b => b.onclick = () => { draft.who = b.dataset.who; $$('[data-who]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
  $$('[data-src]').forEach(b => b.onclick = () => { draft.source = b.dataset.src; $$('[data-src]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
  $$('#faces .face').forEach(b => b.onclick = () => {
    const v = Number(b.dataset.r);
    draft.rating = draft.rating === v ? 0 : v;
    $$('#faces .face').forEach(x => x.setAttribute('aria-pressed', Number(x.dataset.r) === draft.rating));
  });
  const onPhoto = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const target = draft, prior = target.cover;
    try {
      const blob = await shrinkPhoto(f);
      if (draft !== target || target.saving || target.cover !== prior || !$('#coverBlock')) return;
      setDraftCover(target, blob);
    } catch { if (draft === target) toast('Не удалось открыть выбранное фото.'); }
  };
  $('#photoCam').onchange = onPhoto;
  $('#photoGal').onchange = onPhoto;
  $('#saveBtn').onclick = () => {
    const raw = $('#fIsbn').value.trim(), isbn = normalizeIsbn(raw);
    if (raw !== draft.isbn && (normalizeIsbn(draft.isbn) !== isbn || !isbn)) {
      void refindFromForm();
      return;
    }
    if (raw !== draft.isbn && isbn) draft.isbn = isbn;
    void saveDraft();
  };
  if (editing) $('#delBtn').onclick = deleteCurrent;
  renderCoverBlock();
  renderRecBlock();
}

function setDraftCover(target, blob) {
  if (draft !== target || target.saving || !blob?.size) return;
  if (target.cover?.objectUrl) URL.revokeObjectURL(target.cover.objectUrl);
  target.cover = {type:'blob', blob, objectUrl:URL.createObjectURL(blob)};
  renderCoverBlock();
}
async function cropDraftCover() {
  const target = draft, cover = target?.cover;
  if (!cover || target.saving || $('.crop-dialog')) return;
  const controller = new AbortController();
  onLeave(() => controller.abort());
  try {
    const blob = cover.type === 'blob' ? cover.blob : cover.type === 'file' ? await db.getFileBlob(cover.fileId) : await downloadImage(cover.url);
    if (draft !== target || target.cover !== cover || controller.signal.aborted) return;
    if (!blob) { toast('Обложка не скачалась. Можно выбрать фото из галереи.'); return; }
    const cropped = await editCover(blob, document.body, controller.signal);
    if (cropped && draft === target && target.cover === cover) setDraftCover(target,cropped);
  } catch { if (draft === target) toast('Не удалось открыть обложку для обрезки.'); }
}

function currentCoverSrc() {
  const c = draft.cover;
  if (!c) return null;
  if (c.type === 'url') return { src: c.url };
  if (c.type === 'blob') return { src: c.objectUrl };
  if (c.type === 'file') return { file: c.fileId };
  return null;
}

function renderCoverBlock() {
  const box = $('#coverBlock');
  if (!box) return;
  const cur = currentCoverSrc();
  const cands = draft.candidates || [];
  box.innerHTML = `
    <div class="cover-pick">
      <div class="cover-main">
        <div class="cover ${cur ? 'has' : ''}">
          ${cur ? `<img alt="Обложка" ${cur.file ? `data-file="${esc(cur.file)}"` : `data-src="${esc(cur.src)}"`} hidden referrerpolicy="no-referrer"><span class="ph"></span>`
            : `<div class="cover-empty">${ic('camera')}Обложка по желанию</div>`}
        </div>
      </div>
      <div class="cover-side">
        ${draft.fromCatalog ? '<span class="found-label">Найдено в каталоге</span>' : ''}
        ${cands.length ? `<span class="small muted" style="font-weight:700">Выберите обложку:</span>
          <div class="cand-row">${cands.map((u, i) => `<button class="cand" data-c="${i}" aria-label="Обложка ${i + 1}" aria-pressed="${draft.cover && draft.cover.type === 'url' && draft.cover.url === u}">
            <div class="cover"><img alt="" data-src="${esc(u)}" hidden referrerpolicy="no-referrer"></div></button>`).join('')}</div>` : ''}
        <label class="btn secondary" for="photoCam" role="button" tabindex="0">${ic('camera')}Снять фото</label>
        <label class="btn ghost" for="photoGal" role="button" tabindex="0">${ic('image')}Из галереи</label>
        ${cur ? '<button class="btn ghost" id="cropCoverBtn" type="button">Обрезать</button>' : ''}
        <button class="btn ghost" id="coverLookupBtn" type="button">${ic('search')}Найти обложку по ISBN</button>
        <span class="small muted" id="coverLookupMsg" role="status">${esc(draft.coverLookupMessage || '')}</span>
      </div>
    </div>
    ${cur ? '' : '<p class="hint" style="margin-top:10px">Без фото покажу цветную обложку с названием. Своё фото можно добавить позже.</p>'}
  `;
  $$('.cand', box).forEach(b => b.onclick = () => {
    if (draft.cover?.objectUrl) URL.revokeObjectURL(draft.cover.objectUrl);
    draft.cover = { type: 'url', url: cands[Number(b.dataset.c)] };
    renderCoverBlock();
  });
  $$('label[role="button"]', box).forEach(l => l.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); l.click(); } });
  $('#cropCoverBtn', box)?.addEventListener('click', cropDraftCover);
  $('#coverLookupBtn', box)?.addEventListener('click', findCoverForDraft);
  hydrateCovers(box);
  updateSaveState();
}

function updateSaveState() {
  const btn = $('#saveBtn');
  if (!btn || !draft) return;
  btn.disabled = !!draft.saving || !draft.title.trim();
  const hint = $('#saveHint');
  if (hint) hint.textContent = !draft.title.trim() ? 'Введите название, чтобы сохранить книгу.' : '';
}

// ----- голосовая запись -----

let rec = null, micRequest = null;
let player = null, playerUrl = '', playRun = 0;

function recordingBusy() { return !!(micRequest || rec); }
function releaseMic(stream) { stream?.getTracks().forEach(t => t.stop()); }
function markRecError(target, message) {
  if (target && draft === target) { target.recError = message; renderRecBlock(); }
}
function stopRecording(discard = false) {
  if (micRequest) {
    const { target } = micRequest;
    micRequest = null; // A late stream is released in startRecording.
    if (!discard) markRecError(target, 'Запись не началась: доступ к микрофону ещё не получен.');
    else if (draft === target) renderRecBlock();
    return Promise.resolve(discard);
  }
  if (!rec) return Promise.resolve(true);
  const r = rec;
  r.discard ||= discard;
  if (!r.stopping) {
    r.stopping = true;
    r.stoppedAt ||= Date.now();
    clearInterval(r.timer);
    // Keep the tracks until onstop has flushed the last chunks.
    r.stopTimer = setTimeout(() => r.finish('Не удалось завершить запись.'), 4000);
    try {
      if (r.recorder.state !== 'inactive') r.recorder.stop();
    } catch { r.finish('Не удалось завершить запись.'); }
  }
  return r.finished;
}
function stopPlayer() {
  playRun++;
  if (player) { player.pause(); player = null; }
  if (playerUrl) { URL.revokeObjectURL(playerUrl); playerUrl = ''; }
}

async function startRecording() {
  const target = draft, routeId = location.hash;
  if (!target || target.saving || recordingBusy()) return;
  stopPlayer();
  target.recError = '';
  const request = micRequest = { target };
  renderRecBlock();
  let stream;
  const current = () => micRequest === request && draft === target && location.hash === routeId && !target.saving;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (!current()) { releaseMic(stream); return; }
    const types = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'];
    const mime = MediaRecorder.isTypeSupported ? types.find(t => MediaRecorder.isTypeSupported(t)) : '';
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    let resolve;
    const finished = new Promise(ok => { resolve = ok; });
    const r = rec = { recorder, stream, chunks: [], startedAt: Date.now(), discard: false, finished };
    r.finish = (error = '') => {
      if (r.done) return;
      r.done = true;
      clearInterval(r.timer);
      clearTimeout(r.stopTimer);
      if (rec === r) rec = null;
      releaseMic(stream);
      let saved = false;
      if (!r.discard && draft === target) {
        if (!error && r.chunks.length) {
          const type = (recorder.mimeType || mime || 'audio/webm').split(';')[0];
          const blob = new Blob(r.chunks, { type });
          target.audio = { type: 'blob', blob, sec: Math.round(((r.stoppedAt || Date.now()) - r.startedAt) / 1000), mime: type };
          target.audioRemoved = false;
          saved = true;
        } else target.recError = error || 'Звук не записался. Попробуйте ещё раз.';
      }
      resolve(saved || r.discard);
      if (draft === target && routeId === location.hash) renderRecBlock();
    };
    recorder.ondataavailable = e => { if (!r.done && e.data?.size) r.chunks.push(e.data); };
    recorder.onstop = () => r.finish();
    recorder.onerror = () => r.finish('Запись прервалась. Попробуйте ещё раз.');
    recorder.start(1000);
    micRequest = null;
    r.timer = setInterval(() => {
      const elapsed = (Date.now() - r.startedAt) / 1000;
      const el = $('#recTime');
      if (el) el.textContent = mmss(elapsed);
      if (elapsed >= REC_MAX_SECONDS) { r.stoppedAt = Date.now(); void stopRecording(); }
    }, 250);
    renderRecBlock();
  } catch (e) {
    if (rec && rec.stream === stream) rec.finish('Не удалось начать запись. Проверьте микрофон.');
    else releaseMic(stream);
    if (current()) {
      micRequest = null;
      markRecError(target, e?.name === 'NotAllowedError'
        ? 'Нет доступа к микрофону. Разрешите его в настройках браузера.'
        : 'Не удалось начать запись. Проверьте микрофон.');
    }
  } finally {
    if (micRequest === request) {
      micRequest = null;
      if (draft === target && routeId === location.hash) renderRecBlock();
    }
  }
}

function renderRecBlock() {
  const box = $('#recBlock'), target = draft;
  if (!box || !target) return;
  const error = target.recError ? `<p class="hint" role="alert">${esc(target.recError)}</p>` : '';
  if (micRequest?.target === target) {
    box.innerHTML = '<p class="small muted" role="status">Жду разрешение на микрофон…</p><button class="btn ghost" id="recCancel" type="button">Отмена</button>';
    $('#recCancel').onclick = () => stopRecording(true);
    return;
  }
  if (rec) {
    box.innerHTML = `<div class="rec"><span class="rec-dot" aria-hidden="true"></span><b id="recTime">${mmss((Date.now() - rec.startedAt) / 1000)}</b>
      <button class="btn accent" id="recStop" type="button">${ic('stop')}Стоп</button></div>`;
    $('#recStop').onclick = () => {
      const btn = $('#recStop');
      btn.disabled = true; btn.textContent = 'Завершаю…';
      rec.stoppedAt = Date.now(); void stopRecording();
    };
    return;
  }
  if (target.audio) {
    box.innerHTML = `<div class="rec">
      <button class="play" id="recPlay" type="button" aria-label="Слушать">${PLAY}</button>
      <b>${mmss(target.audio.sec || 0)}</b>
      <button class="btn ghost" id="recAgain" type="button">${ic('mic')}Заново</button>
      <button class="icon-btn" id="recDel" type="button" aria-label="Удалить запись">${ic('trash')}</button></div>${error}`;
    const btn = $('#recPlay');
    const display = playing => {
      if (!btn.isConnected) return;
      btn.innerHTML = playing ? PAUSE : PLAY;
      btn.setAttribute('aria-label', playing ? 'Остановить воспроизведение' : 'Слушать');
    };
    btn.onclick = async () => {
      if (player) { stopPlayer(); display(false); return; }
      const run = ++playRun, audio = target.audio;
      const live = () => run === playRun && draft === target && btn.isConnected;
      btn.disabled = true;
      try {
        const url = audio.type === 'blob' ? URL.createObjectURL(audio.blob) : await db.fileUrl(audio.fileId);
        if (!live()) { if (url && audio.type === 'blob') URL.revokeObjectURL(url); return; }
        if (!url) throw new Error('missing audio');
        if (audio.type === 'blob') playerUrl = url;
        player = new Audio(url);
        player.onended = () => { if (live()) { stopPlayer(); display(false); } };
        player.onerror = () => {
          if (live()) { stopPlayer(); markRecError(target, 'Не удалось воспроизвести запись.'); }
        };
        await player.play();
        if (live()) display(true);
      } catch {
        if (live()) { stopPlayer(); markRecError(target, 'Не удалось воспроизвести запись.'); }
      } finally { if (btn.isConnected) btn.disabled = false; }
    };
    $('#recAgain').onclick = startRecording;
    $('#recDel').onclick = () => {
      stopPlayer(); target.audio = null; target.audioRemoved = true; target.recError = ''; renderRecBlock();
    };
    return;
  }
  box.innerHTML = `<button class="btn dashed" id="recStart" type="button">${ic('mic')}Записать рассказ (до 3 минут)</button>${error}`;
  $('#recStart').onclick = startRecording;
  if (!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder)) {
    $('#recStart').disabled = true;
    box.insertAdjacentHTML('beforeend', '<p class="small muted">Запись голоса недоступна в этом браузере.</p>');
  }
}

async function saveDraft() {
  const current = draft;
  const btn = $('#saveBtn');
  if (!current || current.saving || !current.title.trim()) { updateSaveState(); return; }
  const routeId = location.hash;
  current.saving = true;
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span>Сохраняю…';
  try {
    if (recordingBusy() && !await stopRecording(false)) throw new Error('Проверьте голосовую запись и сохраните ещё раз.');
    const files = [];
    const stageFile = (blob) => {
      const id = db.uid();
      files.push({ id, blob, type: blob.type || '' });
      return id;
    };
    const now = new Date().toISOString();
    const old = current.editId ? await db.get('books', current.editId) : null;
    const book = old ? { ...old } : { id: db.uid(), createdAt: now, drive: {} };
    Object.assign(book, {
      title: current.title.trim(),
      author: current.author.trim(),
      pages: Number(String(current.pages).replace(/\D/g, '')) || null,
      publisher: (current.publisher || '').trim(),
      year: String(current.year || '').replace(/\D/g, '').slice(0, 4),
      isbn: normalizeIsbn(current.isbn) || String(current.isbn || '').trim(),
      who: current.who, date: current.date || todayStr(), source: current.source,
      rating: current.rating || 0, note: current.note.trim(),
      updatedAt: now, dirty: true,
    });
    // обложка
    let c = current.cover;
    let downloadUrl = null;
    if (c?.type === 'url' && c.url.startsWith('data:')) {
      // обложка, которую принёс Google-скрипт (DNB): сразу сохраняем как файл
      c = { type: 'blob', blob: await (await fetch(c.url)).blob() };
    }
    if (c?.type === 'blob') {
      book.coverFile = stageFile(c.blob);
      book.coverUrl = '';
      book.coverChanged = true;
    } else if (c?.type === 'url' && (!old || old.coverUrl !== c.url || !old.coverFile && !old.coverUrl)) {
      book.coverUrl = c.url;
      book.coverFile = '';
      book.coverChanged = true;
      downloadUrl = c.url;
    }
    // голос
    if (current.audio && current.audio.type === 'blob') {
      book.audioFile = stageFile(current.audio.blob);
      book.audioMime = current.audio.mime;
      book.audioSec = current.audio.sec;
      book.audioChanged = true;
    } else if (current.audioRemoved && (old?.audioFile || old?.drive?.audioId)) {
      book.audioFile = ''; book.audioSec = 0; book.audioChanged = true;
    }
    if (old) {
      const changeCover = c?.type === 'blob' || !!downloadUrl;
      const changeVoice = current.audio?.type === 'blob' || current.audioRemoved;
      const written = await db.patchBook(old.id, fresh => !fresh.deleted && fresh.updatedAt === old.updatedAt, fresh => {
        const update = {...book, drive:fresh.drive || {}};
        if (!changeCover) for (const key of ['coverFile','coverUrl','coverChanged']) update[key] = fresh[key];
        if (!changeVoice) for (const key of ['audioFile','audioMime','audioSec','audioChanged']) update[key] = fresh[key];
        return update;
      },files);
      if (!written) throw new Error('Эта книга изменилась в фоне. Откройте её заново перед сохранением.');
    } else await db.putBookWithFiles(book,files);
    setPref('lastWho', current.who);
    setPref('lastSource', current.source);
    if (draft === current) {
      if (current.cover?.objectUrl) URL.revokeObjectURL(current.cover.objectUrl);
      draft = null;
      storedIsbn(null);
      if (location.hash === routeId) location.hash = `#/book/${encodeURIComponent(book.id)}`;
    }
    toast('Книга сохранена на устройстве');
    if (downloadUrl) {
      // копия обложки в телефон (если сайт разрешает), не задерживая сохранение
      downloadImage(downloadUrl).then(async (blob) => {
        if (!blob) return;
        const id = db.uid();
        await db.patchBook(book.id, fresh => !fresh.deleted && !fresh.coverFile && fresh.coverUrl === downloadUrl,
          {coverFile:id}, [{id, blob, type:blob.type}]);
      }).catch(() => {});
    }
    void sync.refreshStatus().catch(() => {});
    void sync.syncNow();
  } catch (e) {
    console.error(e);
    toast('Не получилось сохранить: ' + e.message, 5000);
    current.saving = false;
    updateSaveState();
    btn.innerHTML = `${ic('check')}Сохранить в летопись`;
  }
}

async function deleteCurrent() {
  const ok = await confirmModal({ title: 'Удалить книгу?', text: 'Она пропадёт с полки. В Google Таблице строка останется с пометкой «удалено».', ok: 'Удалить', danger: true });
  if (!ok) return;
  if (!draft?.editId) return;
  await stopRecording(true);
  const b = await db.get('books', draft.editId);
  if (b) {
    b.deleted = new Date().toISOString();
    b.updatedAt = b.deleted;
    b.dirty = true;
    await db.put('books', b);
  }
  draft = null;
  toast('Книга удалена');
  location.hash = '#/shelf';
  sync.refreshStatus();
  sync.syncNow();
}

// ===================== КАРТОЧКА КНИГИ =====================
const HERO_BG = { mama: '#DDE3F3', alexandra: '#FBE3D3', together: '#DCEBE5' };

routes.book = async (r) => {
  const askedHash = location.hash;
  const b = await db.get('books', r.arg);
  if (location.hash !== askedHash) return;
  if (!b || b.deleted) { location.hash = '#/shelf'; return; }
  const face = FACES.find(f => f.v === b.rating);
  const source = cardSources.get(b.id) || {hash: r.q.get('from') === 'chronicle' ? '#/chronicle' : '#/shelf', y:0, query:''};
  const knownAudio = b.audioFile || b.drive?.audioId || b.audioSec;
  const localAudio = b.audioFile ? await db.getFileBlob(b.audioFile).catch(() => null) : null;
  if (location.hash !== askedHash) return;
  view.innerHTML = `
    <div class="book-hero" style="background:${HERO_BG[b.who] || HERO_BG.together}">
      <a class="icon-btn back" id="bookBack" href="${esc(source.hash)}" aria-label="Назад">${ic('back')}</a>
      <a class="icon-btn edit" href="#/add?edit=${encodeURIComponent(b.id)}" aria-label="Изменить">${ic('edit')}</a>
      ${coverHtml(b)}
      <h1>${esc(b.title)}</h1>
      <span class="by">${esc([b.author, b.pages ? b.pages + ' страниц' : ''].filter(Boolean).join(' · '))}</span>
      ${b.publisher || b.year ? `<span class="by small">${esc([b.publisher, b.year].filter(Boolean).join(', '))}</span>` : ''}
    </div>
    <div class="chips">
      <span class="pill who-${esc(b.who)}">${b.who === 'together' ? 'Читали вместе' : (b.who === 'mama' ? 'Прочитала мама' : 'Прочитала Александра')}</span>
      <span class="pill">${fmtDate(b.date)}</span>
      ${b.source ? `<span class="pill">${esc(SOURCES[b.source] || b.source)}</span>` : ''}
    </div>
    ${knownAudio ? `<div class="card stack audio-panel" id="bookAudio">
        <b>Рассказ о книге${b.audioSec ? ' · ' + mmss(b.audioSec) : ''}</b>
        ${localAudio ? `<button class="btn accent" id="bPlay">${PLAY}<span>Слушать запись</span></button><div class="bar"><i id="bBar"></i></div>`
          : `<p class="small muted">Запись пока недоступна на этом устройстве.</p>${b.drive?.audioId ? (sync.isConfigured() ? '<button class="btn ghost" type="button" id="restoreOneVoice">Скачать голос</button>' : '<a href="#/settings" class="btn ghost">Открыть хранилище</a>') : ''}`}
        <p class="small" role="status" id="audioStatus"></p>
      </div>` : ''}
    ${b.note ? `<div class="card stack" style="gap:4px"><span class="small muted" style="font-weight:800">Заметка</span><div class="note-hand">${esc(b.note)}</div></div>` : ''}
    <div class="grid2">
      <div class="mini"><b>${esc(Number(b.pages) || '—')}</b><span>страниц</span></div>
      <div class="mini">${face ? faceSvg(face, `role="img" aria-label="${face.label}"`) : '<b>—</b>'}<span>${face ? esc(face.label.toLowerCase()) : 'без оценки'}</span></div>
    </div>
    <p class="small muted" style="text-align:center">${b.isbn ? 'ISBN ' + esc(b.isbn) + ' · ' : ''}${b.dirty ? 'ещё не отправлено в Google' : (b.drive && b.drive.coverId ? 'сохранено в Google Drive' : '')}</p>
  `;
  hydrateCovers();
  $('#bookBack').onclick = () => { returnView = source; };
  const playBtn = $('#bPlay');
  if (playBtn && localAudio) {
    const url = URL.createObjectURL(localAudio);
    const audio = new Audio(url);
    const bar = $('#bBar'), status = $('#audioStatus');
    const label = (playing) => { playBtn.innerHTML = `${playing ? PAUSE : PLAY}<span>${playing ? 'Пауза' : 'Слушать запись'}</span>`; };
    audio.ontimeupdate = () => { if (Number.isFinite(audio.duration) && audio.duration > 0) bar.style.width = (100 * audio.currentTime / audio.duration) + '%'; };
    audio.onplay = () => label(true);
    audio.onpause = audio.onended = () => label(false);
    audio.onerror = () => { status.textContent = 'Не удалось воспроизвести запись.'; label(false); };
    onLeave(() => { audio.pause(); URL.revokeObjectURL(url); });
    playBtn.onclick = async () => {
      if (!audio.paused) { audio.pause(); return; }
      status.textContent = '';
      try { await audio.play(); } catch { status.textContent = 'Запись не воспроизвелась. Попробуйте ещё раз.'; }
    };
  }
  const restore = $('#restoreOneVoice');
  if (restore) restore.onclick = async () => {
    const status = $('#audioStatus');
    restore.disabled = true;
    status.textContent = 'Скачиваю голос…';
    try {
      await sync.restoreBookAudio(b.id);
      if (!restore.isConnected) return;
      await route();
      $('#bookAudio')?.scrollIntoView({block:'nearest'});
      $('#bPlay')?.focus({preventScroll:true});
    } catch (e) {
      if (restore.isConnected) { status.textContent = e.message; restore.disabled = false; }
    }
  };
  if (r.q.get('from') === 'chronicle' && r.q.get('voice') === '1') requestAnimationFrame(() => $('#bookAudio')?.scrollIntoView({block:'nearest'}));

};

// ===================== ПРОВЕРКА В БИБЛИОТЕКЕ =====================
// Сканируем книгу на полке библиотеки — сразу видно, читали её или нет.
const checkHistory = []; // проверено за этот раз (не сохраняется)
let checkRequest = 0;
let pendingIsbn = null;  // «Записать в летопись» из проверки

function normTitle(s) {
  return String(s || '').toLowerCase().replace(/ß/g, 'ss').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function readingLine(b) {
  const face = FACES.find(f => f.v === b.rating);
  const who = b.who === 'together' ? 'Читали вместе' : (b.who === 'mama' ? 'Мама' : 'Александра');
  return [who, fmtDate(b.date), face ? face.label.toLowerCase() : ''].filter(Boolean).join(' · ');
}

function readingsHtml(list) {
  return `<div class="list">${list.map(b => `
    <a class="li" href="#/book/${encodeURIComponent(b.id)}">
      ${coverHtml(b)}
      <div class="t"><b>${esc(b.title)}</b><span>${esc(readingLine(b))}</span></div>
      <span class="who-dot who-${esc(b.who)}"></span>
    </a>`).join('')}</div>`;
}

function renderCheckHistory() {
  const box = $('#chkHistory');
  if (!box) return;
  if (checkHistory.length < 2) { box.innerHTML = ''; return; }
  box.innerHTML = `<h2 class="h2" style="margin:4px 0 8px">Проверено сейчас</h2>
    <div class="list">${checkHistory.map(h => `
      <div class="li" style="min-height:52px">
        <span class="chk-mark ${h.read ? 'read' : 'new'}" aria-hidden="true">${ic(h.read ? 'check' : 'plus')}</span>
        <div class="t"><b>${esc(h.title || 'ISBN ' + h.isbn)}</b><span>${h.read ? 'уже читали' : 'не читали — можно брать'}</span></div>
      </div>`).join('')}</div>`;
}

function rememberCheck(isbn, title, read) {
  const old = checkHistory.findIndex(h => h.isbn === isbn);
  if (old >= 0) checkHistory.splice(old, 1);
  checkHistory.unshift({ isbn, title, read });
  if (checkHistory.length > 15) checkHistory.pop();
  renderCheckHistory();
}

async function checkIsbn(isbn, scanned = false) {
  const box = $('#chkResult');
  if (!box) return;
  const request = ++checkRequest;
  box.innerHTML = `<div class="card stack chk-card">
    <p class="scan-code" id="chkCode" tabindex="-1">ISBN <b>${esc(isbn)}</b></p>
    <div id="chkDetails" role="status">Проверяю в летописи…</div>
    <button class="btn accent" id="chkAdd" type="button">${ic('plus')}Добавить книгу</button>
  </div>`;
  const field = $('#chkIn');
  if (field) field.value = isbn;
  $('#chkAdd', box).onclick = () => { pendingIsbn = isbn; location.hash = '#/add'; };
  const details = $('#chkDetails', box);
  const card = details.parentElement;
  $('#chkCode', box).focus({ preventScroll: true });
  box.scrollIntoView({ block: 'nearest' });
  let books;
  try {
    books = (await db.getAll('books')).filter(b => !b.deleted);
  } catch {
    if (request === checkRequest && details.isConnected) details.textContent = 'Не удалось проверить записи на устройстве.';
    return;
  }
  if (request !== checkRequest || !details.isConnected) return;
  const exact = books.filter(b => normalizeIsbn(b.isbn) === isbn).sort((x, y) => (y.date || '').localeCompare(x.date || ''));
  if (exact.length) {
    if (scanned && navigator.vibrate) navigator.vibrate([150, 80, 150]);
    card.classList.add('read');
    details.innerHTML = `<div class="chk-head read">${ic('check')}Уже читали${exact.length > 1 ? ` · ${exact.length} раза` : ''}</div>
      ${readingsHtml(exact)}`;
    $('#chkAdd', box).textContent = 'Записать ещё одно прочтение';
    hydrateCovers(box);
    rememberCheck(isbn, exact[0].title, true);
    return;
  }
  if (scanned && navigator.vibrate) navigator.vibrate(60);
  card.classList.add('new');
  details.innerHTML = `<div class="chk-head new">${ic('plus')}Этого ISBN нет в летописи</div>
    <div id="chkCat" class="row small muted"><span class="spinner"></span>Узнаю название…</div>
    <div id="chkSimilar"></div>`;
  rememberCheck(isbn, '', false);

  // Название из каталога — и проверка, не читали ли то же самое в другом издании
  const res = await lookupIsbn(isbn, sync.serverLookup).catch(() => null);
  const cat = $('#chkCat', box);
  if (request !== checkRequest || !box.isConnected || !cat) return;
  if (!res || !res.found) {
    cat.innerHTML = `<span>Название не нашлось (нет интернета или книги нет в каталогах). В летописи номера ${esc(isbn)} нет.</span>`;
    return;
  }
  const cover = res.covers[0];
  cat.className = 'row';
  cat.style.alignItems = 'center';
  cat.innerHTML = `<div style="width:56px;flex-shrink:0">${coverHtml({ title: res.title, coverUrl: cover || '' })}</div>
    <div class="stack" style="gap:2px"><b>${esc(res.title)}</b><span class="small muted">${esc([res.author, res.year].filter(Boolean).join(' · '))}</span></div>`;
  hydrateCovers(cat);
  rememberCheck(isbn, res.title, false);
  const similar = books.filter(book => sameWork(res, book));
  if (similar.length) {
    const sim = $('#chkSimilar');
    const card = sim.closest('.chk-card');
    card.classList.replace('new', 'read');
    const head = card.querySelector('.chk-head');
    head.className = 'chk-head read';
    head.innerHTML = `${ic('check')}Похоже, уже читали — в другом издании`;
    sim.innerHTML = `<span class="small muted" style="font-weight:700">Другой штрихкод, совпадают название и автор:</span>${readingsHtml(similar)}`;
    hydrateCovers(sim);
    rememberCheck(isbn, res.title, true);
  }
}

async function checkText(q) {
  const isbn = normalizeIsbn(q);
  if (isbn) return checkIsbn(isbn);
  const box = $('#chkResult');
  if (!box) return;
  const request = ++checkRequest;
  const words = normTitle(q).split(' ').filter(w => w.length > 1);
  if (!words.length) return;
  let books;
  try { books = (await db.getAll('books')).filter(b => !b.deleted); }
  catch {
    if (request === checkRequest && box.isConnected) box.textContent = 'Не удалось прочитать записи на устройстве.';
    return;
  }
  if (request !== checkRequest || !box.isConnected) return;
  const found = books.filter(b => {
    const hay = normTitle(b.title + ' ' + (b.author || ''));
    return words.every(w => hay.includes(w));
  }).sort((x, y) => (y.date || '').localeCompare(x.date || ''));
  box.innerHTML = found.length
    ? `<div class="card stack chk-card read"><div class="chk-head read">${ic('check')}Нашлось в летописи: ${nBooks(found.length)}</div>${readingsHtml(found)}</div>`
    : `<div class="card stack chk-card new"><div class="chk-head new">${ic('plus')}В летописи такой книги нет</div>
        <span class="small muted">Искала «${esc(q)}» в названиях и авторах. Надёжнее сканировать штрихкод.</span></div>`;
  hydrateCovers(box);
}

routes.check = async () => {
  view.innerHTML = `
    <div class="top"><h1 class="title-hand">Читали или нет?</h1></div>
    <p class="small muted" style="font-weight:700">В библиотеке отсканируйте штрихкод книги — сразу видно, читали ли вы её и когда.</p>
    <button class="btn accent big" id="chkScan">${ic('barcode')}Сканировать книгу</button>
    ${cameraAvailable() ? '' : '<p class="small muted">Камера здесь недоступна. Можно ввести ISBN ниже.</p>'}
    <div id="chkResult"></div>
    <form class="card stack" id="chkForm">
      <label class="field" for="chkIn">Или введите ISBN или слова из названия</label>
      <div class="input-row"><input class="input" id="chkIn" autocomplete="off" placeholder="978… или «kleine Hexe»">
      <button class="btn" type="submit" aria-label="Проверить">${ic('search')}</button></div>
    </form>
    <section id="chkHistory"></section>`;
  $('#chkScan').onclick = () => openScanner((isbn) => checkIsbn(isbn, true), '#chkIn', 'Проверить в летописи');
  if (!cameraAvailable()) $('#chkScan').disabled = true;
  $('#chkForm').onsubmit = (e) => { e.preventDefault(); const q = $('#chkIn').value.trim(); if (q) void checkText(q); };
  renderCheckHistory();
};
routes.timer = () => { location.replace('#/check'); };

// ===================== ЛЕТОПИСЬ =====================
routes.chronicle = async function chronicle() {
  const askedHash = location.hash;
  const [{books}, keys] = await Promise.all([loadData(),db.getKeys('files')]);
  if (askedHash !== location.hash) return;
  const localFiles = new Set(keys);
  const voiceOnly = getPref('chronicleVoice', 'off') === 'on';
  const years = new Map();
  for (const b of books) {
    const y = parseDate(b.date).y || 0;
    if (!years.has(y)) years.set(y, []);
    years.get(y).push(b);
  }
  const yearsSorted = [...years.keys()].sort((a, b) => b - a);
  const readings = (n) => `${n} ${plural(n, 'прочтение', 'прочтения', 'прочтений')}`;
  const readerTile = (cls, count, label) => `<div class="mini chron-person ${cls}"><b>${count}</b><span>${label}</span></div>`;
  view.innerHTML = `
    <div class="top"><h1 class="title-hand">Летопись</h1>${syncDotHtml()}</div>
    ${books.length ? `<div class="chron-filters">
      <button class="chip" id="chronVoice" type="button" aria-pressed="${voiceOnly}">${ic('mic')}С голосом</button>
      ${voiceOnly ? '<span class="small muted">В итогах остаются все прочтения</span>' : ''}
    </div>` : ''}
    ${yearsSorted.map(y => {
      const list = years.get(y);
      const shown = voiceOnly ? list.filter(b => readingVoiceStatus(b, localFiles) !== 'none') : list;
      if (voiceOnly && !shown.length) return '';
      const { total, who, pages, pageEntries, months } = readingStats(list);
      const max = Math.max(1, ...months);
      return `<section class="year">
        <div class="year-head"><h2>${y || 'Без года'}</h2><span class="small muted">Всего ${readings(total)}</span></div>
        <div class="year-stats">
          ${readerTile('chron-mama', who.mama, 'Мама')}
          ${readerTile('chron-alex', who.alexandra, 'Александра')}
          ${readerTile('chron-together', who.together, 'Вместе')}
        </div>
        ${who.unassigned ? `<p class="small muted">Читатель не указан: ${who.unassigned}</p>` : ''}
        <p class="small muted chron-pages">${pageEntries ? `${nPages(pages)} · заполнено ${pageEntries} из ${total}` : 'Страницы не указаны'}</p>
        ${months.some(Boolean) ? `<details class="chron-months"><summary>По месяцам</summary>
          <ol class="chron-bars" aria-label="Прочтения по месяцам">
            ${months.map((count, i) => `<li aria-label="${MONTHS[i]}: ${readings(count)}" title="${MONTHS[i]}: ${readings(count)}">
              <strong aria-hidden="true">${count || '–'}</strong>
              <span class="chron-bar" aria-hidden="true"><i style="height:${Math.round(100 * count / max)}%"></i></span>
              <span aria-hidden="true">${MONTHS_SHORT[i]}</span>
            </li>`).join('')}
          </ol></details>` : ''}
        <div class="list">${shown.map(b => {
          const audio = readingVoiceStatus(b, localFiles);
          const reader = WHO[b.who]?.label;
          return `<a class="li chron-entry" href="#/book/${encodeURIComponent(b.id)}?from=chronicle${voiceOnly ? '&voice=1' : ''}">
            ${coverHtml(b)}
            <div class="t"><b>${esc(b.title)}</b><span>${esc([fmtDate(b.date), b.author, reader].filter(Boolean).join(' · '))}</span>
              ${audio === 'none' ? '' : `<span class="chron-audio">${ic('mic')}${audio === 'local' ? `Открыть запись${b.audioSec ? ` · ${mmss(b.audioSec)}` : ''}` : (audio === 'remote' ? 'Аудио не на устройстве' : 'Файл записи не найден')}</span>`}</div>
            ${reader ? `<span class="who-dot who-${esc(b.who)}" aria-label="${esc(reader)}" title="${esc(reader)}"></span>` : ''}
          </a>`;
        }).join('')}</div>
      </section>`;
    }).join('') || `<div class="card empty"><p>${voiceOnly ? 'Пока нет книг с голосовыми записями.' : 'Здесь соберутся ваши прочтения по годам.'}</p></div>`}
  `;
  const toggle = $('#chronVoice', view);
  if (toggle) toggle.onclick = async () => {
    setPref('chronicleVoice', voiceOnly ? 'off' : 'on');
    await route();
    $('#chronVoice', view)?.focus({ preventScroll: true });
  };
  hydrateCovers();
};

// ===================== ХРАНИЛИЩЕ =====================
routes.settings = async () => {
  const cfg = sync.getCfg();
  const [books, sessions, files] = await Promise.all([db.getAll('books'), db.getAll('sessions'), db.getAll('files')]);
  let persisted = false;
  try { persisted = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : false; } catch (e) { /* ignore */ }
  const s = sync.status;
  const statusBox = () => {
    if (!sync.isConfigured()) return `<div class="status warn">Google Drive ещё не подключён. Пока всё хранится только в этом телефоне.</div>`;
    if (s.state === 'error') return `<div class="status err">Ошибка: ${esc(s.error)}</div>`;
    if (s.pending) return `<div class="status warn">Ждут отправки: ${s.pending}. Отправятся, когда будет интернет.</div>`;
    return `<div class="status ok">${ic('check').replace('<svg', '<svg width="20" height="20" style="fill:none;stroke:currentColor;stroke-width:2.4;flex-shrink:0"')}Всё сохранено в Google Drive${s.lastOk ? ' · ' + new Date(s.lastOk).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}</div>`;
  };
  view.innerHTML = `
    <div class="top"><h1 class="title-hand">Хранилище</h1></div>
    <section class="card stack">
      <h2 class="h2">Google Drive</h2>
      <div id="stBox">${statusBox()}</div>
      <div id="verBox"></div>
      <label class="field">Адрес скрипта (заканчивается на /exec)
        <input class="input" id="cUrl" value="${esc(cfg.url || '')}" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off" inputmode="url"></label>
      <label class="field" for="cToken">Ключ доступа</label>
      <div class="input-row">
        <input class="input secret" id="cToken" value="${esc(cfg.token || '')}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="из Google Таблицы, лист «Настройки»">
        <button class="icon-btn" id="cEye" type="button" aria-label="Показать ключ" aria-pressed="false" style="width:48px;height:48px">${ic('eye')}</button>
      </div>
      <button class="btn" id="cSave">${ic('cloud')}Сохранить и проверить</button>
      <div class="grid2">
        <button class="btn ghost" id="cSync" ${sync.isConfigured() ? '' : 'disabled'}>${ic('upload')}Отправить</button>
        <button class="btn ghost" id="cRestore" ${sync.isConfigured() ? '' : 'disabled'}>${ic('download')}Восстановить</button>
      </div>
      <p class="small muted">«Восстановить» — для нового телефона: заберёт все книги, обложки и записи из Google Drive.</p>
      <details>
        <summary>Как подключить Google Drive</summary>
        <ol class="steps">
          <li>Создайте новую Google Таблицу (sheets.new), назовите «Книжная летопись».</li>
          <li>В таблице: Расширения → Apps Script. Удалите всё и вставьте код из файла <b>apps-script/Code.gs</b> (в репозитории на GitHub).</li>
          <li>Выберите функцию <b>setup</b> и нажмите «Выполнить». Разрешите доступ к своему аккаунту.</li>
          <li>Нажмите «Начать развёртывание» → «Новое развёртывание» → тип «Веб-приложение». Запуск от имени: <b>я</b>. Доступ: <b>все</b>. Скопируйте адрес.</li>
          <li>Вставьте адрес сюда, а ключ возьмите из листа «Настройки» в таблице.</li>
        </ol>
      </details>
    </section>
    ${isStandalone() ? '' : `<section class="card stack">
      <h2 class="h2">Приложение на телефоне</h2>
      ${installPrompt ? `<button class="btn accent" id="installBtn">${ic('download')}Установить «Летопись»</button>` : ''}
      <p class="small muted">${installPrompt ? 'Или вручную:' : 'Как поставить на главный экран:'}</p>
      <ul class="steps">
        <li><b>Android, Chrome:</b> меню ⋮ → «Добавить на главный экран» → «Установить». Если пишет «уже установлено» — выберите «Создать ярлык».</li>
        <li><b>iPhone, Safari:</b> кнопка «Поделиться» → «На экран „Домой“».</li>
      </ul>
    </section>`}
    <section class="card stack">
      <h2 class="h2">Копия-файл</h2>
      <p class="small muted">Файл содержит книги и медиа, которые доступны на этом устройстве. После проверки увидите, чего не хватает. Храните копию в личной папке.</p>
      <p id="backupReport" class="small muted" role="status">${esc(backupReport)}</p>
      <div class="grid2">
        <button class="btn ghost" id="exBtn">${ic('download')}Скачать</button>
        <label class="btn ghost" for="imFile" role="button" tabindex="0">${ic('upload')}Загрузить</label>
      </div>
      <input type="file" id="imFile" accept="application/json,.json" hidden>
      <p class="small muted">Импорт восстанавливает данные на этом устройстве; копия не отправляется автоматически на чужой или новый диск.</p>
    </section>
    <section class="card stack">
      <h2 class="h2">В этом телефоне</h2>
      <p class="small">${nBooks(books.filter(b => !b.deleted).length)} · ${files.length} ${plural(files.length, 'файл', 'файла', 'файлов')}</p>
      <p class="small muted">${persisted ? 'Браузер обещал не удалять данные.' : 'Браузер может удалить данные при нехватке места — поэтому важно подключить Google Drive.'}</p>
      <p class="small muted">Версия приложения ${APP_VERSION}</p>
    </section>
  `;
  const busy = (btn, text) => { btn.dataset.html = btn.innerHTML; btn.disabled = true; btn.innerHTML = `<span class="spinner"></span>${text}`; };
  const unbusy = (btn) => { btn.disabled = false; btn.innerHTML = btn.dataset.html; };

  $('#cSave').onclick = async () => {
    const btn = $('#cSave');
    const next = { url: $('#cUrl').value.trim(), token: $('#cToken').value.trim() };
    if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(next.url)) { toast('Адрес должен начинаться на https://script.google.com/ и заканчиваться на /exec', 5000); return; }
    if (!next.token) { toast('Вставьте ключ доступа'); return; }
    busy(btn, 'Проверяю…');
    try {
      const j = await sync.call({ action: 'ping' }, next);
      next.scriptVersion = j.version || 1;
      sync.setCfg(next);
      toast(`Подключено: ${j.sheetName || 'таблица'}`);
      await sync.refreshStatus();
      await sync.syncNow();
      route();
    } catch (e) {
      $('#stBox').innerHTML = `<div class="status err">${esc(e.message)}</div>`;
      unbusy(btn);
    }
  };
  $('#cSync').onclick = async () => {
    const btn = $('#cSync');
    busy(btn, 'Отправляю…');
    await db.getAll('books'); // прогреваем
    const res = await sync.syncNow();
    toast(res.errors ? 'Часть не отправилась: ' + res.lastError : 'Готово');
    route();
  };
  $('#cRestore').onclick = async () => {
    const btn = $('#cRestore');
    busy(btn, 'Загружаю…');
    try {
      const res = await sync.restoreFromDrive((msg) => { btn.innerHTML = `<span class="spinner"></span>${esc(msg)}`; });
      const {cover, audio} = res.media;
      const misses = res.failures?.length
        ? ' Не восстановлены: ' + res.failures.slice(0,4).map(f => (f.kind === 'audio' ? 'голос: ' : 'обложка: ') + f.title).join('; ') + (res.failures.length > 4 ? '…' : '.') + ' Повторите «Восстановить».'
        : '';
      setBackupReport(`Книг в Google: ${res.total}, новых на устройстве: ${res.added}. Обложки: ${cover.restored} из ${cover.expected}. Голос: ${audio.restored} из ${audio.expected}.` + misses);
      if (btn.isConnected) await route();
    } catch (e) { toast(e.message, 5000); }
    finally { unbusy(btn); }
  };
  // Сами спрашиваем у скрипта его версию — без нажатия кнопок
  const showVer = (v) => {
    const box = $('#verBox');
    if (!box) return;
    box.innerHTML = v && v < SCRIPT_VERSION_NEEDED
      ? `<div class="status warn stack" style="gap:6px"><span>Google-скрипт старой версии: ${v}, нужна ${SCRIPT_VERSION_NEEDED}. Книги сохраняются и так, но в таблице не будет колонок «Издательство» и «Год».</span>
         <span style="font-weight:600">Как обновить: в редакторе скрипта вставьте новый код (Ctrl+A → вставить → Ctrl+S), затем «Начать развёртывание» → «Управление развёртываниями» → ✏️ → Версия: «Новая версия» → «Развернуть». Эта надпись исчезнет сама.</span></div>`
      : '';
  };
  if (sync.isConfigured()) {
    showVer(cfg.scriptVersion || 1);
    sync.call({ action: 'ping' }).then((j) => {
      const c = sync.getCfg();
      c.scriptVersion = j.version || 1;
      sync.setCfg(c);
      showVer(c.scriptVersion);
    }).catch(() => {});
  }
  $('#cEye').onclick = () => {
    const inp = $('#cToken');
    const show = inp.classList.toggle('secret') === false;
    $('#cEye').setAttribute('aria-pressed', show);
    $('#cEye').setAttribute('aria-label', show ? 'Скрыть ключ' : 'Показать ключ');
    $('#cEye').innerHTML = ic(show ? 'eyeOff' : 'eye');
  };
  const inst = $('#installBtn');
  if (inst) inst.onclick = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    const choice = await installPrompt.userChoice.catch(() => null);
    installPrompt = null;
    if (choice && choice.outcome === 'accepted') toast('Готово! Ищите «Летопись» на главном экране');
    route();
  };
  $('#exBtn').onclick = () => exportBackup($('#exBtn'));
  $('#imFile').onchange = (e) => importBackup(e.target.files && e.target.files[0]);
  $$('label[role="button"]').forEach(l => l.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); l.click(); } });
};

let backupReport = '';
function setBackupReport(message) {
  backupReport = message;
  const report = $('#backupReport');
  if (report) report.textContent = message;
}
async function exportBackup(btn) {
  const html = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span>Собираю…';
  try {
    const [books,sessions] = await Promise.all([db.getAll('books'),db.getAll('sessions')]);
    const data = await makeBackup(books,sessions,{getFileBlob:db.getFileBlob,publicBook:sync.publicBook,blobToDataUrl:sync.blobToDataUrl});
    const {cover,audio} = data.media;
    const counts = `Обложки: ${cover.embedded} из ${cover.expected}. Голос: ${audio.embedded} из ${audio.expected}.`;
    const partial = cover.missing || audio.missing;
    if (partial) {
      const warning = 'В файл не попадут некоторые обложки или записи, которых нет на устройстве. ' + counts;
      setBackupReport(warning);
      const ok = await confirmModal({title:'Неполная копия',text:warning + ' Можно отменить, восстановить недостающее и скачать снова.',ok:'Скачать неполную',cancel:'Отмена',danger:true});
      if (!ok) return;
    }
    const blob = new Blob([JSON.stringify(data)], {type:'application/json'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `letopis-${todayStr()}${partial ? '-partial' : ''}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); },3000);
    setBackupReport((partial ? 'Скачана неполная копия. ' : 'Копия подготовлена. ') + counts);
  } catch(e) { toast('Не получилось: ' + e.message,4000); }
  finally { btn.disabled = false; btn.innerHTML = html; }
}

let importingBackup = false;
async function importBackup(file) {
  if (!file || importingBackup) return;
  importingBackup = true;
  try {
    const data = readBackup(await file.text());
    let added = 0, missing = 0, errors = 0;
    for (const item of data.books) {
      try {
        const {coverData,audioData,...raw} = item;
        const {coverFile:ignoredCover,audioFile:ignoredAudio,dirty:ignoredDirty,coverChanged:ignoredCoverFlag,audioChanged:ignoredAudioFlag,...b} = raw;
        const local = await db.get('books', item.id);
        const stamp = String(b.updatedAt || '');
        const localStamp = String(local?.updatedAt || '');
        if (local && localStamp > stamp) continue;
        const same = !!local && localStamp === stamp;
        if (!same && !b.deleted && typeof b.title !== 'string') { errors++; continue; }
        const blobs = [];
        const record = same ? {} : {...b,drive:local?.drive || b.drive || {},dirty:!!local?.dirty};
        const working = same ? local : {...b, ...record};
        for (const [kind,value,fileKey,idKey] of [['cover',coverData,'coverFile','coverId'],['audio',audioData,'audioFile','audioId']]) {
          if (b.deleted) break;
          const previous = local?.[fileKey];
          // An equal export can repair a missing local file but cannot replace a working one.
          if (same && previous && await db.getFileBlob(previous)) continue;
          let blob;
          try { blob = await decodeBackupMedia(value,kind); } catch { /* included in missing count */ }
          if (blob) {
            const id = db.uid();
            blobs.push({id,blob,type:blob.type});
            record[fileKey] = id;
            if (local?.dirty) record[kind === 'cover' ? 'coverChanged' : 'audioChanged'] = true;
          } else {
            // A partial import must not remove a working local attachment.
            if (previous && !same) record[fileKey] = previous;
            else if (value || working?.drive?.[idKey] || (kind === 'audio' && working?.audioSec)) missing++;
          }
        }
        if (local) {
          if (Object.keys(record).length) await db.patchBook(b.id,current => String(current.updatedAt || '') === localStamp,
            same ? current => {
              const safe = {...record};
              for (const key of ['coverFile','audioFile']) if (current[key] && current[key] !== local[key]) {
                delete safe[key]; delete safe[key === 'coverFile' ? 'coverChanged' : 'audioChanged'];
              }
              return Object.keys(safe).length ? safe : null;
            } : record,blobs);
        } else {
          // Recheck inside the local store path: no data is sent to Google as a side effect of import.
          const inserted = await db.patchBook(b.id,current => !current,record,blobs);
          if (inserted) added++;
        }
      } catch (e) { console.warn('Backup record not imported',e); errors++; }
    }
    for (const session of data.sessions || []) {
      if (!(await db.get('sessions',session.id))) await db.put('sessions',{...session,dirty:false});
    }
    const note = `Загружено. Новых книг: ${added}` + (missing || errors ? `. Недостающих файлов: ${missing}. Пропущенных записей: ${errors}.` : '');
    setBackupReport(note); toast(note,5000);
    await sync.refreshStatus();
    if (parseHash().name === 'settings') await route();
  } catch(e) { toast('Не получилось загрузить: ' + e.message,5000); }
  finally { importingBackup = false; }
}

// ===================== установка на телефон =====================
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  if (parseHash().name === 'settings') route();
});
window.addEventListener('appinstalled', () => { installPrompt = null; });
function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

// ===================== запуск =====================
window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', e => {
  if (draftNeedsGuard()) { e.preventDefault(); e.returnValue = ''; }
});
window.addEventListener('online', () => sync.syncNow());

const badge = $('#appRelease');
if (badge) {
  badge.textContent = `Сканер · ${APP_VERSION}`;
  badge.hidden = false;
}

if ('serviceWorker' in navigator && window.isSecureContext) {
  let previous = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const next = navigator.serviceWorker.controller;
    const button = $('#readyUpdate');
    if (previous && next && next !== previous && button) {
      button.hidden = false;
      button.onclick = () => {
        if (draftNeedsGuard()) { toast('Сначала сохраните или закройте текущую книгу.'); return; }
        location.reload();
      };
    }
    previous = next;
  });
  const register = navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  let lastCheck = 0;
  function checkUpdate() {
    if (Date.now() - lastCheck < 30000) return;
    lastCheck = Date.now();
    register.then(r => r.update()).catch(() => {});
  }
  checkUpdate();
  window.addEventListener('online', checkUpdate);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });
}

(async function start() {
  db.askPersist();
  try { await sync.refreshStatus(); }
  catch {
    view.innerHTML = '<div class="card stack"><b>Не удалось открыть данные летописи</b><p>Попробуйте обновить экран. Не очищайте данные приложения.</p><button id="startupRetry" class="btn" type="button">Попробовать ещё раз</button></div>';
    $('#startupRetry').onclick = () => location.reload();
    return;
  }
  await route();
  void sync.syncNow();
})();
