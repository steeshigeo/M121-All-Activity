/* Digimap TP3 Activity Hub - add-on (tp3-addon.js)
   Muat SETELAH script utama:  <script src="tp3-addon.js"></script>  tepat sebelum </body>.
   Tidak mengubah fungsi lama; hanya membungkus (wrap) beberapa fungsi global dan menambah UI. */
(function () {
'use strict';

const T = {
  LOBS: ['MacBook', 'iPad', 'Apple Watch', 'AirPods'],
  TARGET: 2,                       // target gabungan semua LOB per hari
  DEMO_ID: 'a_demo_lob_champion',
  DEMO_NAME: 'Demo LOB Champion',
  UPLOAD_TUJUAN: 'LOB Champion',   // tujuan yang dikenal Apps Script upload foto existing
  SESSION_START: '2026-12-01',     // rekap OPS/EMS dihitung mulai tanggal ini
  COUNT_OTHER: false               // foto LOB lama di luar 4 kategori (mis. iPhone): true = ikut dihitung ke target
};
const MS = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
const ML = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
const $ = id => document.getElementById(id);
const iso = d => dateKey(d);
const P = s => { const a = s.split('-').map(Number); return new Date(a[0], a[1] - 1, a[2]); };
const addD = (s, n) => { const d = P(s); d.setDate(d.getDate() + n); return iso(d); };
const rng = (a, b) => { const o = []; if (!a || !b) return o; for (let d = a; d <= b && o.length < 400; d = addD(d, 1)) o.push(d); return o; };
const short = s => { const d = P(s); return d.getDate() + ' ' + MS[d.getMonth()]; };
const monOf = d => { const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return iso(x); };
function label(ds) {
  if (!ds.length) return '-';
  const a = P(ds[0]), b = P(ds[ds.length - 1]);
  if (ds.length === 1) return a.getDate() + ' ' + ML[a.getMonth()] + ' ' + a.getFullYear();
  if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) return a.getDate() + '–' + b.getDate() + ' ' + ML[a.getMonth()] + ' ' + a.getFullYear();
  return short(ds[0]) + ' – ' + short(ds[ds.length - 1]) + ' ' + b.getFullYear();
}

/* ---------- penyimpanan: log per tanggal, cloud (remoteGet/remoteSet existing) + cache lokal ---------- */
const LK = d => 'tp3_lob_' + d, TK = d => 'tp3_tryon_' + d;
const lg = k => { try { return JSON.parse(localStorage.getItem('tp3:' + k) || '[]'); } catch (e) { return []; } };
const ls = (k, v) => { try { localStorage.setItem('tp3:' + k, JSON.stringify(v)); } catch (e) {} };
const merge = (a, b) => { const m = new Map(); a.concat(b).forEach(x => { if (x && x.url && !m.has(x.url)) m.set(x.url, x); }); return Array.from(m.values()).sort((x, y) => (x.ts || 0) - (y.ts || 0)); };
async function pull(k) {
  try {
    const raw = await remoteGet(k); let r = [];
    if (raw) { try { r = JSON.parse(raw); } catch (e) {} }
    const m = merge(lg(k), Array.isArray(r) ? r : []); ls(k, m); return { ok: true, data: m };
  } catch (e) { return { ok: false, data: lg(k) }; }
}
const pend = () => lg('pending');
function addPend(k) { const p = pend(); if (p.indexOf(k) < 0) { p.push(k); ls('pending', p); } }
async function flush() {   // kirim ulang yang gagal; tidak menulis ke cloud kalau pembacaan cloud gagal (cegah menimpa data)
  for (const k of pend()) {
    const r = await pull(k); if (!r.ok) continue;
    try { await remoteSet(k, r.data); ls('pending', pend().filter(x => x !== k)); } catch (e) {}
  }
}
async function save(k, e) {
  ls(k, merge(lg(k), [e]));
  const r = await pull(k);
  if (!r.ok) { addPend(k); return false; }
  try { await remoteSet(k, r.data); return true; } catch (x) { addPend(k); return false; }
}
async function pool(fns, n) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < fns.length) await fns[i++](); })); }
const seen = new Map();
async function sync(kf, ds) {
  const t = iso(new Date());
  const todo = ds.filter(d => d <= t && !(seen.get(kf(d)) > Date.now() - 60000));
  await pool(todo.map(d => async () => { const r = await pull(kf(d)); if (r.ok) seen.set(kf(d), Date.now()); }), 6);
}
async function syncDay(ds) {
  const t = iso(new Date());
  const todo = ds.filter(d => d <= t && !(seen.get('d' + d) > Date.now() - 60000));
  await pool(todo.map(d => async () => {
    try { const raw = await remoteGet(remoteDataKey(d)); if (raw) saveDayDataLocal(d, mergeDayData(loadDayDataLocal(d), JSON.parse(raw))); seen.set('d' + d, Date.now()); } catch (e) {}
  }), 6);
}

