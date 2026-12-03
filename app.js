import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut,
  sendEmailVerification, sendPasswordResetEmail, updateProfile, reauthenticateWithCredential,
  EmailAuthProvider, updatePassword
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  doc, getDoc, getDocs, setDoc, updateDoc, addDoc, collection, query, where, orderBy, onSnapshot,
  runTransaction, writeBatch, serverTimestamp, deleteField
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { firebaseConfig, DB_ID } from './config.js';
import {
  $, esc, money, pad, dkey, mkey, hm, monthLabel, dateRu, token, normPhone, QR_PREFIX, qrSvg, toast, baseUrl
} from './util.js';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
auth.languageCode = 'ru';
let db;
try { db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }, DB_ID); }
catch (e) { db = initializeFirestore(app, {}, DB_ID); }

/* ================= состояние ================= */
let U = null;              // пользователь Firebase
let O = null;              // документ владельца (настройки)
let EMPS = new Map();      // сотрудники
let MEALS = [];            // выдачи за текущий месяц (живые)
let PRICES = [];           // история цен
let unsubs = [];
const ownerPath = () => ['owners', U.uid];

const ICONS = {
  dash: '<path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z"/>',
  scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10"/>',
  emps: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  report: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5"/>',
  settings: '<path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'
};
const PAGES = [['dash', 'Сводка'], ['scan', 'Выдача'], ['emps', 'Сотрудники'], ['report', 'Удержания'], ['settings', 'Настройки']];
const ico = k => '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[k] + '</svg>';

/* ================= экраны ================= */
function show(id) { for (const s of ['boot', 'auth', 'verify', 'shell']) $('#' + s).hidden = s !== id; }

const AUTH_ERR = {
  'auth/invalid-email': 'Неверный формат почты',
  'auth/missing-password': 'Введите пароль',
  'auth/weak-password': 'Пароль слишком простой — минимум 8 символов',
  'auth/email-already-in-use': 'Эта почта уже зарегистрирована',
  'auth/invalid-credential': 'Неверная почта или пароль',
  'auth/wrong-password': 'Неверный пароль',
  'auth/user-not-found': 'Неверная почта или пароль',
  'auth/too-many-requests': 'Слишком много попыток. Подождите несколько минут',
  'auth/network-request-failed': 'Нет интернета',
  'auth/requires-recent-login': 'Войдите заново и повторите'
};
const authErr = e => AUTH_ERR[e?.code] || 'Ошибка: ' + (e?.code || e?.message || 'неизвестно');

document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => {
  for (const f of ['fLogin', 'fReg', 'fReset']) $('#' + f).hidden = f !== b.dataset.go;
}));

$('#fLogin').addEventListener('submit', async e => {
  e.preventDefault(); $('#lErr').textContent = '';
  try { await signInWithEmailAndPassword(auth, $('#lEmail').value.trim(), $('#lPass').value); }
  catch (err) { $('#lErr').textContent = authErr(err); }
});
$('#fReg').addEventListener('submit', async e => {
  e.preventDefault(); $('#rErr').textContent = '';
  const company = $('#rCompany').value.trim(), pass = $('#rPass').value;
  if (!company) { $('#rErr').textContent = 'Введите название столовой'; return; }
  if (pass.length < 8) { $('#rErr').textContent = 'Пароль — минимум 8 символов'; return; }
  try {
    const cred = await createUserWithEmailAndPassword(auth, $('#rEmail').value.trim(), pass);
    await updateProfile(cred.user, { displayName: company.slice(0, 120) });
    await sendEmailVerification(cred.user, { url: baseUrl() });
    showVerify(cred.user);
  } catch (err) { $('#rErr').textContent = authErr(err); }
});
$('#fReset').addEventListener('submit', async e => {
  e.preventDefault(); $('#pErr').textContent = '';
  try { await sendPasswordResetEmail(auth, $('#pEmail').value.trim()); $('#pErr').textContent = ''; toast('Если почта зарегистрирована, письмо уже в пути'); $('[data-go="fLogin"]').click(); }
  catch (err) { $('#pErr').textContent = authErr(err); }
});

function showVerify(u) { $('#vEmail').textContent = u.email; show('verify'); }
$('#vDone').addEventListener('click', async () => {
  $('#vErr').textContent = '';
  await auth.currentUser?.reload();
  if (auth.currentUser?.emailVerified) { await auth.currentUser.getIdToken(true); start(auth.currentUser); }
  else $('#vErr').textContent = 'Почта ещё не подтверждена — откройте ссылку из письма';
});
$('#vResend').addEventListener('click', async () => {
  try { await sendEmailVerification(auth.currentUser, { url: baseUrl() }); toast('Письмо отправлено ещё раз'); }
  catch (err) { $('#vErr').textContent = authErr(err); }
});
const doLogout = () => { stopCam(); signOut(auth); };
$('#vOut').addEventListener('click', doLogout);
$('#logout').addEventListener('click', doLogout);
$('#logout2').addEventListener('click', doLogout);

onAuthStateChanged(auth, async u => {
  unsubs.forEach(f => f()); unsubs = []; O = null; EMPS = new Map(); MEALS = []; PRICES = [];
  if (!u) { U = null; show('auth'); return; }
  if (!u.emailVerified) { try { await u.reload(); } catch (e) { } u = auth.currentUser; }
  if (!u.emailVerified) { showVerify(u); return; }
  try { const r = await u.getIdTokenResult(); if (!r.claims.email_verified) await u.getIdToken(true); } catch (e) { }
  start(u);
});

