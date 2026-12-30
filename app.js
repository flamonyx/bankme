/* ==============================================================
   Maybank2u — logik prototaip. Data disimpan dalam localStorage.
   Model: db.accounts["1644 7244 1975"] = {name, no, balance, tx[], notifs[]}
          db.session = "1644 7244 1975" | null
   ============================================================== */

const KEY = 'maybank2u.v2';
let db;
try { db = JSON.parse(localStorage.getItem(KEY)) || null; } catch { db = null; }
if (!db || !db.accounts) db = { accounts: {}, session: null, pending: [] };
db.pending ??= [];   // transfer berjadual yang belum tiba masa
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {} };

/* ---------- Pelayan (Cloudflare D1 + Functions) ----------
   Kalau database disambung, akaun dikongsi merentas telefon.
   Kalau tak (belum setup / luar talian), app guna localStorage macam biasa. */
const API = '/api';
let SERVER = false;
async function pullState() {
  try {
    const r = await fetch(API + '/state', { cache: 'no-store' });
    if (!r.ok) throw new Error('no');
    const data = await r.json();
    if (!data || typeof data.accounts !== 'object') throw new Error('bad');
    db.accounts = data.accounts;   // pelayan ialah sumber rasmi
    SERVER = true;
    save();                        // simpan cache tempatan juga
    return true;
  } catch { SERVER = false; return false; }
}
async function postJSON(path, body) {
  const r = await fetch(API + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  let data = {};
  try { data = await r.json(); } catch {}
  if (!r.ok) throw new Error(data.error || 'Ralat pelayan');
  return data;
}

/* ---------- Pembantu ---------- */
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const icon = n => `<svg class="ico" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const num = n => Math.abs(n).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rm = n => `${n < 0 ? '-' : ''}RM ${num(n)}`;
const current = () => db.session ? db.accounts[db.session] : null;
const today = () => new Date().toISOString().slice(0, 10);

/* ---------- Nombor akaun ---------- */
function genAccNo() {
  for (let i = 0; i < 50; i++) {
    const start = Math.random() < 0.5 ? '16' : '53';
    const rest = Array.from({ length: 10 }, () => Math.floor(Math.random() * 10)).join('');
    const d = start + rest;
    const no = `${d.slice(0, 4)} ${d.slice(4, 8)} ${d.slice(8, 12)}`;
    if (!db.accounts[no]) return no;
  }
  return null;
}
// Sah kan format input pengguna; terima dengan atau tanpa jarak
function normalizeNo(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.length !== 12) return null;
  if (!/^(16|53)/.test(d)) return null;
  return `${d.slice(0, 4)} ${d.slice(4, 8)} ${d.slice(8, 12)}`;
}

/* ---------- Data UI tetap ---------- */
const homeActions = [
  [['secure', 'Secure Key'], ['shield', 'Security Tips'], ['bill', 'Pay Bills', 'PROMO'], ['transfer', 'Transfer'],
   ['jar', 'Savings Jar', 'UP TO 4.75%'], ['deposit', 'Apply Fixed Deposit', 'UP TO 4.05%'], ['split', 'Split Bill'], ['ticket', 'Movies & Leisure']],
  [['reload', 'Reload'], ['paycard', 'Pay Card'], ['lock', 'Money Lock'], ['send', 'Send & Request']],
];
const featured = [['car', 'Car Insurance', 'PROMO'], ['wallet', 'Global Access', 'NEW'], ['esim', 'Travel eSIM', '88% OFF'], ['gift', 'Gift Cards', 'NEW']];
const detailActions = [
  [['transfer', 'Transfer'], ['bill', 'Pay Bills', 'PROMO'], ['reload', 'Reload', 'PROMO'], ['paycard', 'Pay Card'],
   ['lock', 'Money Lock'], ['send', 'Send & Request'], ['scanpay', 'Scan & Pay'], ['split', 'Split Bill']],
  [['jar', 'Savings Jar'], ['deposit', 'Fixed Deposit']],
];

// snapshot = baki yang dipapar di homepage. Ia TIDAK ikut db serta-merta;
// hanya dikemas kini bila tarik-untuk-refresh, log masuk, atau daftar.
const state = { hidden: false, stack: ['home'], newestFirst: true, snapshot: null };
function takeSnapshot() {
  const u = current();
  state.snapshot = u ? { no: u.no, balance: u.balance } : null;
}

/* ---------- Navigasi skrin ---------- */
const tabScreens = ['home', 'accounts'];
function show(id) {
  $$('.screen').forEach(s => s.classList.toggle('is-active', s.id === id));
  $('#tabbar').classList.toggle('away', !tabScreens.includes(id));
  $$('#tabbar [data-go]').forEach(b => b.classList.toggle('on', b.dataset.go === id));
  updateStatusbar();
}
function go(id) {
  if (id !== 'home' && !current()) { openSheet('login'); return; }
  if (id === 'home') state.stack = ['home'];
  else if (id === 'accounts') state.stack = ['home', 'accounts'];
  else if (state.stack.at(-1) !== id) state.stack.push(id);
  $('#' + id).scrollTop = 0;
  show(id);
}
function back() {
  if (state.stack.length > 1) state.stack.pop();
  show(state.stack.at(-1));
}
function updateStatusbar() {
  const s = $('.screen.is-active');
  $('#statusbar').classList.toggle('solid', s.scrollTop > 4);
  $('#statusbar').classList.toggle('on-home', s.id === 'home');
}

/* ---------- Sheets / modal ---------- */
function openSheet(name) {
  // Tutup semua lain dulu
  $$('.sheet').forEach(s => s.hidden = true);
  const sheet = $('#sheet' + name[0].toUpperCase() + name.slice(1));
  if (!sheet) return;
  sheet.hidden = false;
  // Persiapan khusus
  if (name === 'login') renderLoginList();
  if (name === 'register') { $('#regForm').reset(); $('#regErr').hidden = true; $('#regNo').value = genAccNo() || ''; resetRegPhoto(); }
  if (name === 'transfer') { $('#trfForm').reset(); $('#trfErr').hidden = true; setTrfMode('in'); $('#trfForm').from.value = 'MBB CT- '; }
  if (name === 'notifs') renderNotifs();
}
function closeSheets() { $$('.sheet').forEach(s => s.hidden = true); }

/* ---------- Render: hero, bell ---------- */
function renderHero() {
  const u = current();
  const snap = state.snapshot;          // baki lama sampai di-refresh
  const name = u ? u.name : 'Pengguna Demo';
  const hidden = state.hidden;
  $('[data-bind=name]').textContent = name;
  const avImg = $('#avatarImg'), avIco = $('#avatarIco');
  if (u && u.photo) { avImg.src = u.photo; avImg.hidden = false; avIco.hidden = true; }
  else { avImg.hidden = true; avImg.removeAttribute('src'); avIco.hidden = false; }
  $('#heroTitle').textContent = u ? 'Savings Account-i' : 'Account';
  $('#heroNo').textContent = !u || hidden ? '**** **** ****' : u.no;
  $('#heroBalance').textContent = !u || hidden || !snap ? 'RM ****' : rm(snap.balance);
  $('#eyeBtn use').setAttribute('href', hidden ? '#i-eye-off' : '#i-eye');
  $('#authBtn use').setAttribute('href', u ? '#i-logout' : '#i-login');
  $('#authBtn span').textContent = u ? 'Logout' : 'Login';
  renderBell();
}
function renderBell() {
  const u = current();
  const unread = u ? u.notifs.some(n => n.unread) : false;
  $('#bellDot').hidden = !unread;
}

/* ---------- Render: tindakan ---------- */
const actionHTML = ([ic, label, badge]) => {
  const attr = label === 'Transfer' ? `data-action="transfer"` : `data-soon="${esc(label)}"`;
  return `<button class="action" ${attr}>${badge ? `<span class="badge">${esc(badge)}</span>` : ''}${icon(ic)}<span class="label">${esc(label)}</span></button>`;
};
function renderCarousel(sel, pages) {
  const el = $(sel), dots = el.nextElementSibling;
  el.innerHTML = pages.map(p => `<div class="grid">${p.map(actionHTML).join('')}</div>`).join('');
  dots.innerHTML = pages.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('');
  el.addEventListener('scroll', () => {
    const page = Math.round(el.scrollLeft / el.clientWidth);
    [...dots.children].forEach((d, i) => d.classList.toggle('on', i === page));
  }, { passive: true });
}

/* ---------- Render: akaun & butiran ---------- */
function renderAccounts() {
  const u = current();
  const total = u ? u.balance : 0;
  $('[data-bind=total]').textContent = rm(total);

  const savingsCard = u
    ? `<button class="card" data-go="detail"><b>Savings Account-i</b><span class="no">${esc(u.no)}</span><span class="bal">${rm(u.balance)}</span><span class="chip">${icon('purse')}</span></button>`
    : `<button class="card" data-action="loginPrompt"><b>Savings Account-i</b><span class="no">Sila log masuk</span><span class="bal">RM ****</span><span class="chip">${icon('purse')}</span></button>`;

  $('#accountList').innerHTML = savingsCard +
    `<button class="card violet" data-soon="MAE"><b>MAE</b><span class="no">Activate for account number</span><span class="bal">RM 0.00</span></button>` +
    `<button class="goal" data-soon="Tabung"><b>Tabung</b>${icon('summit')}<span>View your ongoing Tabung here</span></button>`;

  if (u) {
    $('#detailCard').innerHTML = `
      <div class="card"><b>Savings Account-i</b><span class="no">${esc(u.no)}</span>
        <span class="bal"><span>Available Balance</span>${rm(u.balance)}</span>
        <span class="chip">${icon('purse')}</span></div>`;
    $('#tab-details').innerHTML = [['Current balance', u.balance], ['One-day float', 0], ['Two-day float', 0]]
      .map(([k, v]) => `<div><dt>${k}</dt><dd>${rm(v)}</dd></div>`).join('');
  }
}

/* ---------- Render: transaksi ---------- */
function renderTransactions() {
  const u = current();
  const list = u ? u.tx : [];
  const f = $('#txFilter').value;
  const groups = {};
  list
    .filter(t => f === 'all' || (f === 'in' ? t.amount > 0 : t.amount < 0))
    .forEach(t => (groups[t.date] ??= []).push(t));

  const dates = Object.keys(groups).sort();
  if (state.newestFirst) dates.reverse();

  if (!dates.length) {
    $('#txList').innerHTML = `<p class="empty">Belum ada transaksi.</p>`;
    return;
  }
  $('#txList').innerHTML = dates.map(d => `
    <h2>${new Date(d + 'T00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</h2>
    <ul>${groups[d].map(t => `<li><span>${esc(t.text).replace(/\n/g, '<br>')}</span><span class="amt ${t.amount > 0 ? 'in' : ''}">${rm(t.amount)}</span></li>`).join('')}</ul>`
  ).join('');
}

/* ---------- Render: senarai login & notifikasi ---------- */
function renderLoginList() {
  const list = Object.values(db.accounts);
  $('#loginEmpty').hidden = list.length > 0;
  $('#loginList').innerHTML = list.map(a => `
    <button data-login="${esc(a.no)}">
      <span class="ava">${a.photo ? `<img src="${a.photo}" alt="">` : esc(a.name.slice(0, 1).toUpperCase())}</span>
      <span><b>${esc(a.name)}</b><span class="no">${esc(a.no)} · ${rm(a.balance)}</span></span>
    </button>`).join('');
}

function timeAgo(t) {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'baru';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}
function renderNotifs() {
  const u = current();
  const list = u ? u.notifs : [];
  if (!list.length) {
    $('#notifList').innerHTML = `<p class="notif-empty">Belum ada notifikasi.</p>`;
  } else {
    $('#notifList').innerHTML = list.map(n => `
      <article class="notif">
        <img class="logo" src="logo.png" alt="">
        <b>${esc(n.title)}</b>
        <span class="time">${timeAgo(n.time)}</span>
        <span class="body">${esc(n.body)}</span>
      </article>`).join('');
  }
  // Tandakan sebagai dibaca
  if (u) { u.notifs.forEach(n => n.unread = false); save(); renderBell(); }
}

/* ---------- Mod transfer ---------- */
function trfMode() { return $('#trfMode [aria-selected="true"]').dataset.mode; }
function setTrfMode(mode) {
  $$('#trfMode button').forEach(b => b.setAttribute('aria-selected', b.dataset.mode === mode));
  const hantar = mode === 'out';
  $('#trfFromLabel').hidden = hantar;             // "Dari" cuma untuk Terima
  $('#trfForm').from.required = !hantar;
  $('#trfSelf').hidden = hantar;                  // hantar ke diri sendiri tak dibenarkan
  $('#trfSubmit').textContent = hantar ? 'Hantar duit' : 'Terima duit';
  $('#trfHint').textContent = hantar
    ? 'Hantar: ditolak dari baki anda. Jika penerima berdaftar, baki dia bertambah.'
    : 'Terima: akaun penerima mesti berdaftar. Sumber tak dikira (infinity).';
  $('#trfErr').hidden = true;
}

/* ---------- Transfer: Terima (in) atau Hantar (out) ---------- */
// Semak sahaja, tanpa ubah apa-apa. Pulangkan mesej silap atau null.
function validateTransfer({ mode, to, fromNo, amount }) {
  const no = normalizeNo(to);
  if (!no) return 'Nombor akaun tak sah (12 digit, bermula 16 atau 53).';
  const amt = Number(amount);
  if (!Number.isFinite(amt) || amt <= 0) return 'Jumlah tak sah.';
  if (mode === 'out') {
    const sender = fromNo ? db.accounts[fromNo] : current();
    if (!sender) return 'Log masuk dulu.';
    if (no === sender.no) return 'Guna mod "Terima duit" untuk tambah duit ke akaun sendiri.';
    if (sender.balance < amt) return `Baki tak cukup. Baki anda: ${rm(sender.balance)}.`;
  } else if (!db.accounts[no]) {
    return 'Akaun penerima tak dijumpai dalam sistem. Daftar dahulu.';
  }
  return null;
}

// fromNo: untuk transfer berjadual, penghantar dikunci waktu jadual dibuat,
// supaya betul walaupun pengguna dah tukar akaun bila timer berbunyi.
function doTransfer({ mode, to, from, fromNo, ref, amount }) {
  const no = normalizeNo(to);
  if (!no) return 'Nombor akaun tak sah (12 digit, bermula 16 atau 53).';
  const amt = Number(amount);
  if (!Number.isFinite(amt) || amt <= 0) return 'Jumlah tak sah.';

  const notifBody = `You've just received ${rm(amt)} in your account ending ***${no.slice(-4)}. REF: ${ref}`;
  const now = Date.now(), date = today();

  if (mode === 'out') {
    const sender = fromNo ? db.accounts[fromNo] : current();
    if (!sender) return 'Log masuk dulu.';
    if (no === sender.no) return 'Guna mod "Terima duit" untuk tambah duit ke akaun sendiri.';
    if (sender.balance < amt) return `Baki tak cukup. Baki anda: ${rm(sender.balance)}.`;
    // Tolak dari penghantar
    sender.balance -= amt;
    sender.tx.unshift({ date, text: `TRANSFER TO ***${no.slice(-4)}\n${ref}`, amount: -amt });
    // Kredit penerima jika berdaftar
    const recipient = db.accounts[no];
    if (recipient) {
      recipient.balance += amt;
      recipient.tx.unshift({ date, text: `${sender.name}\n${ref}`, amount: +amt });
      recipient.notifs.unshift({ title: 'Maybank2u: Funds Received', body: notifBody, time: now, unread: true });
    }
  } else {
    // Terima: sumber "infinity", hanya kredit penerima yang berdaftar
    const recipient = db.accounts[no];
    if (!recipient) return 'Akaun penerima tak dijumpai dalam sistem. Daftar dahulu.';
    recipient.balance += amt;
    recipient.tx.unshift({ date, text: `${from}\n${ref}`, amount: +amt });
    recipient.notifs.unshift({ title: 'Maybank2u: Funds Received', body: notifBody, time: now, unread: true });
  }
  save();
  return null;
}

/* ---------- Transfer berjadual (timer) ---------- */
function scheduleTransfer(data, delaySec) {
  const job = {
    id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    fireAt: Date.now() + delaySec * 1000,
    data,
  };
  db.pending.push(job);
  save();
  armJob(job);
  return job;
}
function armJob(job) {
  setTimeout(() => fireJob(job.id), Math.max(0, job.fireAt - Date.now()));
}
async function fireJob(id) {
  const i = db.pending.findIndex(j => j.id === id);
  if (i < 0) return;                       // dah dibatalkan atau dah jalan
  const [job] = db.pending.splice(i, 1);
  const err = doTransfer(job.data);        // doTransfer sendiri panggil save()
  save();
  if (err) { toast('Transfer berjadual gagal: ' + err); return; }
  if (SERVER) {
    try { await postJSON('/transfer', job.data); } catch (e) { toast('Transfer pelayan gagal: ' + e.message); }
    await pullState();
  }
  refreshAll();
  // Banner hanya kalau penerima ialah akaun yang sedang log masuk — macam telefon sebenar
  const u = current();
  const no = normalizeNo(job.data.to);
  if (u && u.no === no && u.notifs[0]) showBanner(u.notifs[0]);
}
// Timer hilang bila page reload, jadi pasang semula dari localStorage
function restorePending() { db.pending.slice().forEach(armJob); }

/* ---------- Banner notifikasi + bunyi ---------- */
const bannerQueue = [];
let bannerBusy = false, bannerTimer;
function showBanner(n) {
  bannerQueue.push(n);
  if (!bannerBusy) nextBanner();
}
function nextBanner() {
  const n = bannerQueue.shift();
  if (!n) { bannerBusy = false; return; }
  bannerBusy = true;
  const el = $('#banner');
  $('#bannerTitle').textContent = n.title;
  $('#bannerBody').textContent = n.body;
  $('#bannerTime').textContent = 'now';
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add('in'));
  playSound();
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(hideBanner, 5200);
}
function hideBanner() {
  clearTimeout(bannerTimer);
  const el = $('#banner');
  el.classList.remove('in');
  setTimeout(() => { el.hidden = true; nextBanner(); }, 360);
}
function playSound() {
  const a = $('#notifSound');
  if (!a || !a.currentSrc) return chime();
  a.currentTime = 0;
  a.play().catch(chime);                   // fail autoplay / fail format → bunyi ganti
}
// Bunyi sementara kalau fail notif.mp3 belum ada
function chime() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    [988, 1319].forEach((hz, i) => {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      const t = ctx.currentTime + i * 0.13;
      osc.type = 'sine';
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.22, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t); osc.stop(t + 0.42);
    });
    setTimeout(() => ctx.close(), 1400);
  } catch {}
}