/* ---------- util ---------- */
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); }
  catch (e) {
    const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(a); a.select(); let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) {}
    a.remove(); if (!ok) { prompt('Salin teks berikut:', t); return false; }
  }
  showToast('Teks WhatsApp disalin ✓'); return true;
}
const thumb = u => { const m = String(u).match(/\/d\/([\w-]+)/) || String(u).match(/[?&]id=([\w-]+)/); return m ? 'https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w400' : u; };
const lobOf = e => T.LOBS.indexOf(e.lob) >= 0 ? e.lob : 'Lainnya';
const counts = e => lobOf(e) !== 'Lainnya' || T.COUNT_OTHER;
const stat = n => n > T.TARGET ? ['Melebihi Target', 'ok'] : n === T.TARGET ? ['Target Tercapai', 'ok'] : ['Belum Tercapai', 'warn'];
function mapLob(s) {
  s = (s || '').toLowerCase();
  if (/mac/.test(s)) return 'MacBook'; if (/iphone/.test(s)) return 'iPhone';
  if (/watch/.test(s)) return 'Apple Watch'; if (/airpods/.test(s)) return 'AirPods';
  if (/ipad/.test(s)) return 'iPad'; return null;
}

/* ---------- pencatatan submission ---------- */
let demoBusy = false;
async function recordLob(staff, lob, url, source) {
  const d = iso(new Date());
  const ok = await save(LK(d), { id: url, url: url, staff: staff, lob: lob, date: d, ts: Date.now(), source: source });
  if (source === 'demo') bump(staff);
  return ok;
}
function bump(staff) {   // tambah hitungan Demo LOB Champion di checklist hari ini
  try {
    const id = T.DEMO_ID, k = iso(new Date());
    if (dateKey(currentDate) === k) { setCount(id, staff, getCount(id, staff) + 1); renderAllChecklist(); return; }
    const dd = loadDayDataLocal(k); dd.counts = dd.counts || {}; dd.counts[id] = dd.counts[id] || {}; dd.timestamps = dd.timestamps || {};
    dd.counts[id][staff] = (dd.counts[id][staff] || 0) + 1; dd.timestamps[id + '_' + staff] = Date.now(); saveDayDataLocal(k, dd);
    remoteGet(remoteDataKey(k)).then(raw => { const m = mergeDayData(dd, raw ? JSON.parse(raw) : null); saveDayDataLocal(k, m); return remoteSet(remoteDataKey(k), m); }).catch(() => {});
  } catch (e) {}
}
function onUp(p, url) {   // dipanggil untuk setiap upload foto yang sukses (form lama)
  if (demoBusy) return;
  const t = p.tujuan || '', d = iso(new Date());
  if (t === 'LOB Champion') {
    const m = (p.namaStaff || '').match(/^(.*?)\s*\(([^)]*)\)\s*$/);
    recordLob((m ? m[1] : p.namaStaff || '').trim(), (m && mapLob(m[2])) || 'Lainnya', url, 'upload');
  } else if (/^Try On /i.test(t)) {
    save(TK(d), { id: url, url: url, staff: p.namaStaff, cat: t.replace(/^Try On /i, '').trim().toUpperCase(), date: d, ts: Date.now() });
  }
}
const _fetch = window.fetch.bind(window);
window.fetch = function (i, o) {
  const p = _fetch(i, o);
  try {
    if (o && o.method === 'POST' && String(i).indexOf(APPS_SCRIPT_URL) === 0 && typeof o.body === 'string') {
      const q = JSON.parse(o.body);
      p.then(r => r.clone().json()).then(j => { if (j && j.success && j.url) onUp(q, j.url); }).catch(() => {});
    }
  } catch (e) {}
  return p;
};