/* ================= запуск приложения ================= */
function start(u) {
  unsubs.forEach(f => f()); unsubs = [];
  U = u;
  const oref = doc(db, ...ownerPath());
  $('#navLinks').innerHTML = PAGES.map(([k, t]) => '<a href="#' + k + '" data-p="' + k + '">' + ico(k) + esc(t) + '</a>').join('');
  $('#tabbar').innerHTML = PAGES.map(([k, t]) => '<a href="#' + k + '" data-p="' + k + '">' + ico(k) + esc(t) + '</a>').join('');
  $('#sideEmail').textContent = u.email; $('#stEmail').textContent = u.email; $('#spUser').value = u.email;
  show('shell'); route();

  unsubs.push(onSnapshot(oref, async s => {
    if (!s.exists()) {
      if (s.metadata.fromCache) return;
      try { await setDoc(oref, { company: (u.displayName || 'Моя столовая').slice(0, 120), email: u.email, price: 0, limit: 1, createdAt: serverTimestamp() }); }
      catch (e) { console.error(e); toast('Не удалось создать профиль'); }
      return;
    }
    O = s.data();
    $('#sideCompany').textContent = O.company; $('#topCompany').textContent = O.company;
    refresh();
  }, err => { console.error(err); toast('Нет доступа к данным'); }));

  unsubs.push(onSnapshot(collection(db, ...ownerPath(), 'employees'), s => {
    EMPS = new Map(s.docs.map(d => [d.id, { id: d.id, ...d.data() }]));
    refresh();
  }));

  const m = mkey();
  unsubs.push(onSnapshot(query(collection(db, ...ownerPath(), 'meals'), where('date', '>=', m + '-01'), where('date', '<=', m + '-31')), s => {
    MEALS = s.docs.map(d => ({ id: d.id, ...d.data() }));
    refresh();
  }));

  unsubs.push(onSnapshot(query(collection(db, ...ownerPath(), 'prices'), orderBy('at', 'desc')), s => {
    PRICES = s.docs.map(d => d.data()); if (current === 'settings') renderSettings();
  }));
}