/* ---------- Toast ---------- */
let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
}

/* ---------- Event ---------- */
document.addEventListener('click', e => {
  // Klik backdrop sheet untuk tutup
  if (e.target.classList.contains('sheet')) { closeSheets(); return; }
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;

  if (d.close !== undefined) return closeSheets();
  if (d.open) return openSheet(d.open);
  if (d.login) { db.session = d.login; save(); takeSnapshot(); closeSheets(); refreshAll(); toast(`Selamat datang, ${db.accounts[d.login].name}`); return; }
  if (d.action === 'transfer') { if (!current()) { openSheet('login'); toast('Log masuk dulu untuk transfer'); } else openSheet('transfer'); return; }
  if (d.action === 'loginPrompt') return openSheet('login');
  if (d.go) return go(d.go);
  if ('back' in d) return back();
  if (d.soon) return toast(`${d.soon}: belum dibina dalam demo`);
  if (d.tab) {
    $$('[role=tab]', b.parentElement).forEach(t => {
      const on = t === b;
      t.setAttribute('aria-selected', on);
      $('#' + t.dataset.tab).hidden = !on;
    });
    b.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }
});

$('#authBtn').addEventListener('click', () => {
  if (current()) { db.session = null; save(); takeSnapshot(); refreshAll(); toast('Log keluar'); }
  else openSheet('login');
});
$('#bellBtn').addEventListener('click', () => {
  if (!current()) { openSheet('login'); return; }
  openSheet('notifs');
});
$('#eyeBtn').addEventListener('click', () => {
  if (!current()) return openSheet('login');
  state.hidden = !state.hidden;
  renderHero();
});