/* ---------- Demo LOB Champion di Checklist ---------- */
const _san = sanitizeConfig;   // filter lama menghapus semua aktivitas bernama "LOB CHAMPION"; lindungi aktivitas demo
sanitizeConfig = function (cfg) {
  if (!cfg || !Array.isArray(cfg.activities)) return _san(cfg);
  const keep = cfg.activities.filter(a => a.id === T.DEMO_ID);
  cfg.activities = cfg.activities.filter(a => a.id !== T.DEMO_ID);
  const out = _san(cfg);
  if (out && out.activities) keep.forEach(a => out.activities.push(a));
  return out;
};
function ensureDemo() {
  if (!config || !Array.isArray(config.activities) || config.tp3DemoSeeded) return false;
  config.tp3DemoSeeded = true;
  if (!config.activities.some(a => a.id === T.DEMO_ID)) config.activities.push({ id: T.DEMO_ID, name: T.DEMO_NAME, icon: '🎯', link: '' });
  return true;
}
function decorate() {
  document.querySelectorAll('[data-edit="' + T.DEMO_ID + '"]').forEach(b => {
    const card = b.closest('.activity'); if (!card || card.querySelector('.tp3-demo-btn')) return;
    const x = document.createElement('button'); x.type = 'button'; x.className = 'link-btn tp3-demo-btn';
    x.textContent = '📸 Isi Form Demo LOB Champion'; x.onclick = openDemo; card.appendChild(x);
  });
}
const _rac = renderAllChecklist;
renderAllChecklist = function () { const ch = ensureDemo(); _rac(); decorate(); if (ch) pushConfig(); };

let selLob = '';
function fillStaff(sel, keep) {
  sel.innerHTML = '<option value="" disabled>Pilih staff...</option>' + config.staff.map(n => '<option value="' + escapeHtml(n) + '">' + escapeHtml(n) + '</option>').join('') + '<option value="__new">+ Tambah nama baru…</option>';
  sel.value = keep && config.staff.indexOf(keep) >= 0 ? keep : '';
}
function dst(msg, ok) { const s = $('tp3DStatus'); s.textContent = msg; s.style.color = ok === false ? 'var(--danger)' : 'var(--mint)'; }
function openDemo() { fillStaff($('tp3DStaff')); selLob = ''; document.querySelectorAll('#tp3DLob .chip').forEach(c => c.classList.remove('tp3-sel')); $('tp3DFile').value = ''; dst(''); $('tp3DemoBg').classList.add('open'); }
async function submitDemo() {
  const staff = $('tp3DStaff').value, file = $('tp3DFile').files[0], btn = $('tp3DSubmit');
  if (!staff || staff === '__new' || !selLob || !file) { dst('Lengkapi nama staff, pilihan LOB, dan foto.', false); return; }
  btn.disabled = true; dst('Mengompres & mengunggah...'); demoBusy = true;
  try {
    const b64 = await compressImage(file, 1280, 0.75);
    const res = await fetch(APPS_SCRIPT_URL, { method: 'POST', body: JSON.stringify({ namaStaff: staff + ' (' + selLob + ')', tujuan: T.UPLOAD_TUJUAN, fileData: b64, mimeType: 'image/jpeg' }) }).then(r => r.json());
    if (res && res.success && res.url) {
      const ok = await recordLob(staff, selLob, res.url, 'demo');
      dst(ok ? '✅ Foto terunggah & tercatat.' : '✅ Foto terunggah. Sinkron cloud tertunda, akan dicoba ulang otomatis.');
      $('tp3DFile').value = '';
    } else dst('❌ Gagal: ' + ((res && res.error) || 'tidak diketahui'), false);
  } catch (e) { dst('❌ Gagal mengunggah. Periksa koneksi internet.', false); }
  finally { demoBusy = false; btn.disabled = false; }
}
function initDemo() {
  const w = document.createElement('div'); w.className = 'modal-bg'; w.id = 'tp3DemoBg';
  w.innerHTML = '<div class="modal"><h2>🎯 Demo LOB Champion</h2>' +
    '<div class="form-group"><label>Nama Staff</label><select id="tp3DStaff"></select></div>' +
    '<div class="form-group"><label>Pilihan LOB</label><div class="chip-list" id="tp3DLob">' + T.LOBS.map(l => '<button type="button" class="chip picker-chip" data-lob="' + l + '">' + l + '</button>').join('') + '</div></div>' +
    '<div class="form-group"><label>Upload Foto Evidence</label><input type="file" id="tp3DFile" accept="image/*"></div>' +
    '<div id="tp3DStatus" style="text-align:center;font-size:.85rem;font-weight:500;min-height:20px"></div>' +
    '<button class="btn-submit" id="tp3DSubmit" type="button">Upload ke Google Drive</button>' +
    '<button class="modal-close" id="tp3DClose" type="button">Tutup</button></div>';
  document.body.appendChild(w);
  $('tp3DStaff').onchange = function () {
    if (this.value !== '__new') return;
    const n = (prompt('Nama staff baru:') || '').trim();
    if (n && config.staff.indexOf(n) < 0) { config.staff.push(n); pushConfig(); renderAllChecklist(); }
    fillStaff(this, n);
  };
  $('tp3DLob').onclick = e => { const b = e.target.closest('.chip'); if (!b) return; selLob = b.dataset.lob; document.querySelectorAll('#tp3DLob .chip').forEach(c => c.classList.toggle('tp3-sel', c === b)); };
  $('tp3DSubmit').onclick = submitDemo;
  $('tp3DClose').onclick = () => w.classList.remove('open');
}

