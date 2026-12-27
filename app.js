/* Generator Jadwal KBM SSC Padangsidimpuan. Tampilan di GitHub Pages, data dan mesin jadwal di Apps Script. */
'use strict';

const VERSI = '2026.12.27-5'; // Harus sama dengan APP_VERSION di Config.gs

const APP_STATE = {
  menu: 'matriks',
  mode: 'pengajar',
  periodeAktif: '',
  master: { kelas: [], mapel: [], kurikulum: [], pengajar: [], waktu: [] },
  luarKota: [],
  jadwal: [],
  validasi: { totalSesi: 0, totalKonflik: 0, totalSelMerah: 0, conflicts: [], conflictCellMap: {} },
  riwayatPengganti: [],
  logs: [],
  editingSlot: null,
  kodeAkses: '',
  lastWaInval: ''
};

const MENU_META = {
  matriks: {
    title: 'Matriks Jadwal KBM',
    sub: 'Susun otomatis tanpa bentrok pengajar, ruangan, luar kota, maupun materi berulang kurang dari 4 hari.'
  },
  dashboard: {
    title: 'Dashboard Ringkasan',
    sub: 'Pantau beban mengajar, status konflik, penugasan luar kota, dan log perubahan pekan aktif.'
  },
  luarkota: {
    title: 'Tugas Luar Kota',
    sub: 'Isi pengajar yang berangkat ke Sipirok, Panyabungan, atau Nias untuk mengunci hari secara otomatis.'
  },
  pengganti: {
    title: 'Pengajar Pengganti (Inval)',
    sub: 'Solusi cepat saat pengajar tiba-tiba berhalangan hadir tanpa menimbulkan bentrok baru.'
  },
  pengajar: {
    title: 'Master Pengajar',
    sub: 'Kelola daftar pengajar multi-mapel dan izin lokasi (Sipirok, Panyabungan, Nias, SMAS Nurul Ilmi).'
  },
  kurikulum: {
    title: 'Kurikulum Kelas & Ruangan',
    sub: 'Daftar 16 grup kelas, ruangan bersama, aturan materi per kelas, dan jadwal sesi harian.'
  },
  ekspor: {
    title: 'Ekspor & Arsip WhatsApp',
    sub: 'Sinkronisasi ke tab JADWAL_SISWA dan JADWAL_PENGAJAR serta siapkan pesan untuk grup WhatsApp.'
  }
};

// --- Util Dasar ---
function qs(sel) { return document.querySelector(sel); }
function qsa(sel) { return Array.from(document.querySelectorAll(sel)); }

function esc(str) {
  return String(str === null || str === undefined ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showLoading(show, text) {
  const el = qs('#loadingBar');
  if (text) el.textContent = text;
  el.classList.toggle('show', !!show);
}

function toast(msg, isError) {
  const el = qs('#toast');
  el.textContent = msg;
  el.classList.toggle('error', !!isError);
  el.classList.add('show');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.remove('show'), Math.max(3600, String(msg).length * 60));
}

// --- Sambungan ke Apps Script ---
const API_URL = String((window.JADWAL_CONFIG && window.JADWAL_CONFIG.API_URL) || '').trim();
const POLA_API = /^https:\/\/script\.google\.com\/(a\/macros\/[^/]+|macros)\/s\/[\w-]+\/exec$/;
const FUNGSI_BACA = ['info', 'apiGetBootstrapData', 'apiFindSubstitutes'];

/** Galat sambungan. `judul` dan `message` menjelaskan penyebab dan cara memperbaikinya. */
class GalatServer extends Error {
  constructor(judul, pesan) { super(pesan); this.judul = judul; }
}

/** Kirim satu permintaan. Content-Type text/plain dipakai agar peramban tidak mengirim preflight CORS. */
async function kirim(url, opsi, batasMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), batasMs);
  try {
    return await fetch(url, Object.assign({ redirect: 'follow', cache: 'no-store', credentials: 'omit', signal: ctrl.signal }, opsi));
  } finally {
    clearTimeout(timer);
  }
}

async function panggilServer(fnName, args) {
  if (!POLA_API.test(API_URL)) {
    throw new GalatServer('Alamat server belum diisi', 'Tempel URL aplikasi web Apps Script yang berakhiran /exec ke berkas config.js di repo.');
  }
  const badan = JSON.stringify({ kode: APP_STATE.kodeAkses, fn: fnName, args: args || [] });
  const batasMs = fnName === 'apiGenerateSchedule' ? 180000 : 60000;
  const bolehUlang = FUNGSI_BACA.includes(fnName);
  for (let coba = 1; ; coba++) {
    try {
      const r = await kirim(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: badan }, batasMs);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (err) {
      console.warn('Permintaan ' + fnName + ' gagal:', err);
      // Hanya permintaan baca yang diulang, agar tidak ada perubahan yang tersimpan dua kali.
      if (bolehUlang && coba === 1 && err.name !== 'AbortError' && navigator.onLine) {
        await new Promise(res => setTimeout(res, 1200));
        continue;
      }
      const galat = err.name === 'AbortError'
        ? new GalatServer('Server terlalu lama menjawab', 'Tunggu sebentar, lalu coba lagi.')
        : await cariPenyebab(bolehUlang);
      if (!bolehUlang) galat.message += ' Sebelum mencoba lagi, klik Muat Ulang, karena perubahan terakhir mungkin sudah tersimpan.';
      throw galat;
    }
  }
}

/** Peramban tidak memberi tahu alasan sambungan ditolak, jadi penyebabnya dicari dengan permintaan yang lebih sederhana. */
async function cariPenyebab(bolehUlang) {
  if (!navigator.onLine) return new GalatServer('Tidak ada internet', 'Periksa sambungan internet perangkat ini, lalu coba lagi.');
  try {
    const r = await kirim(API_URL, { method: 'GET' }, 20000);
    const info = await r.json();
    return info && info.versi
      ? new GalatServer('Sambungan sempat terputus', 'Server sudah menjawab lagi.' + (bolehUlang ? ' Silakan coba sekali lagi.' : ''))
      : new GalatServer('Server memakai kode lama', 'Di Apps Script, buka Terapkan > Kelola deployment > Edit, pilih Versi baru, lalu Terapkan.');
  } catch (e) { /* lanjut ke pemeriksaan berikutnya */ }
  try {
    // Bila akses deployment dibatasi, Google mengalihkan ke halaman masuk akun. Jawabannya tidak terbaca, tetapi server terjangkau.
    await kirim(API_URL, { method: 'GET', mode: 'no-cors' }, 20000);
    return new GalatServer('Server menolak halaman ini', 'Di Apps Script, buka Terapkan > Kelola deployment > Edit. Pastikan "Jalankan sebagai" berisi Saya, "Yang memiliki akses" berisi Siapa saja, dan versinya Versi baru. Pastikan juga URL di config.js sama dengan URL deployment itu.');
  } catch (e) {
    return new GalatServer('Server Google tidak terjangkau', 'Jaringan ini tampaknya memblokir script.google.com. Coba jaringan lain, misalnya data seluler.');
  }
}