/* Gambar profil: kecilkan & potong segi empat sama supaya muat localStorage */
let pendingPhoto = null;
function resizePhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const out = 256;
        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2, sy = (img.height - side) / 2;
        const c = document.createElement('canvas');
        c.width = c.height = out;
        c.getContext('2d').drawImage(img, sx, sy, side, side, 0, 0, out, out);
        resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
function resetRegPhoto() {
  pendingPhoto = null;
  $('#regPhotoAva').innerHTML = '<svg class="ico"><use href="#i-user"/></svg>';
}
$('#regPhoto').addEventListener('change', async e => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    pendingPhoto = await resizePhoto(file);
    $('#regPhotoAva').innerHTML = `<img src="${pendingPhoto}" alt="">`;
  } catch { toast('Gambar tak dapat dibaca'); }
});

/* Transfer: butang isi "MBB CT-" automatik */
$('#trfMbb').addEventListener('click', () => {
  const f = $('#trfForm').from;
  const rest = f.value.replace(/^MBB CT-\s*/i, '').trim();
  f.value = 'MBB CT- ' + rest;
  f.focus();
  f.setSelectionRange(f.value.length, f.value.length);
});

/* Register */
$('#regGen').addEventListener('click', () => { $('#regNo').value = genAccNo() || ''; $('#regErr').hidden = true; });
$('#regForm').addEventListener('submit', async e => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const name = String(fd.get('name') || '').trim();
  const no = normalizeNo(fd.get('no'));
  const err = $('#regErr');
  if (!name) { err.textContent = 'Sila isi nama.'; err.hidden = false; return; }
  if (!no) { err.textContent = 'Nombor tak sah. Guna 12 digit yang bermula 16 atau 53.'; err.hidden = false; return; }
  if (db.accounts[no]) { err.textContent = 'Nombor ini dah digunakan. Jana semula.'; err.hidden = false; return; }
  const photo = pendingPhoto || null;
  db.accounts[no] = { name, no, balance: 0, tx: [], notifs: [], photo };   // optimistik
  db.session = no;
  save();
  if (SERVER) {
    try { await postJSON('/register', { name, no, photo }); }
    catch (e2) { err.textContent = e2.message; err.hidden = false; await pullState(); refreshAll(); return; }
    await pullState();
  }
  takeSnapshot();
  closeSheets();
  refreshAll();
  toast(`Akaun untuk ${name} dibuka`);
});