/* ---------- Summary LOB Champion (di dalam menu LOB Champion) ---------- */
const L = { mode: 'month', date: iso(new Date()), month: iso(new Date()).slice(0, 7), s: iso(new Date()).slice(0, 7) + '-01', e: iso(new Date()), staff: '', lob: '' };
function lDates() {
  if (L.mode === 'day') return [L.date];
  if (L.mode === 'week') { const m = monOf(P(L.date)); return rng(m, addD(m, 6)); }
  if (L.mode === 'month') { const a = L.month.split('-').map(Number); return rng(L.month + '-01', L.month + '-' + String(new Date(a[0], a[1], 0).getDate()).padStart(2, '0')); }
  return rng(L.s, L.e);
}
function lobData() {
  const ds = lDates(), today = iso(new Date()), days = ds.filter(d => d <= today);
  const f = ds.reduce((a, d) => a.concat(lg(LK(d))), []).filter(e => (!L.staff || e.staff === L.staff) && (!L.lob || lobOf(e) === L.lob));
  const tot = {}; T.LOBS.forEach(l => tot[l] = 0); let other = 0;
  f.forEach(e => { const l = lobOf(e); if (l === 'Lainnya') other++; else tot[l]++; });
  const per = days.map(d => { const es = lg(LK(d)), c = {}; T.LOBS.forEach(l => c[l] = 0); es.forEach(e => { const l = lobOf(e); if (l in c) c[l]++; }); return { d: d, c: c, n: es.filter(counts).length }; });
  return { ds: ds, f: f, tot: tot, other: other, per: per };
}
async function lobLoad() { lobRender(); await sync(LK, lDates()); lobRender(); }
function lobRender() {
  const b = $('tp3LobBody'); if (!b) return;
  const D = lobData(), single = D.ds.length === 1;
  const ss = $('tp3LStaff'), names = {}; config.staff.forEach(n => names[n] = 1); ds2(D).forEach(e => names[e.staff] = 1);
  ss.innerHTML = '<option value="">Semua staff</option>' + Object.keys(names).map(n => '<option value="' + escapeHtml(n) + '">' + escapeHtml(n) + '</option>').join(''); ss.value = L.staff;
  const total = D.f.length;
  let head = '';
  if (single && D.per[0]) {
    const p = D.per[0], s = stat(p.n);
    head = '<div class="tp3-card" style="margin-bottom:14px"><div class="l">Target harian (gabungan semua LOB)</div><div class="n">' + p.n + '/' + T.TARGET + '</div><div class="tp3-bar"><i style="width:' + Math.min(100, p.n / T.TARGET * 100) + '%"></i></div><span class="tp3-st ' + s[1] + '">' + s[0] + '</span></div>';
  } else {
    const ok = D.per.filter(p => p.n >= T.TARGET).length;
    head = '<div class="tp3-card" style="margin-bottom:14px"><div class="l">Hari target tercapai (≥' + T.TARGET + ' foto gabungan)</div><div class="n">' + ok + ' / ' + D.per.length + ' hari</div></div>';
  }
  const cards = T.LOBS.map(l => '<div class="tp3-card"><div class="l">' + l + '</div><div class="n">' + D.tot[l] + '</div><small>foto / submission</small></div>').join('') +
    '<div class="tp3-card"><div class="l">Total</div><div class="n">' + total + '</div><small>' + (D.other ? D.other + ' foto di luar 4 kategori (mis. iPhone), tidak dihitung ke target' : 'foto / submission') + '</small></div>';
  const rows = D.per.slice().reverse().map(p => { const s = stat(p.n); return '<tr><td><b>' + short(p.d) + '</b></td>' + T.LOBS.map(l => '<td style="text-align:center">' + p.c[l] + '</td>').join('') + '<td style="text-align:center;font-weight:800">' + p.n + '/' + T.TARGET + '</td><td><span class="tp3-st ' + s[1] + '">' + s[0] + '</span></td></tr>'; }).join('');
  const gal = D.f.slice().sort((a, c) => (c.ts || 0) - (a.ts || 0)).slice(0, 60).map(e =>
    '<a class="tp3-ph" href="' + escapeHtml(e.url) + '" target="_blank" rel="noopener"><img loading="lazy" src="' + escapeHtml(thumb(e.url)) + '" alt="" onerror="this.style.display=\'none\'"><div class="tp3-pc"><b>' + escapeHtml(e.staff) + '</b>' + escapeHtml(lobOf(e)) + ' · ' + short(e.date) + '</div></a>').join('');
  b.innerHTML = head + '<div class="tp3-grid">' + cards + '</div>' +
    '<div class="section-label">Target per tanggal (semua staff & kategori)</div><div class="data-table-wrap" style="margin-bottom:16px"><table class="data-table"><thead><tr><th>Tgl</th><th>Mac</th><th>iPad</th><th>Watch</th><th>AirPods</th><th>Total</th><th>Status</th></tr></thead><tbody>' + (rows || '<tr><td colspan="7" style="text-align:center;color:var(--text-faint)">Belum ada tanggal pada periode ini.</td></tr>') + '</tbody></table></div>' +
    '<div class="section-label">Gallery evidence' + (total > 60 ? ' (60 terbaru dari ' + total + ')' : '') + '</div>' +
    (gal ? '<div class="tp3-gal">' + gal + '</div>' : '<div style="color:var(--text-faint);font-size:13px">Belum ada foto untuk filter ini.</div>');
}
function ds2(D) { return D.ds.reduce((a, d) => a.concat(lg(LK(d))), []); }
function lobText() {
  const D = lobData(), single = D.ds.length === 1, filt = L.staff || L.lob;
  const out = ['*DIGIMAP TP3 – LOB CHAMPION*', '', (single ? 'Tanggal: ' : 'Periode: ') + label(D.ds), '', '*PHOTO EVIDENCE*'];
  T.LOBS.forEach(l => out.push('- ' + l + ': ' + D.tot[l] + ' foto'));
  out.push('', '*STAFF SUBMISSION*');
  const g = {}; D.f.forEach(e => { const k = e.staff + ' – ' + lobOf(e); g[k] = (g[k] || 0) + 1; });
  const ks = Object.keys(g); if (ks.length) ks.forEach(k => out.push('- ' + k + ' – ' + g[k] + ' foto')); else out.push('- Belum ada submission');
  out.push('', '*DAILY TARGET*');
  if (single && D.per[0]) { out.push('- Total Foto: ' + D.per[0].n, '- Target: ' + T.TARGET + ' Foto', '- Status: ' + stat(D.per[0].n)[0]); }
  else { D.per.forEach(p => out.push('- ' + short(p.d) + ': ' + p.n + '/' + T.TARGET + ' ' + (p.n >= T.TARGET ? '✅' : '❌'))); out.push('- Hari tercapai: ' + D.per.filter(p => p.n >= T.TARGET).length + ' dari ' + D.per.length + ' hari'); }
  if (filt) out.push('', '(Foto per kategori/staff mengikuti filter; target dihitung dari semua staff & kategori)');
  return out.join('\n');
}
function initLob() {
  const v = $('viewLob'), up = v && v.querySelector('.glass-card'); if (!up) return;
  const bar = document.createElement('div'); bar.className = 'tp3-seg';
  bar.innerHTML = '<button class="on" data-t="up">📤 Upload</button><button data-t="sum">🏆 Summary LOB Champion</button>';
  v.insertBefore(bar, up);
  const sum = document.createElement('div'); sum.className = 'glass-card'; sum.style.display = 'none';
  sum.innerHTML = '<div class="photo-header"><h2>Summary LOB Champion</h2></div>' +
    '<div class="tp3-ctl"><select id="tp3LMode"><option value="day">Tanggal tertentu</option><option value="week">Mingguan</option><option value="month" selected>Bulanan</option><option value="range">Custom range</option></select>' +
    '<input type="date" id="tp3LDate"><input type="month" id="tp3LMonth"><input type="date" id="tp3LS"><input type="date" id="tp3LE">' +
    '<select id="tp3LStaff"></select><select id="tp3LLob"><option value="">Semua kategori</option>' + T.LOBS.map(l => '<option>' + l + '</option>').join('') + '</select></div>' +
    '<div class="tp3-btns"><button id="tp3LCopy">📋 Copy WhatsApp</button><button id="tp3LWA" class="wa">💬 Buka WA</button><button id="tp3LRef">🔄 Refresh</button></div><div id="tp3LobBody"></div>';
  v.appendChild(sum);
  bar.onclick = e => { const b = e.target.closest('button'); if (!b) return; bar.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); const s = b.dataset.t === 'sum'; up.style.display = s ? 'none' : ''; sum.style.display = s ? '' : 'none'; if (s) lobLoad(); };
  const vis = () => { const m = L.mode; $('tp3LDate').style.display = (m === 'day' || m === 'week') ? '' : 'none'; $('tp3LMonth').style.display = m === 'month' ? '' : 'none'; $('tp3LS').style.display = $('tp3LE').style.display = m === 'range' ? '' : 'none'; };
  $('tp3LDate').value = L.date; $('tp3LMonth').value = L.month; $('tp3LS').value = L.s; $('tp3LE').value = L.e; vis();
  $('tp3LMode').onchange = e => { L.mode = e.target.value; vis(); lobLoad(); };
  $('tp3LDate').onchange = e => { L.date = e.target.value || L.date; lobLoad(); };
  $('tp3LMonth').onchange = e => { L.month = e.target.value || L.month; lobLoad(); };
  $('tp3LS').onchange = e => { L.s = e.target.value; lobLoad(); };
  $('tp3LE').onchange = e => { L.e = e.target.value; lobLoad(); };
  $('tp3LStaff').onchange = e => { L.staff = e.target.value; lobRender(); };
  $('tp3LLob').onchange = e => { L.lob = e.target.value; lobRender(); };
  $('tp3LRef').onclick = () => { seen.clear(); lobLoad(); };
  $('tp3LCopy').onclick = () => copyText(lobText());
  $('tp3LWA').onclick = () => window.open(WA_GROUP_LINK, '_blank');
}