/* ================= маршрутизация ================= */
let current = 'dash';
function route() {
  const h = location.hash.slice(1);
  current = PAGES.some(p => p[0] === h) ? h : 'dash';
  document.querySelectorAll('[data-page]').forEach(s => s.hidden = s.dataset.page !== current);
  document.querySelectorAll('[data-p]').forEach(a => a.classList.toggle('on', a.dataset.p === current));
  if (current !== 'scan' && stream) stopCam();
  refresh(true);
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', () => { if (U) route(); });

function refresh(full) {
  if (!U || !O) return;
  if (current === 'dash') renderDash();
  if (current === 'scan') renderScanFeed();
  if (current === 'emps') renderEmps();
  if (current === 'report') { if (full || $('#rMonth').value === mkey()) renderReport(); }
  if (current === 'settings' && full) renderSettings();
}

const live = () => MEALS.filter(m => !m.cancelled);

/* ================= сводка ================= */
let selFrom = dkey(), selTo = dkey(); let rangeCache = {};
const inSel = d => d >= selFrom && d <= selTo;
async function rangeMeals(a, b) {
  const m = mkey();
  if (a.slice(0, 7) === m && b.slice(0, 7) === m) return MEALS.filter(x => x.date >= a && x.date <= b);
  const k = a + '|' + b;
  if (rangeCache[k]) return rangeCache[k];
  const s = await getDocs(query(collection(db, ...ownerPath(), 'meals'), where('date', '>=', a), where('date', '<=', b)));
  return (rangeCache[k] = s.docs.map(x => ({ id: x.id, ...x.data() })));
}
const sumP = a => a.reduce((s, m) => s + m.price, 0);
const shortRu = k => { const [y, m, d] = k.split('-'); return +d + '.' + m; };
function periodLabel(a, b) {
  const t = dkey();
  if (a === b) return a === t ? 'сегодня' : 'за ' + dateRu(a);
  if (a.slice(0, 7) === b.slice(0, 7)) return 'за ' + (+a.slice(8)) + '–' + dateRu(b);
  return 'за ' + dateRu(a) + ' – ' + dateRu(b);
}
async function renderDay() {
  const a = selFrom, b = selTo, all = live(), one = a === b;
  let list = [];
  try { list = await rangeMeals(a, b); } catch (e) { console.error(e); toast('Не удалось загрузить период'); }
  if (a !== selFrom || b !== selTo) return;
  const ok = list.filter(m => !m.cancelled), lbl = periodLabel(a, b);
  $('#dFrom').value = a; $('#dTo').value = b; $('#dFrom').max = dkey(); $('#dTo').max = dkey();
  $('#dKpi').innerHTML = [
    ['Обедов ' + lbl, ok.length, 'var(--red)'], ['Сумма ' + lbl, money(sumP(ok)), 'var(--green)'],
    ['Обедов за месяц', all.length, 'var(--blue)'], ['К удержанию за месяц', money(sumP(all)), 'var(--orange)']
  ].map(k => '<div class="kpi" style="--c:' + k[2] + '"><span>' + esc(k[0]) + '</span><b>' + esc(k[1]) + '</b></div>').join('');
  $('#dDayTitle').textContent = 'Кто обедал ' + lbl;
  $('#dDayCount').textContent = ok.length;
  const srt = list.slice().sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time));
  $('#dDayList').innerHTML = srt.length ? srt.slice(0, 1000).map(m => '<li' + (m.cancelled ? ' style="opacity:.5;text-decoration:line-through"' : '') + '><time' + (one ? '' : ' style="width:96px"') + '>' + (one ? '' : esc(shortRu(m.date)) + ' ') + esc(m.time) + '</time><span>' + esc(m.name) + '</span><span class="r">' + money(m.price) + '</span>' + (m.cancelled ? '<span class="small muted">отменён</span>' : '<button class="btn sm ghost danger" data-dcancel="' + esc(m.id) + '">Удалить</button>') + '</li>').join('') : '<li class="muted">За этот период обедов не было</li>';
  document.querySelectorAll('#dBars .b').forEach(x => x.classList.toggle('sel', inSel(x.dataset.day)));
  renderDay.list = list;
}
function setPeriod(a, b) {
  const t = dkey();
  a = a && a <= t ? a : t; b = b && b <= t ? b : t;
  if (a > b) [a, b] = [b, a];
  selFrom = a; selTo = b; renderDash();
}
$('#dFrom').addEventListener('change', () => setPeriod($('#dFrom').value, $('#dTo').value < $('#dFrom').value ? $('#dFrom').value : $('#dTo').value));
$('#dTo').addEventListener('change', () => setPeriod($('#dFrom').value > $('#dTo').value ? $('#dTo').value : $('#dFrom').value, $('#dTo').value));
$('#dTodayBtn').addEventListener('click', () => setPeriod(dkey(), dkey()));
$('#dMonthBtn').addEventListener('click', () => setPeriod(mkey() + '-01', dkey()));
$('#dBars').addEventListener('click', e => { const b = e.target.closest('.b'); if (b?.dataset.day && b.dataset.day <= dkey()) setPeriod(b.dataset.day, b.dataset.day); });
$('#dDayList').addEventListener('click', e => {
  const id = e.target.closest('[data-dcancel]')?.dataset.dcancel; if (!id) return;
  const m = (renderDay.list || []).find(x => x.id === id); if (!m) return;
  confirmDlg('Удалить обед?', esc(m.name) + ', ' + esc(dateRu(m.date)) + ' ' + esc(m.time) + ' — ' + money(m.price) + '.<br>Удержание за этот обед не будет начислено. Запись останется зачёркнутой для истории.', 'Удалить', async () => {
    const mref = doc(db, ...ownerPath(), 'meals', id), dref = doc(db, ...ownerPath(), 'daily', m.empId + '_' + m.date);
    await runTransaction(db, async tx => {
      const s = await tx.get(dref);
      tx.update(mref, { cancelled: true, cancelledAt: serverTimestamp() });
      if (s.exists()) tx.set(dref, { n: Math.max(0, s.data().n - 1), last: s.data().last });
    });
    rangeCache = {}; toast('Обед удалён'); renderDash();
  });
});
function renderDash() {
  const all = live();
  renderDay();

  const now = new Date(), days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(), cnt = Array(days).fill(0);
  all.forEach(m => cnt[+m.date.slice(8) - 1]++);
  const mx = Math.max(1, ...cnt);
  $('#dBars').innerHTML = cnt.map((c, i) => '<div class="b' + (i + 1 === now.getDate() ? ' today' : '') + (inSel(mkey() + '-' + pad(i + 1)) ? ' sel' : '') + '" data-day="' + mkey() + '-' + pad(i + 1) + '" title="' + (i + 1) + ' число: ' + c + '"><i style="height:' + (c / mx * 100) + '%"></i><small>' + ((i + 1) % 5 === 0 || i === 0 ? i + 1 : '') + '</small></div>').join('');

  const by = {}; all.forEach(m => { (by[m.empId] ||= { name: m.name, n: 0, s: 0 }); by[m.empId].n++; by[m.empId].s += m.price; });
  const top = Object.values(by).sort((a, b) => b.s - a.s).slice(0, 6);
  $('#dTop').innerHTML = top.length ? top.map(x => '<li><span>' + esc(x.name) + '</span><span class="r">' + x.n + ' · ' + money(x.s) + '</span></li>').join('') : '<li class="muted">В этом месяце обедов ещё не было</li>';

  const steps = [[O.price > 0, 'Укажите цену обеда в <a href="#settings">настройках</a>'], [EMPS.size > 0, 'Добавьте <a href="#emps">сотрудников</a> или загрузите Excel'], [MEALS.length > 0, 'Отправьте сотрудникам QR в WhatsApp и откройте <a href="#scan">выдачу</a>']];
  $('#onboard').hidden = steps.every(s => s[0]);
  $('#obSteps').innerHTML = steps.map(s => '<li class="' + (s[0] ? 'done' : '') + '">' + s[1] + '</li>').join('');
}