/* Transfer */
$('#trfMode').addEventListener('click', e => {
  const b = e.target.closest('[data-mode]');
  if (b) setTrfMode(b.dataset.mode);
});
$('#trfForm').addEventListener('submit', e => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const mode = trfMode();
  const data = { mode, to: fd.get('to'), from: String(fd.get('from') || '').trim(), ref: String(fd.get('ref') || '').trim(), amount: fd.get('amount') };
  const errEl = $('#trfErr');
  const delay = Math.max(0, Math.floor(Number(fd.get('delay')) || 0));
  const no = normalizeNo(data.to);
  const amt = rm(+data.amount);

  if (delay > 0) {
    // Sah kan dulu tanpa ubah apa-apa, supaya silap tak tersembunyi sampai timer habis
    const bad = validateTransfer(data);
    if (bad) { errEl.textContent = bad; errEl.hidden = false; return; }
    if (mode === 'out') data.fromNo = current().no;   // kunci penghantar
    scheduleTransfer(data, delay);
    errEl.hidden = true;
    closeSheets();
    toast(`${amt} dijadualkan dalam ${delay}s`);
    return;
  }

  const err = doTransfer(data);
  if (err) { errEl.textContent = err; errEl.hidden = false; return; }
  errEl.hidden = true;
  closeSheets();
  refreshAll();
  const recipient = db.accounts[no];
  if (mode === 'out') toast(recipient ? `${amt} dihantar ke ${recipient.name}` : `${amt} dihantar ke ***${no.slice(-4)}`);
  else toast(`${amt} ditambah ke ${recipient.name}`);
});

