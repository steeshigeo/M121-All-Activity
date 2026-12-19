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
/* Pengaman sinkron pengaturan (staff & aktivitas). Dasar masalahnya: seluruh config disimpan sebagai SATU objek di cloud,
   jadi perangkat yang config-nya kedaluwarsa bisa menimpa perubahan perangkat lain. Di sini setiap simpan diperiksa dulu ke cloud. */
let cfgBase = null, lastCfg = null, demoSeen = false, pushQ = Promise.resolve();
const clone = o => JSON.parse(JSON.stringify(o));
function mergeCfg(base, local, remote) {   // gabungan 3 arah: cloud (terbaru) + perubahan lokal sejak sinkron terakhir
  const out = clone(remote);
  const bS = base.staff || [], lS = local.staff || [], del = bS.filter(x => lS.indexOf(x) < 0), add = lS.filter(x => bS.indexOf(x) < 0);
  out.staff = (remote.staff || []).filter(x => del.indexOf(x) < 0); add.forEach(x => { if (out.staff.indexOf(x) < 0) out.staff.push(x); });
  const bA = {}, lA = {}; (base.activities || []).forEach(a => bA[a.id] = a); (local.activities || []).forEach(a => lA[a.id] = a);
  const gone = Object.keys(bA).filter(id => !lA[id]);
  out.activities = (remote.activities || []).filter(a => gone.indexOf(a.id) < 0).map(a => (lA[a.id] && bA[a.id] && JSON.stringify(lA[a.id]) !== JSON.stringify(bA[a.id])) ? clone(lA[a.id]) : a);
  (local.activities || []).forEach(a => { if (!bA[a.id] && !out.activities.some(x => x.id === a.id)) out.activities.push(clone(a)); });
  ['opening', 'closing', 'staffEmails', 'lobProducts', 'lobStaff', 'trainerLinks'].forEach(k => { if (JSON.stringify(local[k]) !== JSON.stringify(base[k])) out[k] = clone(local[k]); });
  return out;
}
async function safePush() {
  let remote;
  try { const raw = await remoteGet(REMOTE_CONFIG_KEY); remote = raw ? JSON.parse(raw) : null; }
  catch (e) {   // cloud tidak terbaca: simpan lokal saja, jangan menimpa cloud
    config.updatedAt = Date.now(); saveConfigLocal(config); configDirty = true; try { localStorage.setItem(CONFIG_DIRTY_KEY, '1'); } catch (_) {}
    setStatus('offline'); showToast('Offline: pengaturan disimpan di perangkat ini, belum dikirim ke cloud'); return;
  }
  if (remote && cfgBase && (remote.updatedAt || 0) > (cfgBase.updatedAt || 0)) { config = mergeCfg(cfgBase, config, sanitizeConfig(remote)); renderAllChecklist(); }
  await _push();
  if (!configDirty) cfgBase = clone(config);
}
const _push = pushConfig;
pushConfig = function () { pushQ = pushQ.then(safePush).catch(() => {}); return pushQ; };