let permintaanBerjalan = 0;
async function callGas(fnName, args, loadingMsg) {
  permintaanBerjalan++;
  document.body.classList.add('sibuk');
  showLoading(true, loadingMsg || 'Memproses data...');
  try {
    const res = await panggilServer(fnName, args);
    if (res && res.butuhKode) tampilkanLogin(res.message);
    return res;
  } finally {
    permintaanBerjalan--;
    if (!permintaanBerjalan) {
      document.body.classList.remove('sibuk');
      showLoading(false);
    }
  }
}

/** Periksa server saat halaman masuk dibuka, supaya kesalahan pemasangan langsung terlihat sebelum kode diketik. */
async function cekServer() {
  const kotak = qs('#loginServer');
  kotak.hidden = true;
  qs('#btnCekServer').disabled = true;
  try {
    const info = await panggilServer('info', []);
    if (!info || !info.versi) tampilkanMasalahServer('Server memakai kode lama', 'Di Apps Script, buka Terapkan > Kelola deployment > Edit, pilih Versi baru, lalu Terapkan.');
    else if (!info.siap) tampilkanMasalahServer('Server belum siap', info.catatan);
    else if (info.versi !== VERSI) tampilkanMasalahServer('Versi server berbeda', `Server memakai versi ${info.versi}, sedangkan halaman ini versi ${VERSI}. Perbarui yang lebih lama.`);
  } catch (err) {
    tampilkanMasalahServer(err.judul || 'Sambungan bermasalah', err.message);
  }
  qs('#btnCekServer').disabled = false;
}

function tampilkanMasalahServer(judul, isi) {
  qs('#loginServerJudul').textContent = judul;
  qs('#loginServerIsi').textContent = isi;
  qs('#loginServer').hidden = false;
}

// --- Halaman Masuk ---
// Kode hanya diingat selama tab peramban terbuka. Bila penyimpanan diblokir, kode diminta lagi saat halaman dimuat.
function bacaKodeTersimpan() {
  try { return sessionStorage.getItem('sscKodeAkses') || ''; } catch (e) { return ''; }
}
function simpanKode(kode) {
  try { sessionStorage.setItem('sscKodeAkses', kode); } catch (e) { /* penyimpanan diblokir */ }
}
function tampilkanLogin(pesan) {
  document.body.classList.add('di-login');
  qsa('.modal-backdrop').forEach(m => m.classList.remove('open'));
  bukaMenu(false);
  qs('#loginPage').classList.remove('memuat');
  qs('#kodeNote').textContent = pesan || '';
  qs('#kodeInput').value = '';
  fokusKode();
}
/** Di HP isian tidak langsung dipilih, agar papan ketik tidak menutupi halaman. */
function fokusKode() {
  if (window.matchMedia('(pointer: fine)').matches) qs('#kodeInput').focus();
}
function tutupLogin() {
  document.body.classList.remove('di-login');
  qs('#loginPage').classList.remove('memuat');
  qs('#kodeNote').textContent = '';
  qs('#kodeInput').value = '';
}
async function kirimKode() {
  const tombol = qs('#btnKirimKode');
  if (tombol.disabled) return;
  const kode = qs('#kodeInput').value.trim();
  if (!kode) { qs('#kodeNote').textContent = 'Kode akses belum diisi.'; return; }
  APP_STATE.kodeAkses = kode;
  qs('#kodeNote').textContent = '';
  tombol.disabled = true;
  tombol.textContent = 'Memeriksa...';
  await loadBootstrap(APP_STATE.periodeAktif);
  tombol.disabled = false;
  tombol.textContent = 'Masuk';
}
function keluar() {
  simpanKode('');
  APP_STATE.kodeAkses = '';
  tampilkanLogin('');
}

// --- Menu Geser (layar kecil) ---
function bukaMenu(buka) {
  document.body.classList.toggle('menu-terbuka', buka);
  qs('#btnMenu').setAttribute('aria-expanded', String(buka));
}