/* ================= выдача ================= */
let stream = null, scanTimer = null, detector = null, lastCode = '', lastAt = 0, busy = false;
const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
$('#camOn').addEventListener('click', startCam);
$('#camOff').addEventListener('click', stopCam);
async function startCam() {
  audio();   // звук разрешается только после нажатия кнопки
  $('#camErr').textContent = '';
  if (!navigator.mediaDevices?.getUserMedia) { $('#camErr').textContent = 'Браузер не даёт камеру. Откройте сайт в Safari или Chrome.'; return; }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
  } catch (e) { stream = null; $('#camErr').textContent = 'Нет доступа к камере. Разрешите камеру в настройках браузера.'; return; }
  const v = $('#vid'); v.srcObject = stream; v.hidden = false;
  try { await v.play(); } catch (e) { }
  detector = null;
  if ('BarcodeDetector' in window) { try { const f = await window.BarcodeDetector.getSupportedFormats(); if (f.includes('qr_code')) detector = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { } }
  if (!detector && !window.jsQR) { $('#camErr').textContent = 'Сканер не загрузился, обновите страницу'; stopCam(); return; }
  $('#camPh').hidden = true; $('#guide').hidden = false; $('#camOff').hidden = false;
  scanLoop();
}
async function scanLoop() {
  if (!stream) return;
  const v = $('#vid');
  if (v.readyState >= 2 && !busy && v.videoWidth) {
    try {
      let text = null;
      if (detector) { const r = await detector.detect(v); if (r.length) text = r[0].rawValue; }
      else {
        const w = v.videoWidth, h = v.videoHeight, s = Math.min(1, 800 / Math.max(w, h));
        cv.width = Math.round(w * s); cv.height = Math.round(h * s);
        cx.drawImage(v, 0, 0, cv.width, cv.height);
        const d = cx.getImageData(0, 0, cv.width, cv.height);
        const r = window.jsQR(d.data, d.width, d.height, { inversionAttempts: 'dontInvert' });
        if (r && r.data) text = r.data;
      }
      if (text) onCode(text);
    } catch (e) { }
  }
  scanTimer = setTimeout(scanLoop, detector ? 120 : 160);
}
function stopCam() {
  clearTimeout(scanTimer); scanTimer = null;
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
  const v = $('#vid'); if (v) { v.srcObject = null; v.hidden = true; }
  $('#camPh').hidden = false; $('#guide').hidden = true; $('#camOff').hidden = true; $('#flash').hidden = true;
}
const seen = new Map(); let pauseUntil = 0;
function onCode(text) {
  const now = Date.now();
  if (busy || now < pauseUntil) return;
  const t = seen.get(text);
  if (t && now - t < 120000) return;   // тот же QR 2 минуты не засчитываем повторно
  seen.set(text, now); pauseUntil = now + 2500;
  handleCode(text);
}
async function handleCode(text) {
  const m = /^12M:([A-Za-z0-9_-]{20,64})$/.exec(String(text).trim());
  if (!m) return result('bad', 'Чужой QR', null, 'Это не пропуск на обед');
  busy = true;
  try {
    const b = await getDoc(doc(db, 'badges', m[1]));
    if (!b.exists() || b.data().ownerId !== U.uid) return result('bad', 'QR недействителен', null, 'Сотрудник удалён или код перевыпущен');
    const k = await issue(b.data().empId);
    if (k === 'bad') seen.delete(text);
  } catch (e) { seen.delete(text); result('bad', 'Ошибка', null, navigator.onLine ? 'Попробуйте ещё раз' : 'Нет интернета'); }
  finally { busy = false; }
}
$('#manual').addEventListener('submit', async e => {
  e.preventDefault();
  const q = $('#mName').value.trim().toLowerCase(); if (!q) return;
  const list = [...EMPS.values()].filter(x => x.name.toLowerCase() === q);
  const hit = list[0] || [...EMPS.values()].find(x => x.name.toLowerCase().includes(q));
  if (!hit) { result('bad', 'Не найден', null, 'Нет сотрудника «' + $('#mName').value.trim() + '»'); return; }
  $('#mName').value = '';
  await issue(hit.id);
});