/* Banner: tekan untuk buka Notification Centre */
$('#banner').addEventListener('click', () => { hideBanner(); openSheet('notifs'); });

/* Transaksi */
$('#txFilter').addEventListener('change', renderTransactions);
$('#sortBtn').addEventListener('click', () => {
  state.newestFirst = !state.newestFirst;
  renderTransactions();
  toast(state.newestFirst ? 'Terbaru dahulu' : 'Terlama dahulu');
});

$$('.screen').forEach(s => s.addEventListener('scroll', updateStatusbar, { passive: true }));

/* ---------- Refresh semua paparan ---------- */
function refreshAll() {
  renderHero();
  renderAccounts();
  renderTransactions();
  renderHomeExtras();
}

/* ---------- Seksyen tambahan home: Tabung + Spending Summary ---------- */
const tabungGoals = [['jar', 'Simpanan Raya', 2000], ['deposit', 'Baju Hubby', 500], ['summit', 'Umrah Fund', 12000], ['coin', 'Kereta Baru', 50000]];
function renderHomeExtras() {
  $('#tabungRow').innerHTML = tabungGoals.map(([ic, name, target]) => `
    <article class="goal-card">
      <span class="g-ic">${icon(ic)}</span>
      <b>${esc(name)}</b>
      <span class="g-amt">${rm(0)}</span>
      <span class="g-bar"><i style="width:3%"></i></span>
      <span class="g-sub">dari ${rm(target)}</span>
    </article>`).join('');

  const u = current();
  const out = (u ? u.tx : []).filter(t => t.amount < 0);
  const total = out.reduce((s, t) => s - t.amount, 0);
  const top = out.slice().sort((a, b) => a.amount - b.amount).slice(0, 3);
  const rows = top.length
    ? top.map(t => {
        const [head, sub] = esc(t.text).split('\n');
        return `<div class="sum-row"><span class="s-ic">${icon('transfer')}</span><span class="s-txt">${head}<small>${sub || ''}</small></span><span class="s-amt">${rm(t.amount)}</span></div>`;
      }).join('')
    : `<p class="s-empty">Belum ada perbelanjaan lagi.</p>`;
  $('#spendCard').innerHTML = `
    <div class="sum-top"><span>Total monthly spending</span><b>${rm(total)}</b></div>
    <h3>Top Expenses</h3>${rows}`;
}