/* ---------- Summary & Analytics: rekap kategori + sesi OPS/EMS + Copy WA ---------- */
const CATS = [['NPS', 'NPS'], ['GR', 'GR (Google Review)'], ['SAMUDERA', 'Try On Samudra'], ['AKSARA', 'Try On Aksara'], ['NIRWANA', 'Try On Nirwana'], ['CAKRAWALA', 'Try On Cakrawala'], ['NEWMEMBER', 'New Member']];
function catOf(n) {
  if (/^NPS/.test(n)) return 'NPS'; if (/GOOGLE REVIEW|^GR$/.test(n)) return 'GR';
  if (/SAMUDERA|SAMUDRA/.test(n)) return 'SAMUDERA'; if (/AKSARA/.test(n)) return 'AKSARA';
  if (/NIRWANA/.test(n)) return 'NIRWANA'; if (/CAKRAWALA/.test(n)) return 'CAKRAWALA';
  if (/NEW MEMBER|MAPCLUB/.test(n)) return 'NEWMEMBER'; return null;
}
const sessOf = n => /OPEN STUDIO|^OPS/.test(n) ? 'OPS' : /\bEMS\b/.test(n) ? 'EMS' : null;
function aggregate(ds) {
  const nm = {}; (config.activities || []).forEach(a => nm[a.id] = (a.name || '').toUpperCase());
  const cat = {}, ses = { OPS: 0, EMS: 0 }, days = {}; CATS.forEach(c => cat[c[0]] = 0); let has = false;
  ds.forEach(d => {
    const dd = loadDayDataLocal(d), cnt = (dd && dd.counts) || {}, dc = {};
    Object.keys(cnt).forEach(id => {
      const n = nm[id] || '', c = catOf(n), s = sessOf(n);
      const tot = Object.keys(cnt[id] || {}).reduce((a, k) => a + (cnt[id][k] > 0 ? cnt[id][k] : 0), 0); if (!tot) return;
      has = true; if (c) dc[c] = (dc[c] || 0) + tot;
      if (s && d >= T.SESSION_START) { ses[s] += tot; (days[d] = days[d] || { OPS: 0, EMS: 0 })[s] += tot; }
    });
    const tc = {}; lg(TK(d)).forEach(e => { const c = catOf(String(e.cat || '')); if (c) tc[c] = (tc[c] || 0) + 1; });
    Object.keys(tc).forEach(c => { dc[c] = Math.max(dc[c] || 0, tc[c]); has = true; });   // foto Try On & centang checklist = kejadian yang sama, ambil yang terbesar
    Object.keys(dc).forEach(c => cat[c] += dc[c]);
  });
  return { cat: cat, ses: ses, days: days, has: has };
}
function prevOf(ds) {
  if (!ds.length) return [];
  const a = P(ds[0]), b = P(ds[ds.length - 1]);
  if (a.getDate() === 1 && new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate() === b.getDate() && a.getMonth() === b.getMonth()) {
    const f = new Date(a.getFullYear(), a.getMonth() - 1, 1), l = new Date(a.getFullYear(), a.getMonth(), 0); return rng(iso(f), iso(l));
  }
  return rng(addD(ds[0], -ds.length), addD(ds[0], -1));
}
let last = [], busy = false;
function ensureCard() {
  if ($('tp3Extra')) return;
  const hero = document.querySelector('#viewSummary .summary-hero-card'), g = hero && hero.querySelector('.stat-grid-modern'); if (!g) return;
  const c = document.createElement('div'); c.id = 'tp3Extra'; c.style.marginBottom = '22px';
  c.innerHTML = '<div class="section-label">Rekap Kategori Submission & Sesi OPS/EMS</div><div class="tp3-btns"><button id="tp3ACopy">📋 Copy WhatsApp</button><button id="tp3AWA" class="wa">💬 Buka WA</button></div><div id="tp3ABody"></div>';
  g.after(c);
  $('tp3ACopy').onclick = () => copyText(sumText()); $('tp3AWA').onclick = () => window.open(WA_GROUP_LINK, '_blank');
}
function drawExtras() {
  const el = $('tp3ABody'); if (!el || !last.length) return;
  const A = aggregate(last), B = aggregate(prevOf(last)), sd = Object.keys(A.days).sort();
  const cards = CATS.map(c => {
    const v = A.cat[c[0]], p = B.cat[c[0]];
    const d = B.has ? '<small>' + (v >= p ? '▲' : '▼') + ' ' + Math.abs(v - p) + ' vs periode lalu (' + p + ')</small>' : '<small>periode lalu: belum ada data</small>';
    return '<div class="tp3-card"><div class="l">' + c[1] + '</div><div class="n">' + (A.has ? v : '–') + '</div>' + d + '</div>';
  }).join('');
  const total = A.has ? CATS.reduce((a, c) => a + A.cat[c[0]], 0) : '–';
  let sess;
  if (last[last.length - 1] < T.SESSION_START) sess = '<div style="color:var(--text-faint);font-size:13px">Rekap sesi OPS & EMS dihitung mulai ' + label([T.SESSION_START]) + '.</div>';
  else if (!sd.length) sess = '<div style="color:var(--text-faint);font-size:13px">Data laporan OPS/EMS belum tersedia untuk periode ini.</div>';
  else sess = '<div class="tp3-grid"><div class="tp3-card"><div class="l">Total OPS</div><div class="n">' + A.ses.OPS + '</div><small>sesi</small></div><div class="tp3-card"><div class="l">Total EMS</div><div class="n">' + A.ses.EMS + '</div><small>sesi</small></div><div class="tp3-card"><div class="l">Total sesi</div><div class="n">' + (A.ses.OPS + A.ses.EMS) + '</div></div></div>' +
    '<div class="data-table-wrap"><table class="data-table"><thead><tr><th>Tanggal</th><th style="text-align:center">OPS</th><th style="text-align:center">EMS</th></tr></thead><tbody>' + sd.map(d => '<tr><td><b>' + short(d) + '</b></td><td style="text-align:center">' + A.days[d].OPS + '</td><td style="text-align:center">' + A.days[d].EMS + '</td></tr>').join('') + '</tbody></table></div>';
  el.innerHTML = '<div class="tp3-grid">' + cards + '<div class="tp3-card"><div class="l">Total 7 kategori</div><div class="n">' + total + '</div></div></div><div class="section-label">Sesi OPS & EMS (mulai ' + short(T.SESSION_START) + ' 2026)</div>' + sess;
}
function sumText() {
  const A = aggregate(last), sd = Object.keys(A.days).sort();
  const out = ['*DIGIMAP TP3 – SUMMARY ACTIVITY*', '', 'Periode: ' + label(last), '', '*ACTIVITY SUBMISSION*'];
  CATS.forEach(c => out.push('- ' + c[1].replace('GR (Google Review)', 'Google Review') + ': ' + (A.has ? A.cat[c[0]] : 'belum tersedia')));
  out.push('', '*OPS & EMS SESSION*');
  if (!sd.length) out.push('- Data laporan belum tersedia');
  else { out.push('- Total OPS: ' + A.ses.OPS + ' sesi', '- Total EMS: ' + A.ses.EMS + ' sesi', '- Total Session: ' + (A.ses.OPS + A.ses.EMS) + ' sesi', '', '*SESSION DETAIL*'); sd.forEach(d => out.push('- ' + short(d) + ': OPS ' + A.days[d].OPS + ' | EMS ' + A.days[d].EMS)); }
  return out.join('\n');
}
function extras(ds) {
  last = ds; ensureCard(); drawExtras(); if (busy) return; busy = true;
  const pv = prevOf(ds);
  Promise.all([sync(TK, ds), sync(TK, pv), syncDay(pv)]).catch(() => {}).then(() => { busy = false; drawExtras(); });
}
const _pr = processAndRenderSummaryData;
processAndRenderSummaryData = function (ds) { _pr(ds); try { extras(ds); } catch (e) { console.error(e); } };