async function issue(empId) {
  if (!O) return result('bad', 'Подождите', null, 'Данные ещё загружаются');
  const e = EMPS.get(empId);
  if (!e) return result('bad', 'Сотрудник не найден', null, 'Возможно, его удалили');
  if (!(O.price > 0)) return result('warn', 'Цена не задана', e, 'Укажите цену обеда в настройках');
  const d = dkey(), t = hm(), price = O.price, limit = empLimit(e);
  const dref = doc(db, ...ownerPath(), 'daily', empId + '_' + d);
  const mref = doc(collection(db, ...ownerPath(), 'meals'));
  try {
    const r = await runTransaction(db, async tx => {
      const s = await tx.get(dref);
      const n = s.exists() ? s.data().n : 0;
      if (n >= limit) return { over: true, last: s.data().last };
      tx.set(dref, { n: n + 1, last: t });
      tx.set(mref, { empId, name: e.name, date: d, time: t, price, at: serverTimestamp(), cancelled: false });
      return { ok: true };
    });
    if (r.over) { return result('warn', 'Уже обедал', e, 'Сегодня в ' + r.last + (limit > 1 ? ' · лимит ' + limit + ' в день' : '')); }
    const mine = live().filter(x => x.empId === empId);
    const n = mine.length + (mine.some(x => x.id === mref.id) ? 0 : 1), s = mine.reduce((a, x) => a + x.price, 0) + (mine.some(x => x.id === mref.id) ? 0 : price);
    return result('ok', 'Обед выдан', e, money(price) + ' · за месяц ' + n + ' обед. на ' + money(s));
  } catch (err) {
    console.error(err);
    return result('bad', 'Не записано', e, navigator.onLine ? 'Ошибка сохранения, повторите' : 'Нет интернета — выдача не записана');
  }
}
function result(kind, st, e, meta) {
  const r = $('#res'); r.className = 'result ' + kind;
  r.innerHTML = '<div class="st">' + esc(st) + '</div>' + (e ? '<div class="nm">' + esc(e.name) + '</div>' : '') + '<div class="muted">' + esc(meta) + '</div>';
  const f = $('#flash');
  if (stream) {
    f.className = 'flash ' + kind; f.hidden = false;
    f.innerHTML = '<b>' + esc(st) + '</b>' + (e ? '<span>' + esc(e.name) + '</span>' : '') + '<small>' + esc(meta) + '</small>';
    clearTimeout(result.t); result.t = setTimeout(() => { f.hidden = true; }, 6000);
  }
  try { navigator.vibrate?.(kind === 'ok' ? 120 : [150, 80, 150, 80, 150]); } catch (x) { }
  beep(kind);
  return kind;
}
let actx;
function audio() {
  try { actx ||= new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) { }
  return actx;
}
function tone(f, t0, dur, type, vol) {
  const a = actx, o = a.createOscillator(), g = a.createGain(), s = a.currentTime + t0;
  o.type = type; o.frequency.value = f;
  g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(vol, s + 0.01);
  g.gain.setValueAtTime(vol, s + dur - 0.03); g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
  o.connect(g); g.connect(a.destination); o.start(s); o.stop(s + dur + 0.02);
}
function beep(kind) {
  if (!audio()) return;
  try {
    if (kind === 'ok') { tone(988, 0, 0.12, 'square', 0.6); tone(1319, 0.13, 0.25, 'square', 0.6); }          // «динь-дон» вверх
    else if (kind === 'warn') { [0, 0.22, 0.44].forEach(t => tone(392, t, 0.16, 'sawtooth', 0.8)); }          // три коротких гудка
    else { tone(185, 0, 0.7, 'sawtooth', 0.85); }                                                               // длинный низкий гудок
  } catch (e) { }
}
function renderScanFeed() {
  $('#sPrice').textContent = O.price > 0 ? 'Цена обеда: ' + money(O.price) : 'Цена обеда не задана';
  $('#empList').innerHTML = [...EMPS.values()].map(x => '<option value="' + esc(x.name) + '">').join('');
  const t = dkey(), list = MEALS.filter(m => m.date === t).sort((a, b) => b.time.localeCompare(a.time));
  $('#sCount').textContent = list.filter(m => !m.cancelled).length;
  $('#sFeed').innerHTML = list.length ? list.map(m => '<li' + (m.cancelled ? ' style="opacity:.5;text-decoration:line-through"' : '') + '><time>' + esc(m.time) + '</time><span>' + esc(m.name) + '</span><span class="r">' + money(m.price) + '</span>' + (m.cancelled ? '' : '<button class="btn sm ghost" data-cancel="' + esc(m.id) + '">Отменить</button>') + '</li>').join('') : '<li class="muted">Сегодня ещё никто не обедал</li>';
}
$('#sFeed').addEventListener('click', e => {
  const id = e.target.closest('[data-cancel]')?.dataset.cancel; if (!id) return;
  const m = MEALS.find(x => x.id === id); if (!m) return;
  confirmDlg('Отменить выдачу?', esc(m.name) + ', ' + esc(m.time) + ' — ' + money(m.price) + '. Удержание за этот обед не будет начислено.', 'Отменить выдачу', async () => {
    const mref = doc(db, ...ownerPath(), 'meals', id), dref = doc(db, ...ownerPath(), 'daily', m.empId + '_' + m.date);
    await runTransaction(db, async tx => {
      const s = await tx.get(dref);
      tx.update(mref, { cancelled: true, cancelledAt: serverTimestamp() });
      if (s.exists()) tx.set(dref, { n: Math.max(0, s.data().n - 1), last: s.data().last });
    });
    toast('Выдача отменена');
  });
});

/* ================= сотрудники ================= */
const empUrl = e => baseUrl() + 'e.html?t=' + encodeURIComponent(e.token);
const waLink = (phone, text) => 'https://wa.me/' + (normPhone(phone) || '') + '?text=' + encodeURIComponent(text);
const waBadgeText = e => 'Здравствуйте, ' + e.name + '! Ваш QR-код для обедов в столовой «' + O.company + '»:\n' + empUrl(e) + '\n\nПокажите его на раздаче. Никому не пересылайте эту ссылку.';

function renderEmps() {
  const q = $('#eSearch').value.trim().toLowerCase(), cnt = {};
  live().forEach(m => cnt[m.empId] = (cnt[m.empId] || 0) + 1);
  const list = [...EMPS.values()].filter(e => !q || e.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  $('#eCount').textContent = 'Всего: ' + EMPS.size;
  const lim = e => '<select class="limsel" data-lim="' + esc(e.id) + '"><option value="">Общий (' + (O.limit || 1) + ')</option>' + [1, 2, 3, 4, 5].map(n => '<option value="' + n + '"' + (e.limit === n ? ' selected' : '') + '>' + n + '</option>').join('') + '</select>';
  $('#eBody').innerHTML = list.length ? list.map(e => '<tr><td><b>' + esc(e.name) + '</b></td><td>' + (e.phone ? esc(e.phone) : '<span class="muted">—</span>') + '</td><td>' + lim(e) + '</td><td class="n">' + (cnt[e.id] || 0) + '</td><td class="act"><div class="row" style="justify-content:flex-end">' +
    '<a class="btn sm wa" target="_blank" rel="noopener" href="' + esc(waLink(e.phone, waBadgeText(e))) + '">WhatsApp</a>' +
    '<button class="btn sm" data-qr="' + esc(e.id) + '">QR</button>' +
    '<button class="btn sm" data-edit="' + esc(e.id) + '">Изменить</button>' +
    '<button class="btn sm danger" data-del="' + esc(e.id) + '">Удалить</button></div></td></tr>').join('')
    : '<tr><td colspan="5" class="empty">' + (EMPS.size ? 'Никого не нашли' : 'Сотрудников пока нет. Добавьте вручную или загрузите Excel.') + '</td></tr>';
}
$('#eSearch').addEventListener('input', renderEmps);
const empLimit = e => e.limit || O.limit || 1;
$('#eBody').addEventListener('change', async ev => {
  const s = ev.target.closest('[data-lim]'); if (!s) return;
  const v = parseInt(s.value, 10);
  try {
    await updateDoc(doc(db, ...ownerPath(), 'employees', s.dataset.lim), { limit: v >= 1 ? v : deleteField(), updatedAt: serverTimestamp() });
    toast(v >= 1 ? 'Лимит: ' + v + ' в день' : 'Лимит как в настройках');
  } catch (err) { console.error(err); toast('Не удалось сохранить лимит'); renderEmps(); }
});

async function addEmployees(rows) {
  if (!O) throw new Error('Профиль ещё не загрузился');
  // rows: [{name, phone}]; пачками по 200 (по 2 записи на сотрудника)
  for (let i = 0; i < rows.length; i += 200) {
    const b = writeBatch(db);
    for (const r of rows.slice(i, i + 200)) {
      const t = token(), eref = doc(collection(db, ...ownerPath(), 'employees'));
      b.set(eref, { name: r.name, phone: r.phone, token: t, createdAt: serverTimestamp() });
      b.set(doc(db, 'badges', t), { ownerId: U.uid, empId: eref.id, name: r.name, company: O.company });
    }
    await b.commit();
  }
}
const cleanName = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 120);
const cleanPhone = s => String(s || '').replace(/[^\d+]/g, '').slice(0, 20);