/* ---------- Tarik untuk refresh (homepage) ---------- */
(function pullToRefresh() {
  const home = $('#home'), ref = $('#refresher');
  const TRIGGER = 60, MAX = 90, DAMP = 0.5;
  let startY = 0, dist = 0, dragging = false, busy = false;
  const yOf = e => e.touches ? e.touches[0].clientY : e.clientY;
  const pull = () => Math.min(dist * DAMP, MAX);

  function down(e) {
    if (busy || !home.classList.contains('is-active') || home.scrollTop > 0) return;
    startY = yOf(e); dist = 0; dragging = true;
  }
  function move(e) {
    if (!dragging) return;
    dist = yOf(e) - startY;
    if (dist <= 0 || home.scrollTop > 0) { dist = 0; paint(0); return; }
    if (e.cancelable) e.preventDefault();   // halang scroll getah telefon
    paint(pull());
  }
  function up() {
    if (!dragging) return;
    dragging = false;
    if (pull() >= TRIGGER) run(); else settle();
  }
  function paint(d) {
    home.style.transition = 'none';
    home.style.transform = d ? `translateY(${d}px)` : '';
    ref.style.opacity = Math.min(d / TRIGGER, 1);
    ref.style.transform = `rotate(${d * 3}deg)`;
  }
  function settle() {
    home.style.transition = 'transform .25s';
    home.style.transform = '';
    ref.style.opacity = ''; ref.style.transform = '';
    setTimeout(() => { home.style.transition = ''; }, 260);
  }
  function run() {
    busy = true;
    home.style.transition = 'transform .2s';
    home.style.transform = 'translateY(54px)';
    ref.style.opacity = 1; ref.style.transform = '';
    ref.classList.add('spin');
    setTimeout(() => {                        // pura-pura ambil data dari bank
      takeSnapshot();
      renderHero();
      ref.classList.remove('spin');
      busy = false;
      settle();
    }, 1000);
  }

  home.addEventListener('touchstart', down, { passive: true });
  home.addEventListener('touchmove', move, { passive: false });
  home.addEventListener('touchend', up);
  home.addEventListener('touchcancel', up);
  home.addEventListener('mousedown', down);
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
})();