let wk = monOf(new Date());
function initWeek() {
  const f = document.querySelector('#viewSummary .fresh-filter-card'); if (!f) return;
  const w = document.createElement('div'); w.className = 'tp3-week';
  w.innerHTML = '<button id="tp3Wk">📅 Mingguan</button><button id="tp3WkP">‹</button><span id="tp3WkL"></span><button id="tp3WkN">›</button>';
  f.before(w);
  const ap = () => { $('summaryStartInput').value = wk; $('summaryEndInput').value = addD(wk, 6); $('tp3WkL').textContent = short(wk) + ' – ' + short(addD(wk, 6)); setSummaryFilterMode('range'); };
  $('tp3Wk').onclick = ap; $('tp3WkP').onclick = () => { wk = addD(wk, -7); ap(); }; $('tp3WkN').onclick = () => { wk = addD(wk, 7); ap(); };
}

/* ---------- gaya (memakai variabel tema yang sudah ada: light/dark otomatis) ---------- */
const st = document.createElement('style');
st.textContent = '.tp3-seg,.tp3-week{display:flex;gap:6px;align-items:center}.tp3-seg{background:var(--surface-2);padding:4px;border-radius:99px;margin-bottom:16px;border:1px solid var(--border)}' +
'.tp3-seg button{flex:1;border:0;background:transparent;color:var(--text-dim);font-weight:700;font-size:12.5px;padding:9px 8px;border-radius:99px;cursor:pointer}.tp3-seg button.on{background:var(--surface-solid);color:var(--mint)}' +
'.tp3-week{margin-bottom:10px;font-size:12px;font-weight:700;color:var(--text-dim)}.tp3-week button{border:1px solid var(--border);background:var(--surface-solid);color:var(--text);border-radius:99px;padding:7px 12px;font-weight:700;font-size:12px;cursor:pointer}' +
'.tp3-ctl{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-bottom:12px}.tp3-btns{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 16px}' +
'.tp3-btns button{flex:1;min-width:120px;padding:11px;border-radius:12px;border:1px solid var(--border);background:var(--surface-solid);color:var(--text);font-weight:700;font-size:12.5px;cursor:pointer}.tp3-btns .wa{background:#25d366;color:#fff;border-color:transparent}' +
'.tp3-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-bottom:16px}.tp3-card{background:var(--surface);border:1px solid var(--border);border-radius:16px;padding:12px 14px}' +
'.tp3-card .n{font-size:24px;font-weight:800;line-height:1.15}.tp3-card .l{font-size:11px;font-weight:700;color:var(--text-dim)}.tp3-card small{display:block;font-size:11px;color:var(--text-dim);margin-top:2px}' +
'.tp3-bar{height:8px;border-radius:99px;background:var(--surface-2);overflow:hidden;margin:8px 0}.tp3-bar i{display:block;height:100%;background:var(--mint)}' +
'.tp3-st{font-size:11px;font-weight:800;padding:3px 9px;border-radius:99px;white-space:nowrap}.tp3-st.ok{color:var(--ok);background:var(--ok-bg)}.tp3-st.warn{color:var(--warn);background:var(--warn-bg)}' +
'.tp3-gal{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:10px}.tp3-ph{display:block;text-decoration:none;color:var(--text);background:var(--surface);border:1px solid var(--border);border-radius:14px;overflow:hidden}' +
'.tp3-ph img{width:100%;aspect-ratio:1;object-fit:cover;display:block;background:var(--surface-2)}.tp3-pc{padding:6px 8px;font-size:11px;line-height:1.35}.tp3-pc b{display:block;font-size:12px}.tp3-sel{background:var(--mint)!important;color:#04150c!important}';
document.head.appendChild(st);

/* ---------- start ---------- */
initDemo(); initLob(); initWeek();
renderAllChecklist();
flush(); setInterval(flush, 120000);
})();