$('#addEmp').addEventListener('submit', async e => {
  e.preventDefault();
  const name = cleanName($('#eName').value); if (!name) return;
  if ([...EMPS.values()].some(x => x.name.toLowerCase() === name.toLowerCase())) { toast('Такой сотрудник уже есть'); return; }
  try { await addEmployees([{ name, phone: cleanPhone($('#ePhone').value) }]); $('#eName').value = ''; $('#ePhone').value = ''; $('#eName').focus(); toast('Сотрудник добавлен'); }
  catch (err) { console.error(err); toast('Не удалось сохранить'); }
});

$('#xlsTpl').addEventListener('click', () => {
  if (!window.XLSX) return toast('Excel-модуль не загрузился');
  const ws = XLSX.utils.aoa_to_sheet([['ФИО', 'Телефон'], ['Иванов Иван Иванович', '87011234567']]);
  ws['!cols'] = [{ wch: 36 }, { wch: 16 }];
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Сотрудники'); XLSX.writeFile(wb, 'Шаблон_сотрудники.xlsx');
});
$('#xlsIn').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (!window.XLSX) return toast('Excel-модуль не загрузился');
  try {
    const wb = XLSX.read(await f.arrayBuffer());
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
    let ni = 0, pi = 1, start = 0;
    const head = (rows[0] || []).map(c => String(c).toLowerCase());
    const hn = head.findIndex(c => /фио|имя|сотрудник|name/.test(c)), hp = head.findIndex(c => /тел|whats|phone|номер/.test(c));
    if (hn >= 0) { ni = hn; pi = hp >= 0 ? hp : (hn === 0 ? 1 : 0); start = 1; }
    const have = new Set([...EMPS.values()].map(x => x.name.toLowerCase())), seen = new Set(), add = [];
    let dup = 0;
    for (const r of rows.slice(start)) {
      const name = cleanName(r[ni]); if (!name || name.length < 2) continue;
      const k = name.toLowerCase(); if (have.has(k) || seen.has(k)) { dup++; continue; }
      seen.add(k); add.push({ name, phone: cleanPhone(r[pi]) });
    }
    if (!add.length) return toast(dup ? 'Все сотрудники из файла уже есть' : 'В файле не нашли ФИО');
    if (add.length > 2000) return toast('Слишком много строк (максимум 2000 за раз)');
    confirmDlg('Загрузить сотрудников?', 'Новых: <b>' + add.length + '</b>' + (dup ? ', уже есть (пропустим): ' + dup : '') + '.<br><span class="muted small">Первые: ' + add.slice(0, 3).map(x => esc(x.name)).join(', ') + '</span>', 'Загрузить', async () => {
      await addEmployees(add); toast('Загружено: ' + add.length);
    });
  } catch (err) { console.error(err); toast('Не удалось прочитать файл'); }
});

$('#eBody').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const emp = EMPS.get(b.dataset.qr || b.dataset.edit || b.dataset.del); if (!emp) return;
  if (b.dataset.qr) showQr(emp);
  if (b.dataset.edit) editEmp(emp);
  if (b.dataset.del) confirmDlg('Удалить сотрудника?', '<b>' + esc(emp.name) + '</b> будет удалён, его QR перестанет работать. Уже записанные обеды останутся в отчётах.', 'Удалить', async () => {
    const bt = writeBatch(db);
    bt.delete(doc(db, ...ownerPath(), 'employees', emp.id)); bt.delete(doc(db, 'badges', emp.token));
    await bt.commit(); toast('Сотрудник удалён');
  });
});
function showQr(emp) {
  openDlg('<h2>' + esc(emp.name) + '</h2><div class="qr">' + qrSvg(QR_PREFIX + emp.token) + '</div>' +
    '<p class="muted small" style="margin:0">Этот же код сотрудник видит по своей ссылке.</p>' +
    '<a class="btn wa" target="_blank" rel="noopener" href="' + esc(waLink(emp.phone, waBadgeText(emp))) + '">Отправить в WhatsApp</a>' +
    '<button class="btn" id="dCopy">Скопировать ссылку</button>' +
    '<button class="btn danger" id="dRe">Перевыпустить QR</button>' +
    '<button class="btn ghost" data-close>Закрыть</button>');
  $('#dCopy').onclick = () => copy(empUrl(emp));
  $('#dRe').onclick = () => confirmDlg('Перевыпустить QR?', 'Старый код и ссылка ' + esc(emp.name) + ' перестанут работать. Новую ссылку нужно будет отправить заново.', 'Перевыпустить', async () => {
    const t = token(), bt = writeBatch(db);
    bt.delete(doc(db, 'badges', emp.token));
    bt.set(doc(db, 'badges', t), { ownerId: U.uid, empId: emp.id, name: emp.name, company: O.company });
    bt.update(doc(db, ...ownerPath(), 'employees', emp.id), { token: t, updatedAt: serverTimestamp() });
    await bt.commit(); toast('QR перевыпущен'); showQr({ ...emp, token: t });
  });
}
function editEmp(emp) {
  openDlg('<h2>Изменить сотрудника</h2><label>ФИО<input id="edN" maxlength="120"></label><label>Телефон WhatsApp<input id="edP" type="tel" maxlength="20"></label><div class="row"><button class="btn pri" id="edS">Сохранить</button><button class="btn ghost" data-close>Отмена</button></div>');
  $('#edN').value = emp.name; $('#edP').value = emp.phone || '';
  $('#edS').onclick = async () => {
    const name = cleanName($('#edN').value); if (!name) return;
    const bt = writeBatch(db);
    bt.update(doc(db, ...ownerPath(), 'employees', emp.id), { name, phone: cleanPhone($('#edP').value), updatedAt: serverTimestamp() });
    bt.set(doc(db, 'badges', emp.token), { ownerId: U.uid, empId: emp.id, name, company: O.company });
    await bt.commit(); closeDlg(); toast('Сохранено');
  };
}

