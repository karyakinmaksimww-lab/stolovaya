// Публичные страницы: QR сотрудника (e.html) и отчёт сотруднику (r.html). Без входа, только чтение по секретной ссылке.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getFirestore, doc, getDoc } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { firebaseConfig, DB_ID } from './config.js';
import { $, esc, money, monthLabel, dateRu, qrSvg, QR_PREFIX } from './util.js';

const db = getFirestore(initializeApp(firebaseConfig), DB_ID);
const p = new URLSearchParams(location.search);
const box = $('#box');
const fail = t => { box.innerHTML = '<img class="logo" src="logo.png" alt="12 месяцев"><h2>Ссылка не работает</h2><p class="muted">' + esc(t) + '</p>'; };

async function badge(t) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(t)) return fail('Проверьте, что ссылка скопирована полностью.');
  try {
    const s = await getDoc(doc(db, 'badges', t));
    if (!s.exists()) return fail('Код перевыпущен или удалён. Попросите новую ссылку у бухгалтера.');
    const b = s.data();
    document.title = 'QR на обед · ' + b.name;
    box.innerHTML = '<img class="logo" src="logo.png" alt="12 месяцев"><div class="muted">' + esc(b.company) + '</div>' +
      '<div class="nm">' + esc(b.name) + '</div><div class="qr">' + qrSvg(QR_PREFIX + t) + '</div>' +
      '<p style="margin:0">Покажите этот код на раздаче.</p>' +
      '<p class="muted small" style="margin:0">Совет: добавьте страницу на главный экран телефона, чтобы открывать в один тап. Не пересылайте ссылку — по ней обед запишется на вас.</p>';
    try { await navigator.wakeLock?.request('screen'); } catch (e) { }
  } catch (e) { fail('Нет интернета или сервис недоступен. Попробуйте позже.'); }
}

async function report(id) {
  if (!/^[A-Za-z0-9]{15,40}$/.test(id)) return fail('Проверьте, что ссылка скопирована полностью.');
  try {
    const s = await getDoc(doc(db, 'shares', id));
    if (!s.exists()) return fail('Отчёт удалён или ссылка неверная.');
    const r = s.data(), at = r.at?.toDate?.();
    document.title = 'Обеды за ' + monthLabel(r.month).toLowerCase();
    box.style.textAlign = 'left';
    box.innerHTML = '<img class="logo" src="logo.png" alt="12 месяцев"><div class="muted" style="text-align:center">' + esc(r.company) + '</div>' +
      '<h2 style="text-align:center">' + esc(r.name) + '</h2><p class="muted" style="text-align:center;margin:0">Обеды за ' + esc(monthLabel(r.month).toLowerCase()) + '</p>' +
      '<div class="kpis" style="grid-template-columns:1fr 1fr;margin:8px 0 0"><div class="kpi" style="--c:var(--blue)"><span>Обедов</span><b>' + esc(r.count) + '</b></div><div class="kpi"><span>Удержание</span><b>' + money(r.total) + '</b></div></div>' +
      '<table><thead><tr><th>Дата</th><th>Время</th><th class="n">Цена</th></tr></thead><tbody>' +
      (r.items || []).map(i => '<tr><td>' + esc(dateRu(i.d)) + '</td><td>' + esc(i.t) + '</td><td class="n">' + money(i.p) + '</td></tr>').join('') +
      '</tbody></table>' + (at ? '<p class="muted small" style="margin:0">Отчёт сформирован ' + esc(at.toLocaleString('ru-RU')) + '</p>' : '');
  } catch (e) { fail('Нет интернета или сервис недоступен. Попробуйте позже.'); }
}

if (p.has('t')) badge(p.get('t')); else if (p.has('s')) report(p.get('s')); else fail('В ссылке нет кода.');