/* ---------- Mula ---------- */
renderCarousel('#homeActions', homeActions);
renderCarousel('#detailActions', detailActions);
$('#featured').innerHTML = featured.map(actionHTML).join('');
takeSnapshot();
refreshAll();
show('home');
restorePending();   // sambung semula timer yang belum sampai masa

/* ---------- Transfer: isi akaun sendiri & paste ---------- */
$('#trfSelf').addEventListener('click', () => {
  const u = current();
  if (!u) return toast('Log masuk dulu');
  $('#trfForm').to.value = u.no;
});
$$('[data-paste]').forEach(b => b.addEventListener('click', async () => {
  const input = $('#trfForm')[b.dataset.paste];
  try {
    const text = (await navigator.clipboard.readText()).trim();
    if (!text) return toast('Clipboard kosong');
    input.value = text;
  } catch {
    input.focus();
    toast('Tekan lama dalam kotak, kemudian pilih Paste');
  }
}));

/* ---------- Sekat zoom (iOS abaikan user-scalable=no dalam Safari) ---------- */
['gesturestart', 'gesturechange', 'gestureend'].forEach(t =>
  document.addEventListener(t, e => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
let lastTouchEnd = 0;
document.addEventListener('touchend', e => {
  const now = Date.now();
  // Ketuk dua kali pantas: halang zoom tanpa sekat klik pertama
  if (now - lastTouchEnd < 300 && !e.target.closest('input, textarea, select')) e.preventDefault();
  lastTouchEnd = now;
}, { passive: false });

/* ---------- Jam status bar ---------- */
(function clock() {
  const el = $('#clockPill');
  if (!el) return;
  const tick = () => {
    const d = new Date();
    el.textContent = d.toLocaleTimeString('en-MY', { hour: 'numeric', minute: '2-digit', hour12: true });
  };
  tick();
  setInterval(tick, 10000);
})();