/* ================= удержания ================= */
let RMEALS = [];
function fillMonths() {
  const sel = $('#rMonth'), now = new Date(), opts = [];
  for (let i = 0; i < 13; i++) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); opts.push('<option value="' + mkey(d) + '">' + monthLabel(mkey(d)) + '</option>'); }
  sel.innerHTML = opts.join('');
}
fillMonths();
$('#rMonth').addEventListener('change', renderReport);
async function loadMonth(ym) {
  if (ym === mkey()) return live();
  const s = await getDocs(query(collection(db, ...ownerPath(), 'meals'), where('date', '>=', ym + '-01'), where('date', '<=', ym + '-31')));
  return s.docs.map(d => ({ id: d.id, ...d.data() })).filter(m => !m.cancelled);
}
function groupMonth(meals) {
  const by = {};
  meals.forEach(m => { const g = (by[m.empId] ||= { empId: m.empId, name: m.name, items: [], sum: 0 }); g.items.push(m); g.sum += m.price; });
  return Object.values(by).map(g => { g.items.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)); return g; }).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}
let openRow = null;
async function renderReport() {
  const ym = $('#rMonth').value;
  try { RMEALS = await loadMonth(ym); } catch (e) { console.error(e); toast('Не удалось загрузить месяц'); RMEALS = []; }
  if ($('#rMonth').value !== ym) return;
  const g = groupMonth(RMEALS), tot = g.reduce((a, x) => a + x.sum, 0);
  $('#rKpi').innerHTML = [['Сотрудников', g.length, 'var(--blue)'], ['Обедов', RMEALS.length, 'var(--green)'], ['К удержанию', money(tot), 'var(--red)'], ['Средний чек на человека', money(g.length ? tot / g.length : 0), 'var(--orange)']]
    .map(k => '<div class="kpi" style="--c:' + k[2] + '"><span>' + k[0] + '</span><b>' + esc(k[1]) + '</b></div>').join('');
  $('#rBody').innerHTML = g.length ? g.map(x => {
    const open = openRow === x.empId;
    return '<tr><td><b>' + esc(x.name) + '</b>' + (EMPS.has(x.empId) ? '' : ' <span class="pill">удалён</span>') + '</td><td class="n">' + x.items.length + '</td><td class="n">' + money(x.sum) + '</td><td class="act"><div class="row" style="justify-content:flex-end">' +
      '<button class="btn sm" data-open="' + esc(x.empId) + '">' + (open ? 'Скрыть' : 'По дням') + '</button>' +
      '<button class="btn sm wa" data-share="' + esc(x.empId) + '">Отправить сотруднику</button></div></td></tr>' +
      (open ? '<tr class="sub"><td colspan="4">' + x.items.map(m => esc(dateRu(m.date)) + ' ' + esc(m.time) + ' — ' + money(m.price)).join(' · ') + '</td></tr>' : '');
  }).join('') : '<tr><td colspan="4" class="empty">За ' + esc(monthLabel(ym).toLowerCase()) + ' обедов нет</td></tr>';
  $('#rFoot').innerHTML = g.length ? '<tr><td>Итого</td><td class="n">' + RMEALS.length + '</td><td class="n">' + money(tot) + '</td><td></td></tr>' : '';
}
$('#rBody').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.open) { openRow = openRow === b.dataset.open ? null : b.dataset.open; renderReport(); return; }
  if (b.dataset.share) {
    const ym = $('#rMonth').value, g = groupMonth(RMEALS).find(x => x.empId === b.dataset.share); if (!g) return;
    const w = window.open('', '_blank');   // открываем окно сразу, чтобы браузер не заблокировал
    try {
      const ref = await addDoc(collection(db, 'shares'), {
        ownerId: U.uid, company: O.company, name: g.name, month: ym, count: g.items.length, total: g.sum,
        items: g.items.slice(0, 300).map(m => ({ d: m.date, t: m.time, p: m.price })), at: serverTimestamp()
      });
      const url = baseUrl() + 'r.html?s=' + ref.id, emp = EMPS.get(g.empId);
      const text = 'Здравствуйте, ' + g.name + '! Отчёт по обедам за ' + monthLabel(ym).toLowerCase() + ': ' + g.items.length + ' обед., удержание ' + money(g.sum) + '.\nПодробно: ' + url;
      const wa = waLink(emp?.phone, text);
      if (w) w.location.href = wa; else location.href = wa;
    } catch (err) { console.error(err); if (w) w.close(); toast('Не удалось создать ссылку'); }
  }
});
$('#rXls').addEventListener('click', () => {
  if (!window.XLSX) return toast('Excel-модуль не загрузился');
  const ym = $('#rMonth').value, g = groupMonth(RMEALS);
  if (!g.length) return toast('За этот месяц нет данных');
  const s1 = [['ФИО', 'Обедов', 'Сумма удержания, ₸']].concat(g.map(x => [x.name, x.items.length, x.sum]));
  s1.push(['Итого', RMEALS.length, g.reduce((a, x) => a + x.sum, 0)]);
  const s2 = [['Дата', 'Время', 'ФИО', 'Цена, ₸']].concat(RMEALS.slice().sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).map(m => [m.date.split('-').reverse().join('.'), m.time, m.name, m.price]));
  const wb = XLSX.utils.book_new();
  const w1 = XLSX.utils.aoa_to_sheet(s1); w1['!cols'] = [{ wch: 36 }, { wch: 10 }, { wch: 20 }];
  const w2 = XLSX.utils.aoa_to_sheet(s2); w2['!cols'] = [{ wch: 12 }, { wch: 8 }, { wch: 36 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(wb, w1, 'Удержания'); XLSX.utils.book_append_sheet(wb, w2, 'Все выдачи');
  XLSX.writeFile(wb, 'Удержания_' + (O.company || '').replace(/[^\wА-Яа-яЁё]+/g, '_').slice(0, 30) + '_' + ym + '.xlsx');
});

/* ================= настройки ================= */
function renderSettings() {
  if (!O) return;
  $('#stCompany').value = O.company; $('#stLimit').value = O.limit || 1; $('#stPrice').value = O.price || '';
  $('#stHist').innerHTML = PRICES.length ? PRICES.map((p, i) => '<li><span>' + (p.from ? 'с ' + esc(dateRu(p.from)) + ' ' + esc(p.from.slice(0, 4)) : '') + (i === 0 ? ' <span class="pill g">текущая</span>' : '') + '</span><span class="r">' + money(p.price) + '</span></li>').join('') : '<li class="muted">Цена ещё не задавалась</li>';
}
$('#setCompany').addEventListener('submit', async e => {
  e.preventDefault();
  const company = cleanName($('#stCompany').value), limit = Math.min(10, Math.max(1, parseInt($('#stLimit').value, 10) || 1));
  if (!company) return;
  try {
    await updateDoc(doc(db, ...ownerPath()), { company, limit, updatedAt: serverTimestamp() });
    if (company !== O.company) {   // обновить название на страницах сотрудников
      const list = [...EMPS.values()];
      for (let i = 0; i < list.length; i += 400) {
        const b = writeBatch(db);
        list.slice(i, i + 400).forEach(x => b.set(doc(db, 'badges', x.token), { ownerId: U.uid, empId: x.id, name: x.name, company }));
        await b.commit();
      }
    }
    toast('Сохранено');
  } catch (err) { console.error(err); toast('Не удалось сохранить'); }
});
$('#setPrice').addEventListener('submit', async e => {
  e.preventDefault();
  const price = Math.round(Number($('#stPrice').value));
  if (!(price >= 0 && price <= 1000000)) return toast('Неверная цена');
  if (price === O.price) return toast('Цена не изменилась');
  try {
    const b = writeBatch(db);
    b.update(doc(db, ...ownerPath()), { price, updatedAt: serverTimestamp() });
    b.set(doc(collection(db, ...ownerPath(), 'prices')), { price, from: dkey(), at: serverTimestamp() });
    await b.commit(); toast('Новая цена: ' + money(price));
  } catch (err) { console.error(err); toast('Не удалось сохранить'); }
});
$('#setPass').addEventListener('submit', async e => {
  e.preventDefault(); $('#spErr').textContent = '';
  const o = $('#spOld').value, n = $('#spNew').value;
  if (n.length < 8) return $('#spErr').textContent = 'Новый пароль — минимум 8 символов';
  if (n !== $('#spNew2').value) return $('#spErr').textContent = 'Пароли не совпадают';
  try {
    await reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(auth.currentUser.email, o));
    await updatePassword(auth.currentUser, n);
    e.target.reset(); toast('Пароль изменён');
  } catch (err) { $('#spErr').textContent = authErr(err); }
});