function addDaysIso(iso, days) {
  const parts = String(iso).split('-').map(Number);
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  dt.setDate(dt.getDate() + days);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDayName(iso) {
  const map = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const parts = String(iso).split('-').map(Number);
  return map[new Date(parts[0], parts[1] - 1, parts[2]).getDay()];
}

function fmtDateId(iso) {
  if (!iso) return '';
  const bln = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const parts = String(iso).split('-').map(Number);
  if (parts.length !== 3) return iso;
  return `${parts[2]} ${bln[parts[1] - 1]} ${parts[0]}`;
}

/** Seragamkan tanda rentang jam, misalnya "19.30-21.00" menjadi "19.30–21.00". */
function fmtJam(jam) {
  return String(jam || '').replace(/\s*[-–]\s*/, '–');
}

function mapelLabel(kode) {
  const m = APP_STATE.master.mapel.find(x => x.kode_mapel === kode);
  return m ? m.nama_mapel.toUpperCase() : kode;
}

function guruObj(inisial) {
  return APP_STATE.master.pengajar.find(p => p.inisial === inisial) || null;
}

// --- Navigasi ---
function switchMenu(menuKey) {
  if (!MENU_META[menuKey]) menuKey = 'matriks';
  APP_STATE.menu = menuKey;
  if (!location.hash) history.replaceState(null, '', '#' + menuKey);
  else if (location.hash.slice(1) !== menuKey) location.hash = menuKey;
  qsa('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.menu === menuKey));
  qsa('.menu-panel').forEach(p => p.classList.toggle('active', p.id === `panel-${menuKey}`));
  const meta = MENU_META[menuKey];
  document.title = meta.title + ' – SSC Padangsidimpuan';
  window.scrollTo(0, 0);
  qs('#pageTitle').textContent = meta.title;
  qs('#pageSub').textContent = meta.sub;
  bukaMenu(false);
}

// --- Muat Data ---
async function loadBootstrap(periode) {
  try {
    const res = await callGas('apiGetBootstrapData', [periode || ''], 'Memuat jadwal & data master...');
    if (res && res.butuhKode) return;
    if (!res || !res.ok) {
      gagalMemuat((res && res.message) || 'Gagal memuat data.');
      return;
    }
    tutupLogin();
    simpanKode(APP_STATE.kodeAkses);
    APP_STATE.periodeAktif = res.periodeAktif;
    APP_STATE.master = res.master;
    APP_STATE.luarKota = res.luarKota || [];
    APP_STATE.jadwal = res.jadwal || [];
    APP_STATE.validasi = res.validasi || { totalSesi: 0, totalKonflik: 0, totalSelMerah: 0, conflicts: [], conflictCellMap: {} };
    APP_STATE.riwayatPengganti = res.riwayatPengganti || [];
    APP_STATE.logs = res.logs || [];

    qs('#periodeInput').value = APP_STATE.periodeAktif;
    if (!qs('#invalTanggal').value) {
      qs('#invalTanggal').value = APP_STATE.periodeAktif;
    }
    renderAll();
  } catch (err) {
    gagalMemuat((err.judul ? err.judul + '. ' : '') + err.message);
  }
}

/** Di halaman masuk, pesan galat ditulis di bawah isian. Setelah masuk, pesan muncul sebagai pemberitahuan. */
function gagalMemuat(pesan) {
  if (document.body.classList.contains('di-login')) tampilkanLogin(pesan);
  else toast(pesan, true);
}

function renderAll() {
  renderMatrix();
  renderDashboard();
  renderLuarKota();
  renderSubstituteOptionsUI();
  renderTeachers();
  renderKurikulum();
  renderExportSummary();
}

// --- 1. Render Matriks Jadwal ---
function renderMatrix() {
  const val = APP_STATE.validasi;
  const badge = qs('#badgeKonflik');
  badge.textContent = val.totalKonflik;
  badge.classList.toggle('ok', val.totalKonflik === 0);

  const banner = qs('#matriksBanner');
  if (APP_STATE.jadwal.length === 0) {
    banner.className = 'no-print banner banner-warn';
    banner.innerHTML = `<span>Belum ada jadwal tersimpan untuk pekan <strong>${esc(fmtDateId(APP_STATE.periodeAktif))}</strong>. Klik <strong>Generate Otomatis</strong> untuk menyusun jadwal tanpa bentrok.</span>`;
  } else if (val.totalKonflik === 0 && val.totalKurang > 0) {
    banner.className = 'no-print banner banner-warn';
    banner.innerHTML = `<span><strong>Belum lengkap: ${val.totalKurang} sesi belum terjadwal.</strong> Terjadwal ${val.totalSesi} dari ${val.totalTarget} sesi tanpa bentrok. Rinciannya ada di bawah tabel.</span>`;
  } else if (val.totalKonflik === 0) {
    banner.className = 'no-print banner banner-ok';
    banner.innerHTML = `<span><strong>Aman — 0 bentrok!</strong> Terjadwal <strong>${val.totalSesi} sesi</strong> untuk pekan <strong>${esc(fmtDateId(APP_STATE.periodeAktif))}</strong> (sel merah: 0).</span>`;
  } else {
    banner.className = 'no-print banner banner-danger';
    banner.innerHTML = `<span><strong>Ditemukan ${val.totalKonflik} konflik (${val.totalSelMerah} sel merah).</strong> Silakan klik sel merah untuk memperbaikinya.${val.totalKurang > 0 ? ` Selain itu, <strong>${val.totalKurang} sesi belum terjadwal</strong>.` : ''}</span>`;
  }

  const akhirPekan = addDaysIso(APP_STATE.periodeAktif, 5);
  qs('#printTitle').textContent = `JADWAL KBM SSC PADANGSIDIMPUAN · ${fmtDateId(APP_STATE.periodeAktif)} s.d. ${fmtDateId(akhirPekan)}`;

  const kelasList = APP_STATE.master.kelas;
  const thead = qs('#matrixHead');
  const tbody = qs('#matrixBody');
  const tfoot = qs('#matrixFoot');

  if (!kelasList.length) {
    thead.innerHTML = '';
    tbody.innerHTML = '<tr><td style="padding:20px;">Data master kelas belum tersedia. Jalankan fungsi <code>setupMasterDatabase()</code> di Apps Script terlebih dahulu.</td></tr>';
    tfoot.innerHTML = '';
    return;
  }

  thead.innerHTML = `
    <tr>
      <th rowspan="2" class="kolom-hari">HARI, TANGGAL</th>
      <th rowspan="2" class="kolom-jam">WAKTU</th>
      <th colspan="${kelasList.length}">GRUP</th>
    </tr>
    <tr>
      ${kelasList.map(k => `<th>${esc(k.kode_kelas)}</th>`).join('')}
    </tr>
  `;

  let bodyHtml = '';
  for (let dIdx = 0; dIdx < 6; dIdx++) {
    const tanggal = addDaysIso(APP_STATE.periodeAktif, dIdx);
    const hari = getDayName(tanggal);
    const rowCls = dIdx % 2 === 1 ? 'day-alt' : '';

    [1, 2, 3].forEach((sesi, sIdx) => {
      const wObj = APP_STATE.master.waktu.find(w => w.hari === hari && w.sesi_ke === sesi);
      const jam = wObj ? (APP_STATE.mode === 'siswa' ? wObj.jam_siswa : wObj.jam_pengajar) : '';
      bodyHtml += `<tr class="${rowCls}">`;
      if (sIdx === 0) {
        bodyHtml += `<td class="day-col kolom-hari" rowspan="3">${esc(hari)},<br>${esc(fmtDateId(tanggal))}</td>`;
      }
      bodyHtml += `<td class="time-col kolom-jam">${esc(fmtJam(jam))}</td>`;

      kelasList.forEach(k => {
        const hit = APP_STATE.jadwal.find(j => j.tanggal === tanggal && j.sesi_ke === sesi && j.kode_kelas === k.kode_kelas);
        const cKey = `${tanggal}|${sesi}|${k.kode_kelas}`;
        const reasons = (val.conflictCellMap && val.conflictCellMap[cKey]) || [];
        const isConflict = reasons.length > 0 && APP_STATE.mode === 'pengajar';

        if (!hit) {
          bodyHtml += `<td class="slot-cell empty" data-tgl="${tanggal}" data-sesi="${sesi}" data-kelas="${esc(k.kode_kelas)}" title="Klik untuk isi manual">—</td>`;
        } else {
          const clsList = ['slot-cell'];
          if (isConflict) clsList.push('conflict');
          if (!isConflict && hit.sumber === 'INVAL' && APP_STATE.mode === 'pengajar') clsList.push('inval-mark');
          const tip = isConflict ? reasons.join('; ') : `${mapelLabel(hit.kode_mapel)} (${hit.inisial_pengajar}) · ${hit.sumber || 'AUTO'}`;
          const guruTag = APP_STATE.mode === 'pengajar' ? `<span class="slot-guru">${esc(hit.inisial_pengajar)}</span>` : '';
          bodyHtml += `<td class="${clsList.join(' ')}" data-tgl="${tanggal}" data-sesi="${sesi}" data-kelas="${esc(k.kode_kelas)}" title="${esc(tip)}"><span class="slot-mapel">${esc(hit.kode_mapel)}</span>${guruTag}</td>`;
        }
      });
      bodyHtml += `</tr>`;
    });
  }
  tbody.innerHTML = bodyHtml;

  tfoot.innerHTML = `
    <tr>
      <td colspan="2" class="kolom-hari">Ruangan</td>
      ${kelasList.map(k => `<td>${esc(k.ruangan)}</td>`).join('')}
    </tr>
  `;

  qsa('#matrixBody td.slot-cell').forEach(td => {
    td.addEventListener('click', () => openSlotModal(td.dataset.tgl, Number(td.dataset.sesi), td.dataset.kelas));
  });

  const confCard = qs('#conflictDetailCard');
  if (val.conflicts && val.conflicts.length > 0) {
    confCard.style.display = 'block';
    qs('#conflictList').innerHTML = val.conflicts.slice(0, 20).map(c =>
      `<div class="baris-daftar">
        <span class="chip chip-red">${esc(c.kode_kelas)}</span>
        <strong>${esc(fmtDateId(c.tanggal))} Sesi ${esc(c.sesi_ke)}</strong> — ${esc(c.pesan)}
      </div>`
    ).join('');
  } else {
    confCard.style.display = 'none';
  }

  const kurang = APP_STATE.jadwal.length ? (val.kekurangan || []) : [];
  qs('#shortageCard').style.display = kurang.length ? 'block' : 'none';
  qs('#shortageList').innerHTML = kurang.map(k =>
    `<div class="baris-daftar">
      <span class="chip chip-amber">${esc(k.kode_kelas)}</span>
      <strong>${esc(k.terjadwal)} dari ${esc(k.target)} sesi</strong> — ${esc(k.alasan)}
    </div>`
  ).join('');
}

// --- Modal Edit Slot ---
function openSlotModal(tanggal, sesi, kodeKelas) {
  const existing = APP_STATE.jadwal.find(j => j.tanggal === tanggal && j.sesi_ke === sesi && j.kode_kelas === kodeKelas);
  APP_STATE.editingSlot = { tanggal, sesi_ke: sesi, kode_kelas: kodeKelas };
  const kObj = APP_STATE.master.kelas.find(k => k.kode_kelas === kodeKelas);
  qs('#slotModalMeta').textContent = `${kodeKelas} (${kObj ? kObj.ruangan : '-'}) · ${getDayName(tanggal)}, ${fmtDateId(tanggal)} · Sesi ${sesi}`;

  const allowedKode = APP_STATE.master.kurikulum
    .filter(kr => kr.kode_kelas === kodeKelas)
    .map(kr => kr.kode_mapel);
  const mapelList = allowedKode.length
    ? APP_STATE.master.mapel.filter(m => allowedKode.includes(m.kode_mapel))
    : APP_STATE.master.mapel;

  qs('#slotMapel').innerHTML = `<option value="">-- Pilih Mapel --</option>` +
    mapelList.map(m => `<option value="${esc(m.kode_mapel)}">${esc(m.kode_mapel)} — ${esc(m.nama_mapel)}</option>`).join('');
  qs('#slotGuru').innerHTML = `<option value="">-- Pilih Pengajar --</option>` +
    APP_STATE.master.pengajar.map(g => `<option value="${esc(g.inisial)}">${esc(g.inisial)} — ${esc(g.nama_lengkap)} (${esc(g.daftar_mapel.join(', '))})</option>`).join('');

  if (existing) {
    qs('#slotMapel').value = existing.kode_mapel;
    qs('#slotGuru').value = existing.inisial_pengajar;
  }

  const cKey = `${tanggal}|${sesi}|${kodeKelas}`;
  const reasons = (APP_STATE.validasi.conflictCellMap && APP_STATE.validasi.conflictCellMap[cKey]) || [];
  qs('#slotConflictNote').textContent = reasons.length ? 'Catatan konflik: ' + reasons.join('; ') : '';
  qs('#slotModal').classList.add('open');
}

async function saveSlotModal(clearIt) {
  if (!APP_STATE.editingSlot) return;
  const payload = {
    periode_minggu: APP_STATE.periodeAktif,
    tanggal: APP_STATE.editingSlot.tanggal,
    sesi_ke: APP_STATE.editingSlot.sesi_ke,
    kode_kelas: APP_STATE.editingSlot.kode_kelas,
    kosongkan: !!clearIt,
    kode_mapel: clearIt ? '' : qs('#slotMapel').value,
    inisial_pengajar: clearIt ? '' : qs('#slotGuru').value
  };
  if (!clearIt && (!payload.kode_mapel || !payload.inisial_pengajar)) {
    toast('Pilih mata pelajaran dan pengajar terlebih dahulu.', true);
    return;
  }
  try {
    const res = await callGas('apiSaveManualSlot', [payload], 'Menyimpan perubahan slot...');
    if (!res.ok) {
      toast(res.message || 'Gagal menyimpan slot.', true);
      return;
    }
    APP_STATE.jadwal = res.jadwal;
    APP_STATE.validasi = res.validasi;
    qs('#slotModal').classList.remove('open');
    renderAll();
    toast(clearIt ? 'Slot berhasil dikosongkan.' : 'Slot jadwal berhasil disimpan.');
  } catch (err) {
    toast(err.message, true);
  }
}

// --- 2. Dashboard Ringkasan ---
function renderDashboard() {
  const val = APP_STATE.validasi;
  const niasCount = APP_STATE.luarKota.filter(x => x.kota === 'Nias').length;
  qs('#dashboardKpis').innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Total Sesi Pekan Ini</div>
      <div class="kpi-value">${val.totalSesi}</div>
      <div class="kpi-note">16 grup kelas SSC Padangsidimpuan</div>
    </div>
    <div class="kpi-card ${val.totalKonflik === 0 ? 'green' : 'red'}">
      <div class="kpi-label">Konflik / Sel Merah</div>
      <div class="kpi-value">${val.totalKonflik}</div>
      <div class="kpi-note">${val.totalKonflik ? 'Perlu ditinjau di Matriks' : (val.totalKurang ? val.totalKurang + ' sesi belum terjadwal' : 'Jadwal bersih bebas bentrok')}</div>
    </div>
    <div class="kpi-card amber">
      <div class="kpi-label">Tugas Luar Kota</div>
      <div class="kpi-value">${APP_STATE.luarKota.length}</div>
      <div class="kpi-note">${niasCount} tugas Nias (Libur Kamis)</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Riwayat Inval</div>
      <div class="kpi-value">${APP_STATE.riwayatPengganti.length}</div>
      <div class="kpi-note">Penggantian mendadak tercatat</div>
    </div>
  `;

  const loadMap = {};
  APP_STATE.jadwal.forEach(j => { loadMap[j.inisial_pengajar] = (loadMap[j.inisial_pengajar] || 0) + 1; });
  const sorted = APP_STATE.master.pengajar
    .map(p => ({ inisial: p.inisial, nama: p.nama_lengkap, sesi: loadMap[p.inisial] || 0, max: p.max_sesi_per_minggu || 12 }))
    .sort((a, b) => b.sesi - a.sesi);

  qs('#workloadChart').innerHTML = sorted.length ? sorted.map(g => {
    const pct = Math.min(100, Math.round((g.sesi / g.max) * 100));
    const cls = pct >= 95 ? 'max' : (pct >= 75 ? 'high' : '');
    return `<div class="bar-row" title="${esc(g.nama)}: ${g.sesi}/${g.max} sesi">
      <strong>${esc(g.inisial)}</strong>
      <div class="bar-track"><div class="bar-fill ${cls}" style="width:${pct}%"></div></div>
      <span class="muted" style="text-align:right;">${g.sesi}/${g.max}</span>
    </div>`;
  }).join('') : '<div class="muted">Belum ada data pengajar.</div>';

  const logBody = qs('#logTable tbody');
  logBody.innerHTML = APP_STATE.logs.length ? APP_STATE.logs.map(l =>
    `<tr>
      <td class="muted" style="white-space:nowrap;">${esc(String(l.timestamp).slice(0, 16))}</td>
      <td><span class="chip chip-teal">${esc(l.aksi)}</span></td>
      <td>${esc(l.ringkasan_perubahan)}</td>
    </tr>`
  ).join('') : '<tr><td colspan="3" class="muted">Belum ada log perubahan.</td></tr>';
}

// --- 3. Tugas Luar Kota ---
function renderLuarKota() {
  qs('#lkGuru').innerHTML = APP_STATE.master.pengajar.map(g => {
    const izin = [];
    if (g.bisa_sipirok) izin.push('Sip');
    if (g.bisa_panyabungan) izin.push('Pan');
    if (g.bisa_nias) izin.push('Nias');
    return `<option value="${esc(g.inisial)}">${esc(g.inisial)} — ${esc(g.nama_lengkap)} [${izin.join('/') || 'Tidak ada izin'}]</option>`;
  }).join('');

  const tbody = qs('#lkTable tbody');
  if (!APP_STATE.luarKota.length) {
    tbody.innerHTML = '<tr><td colspan="9" class="muted">Belum ada penugasan luar kota pada pekan ini.</td></tr>';
    return;
  }

  tbody.innerHTML = APP_STATE.luarKota.map(lk => {
    const g = guruObj(lk.inisial);
    const days = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const dayCells = days.map(d => {
      if (lk.kota === 'Sipirok' && ['Senin', 'Selasa', 'Rabu', 'Kamis'].includes(d)) {
        return `<td><span class="chip chip-teal">SIP</span></td>`;
      }
      if (lk.kota === 'Panyabungan' && ['Jumat', 'Sabtu'].includes(d)) {
        return `<td><span class="chip chip-amber">PAN</span></td>`;
      }
      if (lk.kota === 'Nias' && d === 'Kamis') {
        return `<td><span class="chip chip-red">LIBUR</span></td>`;
      }
      if (lk.kota === 'Nias' && ['Jumat', 'Sabtu'].includes(d)) {
        return `<td><span class="chip chip-red">NIAS</span></td>`;
      }
      return `<td class="muted">✓</td>`;
    }).join('');

    return `<tr>
      <td><strong>${esc(lk.inisial)}</strong> <span class="muted">${g ? esc(g.nama_lengkap) : ''}</span></td>
      <td><span class="chip ${lk.kota === 'Nias' ? 'chip-red' : (lk.kota === 'Sipirok' ? 'chip-teal' : 'chip-amber')}">${esc(lk.kota)}</span></td>
      ${dayCells}
      <td><button class="btn btn-outline-danger btn-sm btn-del-lk" data-id="${esc(lk.id_tugas)}">Hapus</button></td>
    </tr>`;
  }).join('');

  qsa('.btn-del-lk').forEach(btn => {
    btn.addEventListener('click', () => removeLuarKota(btn.dataset.id));
  });
}

async function addLuarKota() {
  const payload = {
    periode_minggu: APP_STATE.periodeAktif,
    inisial: qs('#lkGuru').value,
    kota: qs('#lkKota').value
  };
  try {
    const res = await callGas('apiAddLuarKota', [payload], 'Menyimpan tugas luar kota...');
    if (!res.ok) {
      toast(res.message || 'Gagal menambah tugas luar kota.', true);
      return;
    }
    APP_STATE.luarKota = res.luarKota;
    APP_STATE.validasi = res.validasi;
    renderAll();
    const bentrok = APP_STATE.validasi.totalKonflik;
    toast(bentrok ? `Tugas ditambahkan. Kini ada ${bentrok} konflik, klik Generate Otomatis untuk menyusun ulang.` : 'Tugas luar kota ditambahkan.', bentrok > 0);
  } catch (err) {
    toast(err.message, true);
  }
}

async function removeLuarKota(idTugas) {
  try {
    const res = await callGas('apiDeleteLuarKota', [idTugas, APP_STATE.periodeAktif], 'Menghapus penugasan...');
    if (!res.ok) {
      toast(res.message || 'Gagal menghapus.', true);
      return;
    }
    APP_STATE.luarKota = res.luarKota;
    APP_STATE.validasi = res.validasi;
    renderAll();
    toast('Penugasan luar kota dihapus.');
  } catch (err) {
    toast(err.message, true);
  }
}

// --- 4. Pengajar Pengganti (Inval) ---
function renderSubstituteOptionsUI() {
  const guruTerpilih = qs('#invalGuru').value;
  qs('#invalGuru').innerHTML = APP_STATE.master.pengajar.map(g =>
    `<option value="${esc(g.inisial)}">${esc(g.inisial)} — ${esc(g.nama_lengkap)}</option>`
  ).join('');
  if (guruObj(guruTerpilih)) qs('#invalGuru').value = guruTerpilih;

  const tbody = qs('#invalHistoryTable tbody');
  tbody.innerHTML = APP_STATE.riwayatPengganti.length ? APP_STATE.riwayatPengganti.map(r =>
    `<tr>
      <td>${esc(fmtDateId(r.tanggal))}</td>
      <td><strong>${esc(r.kode_kelas)}</strong> · Sesi ${esc(r.sesi_ke)}</td>
      <td>${esc(r.mapel_awal)} (${esc(r.inisial_awal)})</td>
      <td><strong>${esc(r.mapel_baru)} (${esc(r.inisial_pengganti)})</strong></td>
      <td><span class="chip ${r.tipe === 'GANTI_GURU' ? 'chip-green' : 'chip-amber'}">${esc(r.tipe)}</span></td>
      <td class="muted">${esc(r.alasan)}</td>
    </tr>`
  ).join('') : '<tr><td colspan="6" class="muted">Belum ada riwayat penggantian pengajar.</td></tr>';
}

async function searchSubstitutes() {
  const tgl = qs('#invalTanggal').value;
  const guru = qs('#invalGuru').value;
  if (!tgl || !guru) {
    toast('Pilih tanggal dan pengajar terlebih dahulu.', true);
    return;
  }
  try {
    const res = await callGas('apiFindSubstitutes', [tgl, guru, APP_STATE.periodeAktif], 'Mencari kandidat bebas bentrok...');
    if (!res.ok) {
      toast(res.message || 'Gagal mencari pengganti.', true);
      return;
    }
    const box = qs('#invalResultBox');
    if (!res.results || !res.results.length) {
      box.innerHTML = `<div class="banner banner-ok">Tidak ada sesi mengajar untuk <strong>${esc(guru)}</strong> pada ${esc(fmtDateId(tgl))}.</div>`;
      return;
    }

    box.innerHTML = res.results.map(item => {
      const s = item.slot;
      const candHtml = item.candidates.length
        ? item.candidates.map(c => `
          <div class="sub-cand">
            <div>
              <strong>${esc(c.inisial)}</strong> — ${esc(c.nama_lengkap)}
              <span class="chip chip-green">Beban: ${c.beban_minggu} sesi</span>
              ${c.izin_ni ? '<span class="chip chip-teal">Izin NI</span>' : ''}
            </div>
            <button class="btn btn-primary btn-sm btn-apply-inval"
              data-tgl="${esc(s.tanggal)}" data-sesi="${s.sesi_ke}" data-kelas="${esc(s.kode_kelas)}"
              data-mapel="${esc(s.kode_mapel)}" data-guru-baru="${esc(c.inisial)}" data-guru-awal="${esc(guru)}">
              Terapkan Pengganti
            </button>
          </div>`).join('')
        : '<div class="muted" style="margin-top:6px;">Tidak ada pengampu materi ini yang bisa menggantikan pada sesi tersebut.</div>';

      const swapHtml = item.swapOptions.length
        ? `<div style="margin-top:8px;">
            <div class="field-label">Opsi Tukar Materi (jarak ≥ 4 hari)</div>
            ${item.swapOptions.map(sw => `
              <div class="sub-cand">
                <div>Tukar ke <strong>${esc(sw.kode_mapel)}</strong> oleh <strong>${esc(sw.inisial)}</strong> <span class="chip chip-amber">Beban: ${sw.beban}</span></div>
                <button class="btn btn-outline btn-sm btn-apply-inval"
                  data-tgl="${esc(s.tanggal)}" data-sesi="${s.sesi_ke}" data-kelas="${esc(s.kode_kelas)}"
                  data-mapel="${esc(sw.kode_mapel)}" data-guru-baru="${esc(sw.inisial)}" data-guru-awal="${esc(guru)}">
                  Tukar Materi
                </button>
              </div>`).join('')}
          </div>`
        : '';

      return `<div class="sub-card">
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
          <strong>${esc(s.kode_kelas)} (${esc(s.ruangan)}) · Sesi ${s.sesi_ke}</strong>
          <span class="chip chip-red">${esc(s.kode_mapel)} (${esc(guru)} absen)</span>
        </div>
        ${candHtml}
        ${swapHtml}
      </div>`;
    }).join('');

    qsa('.btn-apply-inval').forEach(btn => {
      btn.addEventListener('click', () => applySubstitute(btn.dataset));
    });
  } catch (err) {
    toast(err.message, true);
  }
}

/** Hitung ulang rekomendasi, karena setiap penggantian mengubah siapa yang masih bebas. */
async function muatUlangInval(inisial, tanggal) {
  qs('#invalGuru').value = inisial;
  qs('#invalTanggal').value = tanggal;
  await searchSubstitutes();
}

async function applySubstitute(ds) {
  const alasan = qs('#invalAlasan').value.trim() || 'Berhalangan hadir';
  const payload = {
    periode_minggu: APP_STATE.periodeAktif,
    tanggal: ds.tgl,
    sesi_ke: Number(ds.sesi),
    kode_kelas: ds.kelas,
    mapel_baru: ds.mapel,
    inisial_awal: ds.guruAwal,
    inisial_pengganti: ds.guruBaru,
    alasan: alasan
  };
  try {
    const res = await callGas('apiApplySubstitute', [payload], 'Menerapkan pengganti & sinkron Sheets...');
    if (!res.ok) {
      toast(res.message || 'Gagal menerapkan pengganti.', true);
      if (!res.butuhKode) await muatUlangInval(ds.guruAwal, ds.tgl);
      return;
    }
    APP_STATE.jadwal = res.jadwal;
    APP_STATE.validasi = res.validasi;
    APP_STATE.riwayatPengganti = res.riwayatPengganti || [];

    const waText = [
      '*PEMBARUAN JADWAL KBM (INVAL) — SSC PADANGSIDIMPUAN*',
      `Hari/Tgl : ${getDayName(ds.tgl)}, ${fmtDateId(ds.tgl)}`,
      `Kelas    : ${ds.kelas} · Sesi ${ds.sesi}`,
      `Mapel    : ${mapelLabel(ds.mapel)} (${ds.mapel})`,
      `Pengganti: ${ds.guruBaru} (menggantikan ${ds.guruAwal})`,
      `Catatan  : ${alasan}`,
      '',
      'Mohon pengajar dan admin grup terkait menyesuaikan. Terima kasih.'
    ].join('\n');
    APP_STATE.lastWaInval = waText;
    qs('#waInvalBox').textContent = waText;

    renderAll();
    await muatUlangInval(ds.guruAwal, ds.tgl);
    toast('Pengajar pengganti diterapkan & disinkronkan ke Sheets.');
  } catch (err) {
    toast(err.message, true);
  }
}

// --- 5. Master Pengajar ---
function renderTeachers() {
  const tbody = qs('#teacherTable tbody');
  const makeToggle = (inisial, field, checked) => `
    <label class="switch">
      <input type="checkbox" class="t-flag" data-inisial="${esc(inisial)}" data-field="${field}" ${checked ? 'checked' : ''} />
      <span class="slider"></span>
    </label>`;

  tbody.innerHTML = APP_STATE.master.pengajar.map(g => `
    <tr>
      <td><strong>${esc(g.inisial)}</strong></td>
      <td>${esc(g.nama_lengkap)}</td>
      <td>${g.daftar_mapel.map(m => `<span class="chip">${esc(m)}</span>`).join('')}</td>
      <td>${makeToggle(g.inisial, 'bisa_sipirok', g.bisa_sipirok)}</td>
      <td>${makeToggle(g.inisial, 'bisa_panyabungan', g.bisa_panyabungan)}</td>
      <td>${makeToggle(g.inisial, 'bisa_nias', g.bisa_nias)}</td>
      <td>${makeToggle(g.inisial, 'boleh_nurul_ilmi', g.boleh_nurul_ilmi)}</td>
      <td>${g.max_sesi_per_minggu} sesi</td>
    </tr>
  `).join('');

  qsa('.t-flag').forEach(cb => {
    cb.addEventListener('change', async () => {
      try {
        const res = await callGas('apiToggleTeacherFlag', [cb.dataset.inisial, cb.dataset.field, cb.checked, APP_STATE.periodeAktif], 'Memperbarui izin pengajar...');
        if (!res.ok) {
          cb.checked = !cb.checked;
          toast(res.message || 'Gagal memperbarui izin.', true);
          return;
        }
        const g = guruObj(cb.dataset.inisial);
        if (g) g[cb.dataset.field] = cb.checked;
        if (res.validasi) APP_STATE.validasi = res.validasi;
        renderAll();
        toast(`Izin ${cb.dataset.inisial} diperbarui.`);
      } catch (err) {
        cb.checked = !cb.checked;
        toast(err.message, true);
      }
    });
  });
}

async function saveNewTeacher() {
  const payload = {
    inisial: qs('#addTInisial').value.trim().toUpperCase(),
    nama_lengkap: qs('#addTNama').value.trim(),
    daftar_mapel: qs('#addTMapel').value.trim().toUpperCase(),
    bisa_sipirok: qs('#addTSipirok').checked,
    bisa_panyabungan: qs('#addTPanya').checked,
    bisa_nias: qs('#addTNias').checked,
    boleh_nurul_ilmi: qs('#addTNi').checked,
    max_sesi_per_minggu: Number(qs('#addTMaxMinggu').value) || 12
  };
  if (!payload.inisial || !payload.nama_lengkap) {
    toast('Inisial dan nama lengkap wajib diisi.', true);
    return;
  }
  try {
    const res = await callGas('apiAddTeacher', [payload], 'Menyimpan pengajar baru...');
    if (!res.ok) {
      toast(res.message || 'Gagal menambah pengajar.', true);
      return;
    }
    qs('#teacherModal').classList.remove('open');
    await loadBootstrap(APP_STATE.periodeAktif);
    toast(`Pengajar ${payload.inisial} berhasil ditambahkan.`);
  } catch (err) {
    toast(err.message, true);
  }
}

// --- 6. Kurikulum Kelas ---
function renderKurikulum() {
  const roomCount = {};
  APP_STATE.master.kelas.forEach(k => { roomCount[k.ruangan] = (roomCount[k.ruangan] || 0) + 1; });

  qs('#kelasTable tbody').innerHTML = APP_STATE.master.kelas.map(k => {
    const mapels = APP_STATE.master.kurikulum.filter(kr => kr.kode_kelas === k.kode_kelas).map(kr => kr.kode_mapel);
    const shared = roomCount[k.ruangan] > 1 ? ' <span class="chip chip-amber">Bersama</span>' : '';
    return `<tr>
      <td><strong>${esc(k.kode_kelas)}</strong></td>
      <td class="muted">${esc(k.program)}</td>
      <td>${esc(k.ruangan)}${shared}</td>
      <td><span class="chip ${k.lokasi === 'SMAS NI' ? 'chip-red' : 'chip-teal'}">${esc(k.lokasi)}</span></td>
      <td>${mapels.map(m => `<span class="chip">${esc(m)}</span>`).join('')}</td>
    </tr>`;
  }).join('');

  qs('#waktuTable tbody').innerHTML = APP_STATE.master.waktu.map(w => `
    <tr>
      <td><strong>${esc(w.hari)}</strong></td>
      <td>Sesi ${esc(w.sesi_ke)}</td>
      <td>${esc(fmtJam(w.jam_siswa))}</td>
      <td>${esc(fmtJam(w.jam_pengajar))}</td>
    </tr>
  `).join('');
}

// --- 7. Ekspor & WA ---
function renderExportSummary() {
  const lkText = APP_STATE.luarKota.length
    ? APP_STATE.luarKota.map(lk => `- ${lk.inisial}: ${lk.kota}${lk.kota === 'Nias' ? ' (Libur Kamis)' : ''}`).join('\n')
    : '- Tidak ada penugasan luar kota.';
  const text = [
    '*JADWAL KBM SSC PADANGSIDIMPUAN*',
    `Pekan Mulai : Senin, ${fmtDateId(APP_STATE.periodeAktif)}`,
    `Total Sesi  : ${APP_STATE.validasi.totalSesi} sesi`,
    ...(APP_STATE.validasi.totalKurang ? [`Belum Ada   : ${APP_STATE.validasi.totalKurang} sesi`] : []),
    `Status Cek  : ${APP_STATE.validasi.totalKonflik === 0 ? 'AMAN (0 bentrok)' : APP_STATE.validasi.totalKonflik + ' konflik'}`,
    '',
    '*Penugasan Luar Kota:*',
    lkText,
    '',
    'Silakan cek tab JADWAL_SISWA (untuk grup siswa) dan JADWAL_PENGAJAR (untuk grup pengajar) di Google Sheets.'
  ].join('\n');
  qs('#waWeeklyBox').textContent = text;
}

async function syncToSheets() {
  try {
    const res = await callGas('apiExportToSheets', [APP_STATE.periodeAktif], 'Menyinkronkan ke JADWAL_SISWA & JADWAL_PENGAJAR...');
    if (!res.ok) {
      toast(res.message || 'Gagal sinkronisasi.', true);
      return;
    }
    toast(res.message || 'Berhasil disinkronkan ke Google Sheets.');
  } catch (err) {
    toast(err.message, true);
  }
}

function downloadCsv(mode) {
  const kelasList = APP_STATE.master.kelas;
  const rows = [['HARI_TANGGAL', 'WAKTU', ...kelasList.map(k => k.kode_kelas)]];
  for (let dIdx = 0; dIdx < 6; dIdx++) {
    const tanggal = addDaysIso(APP_STATE.periodeAktif, dIdx);
    const hari = getDayName(tanggal);
    [1, 2, 3].forEach(sesi => {
      const wObj = APP_STATE.master.waktu.find(w => w.hari === hari && w.sesi_ke === sesi);
      const jam = wObj ? (mode === 'siswa' ? wObj.jam_siswa : wObj.jam_pengajar) : '';
      const line = [`${hari}, ${fmtDateId(tanggal)}`, jam];
      kelasList.forEach(k => {
        const hit = APP_STATE.jadwal.find(j => j.tanggal === tanggal && j.sesi_ke === sesi && j.kode_kelas === k.kode_kelas);
        if (!hit) { line.push(''); return; }
        line.push(mode === 'siswa' ? mapelLabel(hit.kode_mapel) : `${mapelLabel(hit.kode_mapel)} (${hit.inisial_pengajar})`);
      });
      rows.push(line);
    });
  }
  const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `JADWAL_${mode.toUpperCase()}_${APP_STATE.periodeAktif}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  toast(`CSV ${mode} berhasil diunduh.`);
}

async function runAutoGenerate() {
  const periode = qs('#periodeInput').value || APP_STATE.periodeAktif;
  try {
    const res = await callGas('apiGenerateSchedule', [periode, 'Koordinator'], 'Menyusun jadwal otomatis, bisa memakan waktu sekitar satu menit...');
    if (!res.ok) {
      toast(res.message || 'Generate gagal.', true);
      return;
    }
    APP_STATE.periodeAktif = periode;
    await loadBootstrap(periode);
    toast(res.message, !res.lengkap);
  } catch (err) {
    toast(err.message, true);
  }
}

function copyText(str, okMsg) {
  if (!navigator.clipboard) {
    toast('Browser tidak mendukung salin otomatis.', true);
    return;
  }
  navigator.clipboard.writeText(str).then(() => toast(okMsg)).catch(() => toast('Gagal menyalin teks.', true));
}

// --- Event Binding ---
document.addEventListener('DOMContentLoaded', () => {
  qsa('.nav-btn').forEach(btn => btn.addEventListener('click', () => switchMenu(btn.dataset.menu)));

  qs('#btnMuat').addEventListener('click', () => loadBootstrap(qs('#periodeInput').value));
  qs('#btnGenerate').addEventListener('click', runAutoGenerate);

  qsa('.segmented button').forEach(btn => {
    btn.addEventListener('click', () => {
      APP_STATE.mode = btn.dataset.mode;
      qsa('.segmented button').forEach(b => b.classList.toggle('active', b === btn));
      renderMatrix();
    });
  });

  qs('#btnSyncFromMatrix').addEventListener('click', syncToSheets);
  qs('#btnExportSheets').addEventListener('click', syncToSheets);
  qs('#btnPrintMatrix').addEventListener('click', () => window.print());
  qs('#btnPrintFromExport').addEventListener('click', () => { switchMenu('matriks'); setTimeout(() => window.print(), 150); });
  qs('#btnExportCsvSiswa').addEventListener('click', () => downloadCsv('siswa'));
  qs('#btnExportCsvPengajar').addEventListener('click', () => downloadCsv('pengajar'));

  qs('#btnCopyWaWeekly').addEventListener('click', () => copyText(qs('#waWeeklyBox').textContent, 'Ringkasan WA disalin.'));
  qs('#btnCopyWaInval').addEventListener('click', () => copyText(qs('#waInvalBox').textContent, 'Pengumuman inval WA disalin.'));

  qs('#btnAddLk').addEventListener('click', addLuarKota);
  qs('#btnCariInval').addEventListener('click', searchSubstitutes);

  qs('#btnCloseSlotModal').addEventListener('click', () => qs('#slotModal').classList.remove('open'));
  qs('#btnSaveSlot').addEventListener('click', () => saveSlotModal(false));
  qs('#btnClearSlot').addEventListener('click', () => saveSlotModal(true));

  qs('#btnOpenAddTeacher').addEventListener('click', () => qs('#teacherModal').classList.add('open'));
  qs('#btnCloseTeacherModal').addEventListener('click', () => qs('#teacherModal').classList.remove('open'));
  qs('#btnSaveTeacher').addEventListener('click', saveNewTeacher);

  qs('#loginForm').addEventListener('submit', e => { e.preventDefault(); kirimKode(); });
  qsa('.tombol-keluar').forEach(b => b.addEventListener('click', keluar));
  qs('#btnMenu').addEventListener('click', () => bukaMenu(!document.body.classList.contains('menu-terbuka')));
  qs('#sidebarLatar').addEventListener('click', () => bukaMenu(false));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') bukaMenu(false); });

  qs('#btnCekServer').addEventListener('click', cekServer);
  window.addEventListener('hashchange', () => switchMenu(location.hash.slice(1)));

  qs('#loginVersi').textContent = 'Versi sistem ' + VERSI;
  switchMenu(location.hash.slice(1));
  APP_STATE.kodeAkses = bacaKodeTersimpan();
  if (APP_STATE.kodeAkses) {
    qs('#loginPage').classList.add('memuat');
    loadBootstrap('');
  } else {
    fokusKode();
    cekServer();
  }
});