function ensureDemo() {   // hanya di memori; TIDAK mengirim apa pun ke cloud
  if (!config || !Array.isArray(config.activities)) return;
  let has = config.activities.some(a => a.id === T.DEMO_ID);
  if (config === lastCfg && demoSeen && !has) { try { localStorage.setItem('tp3:demoOff', '1'); } catch (e) {} }   // pengguna menghapusnya
  if (!has && !localStorage.getItem('tp3:demoOff')) { config.activities.push({ id: T.DEMO_ID, name: T.DEMO_NAME, icon: '🎯', link: '' }); has = true; }
  lastCfg = config; demoSeen = has;
}
function decorate() {
  document.querySelectorAll('[data-edit="' + T.DEMO_ID + '"]').forEach(b => {
    const card = b.closest('.activity'); if (!card || card.querySelector('.tp3-demo-btn')) return;
    const x = document.createElement('button'); x.type = 'button'; x.className = 'link-btn tp3-demo-btn';
    x.textContent = '📸 Isi Form Demo LOB Champion'; x.onclick = openDemo; card.appendChild(x);
  });
}
const _rac = renderAllChecklist;
renderAllChecklist = function () { if (config !== lastCfg) cfgBase = clone(config); ensureDemo(); _rac(); decorate(); };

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
  const per = days.map(d => { const es = lg(LK(d)), c = {}; T.LOBS.forEach(l => c[l] = 0); es.forEach(e => { const l = lobOf(e); if (l in c) c[l]++; }); return { d: d, c: c }; });
  return { ds: ds, f: f, tot: tot, other: other, per: per };
}
async function lobLoad() { lobRender(); await sync(LK, lDates()); lobRender(); }
function lobRender() {
  const b = $('tp3LobBody'); if (!b) return;
  const D = lobData(), single = D.ds.length === 1, p0 = single && D.per[0], unf = !L.staff && !L.lob;
  const ss = $('tp3LStaff'), names = {}; config.staff.forEach(n => names[n] = 1); ds2(D).forEach(e => names[e.staff] = 1);
  ss.innerHTML = '<option value="">Semua staff</option>' + Object.keys(names).map(n => '<option value="' + escapeHtml(n) + '">' + escapeHtml(n) + '</option>').join(''); ss.value = L.staff;
  const total = D.f.length;
  const okN = D.per.reduce((a, p) => a + T.LOBS.filter(l => p.c[l] >= T.TARGET).length, 0), all = D.per.length * T.LOBS.length;
  const head = single ? '' : '<div class="tp3-card" style="margin-bottom:14px"><div class="l">Target tercapai (' + T.TARGET + ' foto per kategori per hari)</div><div class="n">' + okN + ' / ' + all + '</div><small>kategori-hari</small></div>';
  const cards = T.LOBS.map(l => {
    let extra = '<small>foto / submission</small>';
    if (p0 && unf) { const n = p0.c[l], s = stat(n); extra = '<div class="tp3-bar"><i style="width:' + Math.min(100, n / T.TARGET * 100) + '%"></i></div><span class="tp3-st ' + s[1] + '">' + n + '/' + T.TARGET + ' · ' + s[0] + '</span>'; }
    return '<div class="tp3-card"><div class="l">' + l + '</div><div class="n">' + D.tot[l] + '</div>' + extra + '</div>';
  }).join('') + '<div class="tp3-card"><div class="l">Total</div><div class="n">' + total + '</div><small>' + (D.other ? D.other + ' foto di luar 4 kategori (mis. iPhone)' : 'foto / submission') + '</small></div>';
  const rows = D.per.slice().reverse().map(p => '<tr><td><b>' + short(p.d) + '</b></td>' + T.LOBS.map(l => { const n = p.c[l], s = stat(n); return '<td style="text-align:center"><span class="tp3-st ' + s[1] + '">' + n + '/' + T.TARGET + (n > T.TARGET ? ' ↑' : '') + '</span></td>'; }).join('') + '</tr>').join('');
  const gal = D.f.slice().sort((a, c) => (c.ts || 0) - (a.ts || 0)).slice(0, 60).map(e =>
    '<a class="tp3-ph" href="' + escapeHtml(e.url) + '" target="_blank" rel="noopener"><img loading="lazy" src="' + escapeHtml(thumb(e.url)) + '" alt="" onerror="this.style.display=\'none\'"><div class="tp3-pc"><b>' + escapeHtml(e.staff) + '</b>' + escapeHtml(lobOf(e)) + ' · ' + short(e.date) + '</div></a>').join('');
  b.innerHTML = head + '<div class="tp3-grid">' + cards + '</div>' +
    '<div class="section-label">Target per tanggal (' + T.TARGET + ' foto per kategori, semua staff)</div><div class="data-table-wrap" style="margin-bottom:16px"><table class="data-table"><thead><tr><th>Tgl</th><th style="text-align:center">Mac</th><th style="text-align:center">iPad</th><th style="text-align:center">Watch</th><th style="text-align:center">AirPods</th></tr></thead><tbody>' + (rows || '<tr><td colspan="5" style="text-align:center;color:var(--text-faint)">Belum ada tanggal pada periode ini.</td></tr>') + '</tbody></table></div>' +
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
  out.push('', '*DAILY TARGET*', '- Target: ' + T.TARGET + ' Foto per kategori');
  if (single && D.per[0]) T.LOBS.forEach(l => { const n = D.per[0].c[l]; out.push('- ' + l + ': ' + n + '/' + T.TARGET + ' – ' + stat(n)[0]); });
  else {
    D.per.forEach(p => out.push('- ' + short(p.d) + ': ' + T.LOBS.map(l => l + ' ' + p.c[l] + '/' + T.TARGET).join(' | ')));
    out.push('- Target tercapai: ' + D.per.reduce((a, p) => a + T.LOBS.filter(l => p.c[l] >= T.TARGET).length, 0) + ' dari ' + D.per.length * T.LOBS.length + ' kategori-hari');
  }
  if (filt) out.push('', '(Foto per kategori/staff mengikuti filter; target dihitung dari semua staff)');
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
  const cat = {}, ses = { OPS: 0, EMS: 0 }, days = {}, pd = {}; CATS.forEach(c => cat[c[0]] = 0); let has = false;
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
    pd[d] = dc;
  });
  return { cat: cat, ses: ses, days: days, has: has, pd: pd };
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
  const A = aggregate(last), sd = Object.keys(A.days).sort();
  const cards = CATS.map(c => '<div class="tp3-card"><div class="l">' + c[1] + '</div><div class="n">' + (A.has ? A.cat[c[0]] : '–') + '</div></div>').join('');
  const total = A.has ? CATS.reduce((a, c) => a + A.cat[c[0]], 0) : '–';
  let sess;
  if (last[last.length - 1] < T.SESSION_START) sess = '<div style="color:var(--text-faint);font-size:13px">Rekap sesi OPS & EMS dihitung mulai ' + label([T.SESSION_START]) + '.</div>';
  else if (!sd.length) sess = '<div style="color:var(--text-faint);font-size:13px">Data laporan OPS/EMS belum tersedia untuk periode ini.</div>';
  else sess = '<div class="tp3-grid"><div class="tp3-card"><div class="l">Total OPS</div><div class="n">' + A.ses.OPS + '</div><small>sesi</small></div><div class="tp3-card"><div class="l">Total EMS</div><div class="n">' + A.ses.EMS + '</div><small>sesi</small></div><div class="tp3-card"><div class="l">Total sesi</div><div class="n">' + (A.ses.OPS + A.ses.EMS) + '</div></div></div>' +
    '<div class="data-table-wrap"><table class="data-table"><thead><tr><th>Tanggal</th><th style="text-align:center">OPS</th><th style="text-align:center">EMS</th></tr></thead><tbody>' + sd.map(d => '<tr><td><b>' + short(d) + '</b></td><td style="text-align:center">' + A.days[d].OPS + '</td><td style="text-align:center">' + A.days[d].EMS + '</td></tr>').join('') + '</tbody></table></div>';
  const today = iso(new Date()), upto = last.filter(d => d <= today);
  const pdk = upto.filter(d => A.pd[d] && Object.keys(A.pd[d]).some(c => A.pd[d][c] > 0));
  const catTbl = pdk.length ? '<div class="section-label">Rincian submission per tanggal</div><div class="data-table-wrap" style="margin-bottom:16px"><table class="data-table"><thead><tr><th>Tgl</th>' + CATS.map(c => '<th style="text-align:center">' + c[1].replace('Try On ', '').replace('GR (Google Review)', 'GR').replace('New Member', 'Member') + '</th>').join('') + '</tr></thead><tbody>' + pdk.slice().reverse().map(d => '<tr><td><b>' + short(d) + '</b></td>' + CATS.map(c => '<td style="text-align:center">' + ((A.pd[d] || {})[c[0]] || 0) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>' : '';
  el.innerHTML = '<div class="tp3-grid">' + cards + '<div class="tp3-card"><div class="l">Total 7 kategori</div><div class="n">' + total + '</div></div></div>' +
    (A.has ? '<div class="section-label">Perkembangan harian per kategori</div><div class="tp3-card" style="margin-bottom:16px"><canvas id="tp3CatChart"></canvas></div>' : '') + catTbl +
    '<div class="section-label">Sesi OPS & EMS (mulai ' + short(T.SESSION_START) + ' 2026)</div>' + sess +
    (sd.length ? '<div class="section-label" style="margin-top:16px">Perkembangan harian sesi</div><div class="tp3-card"><canvas id="tp3SesChart"></canvas></div>' : '');
  drawExtraCharts(A, upto, sd);
}
let catChart = null, sesChart = null;
function drawExtraCharts(A, upto, sd) {
  if (typeof Chart === 'undefined') return;
  const pal = ['#0fb87f', '#007aff', '#ff6b4a', '#a44fe0', '#d98200', '#ff375f', '#0ea89a'], ar = window.innerWidth < 640 ? 1.2 : 2.2;
  if (catChart) { catChart.destroy(); catChart = null; } if (sesChart) { sesChart.destroy(); sesChart = null; }
  const c1 = $('tp3CatChart');
  if (c1) catChart = new Chart(c1.getContext('2d'), { type: 'line', data: { labels: upto.map(short), datasets: CATS.map((c, i) => ({ label: c[1], data: upto.map(d => (A.pd[d] || {})[c[0]] || 0), borderColor: pal[i], backgroundColor: pal[i], tension: 0.3, pointRadius: 2 })) }, options: { responsive: true, aspectRatio: ar, plugins: { legend: { position: 'bottom', labels: { boxWidth: 12 } } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } } });
  const c2 = $('tp3SesChart');
  if (c2) { const ds = upto.filter(d => d >= T.SESSION_START); sesChart = new Chart(c2.getContext('2d'), { type: 'bar', data: { labels: ds.map(short), datasets: [{ label: 'OPS', data: ds.map(d => (A.days[d] || {}).OPS || 0), backgroundColor: '#0fb87f', borderRadius: 4 }, { label: 'EMS', data: ds.map(d => (A.days[d] || {}).EMS || 0), backgroundColor: '#007aff', borderRadius: 4 }] }, options: { responsive: true, aspectRatio: ar, plugins: { legend: { position: 'bottom', labels: { boxWidth: 12 } } }, scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } } } }); }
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
function drawStaffChart() {
  const cv = $('staffBarChart'); if (!cv || typeof Chart === 'undefined') return;
  const dn = $('activityDoughnutChart');
  if (dn) { const c = dn.closest('.chart-card'); if (c) c.style.display = 'none'; const g = dn.closest('.chart-grid'); if (g) g.style.gridTemplateColumns = '1fr'; }
  const card = cv.closest('.chart-card'), ttl = card && card.querySelector('.section-label'); if (ttl) ttl.textContent = 'Aktivitas per Staff';
  const rows = typeof currentSummaryDataset !== 'undefined' ? currentSummaryDataset : [], by = {}, acts = {};
  rows.forEach(r => { const an = /^a\d{9,}$/.test(r.activity) ? 'Aktivitas lain (sudah dihapus)' : r.activity; (by[r.staff] = by[r.staff] || { t: 0 }); by[r.staff][an] = (by[r.staff][an] || 0) + r.count; by[r.staff].t += r.count; acts[an] = 1; });
  const staff = Object.keys(by).sort((a, b) => by[b].t - by[a].t), al = Object.keys(acts);
  const pal = ['#0fb87f', '#007aff', '#ff6b4a', '#a44fe0', '#d98200', '#ff375f', '#0ea89a', '#8e8e93'];
  if (typeof staffChartInstance !== 'undefined' && staffChartInstance) staffChartInstance.destroy();
  staffChartInstance = new Chart(cv.getContext('2d'), {
    type: 'bar',
    data: { labels: staff.length ? staff : ['Tidak Ada Data'], datasets: al.length ? al.map((a, i) => ({ label: a, data: staff.map(s => by[s][a] || 0), backgroundColor: pal[i % pal.length], borderRadius: 4 })) : [{ label: 'Aktivitas', data: [0] }] },
    options: { responsive: true, aspectRatio: window.innerWidth < 640 ? 1 : 2, plugins: { legend: { position: 'bottom', labels: { boxWidth: 12 } } }, scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } } }
  });
}
function extras(ds) {
  last = ds; ensureCard(); drawExtras(); drawStaffChart(); if (busy) return; busy = true;
  sync(TK, ds).catch(() => {}).then(() => { busy = false; drawExtras(); });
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

/* ---------- Jadwal Staff (CSV Google Sheets: hanya blok OPS, EMS, TRAINING) ---------- */
const esc = escapeHtml;
const JD_CSV = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vS-A61xnmydehVz1oKW4fZ07gcZZguz-UPVewcRnqb1hhIyb5Nn8D8ayAjWFJE35RcADK2LdrysmF6f/pub?gid=273499963&single=true&output=csv';
const JD_BM = { JANUARI: 1, FEBRUARI: 2, MARET: 3, APRIL: 4, MEI: 5, JUNI: 6, JULI: 7, AGUSTUS: 8, SEPTEMBER: 9, OKTOBER: 10, NOVEMBER: 11, DESEMBER: 12 };
const JD_DESC = {
  OPS: { S1: '13.00', S2: '15.00', S3: '18.00' },
  EMS: { 'E1.M': 'Sesi 1 · MacBook', 'E2.M': 'Sesi 2 · MacBook', 'E1.W': 'Sesi 1 · Apple Watch', 'E2.W': 'Sesi 2 · Apple Watch', 'E1.ACC': 'Sesi 1 · Aksesoris', 'E2.ACC': 'Sesi 2 · Aksesoris' },
  TRAINING: { 'TR.P': 'Training Pagi', 'TR.S': 'Training Siang', 'TR': 'Training', 'RP': 'Roleplay' }
};
const JD_ORD = { OPS: ['S1', 'S2', 'S3'], EMS: ['E1.M', 'E1.W', 'E1.ACC', 'E2.M', 'E2.W', 'E2.ACC'], TRAINING: ['TR.P', 'TR.S', 'TR', 'RP'] };
const JD_BLK = [['OPS', 'OPS'], ['EMS', 'EMS'], ['TRAINING', 'Training']];
const pad2 = n => String(n).padStart(2, '0');
const jdSort = (b, cs) => cs.slice().sort((x, y) => { const o = JD_ORD[b], i = o.indexOf(x), j = o.indexOf(y); return (i < 0 ? 99 : i) - (j < 0 ? 99 : j) || x.localeCompare(y); });
const jdFmt = ts => new Date(ts).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function jdCSV(t) {
  const rows = []; let r = [], c = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { r.push(c); c = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; r.push(c); c = ''; rows.push(r); r = []; }
    else c += ch;
  }
  if (c !== '' || r.length) { r.push(c); rows.push(r); }
  return rows;
}
const jdKey = n => n.toUpperCase().replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').trim();
function jdParse(text) {
  const rows = jdCSV(text), t = ((rows[0] && rows[0][0]) || '').toUpperCase().trim(), m = t.match(/^([A-Z]+)\s+(\d{4})$/);
  if (!m || !JD_BM[m[1]]) throw new Error('judul bulan di sel A1 tidak terbaca (formatnya harus seperti "DESEMBER 2026")');
  const year = +m[2], mon = JD_BM[m[1]], dim = new Date(year, mon, 0).getDate();
  const snap = { month: year + '-' + pad2(mon), title: t, staff: {}, hasData: false };
  const WANT = { OPS: 1, EMS: 1, TRAINING: 1 };
  for (let i = 1; i < rows.length; i++) {
    const title = ((rows[i][0]) || '').trim().toUpperCase(), hdr = rows[i + 1];
    if (WANT[title] !== 1 || !hdr || ((hdr[0]) || '').trim().toUpperCase() !== 'NAMA') continue;
    const cols = []; let prev = 0;
    for (let c = 2; c < hdr.length; c++) { const n = parseInt(((hdr[c]) || '').trim(), 10); if (!n) continue; if (n <= prev || n > dim) break; prev = n; cols.push([c, n]); }   // kolom "1, 2" di ujung kanan = bulan berikutnya, diabaikan
    let j = i + 2; const dr = rows[j];
    if (dr && !((dr[0]) || '').trim() && /^(MON|TUE|WED|THU|FRI|SAT|SUN)/i.test(((dr[2]) || '').trim())) j++;
    for (; j < rows.length; j++) {
      const r = rows[j], nm = ((r[0]) || '').trim(); if (!nm) break;
      const k = jdKey(nm), o = snap.staff[k] || (snap.staff[k] = { name: nm, OPS: {}, EMS: {}, TRAINING: {} });
      cols.forEach(cd => {
        const raw = ((r[cd[0]]) || '').trim(); if (!raw) return;
        const cs = raw.toUpperCase().split(/[\s,;+]+/).filter(Boolean);
        if (cs.length) { o[title][cd[1]] = cs; snap.hasData = true; }
      });
    }
  }
  return snap;
}
function jdLev(a, b) {
  const m = []; for (let i = 0; i <= a.length; i++) m[i] = [i]; for (let j = 1; j <= b.length; j++) m[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return m[a.length][b.length];
}
const jdTok = s => jdKey(s).split(' ').filter(x => x.length > 1);
const jdSame = (a, b) => a === b || (Math.min(a.length, b.length) >= 6 && jdLev(a, b) <= 2);
function jdName(n) {   // samakan nama sheet dengan daftar staff aplikasi (minimal 2 kata cocok); kalau tidak ada, pakai nama sheet
  const A = jdTok(n); let best = null, bs = 0;
  (config.staff || []).forEach(s => { const B = jdTok(s), sc = A.filter(x => B.some(y => jdSame(x, y))).length; if (sc > bs) { bs = sc; best = s; } });
  return bs >= 2 ? best : n.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
}

const J = { snaps: {}, date: iso(new Date()), staff: localStorage.getItem('tp3:jd:staff') || '', sheetTitle: '', err: '', emptyLive: '', loading: false, t: 0, lastOk: +localStorage.getItem('tp3:jadwal:lastok') || 0 };
const jdIdx = () => { try { return JSON.parse(localStorage.getItem('tp3:jadwal:idx') || '[]'); } catch (e) { return []; } };
const jdIdxSet = a => { try { localStorage.setItem('tp3:jadwal:idx', JSON.stringify(a)); } catch (e) {} };
async function jdSnap(m) {
  if (J.snaps[m]) return J.snaps[m];
  try { const v = JSON.parse(localStorage.getItem('tp3:jadwal:' + m) || 'null'); if (v && v.staff) { J.snaps[m] = v; return v; } } catch (e) {}
  try { const raw = await remoteGet('tp3_jadwal_' + m), v = raw ? JSON.parse(raw) : null; if (v && v.staff) { J.snaps[m] = v; try { localStorage.setItem('tp3:jadwal:' + m, JSON.stringify(v)); } catch (e) {} return v; } } catch (e) {}
  return null;
}
async function jdKeep(snap) {   // simpan salinan bulan ini (hanya kalau ada isi) agar bulan lama tetap bisa dilihat setelah sheet diganti
  const a = Array.from(new Set(jdIdx().concat([snap.month]))); jdIdxSet(a);
  try { await remoteSet('tp3_jadwal_' + snap.month, snap); await remoteSet('tp3_jadwal_index', a); } catch (e) {}
}
async function jdLoad() {
  if (J.loading) return; J.loading = true; J.t = Date.now(); jdRender();
  try {
    try { const raw = await remoteGet('tp3_jadwal_index'), a = raw ? JSON.parse(raw) : []; if (Array.isArray(a)) jdIdxSet(Array.from(new Set(jdIdx().concat(a)))); } catch (e) {}
    const r = await _fetch(JD_CSV + '&t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const snap = jdParse(await r.text());
    J.err = ''; J.emptyLive = ''; J.lastOk = Date.now(); try { localStorage.setItem('tp3:jadwal:lastok', String(J.lastOk)); } catch (e) {}
    if (snap.hasData) { snap.savedAt = Date.now(); J.snaps[snap.month] = snap; try { localStorage.setItem('tp3:jadwal:' + snap.month, JSON.stringify(snap)); } catch (e) {} jdKeep(snap); }
    else {   // sheet terbaca tapi kosong: jangan timpa salinan terakhir yang berisi
      const prev = J.snaps[snap.month] && J.snaps[snap.month].hasData ? J.snaps[snap.month] : await jdSnap(snap.month);
      if (prev && prev.hasData) J.emptyLive = snap.month; else J.snaps[snap.month] = snap;
    }
    J.sheetTitle = snap.title;
    await Promise.all(jdNeed().map(jdSnap));
  } catch (e) {
    J.err = e.message || 'tidak diketahui';
    await Promise.all(jdNeed().map(jdSnap));
  }
  J.loading = false; jdRender();
}
const JD_DOW = ['MIN', 'SEN', 'SEL', 'RAB', 'KAM', 'JUM', 'SAB'];
const JD_MAT = { M: 'MacBook', W: 'Apple Watch', ACC: 'Aksesoris' };
const jdDMY = d => d.slice(8) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4);
const jdSnapOf = ds => J.snaps[ds.slice(0, 7)] || null;
function jdNeed() { return Array.from(new Set([J.date.slice(0, 7), addD(J.date, 6).slice(0, 7)])); }
async function jdGo(ds) { if (!ds) return; J.date = ds; await Promise.all(jdNeed().map(jdSnap)); jdRender(); if (!J.loading && Date.now() - J.t > 120000) jdLoad(); }
function jdEntries(ds, who) {   // { OPS:{kode:[nama]}, EMS:{...} } untuk satu tanggal
  const snap = jdSnapOf(ds), d = +ds.slice(8), out = { OPS: {}, EMS: {} }; if (!snap) return out;
  Object.keys(snap.staff).forEach(k => { if (who && k !== who) return; ['OPS', 'EMS'].forEach(b => { (snap.staff[k][b][d] || []).forEach(c => { (out[b][c] = out[b][c] || []).push(jdName(snap.staff[k].name)); }); }); });
  return out;
}
function jdSess(b, c, names, acc, ds) {
  let lab = c, mat = '';
  if (b === 'OPS') { const m = c.match(/^S(\d)$/); if (m) lab = 'OPS ' + m[1] + (JD_DESC.OPS[c] ? ' (' + JD_DESC.OPS[c] + ')' : ''); }
  else { const m = c.match(/^E(\d)\.(M|W|ACC)$/); if (m) { lab = 'EMS ' + m[1]; mat = JD_MAT[m[2]]; } }
  return '<div class="jd-sess" style="--acc:' + acc + '"><div class="jd-sl">' + esc(lab) + '</div>' + names.map(n => '<div class="jd-sn">' + esc(n) + '</div>').join('') +
    (mat ? '<div class="jd-sm">Materi: ' + mat + '</div>' : '') + '<div class="jd-sd">Kode ' + esc(c) + ' · ' + jdDMY(ds) + '</div></div>';
}
function jdTrainTable(who) {   // tabel 7 hari (mulai tanggal terpilih) khusus Training & Roleplay
  const days = rng(J.date, addD(J.date, 6)), names = {};
  days.forEach(d => { const sn = jdSnapOf(d); if (sn) Object.keys(sn.staff).forEach(k => names[k] = sn.staff[k].name); });
  const keys = Object.keys(names).filter(k => !who || k === who).sort((a, b) => jdName(names[a]).localeCompare(jdName(names[b])));
  const th = days.map(d => '<th class="' + (d === J.date ? 'sel' : '') + '">' + JD_DOW[P(d).getDay()] + '<br>' + d.slice(8) + '/' + d.slice(5, 7) + '</th>').join('');
  const rows = keys.map(k => {
    let tot = 0;
    const tds = days.map(d => {
      const sn = jdSnapOf(d), o = sn && sn.staff[k], cs = o ? (o.TRAINING[+d.slice(8)] || []) : []; tot += cs.length;
      return '<td class="' + (d === J.date ? 'sel' : '') + '">' + (cs.length ? cs.map(c => '<span class="jd-tchip' + (c === 'RP' ? ' rp' : '') + '">' + esc(JD_DESC.TRAINING[c] || c) + '</span>').join('<br>') : '<span class="jd-dim" style="margin:0">-</span>') + '</td>';
    }).join('');
    return '<tr><td><b>' + esc(jdName(names[k])) + '</b></td>' + tds + '<td><b>' + tot + '</b></td></tr>';
  }).join('');
  return '<div class="jd-panel" style="margin-top:16px"><div class="jd-ph"><span class="jd-dot" style="background:var(--mint)"></span>Training &amp; Roleplay — 7 hari <span class="jd-dim">(' + jdDMY(days[0]) + ' – ' + jdDMY(days[6]) + ')</span></div>' +
    '<div class="jd-tw"><table class="jd-tbl"><thead><tr><th>Nama</th>' + th + '<th>Total</th></tr></thead><tbody>' + (rows || '<tr><td colspan="9" style="text-align:center">Belum ada data untuk periode ini.</td></tr>') + '</tbody></table></div></div>';
}
function jdStat(snap) {
  const days = {}; let n = 0;
  if (snap) Object.keys(snap.staff).forEach(k => JD_BLK.forEach(b => Object.keys(snap.staff[k][b[0]]).forEach(d => { days[d] = 1; n += snap.staff[k][b[0]][d].length; })));
  return { n: n, ds: Object.keys(days).map(Number).sort((a, b) => a - b) };
}
function jdRender() {
  const body = $('jdBody'); if (!body) return;
  const ds = J.date, snap = jdSnapOf(ds), ss = $('jdStaff'), names = {};
  jdNeed().forEach(m => { const sn = J.snaps[m]; if (sn) Object.keys(sn.staff).forEach(k => names[k] = sn.staff[k].name); });
  ss.innerHTML = '<option value="">Semua staff</option>' + Object.keys(names).map(k => ({ k: k, n: jdName(names[k]) })).sort((a, b) => a.n.localeCompare(b.n)).map(x => '<option value="' + esc(x.k) + '">' + esc(x.n) + '</option>').join('');
  ss.value = names[J.staff] ? J.staff : ''; const who = ss.value;
  $('jdDate').value = ds; $('jdDow').textContent = P(ds).toLocaleDateString('id-ID', { weekday: 'long' });
  const mk = ds.slice(0, 7), ma = mk.split('-'), mlabel = ML[+ma[1] - 1] + ' ' + ma[0];
  const sx = jdStat(snap);
  $('jdInfo').textContent = (J.loading ? 'Memuat jadwal… ' : '') + (J.lastOk ? 'Terakhir berhasil diperbarui: ' + jdFmt(J.lastOk) : 'Belum pernah berhasil memuat dari sheet') + ' · terbaca di ' + mlabel + ': ' + sx.n + ' kode, ' + sx.ds.length + ' hari' + (sx.ds.length ? ' (tgl ' + sx.ds[0] + '–' + sx.ds[sx.ds.length - 1] + ')' : '') + (who ? ' · filter: ' + jdName(names[who]) : '') + ' · data Google Sheets bisa tertunda ± 5 menit';
  let ban = '';
  if (J.err) ban = '<div class="jd-ban bad">⚠️ Gagal memuat jadwal terbaru (' + esc(J.err) + ').' + (snap && snap.hasData ? ' Menampilkan data terakhir yang berhasil dimuat' + (snap.savedAt ? ' (' + jdFmt(snap.savedAt) + ')' : '') + '.' : '') + '</div>';
  else if (J.emptyLive === mk) ban = '<div class="jd-ban warn">Sheet saat ini belum berisi jadwal untuk ' + mlabel + '. Menampilkan data terakhir yang tersimpan.</div>';
  else if (snap && !snap.hasData) ban = '<div class="jd-ban warn">Sheet ' + esc(snap.title) + ' berhasil dimuat, tetapi belum ada kode jadwal yang terisi.</div>';
  else if (!snap && !J.loading) ban = '<div class="jd-ban warn">Belum ada data jadwal untuk ' + mlabel + '.' + (J.sheetTitle ? ' Sheet saat ini berisi ' + esc(J.sheetTitle) + '.' : '') + '</div>';
  $('jdBanner').innerHTML = ban;
  if (!snap || !snap.hasData) { body.innerHTML = ''; return; }
  const E = jdEntries(ds, who);
  const col = (b, title, acc, none) => { const cs = jdSort(b, Object.keys(E[b])); return '<div class="jd-panel"><div class="jd-ph"><span class="jd-dot" style="background:' + acc + '"></span>' + title + '</div>' + (cs.length ? cs.map(c => jdSess(b, c, E[b][c], acc, ds)).join('') : '<div class="jd-empty">' + none + (who ? ' untuk ' + esc(jdName(names[who])) : '') + '</div>') + '</div>'; };
  body.innerHTML = '<div class="jd-grid">' + col('OPS', 'Open Studio (OPS)', '#a44fe0', 'Tidak ada jadwal OPS') + col('EMS', 'EMS', '#d98200', 'Tidak ada jadwal EMS') + '</div>' + jdTrainTable(who);
}
function initJadwal() {
  const nav = document.querySelector('.sidebar-nav'), after = $('navTrainer');
  const b = document.createElement('button'); b.className = 'nav-item'; b.id = 'navJadwal'; b.textContent = '📅 Jadwal Staff'; b.onclick = () => switchTab('Jadwal');
  if (after) after.after(b); else if (nav) nav.appendChild(b);
  const v = document.createElement('section'); v.id = 'viewJadwal'; v.className = 'view-panel'; v.style.maxWidth = '1100px';
  v.innerHTML = '<div class="jd-panel" style="margin-bottom:16px"><div class="jd-ph" style="justify-content:space-between"><span>📅 Jadwal Staff</span><button type="button" class="jd-btn" id="jdRef">🔄 Refresh Jadwal</button></div>' +
    '<div id="jdInfo" class="jd-dim" style="margin:0 0 12px"></div><select id="jdStaff"></select><div id="jdBanner" style="margin-top:12px"></div></div>' +
    '<div class="jd-nav"><button type="button" class="jd-navbtn" id="jdPrev" title="Hari sebelumnya">‹</button><input type="date" id="jdDate"><span class="jd-dow" id="jdDow"></span>' +
    '<button type="button" class="jd-navbtn" id="jdNext" title="Hari berikutnya" style="margin-left:auto">›</button><button type="button" class="jd-btn" id="jdToday">Hari ini</button></div><div id="jdBody"></div>';
  document.querySelector('.main-content').appendChild(v);
  const cs = document.createElement('style');
  cs.textContent = ':root{--jd-solid:#ffffff;--jd-inner:#f4f6f5;--jd-bd:rgba(0,0,0,.1)}[data-theme="dark"]{--jd-solid:#1f2326;--jd-inner:#2a2f33;--jd-bd:rgba(255,255,255,.14)}' +
    '.jd-dim{font-size:11.5px;color:var(--text-dim);margin-left:4px}.jd-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start}@media(max-width:768px){.jd-grid{grid-template-columns:1fr}}' +
    '.jd-panel{background:var(--jd-solid);border:1px solid var(--jd-bd);border-radius:22px;padding:18px;box-shadow:var(--shadow)}.jd-ph{font-family:"Baloo 2";font-weight:700;font-size:16px;display:flex;align-items:center;gap:8px;margin-bottom:12px;flex-wrap:wrap}' +
    '.jd-dot{width:12px;height:12px;border-radius:50%;flex-shrink:0}.jd-empty{text-align:center;color:var(--text-dim);font-size:13.5px;padding:22px 0}' +
    '.jd-sess{background:var(--jd-inner);border:1px solid var(--jd-bd);border-left:5px solid var(--acc);border-radius:16px;padding:12px 14px;margin-bottom:10px}.jd-sl{font-size:13px;font-weight:800;color:var(--acc)}' +
    '.jd-sn{font-size:16px;font-weight:700;margin-top:3px}.jd-sm{font-size:12.5px;color:var(--text-dim);margin-top:3px}.jd-sd{font-size:11.5px;color:var(--text-faint);margin-top:8px;padding-top:6px;border-top:1px solid var(--jd-bd)}' +
    '.jd-ban{padding:10px 12px;border-radius:12px;font-size:12.5px;font-weight:600}.jd-ban.bad{background:var(--bad-bg);color:var(--bad)}.jd-ban.warn{background:var(--warn-bg);color:var(--warn)}' +
    '.jd-nav{display:flex;align-items:center;gap:10px;margin:0 0 16px}.jd-nav input{width:auto;flex:0 0 auto;font-weight:700;background:var(--jd-solid)}.jd-dow{font-weight:700;color:var(--text-dim)}' +
    '.jd-navbtn{width:44px;height:44px;border-radius:14px;border:1px solid var(--jd-bd);background:var(--jd-solid);color:var(--text);font-size:20px;cursor:pointer;flex-shrink:0}' +
    '.jd-btn{padding:10px 16px;border-radius:14px;border:1px solid var(--jd-bd);background:var(--jd-solid);color:var(--text);font-weight:700;font-size:13px;cursor:pointer}#jdStaff{background:var(--jd-inner)}' +
    '.jd-tw{overflow-x:auto;border:1px solid var(--jd-bd);border-radius:16px}.jd-tbl{width:100%;border-collapse:collapse;font-size:13px}' +
    '.jd-tbl th{padding:10px 12px;font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:var(--text-dim);background:var(--jd-inner);text-align:center;white-space:nowrap}.jd-tbl td{padding:10px 12px;border-top:1px solid var(--jd-bd);text-align:center}' +
    '.jd-tbl th:first-child,.jd-tbl td:first-child{text-align:left;position:sticky;left:0;z-index:1;white-space:nowrap;background:var(--jd-solid)}.jd-tbl th:first-child{background:var(--jd-inner)}' +
    '.jd-tbl th.sel{color:var(--mint)}.jd-tbl td.sel{background:var(--mint-soft)}' +
    '.jd-tchip{display:inline-block;padding:3px 9px;border-radius:99px;font-size:11.5px;font-weight:800;white-space:nowrap;background:var(--mint-soft);color:var(--chip-text);margin:1px 0}.jd-tchip.rp{background:var(--coral-soft);color:var(--coral)}';
  document.head.appendChild(cs);
  $('jdPrev').onclick = () => jdGo(addD(J.date, -1));
  $('jdNext').onclick = () => jdGo(addD(J.date, 1));
  $('jdToday').onclick = () => jdGo(iso(new Date()));
  $('jdDate').onchange = e => jdGo(e.target.value);
  $('jdStaff').onchange = e => { J.staff = e.target.value; try { localStorage.setItem('tp3:jd:staff', J.staff); } catch (_) {} jdRender(); };
  $('jdRef').onclick = () => jdLoad();
  const _sw = switchTab;
  switchTab = function (t) {
    ['nav', 'view'].forEach(x => { const el = $(x + 'Jadwal'); if (el) el.classList.remove('active'); });
    _sw(t);
    if (t === 'Jadwal' && Date.now() - J.t > 60000) jdLoad(); else if (t === 'Jadwal') jdRender();
  };
  setInterval(() => { const el = $('viewJadwal'); if (el && el.classList.contains('active')) jdLoad(); }, 300000);
  jdRender();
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
initDemo(); initLob(); initWeek(); initJadwal();
renderAllChecklist();
flush(); setInterval(flush, 120000);
})();