/* ================= диалоги ================= */
function openDlg(html) { $('#dlgIn').innerHTML = html; $('#dlg').hidden = false; $('#dlgIn').querySelector('button,input,a')?.focus(); }
function closeDlg() { $('#dlg').hidden = true; $('#dlgIn').innerHTML = ''; }
$('#dlg').addEventListener('click', e => { if (e.target.id === 'dlg' || e.target.closest('[data-close]')) closeDlg(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#dlg').hidden) closeDlg(); });
function confirmDlg(title, body, okText, fn) {
  openDlg('<h2>' + esc(title) + '</h2><p style="margin:0">' + body + '</p><div class="row"><button class="btn pri" id="cOk">' + esc(okText) + '</button><button class="btn ghost" data-close>Отмена</button></div>');
  $('#cOk').onclick = async () => {
    $('#cOk').disabled = true;
    try { await fn(); closeDlg(); } catch (err) { console.error(err); toast('Не получилось: ' + (navigator.onLine ? 'ошибка сохранения' : 'нет интернета')); $('#cOk').disabled = false; }
  };
}
async function copy(t) {
  try { await navigator.clipboard.writeText(t); toast('Ссылка скопирована'); }
  catch (e) { openDlg('<h2>Ссылка</h2><input value="' + esc(t) + '" readonly><button class="btn ghost" data-close>Закрыть</button>'); }
}
