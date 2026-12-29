/* Generator Jadwal KBM SSC Padangsidimpuan. Tampilan di GitHub Pages, data dan mesin jadwal di Apps Script. */
'use strict';

const VERSI = '2026.12.28-19'; // Harus sama dengan APP_VERSION di Config.gs
const PENGATURAN = window.JADWAL_CONFIG || {};

/** Pilihan tampilan di perangkat ini. */
const APP_STATE = {
  menu: 'matriks',
  mode: 'pengajar',   // 'pengajar' memuat inisial, 'siswa' tidak
  tampilan: 'pekan',  // 'pekan' = tabel enam hari, 'hari' = kartu satu hari
  hari: 0,            // urutan hari pada tampilan 'hari', 0 = Senin
  lokasi: 'semua',    // lokasi yang ditampilkan di matriks, kelas, dan ekspor
  periodeAktif: '',
  kodeAkses: '',
  ingat: false,
  slotDibuka: null,
  pengajarDibuka: null,
  tugasDibuka: null, // tugas luar kota yang sedang diubah, null untuk tugas baru
  kelasDibuka: '',
  jamKelasBebas: false,
  ruangDibuka: '',
  jamDibuka: '',      // lokasi yang jam sesinya sedang diubah
  halanganDibuka: null, // pengenal baris halangan yang sedang diubah, null untuk yang baru
  liburDibuka: null,  // tanggal-tanggal libur yang sedang diubah, null untuk libur baru
  mapelBaru: []      // materi baru yang diketik di formulir kelas dan belum disimpan
};

/** Data terakhir dari server. Disimpan di perangkat supaya halaman langsung terisi saat dimuat ulang. */
const DATA = {
  master: { kelas: [], kelasNonaktif: [], ruangan: [], mapel: [], kurikulum: [], pengajar: [], pengajarNonaktif: [], waktu: [], waktuLokasi: {}, libur: [], daftarLibur: [], ketersediaan: [] },
  pekan: {}, // "2027-01-04" -> { jadwal, luarKota, validasi }
  riwayatPengganti: [],
  logs: [],
  diambil: 0
};

const VALIDASI_KOSONG = { totalSesi: 0, totalTarget: 0, totalKurang: 0, totalKonflik: 0, totalSelMerah: 0, conflicts: [], conflictCellMap: {}, kekurangan: [], rencanaKota: [] };
const HARI = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
/** Lokasi di luar Padangsidimpuan. Jadwal siswanya dipisah, sedangkan jadwal pengajarnya tetap satu. Harus sama dengan LokasiService.gs. */
const INDUK = 'Padangsidimpuan';
const LOKASI_INDUK = ['Pusat', 'SMAS NI', 'MAN 1', 'MAN 2'];
const LOKASI_LUAR = {
  'SMAN 2 Plus Sipirok': { kota: 'Sipirok', tab: 'JADWAL_SISWA_SPS' },
  'MAN IC Tapanuli Selatan': { kota: 'Sipirok', tab: 'JADWAL_SISWA_ICTS' },
  'Panyabungan': { kota: 'Panyabungan', tab: 'JADWAL_SISWA_PYB' }
};
const SEMUA_LOKASI = [INDUK].concat(Object.keys(LOKASI_LUAR));
const LAYAR_KECIL = window.matchMedia('(max-width: 767.98px)');

const MENU_META = {
  matriks: { title: 'Matriks Jadwal', sub: '', pekan: true },
  dashboard: { title: 'Dashboard Ringkasan', sub: 'Beban mengajar, bentrok, tugas luar kota, dan perubahan terbaru.', pekan: true },
  luarkota: { title: 'Tugas Luar Kota', sub: 'Pengajar yang berangkat ke Sipirok, Panyabungan, dan Nias pada pekan ini.', pekan: true },
  pengganti: { title: 'Pengajar Pengganti', sub: 'Cari pengganti yang tidak bentrok saat pengajar berhalangan mendadak.', pekan: true },
  pengajar: { title: 'Master Pengajar', sub: 'Mapel, hari dan jam mengajar, kelas, izin lokasi, batas sesi, dan tanggal berhalangan tiap pengajar.' },
  kurikulum: { title: 'Kelas dan Materi', sub: 'Kelas, materi, jam sesi, dan ruangan di tiap lokasi.' },
  libur: { title: 'Hari Libur', sub: 'KBM tidak dijadwalkan pada tanggal ini, di semua lokasi.' },
  aturan: { title: 'Aturan Generate', sub: 'Cara Generate Otomatis menyusun jadwal, dari yang tidak pernah dilanggar sampai yang hanya diutamakan.' },
  ekspor: { title: 'Ekspor & Arsip WA', sub: 'Tampilkan jadwal di Google Sheets, unduh, cetak, atau bagikan ke WhatsApp.', pekan: true }
};

// --- Util Dasar ---
function qs(sel) { return document.querySelector(sel); }
function qsa(sel) { return Array.from(document.querySelectorAll(sel)); }
const ikon = nama => `<svg class="ikon" aria-hidden="true"><use href="#i-${nama}"/></svg>`;
const tunggu = ms => new Promise(res => setTimeout(res, ms));

function esc(str) {
  return String(str === null || str === undefined ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// --- Simpanan di Perangkat ---
// Tanpa "Tetap masuk", kode dan data hanya diingat selama tab terbuka. Bila penyimpanan diblokir, kode diminta lagi.
const KUNCI_KODE = 'sscKodeAkses', KUNCI_DATA = 'sscDataJadwal', KUNCI_TAMPILAN = 'sscTampilan', KUNCI_KIRIM = 'sscMengirim';

function gudang(tetap) {
  try { return tetap ? window.localStorage : window.sessionStorage; } catch (e) { return null; }
}
function baca(tetap, kunci) {
  try { return gudang(tetap).getItem(kunci) || ''; } catch (e) { return ''; }
}
function tulis(tetap, kunci, isi) {
  try {
    if (isi) gudang(tetap).setItem(kunci, isi);
    else gudang(tetap).removeItem(kunci);
  } catch (e) { /* penyimpanan diblokir atau penuh */ }
}

function pulihkanSimpanan() {
  APP_STATE.ingat = !!baca(true, KUNCI_KODE);
  APP_STATE.kodeAkses = baca(APP_STATE.ingat, KUNCI_KODE);
  try {
    Object.assign(APP_STATE, JSON.parse(baca(true, KUNCI_TAMPILAN + document.documentElement.dataset.tata) || '{}'));
  } catch (e) { /* pilihan tampilan rusak, pakai bawaan */ }
  if (!APP_STATE.kodeAkses) return;
  try {
    const isi = JSON.parse(baca(APP_STATE.ingat, KUNCI_DATA) || '{}');
    if (isi.versi !== VERSI) return;
    Object.assign(DATA, isi.data);
    bukaPekan(isi.periode);
    APP_STATE.hari = isi.hari;
  } catch (e) { /* simpanan rusak, data diambil dari server */ }
}

/** Simpan salinan data. Hanya pekan yang sedang dibuka yang diingat, agar simpanannya kecil. */
function simpanKePerangkat() {
  if (!APP_STATE.kodeAkses) return;
  tulis(APP_STATE.ingat, KUNCI_KODE, APP_STATE.kodeAkses);
  if (!DATA.diambil) return;
  const p = APP_STATE.periodeAktif;
  const data = Object.assign({}, DATA, { pekan: DATA.pekan[p] ? { [p]: DATA.pekan[p] } : {} });
  tulis(APP_STATE.ingat, KUNCI_DATA, JSON.stringify({ versi: VERSI, periode: p, hari: APP_STATE.hari, data: data }));
}
function simpanTampilan() {
  tulis(true, KUNCI_TAMPILAN + document.documentElement.dataset.tata, JSON.stringify({ mode: APP_STATE.mode, tampilan: APP_STATE.tampilan, lokasi: APP_STATE.lokasi }));
}
function lupakanPerangkat() {
  [true, false].forEach(tetap => { tulis(tetap, KUNCI_KODE, ''); tulis(tetap, KUNCI_DATA, ''); });
  APP_STATE.kodeAkses = '';
  Object.assign(DATA, { pekan: {}, riwayatPengganti: [], logs: [], diambil: 0 });
}

// --- Status dan Pesan ---
// Tidak ada pemberitahuan yang melayang. Keadaan simpanan tampil di kepala halaman, penjelasannya di dekat tempat kejadian.
const KEADAAN = { mengirim: 0, mengambil: 0, sibuk: '', gagal: '', kabar: '', lamaTotal: 0, lamaServer: 0 };

function perbaruiStatus() {
  let jenis = 'baik', teks = KEADAAN.kabar;
  if (KEADAAN.mengirim) { jenis = 'proses'; teks = KEADAAN.sibuk || 'Menyimpan…'; }
  else if (KEADAAN.gagal) { jenis = 'gagal'; teks = KEADAAN.gagal; }
  else if (KEADAAN.mengambil) { jenis = 'proses'; teks = 'Memperbarui data…'; }
  qs('#status').className = 'status ' + (teks ? jenis : '');
  if (qs('#statusTeks').textContent !== teks) qs('#statusTeks').textContent = teks;
  qs('#garisProses').classList.toggle('jalan', jenis === 'proses');
  qs('#kaki').textContent = 'Versi ' + VERSI + (KEADAAN.lamaTotal
    ? ` · permintaan terakhir ${detik(KEADAAN.lamaTotal)}, di antaranya ${detik(KEADAAN.lamaServer)} untuk membaca dan menulis Google Sheets` : '');
}
const detik = ms => (ms / 1000).toFixed(1).replace('.', ',') + ' detik';

function jamSekarang() {
  const d = new Date();
  return String(d.getHours()).padStart(2, '0') + '.' + String(d.getMinutes()).padStart(2, '0');
}

/** Tulis pesan di bagian atas panel. Pesan galat tetap ada sampai ditutup atau tindakan berikutnya di panel itu. */
function pesan(tempat, jenis, teks, aksi) {
  const el = qs(`.pesan[data-pesan="${tempat}"]`);
  el.dataset.asal = '';
  el.hidden = !teks;
  if (!teks) { el.replaceChildren(); return; }
  el.className = 'pesan no-print ' + jenis;
  el.setAttribute('role', jenis === 'gagal' ? 'alert' : 'status');
  el.innerHTML = `<span>${esc(teks)}</span>` +
    (aksi ? `<button class="btn btn-outline btn-sm pesan-aksi">${esc(aksi.label)}</button>` : '') +
    `<button class="pesan-tutup" aria-label="Tutup pesan">${ikon('x-lg')}</button>`;
  el.querySelector('.pesan-tutup').addEventListener('click', () => pesan(tempat, '', ''));
  if (aksi) el.querySelector('.pesan-aksi').addEventListener('click', () => { pesan(tempat, '', ''); aksi.lakukan(); });
  if (jenis === 'gagal') el.scrollIntoView({ block: 'nearest' });
}

/** Tombol berganti tulisan sebentar sebagai tanda berhasil. */
function tandaiTombol(btn, teks) {
  if (!btn.dataset.asli) btn.dataset.asli = btn.innerHTML;
  clearTimeout(btn.tandaTimer);
  btn.innerHTML = ikon('check-lg') + `<span>${esc(teks)}</span>`;
  btn.classList.add('selesai');
  btn.tandaTimer = setTimeout(() => {
    btn.innerHTML = btn.dataset.asli;
    btn.classList.remove('selesai');
  }, 2200);
}

// --- Sambungan ke Apps Script ---
const API_URL = String(PENGATURAN.API_URL || '').trim();
const POLA_API = /^https:\/\/script\.google\.com\/(a\/macros\/[^/]+|macros)\/s\/[\w-]+\/exec$/;
const FUNGSI_BACA = ['info', 'apiGetBootstrapData', 'apiFindSubstitutes'];

/** Galat sambungan. `judul` dan `message` menjelaskan penyebab dan cara memperbaikinya. */
class GalatServer extends Error {
  constructor(judul, isi) { super(isi); this.judul = judul; }
}
const kalimatGalat = err => (err.judul ? err.judul + '. ' : '') + err.message;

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
  const batasMs = { apiGenerateSchedule: 180000, info: 120000 }[fnName] || 60000; // info bisa lama saat server membuat tab pertama kali
  const bolehUlang = FUNGSI_BACA.includes(fnName);
  for (let coba = 1; ; coba++) {
    const mulai = performance.now();
    try {
      // keepalive: perubahan yang sedang dikirim tetap sampai walaupun halaman dimuat ulang
      const r = await kirim(API_URL, { method: 'POST', keepalive: !bolehUlang, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: badan }, batasMs);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const res = await r.json();
      if (res && res.durasiMs !== undefined) { KEADAAN.lamaTotal = performance.now() - mulai; KEADAAN.lamaServer = res.durasiMs; }
      return res;
    } catch (err) {
      console.warn('Permintaan ' + fnName + ' gagal:', err);
      // Hanya permintaan baca yang diulang, agar tidak ada perubahan yang tersimpan dua kali.
      if (bolehUlang && coba === 1 && err.name !== 'AbortError' && navigator.onLine) {
        await tunggu(1200);
        continue;
      }
      const galat = err.name === 'AbortError'
        ? new GalatServer('Server terlalu lama menjawab', 'Tunggu sebentar, lalu coba lagi.')
        : await cariPenyebab(bolehUlang);
      if (!bolehUlang) galat.message += ' Sebelum mencoba lagi, muat ulang datanya, karena perubahan terakhir mungkin sudah tersimpan.';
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

/** Panggil server dan ubah penolakan menjadi galat. Bila kode ditolak, kembali ke halaman masuk. */
async function minta(fnName, args) {
  const res = await panggilServer(fnName, args);
  if (res && res.butuhKode) {
    lupakanPerangkat();
    tampilkanLogin(res.message);
    throw new Error(res.message);
  }
  if (!res || !res.ok) throw new Error((res && res.message) || 'Server tidak memberi jawaban yang bisa dibaca.');
  if (res.logBaru) DATA.logs = res.logBaru.concat(DATA.logs).slice(0, 15);
  return res;
}

// --- Antrean Perubahan ---
// Layar berubah lebih dulu, lalu perubahannya dikirim satu per satu. Bila ditolak server, `batal` mengembalikan layar.
let ekorAntrean = Promise.resolve();
let versiUbah = 0; // bertambah tiap ada perubahan, untuk mengenali jawaban lama

/** `args` boleh berupa fungsi, bila isinya baru ditentukan saat gilirannya dikirim. */
function ubah(fnName, args, { tempat, sibuk, berhasil, batal, aksiGagal }) {
  KEADAAN.mengirim++;
  KEADAAN.gagal = '';
  tulis(false, KUNCI_KIRIM, '1');
  versiUbah++;
  pesan(tempat, '', '');
  if (sibuk) KEADAAN.sibuk = sibuk;
  perbaruiStatus();
  const kerja = ekorAntrean.then(async () => {
    try {
      const res = await minta(fnName, typeof args === 'function' ? args() : args);
      KEADAAN.kabar = 'Tersimpan ' + jamSekarang();
      berhasil(res);
      return res;
    } catch (err) {
      if (batal) batal(err);
      if (!APP_STATE.kodeAkses) return null; // sudah kembali ke halaman masuk
      KEADAAN.gagal = 'Belum tersimpan';
      pesan(tempat, 'gagal', kalimatGalat(err), aksiGagal);
      return null;
    } finally {
      KEADAAN.mengirim--;
      versiUbah++;
      if (sibuk || !KEADAAN.mengirim) KEADAAN.sibuk = '';
      if (!KEADAAN.mengirim) tulis(false, KUNCI_KIRIM, '');
      gambarUlang();
      simpanKePerangkat();
      perbaruiStatus();
    }
  });
  ekorAntrean = kerja;
  return kerja;
}

// --- Halaman Masuk ---
function tampilkanLogin(catatan) {
  document.body.className = 'di-login';
  tutupDialog();
  bukaMenu(false);
  qs('#kodeNote').textContent = catatan || '';
  qs('#kodeInput').value = '';
  // Di HP isian tidak langsung dipilih, agar papan ketik tidak menutupi halaman.
  if (window.matchMedia('(pointer: fine)').matches) qs('#kodeInput').focus();
}
function tampilkanAplikasi() {
  document.body.className = 'di-aplikasi';
}

async function kirimKode() {
  const tombol = qs('#btnKirimKode');
  if (tombol.disabled) return;
  const kode = qs('#kodeInput').value.trim();
  if (!kode) { qs('#kodeNote').textContent = 'Kode admin belum diisi.'; return; }
  APP_STATE.kodeAkses = kode;
  APP_STATE.ingat = qs('#kodeIngat').checked;
  qs('#kodeNote').textContent = '';
  tombol.disabled = true;
  tombol.textContent = 'Memeriksa…';
  try {
    const res = await minta('apiGetBootstrapData', [APP_STATE.periodeAktif]);
    terimaSemua(res);
    qs('#kodeInput').value = '';
    tampilkanAplikasi();
    gambarUlang();
    simpanKePerangkat();
    perbaruiStatus();
  } catch (err) {
    APP_STATE.kodeAkses = '';
    qs('#kodeNote').textContent = kalimatGalat(err);
  }
  tombol.disabled = false;
  tombol.textContent = 'Masuk';
}

async function keluar() {
  bukaMenu(false);
  if (KEADAAN.mengirim) {
    // Tunggu perubahan terakhir tersimpan. Bila gagal, tetap di sini supaya pesannya terbaca.
    await ekorAntrean;
    if (KEADAAN.gagal) return;
  }
  lupakanPerangkat();
  tampilkanLogin('');
}

/**
 * Periksa server saat halaman masuk dibuka, supaya kesalahan pemasangan langsung terlihat sebelum kode diketik.
 * Bila spreadsheet masih kosong, server membuat seluruh tabnya dan halaman ini menunggu sampai selesai.
 */
async function cekServer() {
  qs('#loginServer').hidden = true;
  qs('#btnCekServer').disabled = true;
  const pengingat = setTimeout(() => tampilkanMasalahServer('Menunggu server', 'Bila spreadsheet masih kosong, seluruh tabnya sedang dibuat. Ini hanya terjadi sekali.'), 8000);
  try {
    const info = await tungguTabSiap(pengingat);
    if (!info || !info.versi) tampilkanMasalahServer('Server memakai kode lama', 'Di Apps Script, buka Terapkan > Kelola deployment > Edit, pilih Versi baru, lalu Terapkan.');
    else if (!info.siap) tampilkanMasalahServer('Server belum siap', info.catatan);
    else if (info.versi !== VERSI) tampilkanMasalahServer('Versi server berbeda', `Server memakai versi ${info.versi}, sedangkan halaman ini versi ${VERSI}. Perbarui yang lebih lama.`);
    else qs('#loginServer').hidden = true;
  } catch (err) {
    tampilkanMasalahServer(err.judul || 'Sambungan bermasalah', err.message);
  }
  clearTimeout(pengingat);
  qs('#btnCekServer').disabled = false;
}

async function tungguTabSiap(pengingat) {
  for (let kali = 1; ; kali++) {
    const info = await panggilServer('info', []);
    clearTimeout(pengingat);
    if (!info || !info.menyiapkan || kali === 30) return info;
    tampilkanMasalahServer('Spreadsheet sedang disiapkan', info.catatan + ' Halaman ini menunggu sampai selesai.');
    await tunggu(4000);
  }
}

function tampilkanMasalahServer(judul, isi) {
  qs('#loginServerJudul').textContent = judul;
  qs('#loginServerIsi').textContent = isi;
  qs('#loginServer').hidden = false;
}

// --- Tanggal dan Data Bantu ---
function addDaysIso(iso, days) {
  const [y, m, d] = String(iso).split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}
function urutanHari(iso) { // 0 = Senin, 6 = Minggu
  const [y, m, d] = String(iso).split('-').map(Number);
  return (new Date(y, m - 1, d).getDay() + 6) % 7;
}
function getDayName(iso) { return HARI[urutanHari(iso)] || 'Minggu'; }
function seninDari(iso) { return addDaysIso(iso, -urutanHari(iso)); }
function hariIniIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
function fmtDateId(iso) {
  const bagian = String(iso || '').split('-').map(Number);
  return bagian.length === 3 ? `${bagian[2]} ${BULAN[bagian[1] - 1]} ${bagian[0]}` : String(iso || '');
}
/** "4–9 Jan 2027", atau "28 Des 2026 – 2 Jan 2027" bila berganti bulan. */
function fmtPekan(senin) {
  if (!senin) return '';
  const a = senin.split('-').map(Number), b = addDaysIso(senin, 5).split('-').map(Number);
  if (a[1] === b[1]) return `${a[2]}–${b[2]} ${BULAN[a[1] - 1]} ${a[0]}`;
  return `${a[2]} ${BULAN[a[1] - 1]}${a[0] === b[0] ? '' : ' ' + a[0]} – ${b[2]} ${BULAN[b[1] - 1]} ${b[0]}`;
}
/** Seragamkan tanda rentang jam, misalnya "19.30-21.00" menjadi "19.30–21.00". */
function fmtJam(jam) { return String(jam || '').replace(/\s*[-–]\s*/, '–'); }

function namaMapel(kode) {
  const m = DATA.master.mapel.find(x => x.kode_mapel === kode);
  return m ? m.nama_mapel : kode;
}
const mapelLabel = kode => namaMapel(kode).toUpperCase();
const semuaPengajar = () => DATA.master.pengajar.concat(DATA.master.pengajarNonaktif || []);
const guruObj = inisial => DATA.master.pengajar.find(p => p.inisial === inisial) || null;
const semuaKelas = () => DATA.master.kelas.concat(DATA.master.kelasNonaktif || []);
const kelasObj = kode => semuaKelas().find(k => k.kode_kelas === kode) || null;
const materiKelas = kode => Array.from(new Set(DATA.master.kurikulum.filter(x => x.kode_kelas === kode && x.kode_mapel).map(x => x.kode_mapel)));
/** Pengajar tanpa daftar kelas boleh masuk ke semua kelas. */
const kelasDiajar = g => g.kelas_diajar || [];
const bolehMasukKelas = (g, kode) => !kelasDiajar(g).length || kelasDiajar(g).includes(kode);
/** Pengajar tanpa hari mengajar bisa mengajar pada semua hari dan jam. */
const hariMengajar = g => g.hari_mengajar || [];
const bisaMengajar = (g, hari, sesi) => {
  const pilihan = (g.sesi_mengajar || {})[hari];
  return !hariMengajar(g).length || (hariMengajar(g).includes(hari) && (!pilihan || pilihan.includes(sesi)));
};
const hariMasuk = k => (k.hari_kbm.length ? k.hari_kbm : k.belum_diatur ? [] : HARI.slice(0, 5));
/** Sesi yang dipakai kelas ini pada satu hari. Kosong berarti kelas tidak masuk. */
const sesiKelas = (k, hari) => {
  const pilihan = (k.sesi_kbm || {})[hari];
  return hariMasuk(k).includes(hari) ? [1, 2, 3].filter(s => jamSesi(hari, s, '', k.lokasi) && (!pilihan || pilihan.includes(s))) : [];
};

// Lokasi
const kelompokLokasi = lokasi => (LOKASI_LUAR[lokasi] ? lokasi : INDUK);
/** Kota tempat kelas berada. Pengajar hanya mengajar di satu kota dalam satu hari, kecuali yang diizinkan di data pengajarnya. */
const kotaLokasi = lokasi => (LOKASI_LUAR[lokasi] ? LOKASI_LUAR[lokasi].kota : INDUK);
/** Izin yang diperlukan untuk mengajar di satu lokasi: [kolom, nama, isian di formulir pengajar]. */
const izinLokasi = lokasi => IZIN.find(i => i[1] === (lokasi === 'SMAS NI' ? lokasi : kotaLokasi(lokasi))) || null;
const lokasiTampil = () => (SEMUA_LOKASI.includes(APP_STATE.lokasi) ? [APP_STATE.lokasi] : SEMUA_LOKASI);
const kelasDi = (daftar, lokasi) => daftar.filter(k => kelompokLokasi(k.lokasi) === lokasi);
const ikutJamInduk = lokasi => !(DATA.master.waktuLokasi || {})[lokasi];

/**
 * Urutkan kelas menurut lokasi, lalu grup, lalu nomornya. Grup NI selalu pertama, sehingga kelas segrup selalu berdampingan.
 * Aturannya sama dengan urutkanKelas_ di LokasiService.gs, supaya kelas yang baru disimpan langsung berada di tempatnya.
 */
function urutkanKelas(daftar) {
  const grupDari = k => (k.kode_kelas.toUpperCase().match(/^[A-Z]+/) || ['angka'])[0];
  const grup = Array.from(new Set(['NI'].concat(daftar.map(grupDari))));
  const angka = n => String(n).padStart(6, '0');
  // Kelas reguler berkode angka dari tingkat tertinggi: 2xx (kelas 11), 1xx (kelas 10), 9xx (kelas 9)
  const tingkat = k => { const awal = Number((k.kode_kelas.match(/^\d/) || [''])[0]); return awal ? 20 - (awal <= 3 ? awal + 9 : awal) : 0; };
  const kunci = k => angka(SEMUA_LOKASI.indexOf(kelompokLokasi(k.lokasi))) + angka(grup.indexOf(grupDari(k))) + angka(tingkat(k)) + k.kode_kelas.toUpperCase().replace(/\d+/g, angka);
  return daftar.map(k => [kunci(k), k]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(x => x[1]);
}

const liburPada = tanggal => (DATA.master.libur || []).find(l => l.tanggal === tanggal) || null;
const kunciSlot = s => `${s.tanggal}|${s.sesi_ke}|${s.kode_kelas}`;
const namaPengajar = g => g.inisial + (g.nama_lengkap ? ' — ' + g.nama_lengkap : '');

/** ['Senin', 'Selasa', 'Kamis'] menjadi "Senin–Selasa, Kamis". */
function sebutHari(hari) {
  const urut = HARI.filter(h => hari.includes(h)).map(h => HARI.indexOf(h));
  return urut.filter((n, i) => urut[i - 1] !== n - 1).map(awal => {
    let akhir = awal;
    while (urut.includes(akhir + 1)) akhir++;
    return akhir === awal ? HARI[awal] : `${HARI[awal]}–${HARI[akhir]}`;
  }).join(', ');
}

/** Jam satu sesi. Lokasi yang jamnya tidak diatur sendiri mengikuti jam Padangsidimpuan. */
function jamSesi(hari, sesi, mode, lokasi) {
  const w = ((DATA.master.waktuLokasi || {})[lokasi] || DATA.master.waktu).find(x => x.hari === hari && x.sesi_ke === sesi);
  return w ? fmtJam((mode || APP_STATE.mode) === 'siswa' ? w.jam_siswa : w.jam_pengajar) : '';
}

/** Data pekan yang sedang dibuka. Perubahan slot dan tugas luar kota yang masih dikirim sudah ikut terlihat. */
function pekanIni() {
  const p = DATA.pekan[APP_STATE.periodeAktif];
  const dasar = p || { jadwal: [], luarKota: [], validasi: VALIDASI_KOSONG };
  const dikirim = slotDikirim.filter(s => s.periode_minggu === APP_STATE.periodeAktif);
  let jadwal = dasar.jadwal, luarKota = dasar.luarKota;
  dikirim.forEach(s => {
    jadwal = jadwal.filter(j => kunciSlot(j) !== kunciSlot(s));
    if (!s.kosongkan) jadwal = jadwal.concat([Object.assign({ sumber: 'MANUAL' }, s)]);
  });
  tugasDikirim.filter(t => t.periode === APP_STATE.periodeAktif).forEach(({ lama, baru, rencana }) => {
    if (rencana) {
      luarKota = luarKota.filter(t => t.kota !== rencana.kota).concat(rencana.pengajar.map(t => Object.assign({ kota: rencana.kota, dikirim: true, menunggu: true }, t)));
      return;
    }
    // Hanya hari yang berubah boleh terus diketuk. Tugas yang belum pasti ada di server menunggu dulu.
    const tampil = baru && Object.assign({ dikirim: true, menunggu: !lama || !tugasSama(lama, baru) }, baru);
    if (!lama) luarKota = luarKota.concat([tampil]);
    else luarKota = luarKota.map(t => (tugasSama(t, lama) ? tampil : t)).filter(Boolean);
  });
  return { ada: !!p, jadwal: jadwal, luarKota: luarKota, validasi: dasar.validasi, dikirim: new Set(dikirim.map(kunciSlot)) };
}
let slotDikirim = []; // perubahan slot yang belum dijawab server
let tugasDikirim = []; // perubahan tugas luar kota yang belum dijawab server: { periode, lama, baru, berangkat } atau { periode, rencana }
const tugasSama = (a, b) => a.inisial === b.inisial && a.kota === b.kota;

function terimaPekan(periode, res) {
  const lama = DATA.pekan[periode] || { luarKota: [], validasi: VALIDASI_KOSONG };
  if (!lama.jadwal && !res.jadwal) return; // pekan ini belum pernah dibuka
  DATA.pekan[periode] = {
    jadwal: res.jadwal || lama.jadwal,
    luarKota: res.luarKota || lama.luarKota,
    validasi: res.validasi || lama.validasi
  };
}
/** Ganti bagian data master yang disertakan server dalam jawabannya. */
function terimaMaster(res) {
  Object.keys(DATA.master).filter(k => res[k]).forEach(k => { DATA.master[k] = res[k]; });
  if (res.riwayatPengganti) DATA.riwayatPengganti = res.riwayatPengganti;
}
function terimaSemua(res) {
  DATA.master = res.master;
  DATA.riwayatPengganti = res.riwayatPengganti || [];
  DATA.logs = res.logs || [];
  DATA.diambil = Date.now();
  terimaPekan(res.periodeAktif, res);
  if (APP_STATE.periodeAktif !== res.periodeAktif) bukaPekan(res.periodeAktif);
  KEADAAN.kabar = 'Data terbaru ' + jamSekarang();
  KEADAAN.gagal = '';
  if (res.versi !== VERSI) {
    pesan(APP_STATE.menu, 'info', 'Server masih memakai versi lain dari halaman ini. Di Apps Script, ganti isi Code.gs, lalu buka Terapkan > Kelola deployment > Edit, pilih Versi baru, dan Terapkan.');
  }
}

// --- Muat Data ---
function bukaPekan(senin) {
  APP_STATE.periodeAktif = senin;
  const selisih = Math.round((new Date(hariIniIso()) - new Date(senin)) / 86400000);
  APP_STATE.hari = selisih >= 0 && selisih < 6 ? selisih : 0;
  qs('#invalTanggal').value = senin;
  qs('#invalResultBox').innerHTML = PETUNJUK_INVAL;
}

/** Tampilkan pekan yang dipilih. Bila datanya pernah diambil, langsung tampil lalu diperbarui di belakang layar. */
async function muatPekan(senin) {
  if (senin && senin !== APP_STATE.periodeAktif) bukaPekan(senin);
  const diminta = APP_STATE.periodeAktif;
  KEADAAN.mengambil++;
  KEADAAN.gagal = '';
  gambarUlang();
  perbaruiStatus();
  try {
    const versi = versiUbah;
    const res = await minta('apiGetBootstrapData', [diminta]);
    if (!APP_STATE.kodeAkses) return; // sudah keluar selama menunggu
    if (versi !== versiUbah || KEADAAN.mengirim) {
      // Ada perubahan yang tersimpan selama menunggu, jadi jawaban ini bisa sudah ketinggalan.
      await ekorAntrean;
      if (APP_STATE.periodeAktif === diminta) muatPekan(diminta);
    } else if (APP_STATE.periodeAktif === diminta) {
      terimaSemua(res);
      qsa('.pesan[data-asal="muat"]').forEach(el => pesan(el.dataset.pesan, '', ''));
    } else {
      terimaPekan(diminta, res);
    }
  } catch (err) {
    if (APP_STATE.kodeAkses) {
      KEADAAN.gagal = DATA.diambil ? 'Data belum diperbarui' : 'Data belum terbuka';
      pesan(APP_STATE.menu, 'gagal', kalimatGalat(err), { label: 'Coba lagi', lakukan: () => muatPekan(APP_STATE.periodeAktif) });
      qs(`.pesan[data-pesan="${APP_STATE.menu}"]`).dataset.asal = 'muat';
    }
  } finally {
    KEADAAN.mengambil--;
    gambarUlang();
    simpanKePerangkat();
    perbaruiStatus();
  }
}

// --- Navigasi ---
function switchMenu(menuKey) {
  if (!MENU_META[menuKey]) menuKey = 'matriks';
  const pindah = APP_STATE.menu !== menuKey;
  APP_STATE.menu = menuKey;
  if (!location.hash) history.replaceState(null, '', '#' + menuKey);
  else if (location.hash.slice(1) !== menuKey) location.hash = menuKey;
  qsa('.nav-btn[data-menu]').forEach(b => {
    b.classList.toggle('active', b.dataset.menu === menuKey);
    if (b.dataset.menu === menuKey) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  qs('.nav-lainnya').classList.toggle('active', !!qs(`#navSisa [data-menu="${menuKey}"]`));
  qsa('.menu-panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + menuKey));
  const meta = MENU_META[menuKey];
  document.title = meta.title + ' – SSC Padangsidimpuan';
  document.body.dataset.menu = menuKey;
  qs('#pageTitle').textContent = meta.title;
  qs('#pageSub').textContent = meta.sub;
  qs('.pekan').hidden = !meta.pekan;
  qs('#btnGenerate').hidden = menuKey !== 'matriks';
  bukaMenu(false);
  gambarPanel();
  if (pindah) window.scrollTo(0, 0);
}
function bukaMenu(buka) {
  document.body.classList.toggle('menu-terbuka', buka);
  qsa('.tombol-menu').forEach(b => b.setAttribute('aria-expanded', String(buka)));
}

// --- Gambar Layar ---
// Hanya panel yang sedang dibuka yang digambar. Panel lain digambar saat dibuka.
const GAMBAR = {
  matriks: renderMatrix, dashboard: renderDashboard, luarkota: renderLuarKota, pengganti: renderPengganti,
  pengajar: renderTeachers, kurikulum: renderKurikulum, libur: renderLibur, aturan: renderAturan, ekspor: renderExportSummary
};
const perluDigambar = new Set(Object.keys(GAMBAR));

function gambarUlang() {
  Object.keys(GAMBAR).forEach(m => perluDigambar.add(m));
  gambarPanel();
}
function gambarPanel() {
  if (!document.body.classList.contains('di-aplikasi')) return;
  qs('#pekanTeks').textContent = fmtPekan(APP_STATE.periodeAktif);
  if (qs('#periodeInput').value !== APP_STATE.periodeAktif) qs('#periodeInput').value = APP_STATE.periodeAktif;
  if (DATA.master.aturan) qs('#jarakMateri').textContent = DATA.master.aturan.jarakMateri;
  const bentrok = pekanIni().validasi.totalKonflik;
  qs('#badgeKonflik').hidden = !bentrok;
  qs('#badgeKonflik').textContent = bentrok;
  qs('#badgeKonflik').title = bentrok + ' bentrok pada pekan ini';
  document.body.classList.toggle('tanpa-data', !DATA.diambil);
  qs('#menungguData').textContent = KEADAAN.mengambil ? 'Mengambil data dari Google Sheets…' : 'Data belum terbuka.';
  if (!DATA.diambil || !perluDigambar.delete(APP_STATE.menu)) return;

  // Sakelar izin dan tombol hari digambar ulang setelah diketuk, jadi fokus papan ketiknya dikembalikan.
  const aktif = document.activeElement;
  const fokus = aktif && aktif.matches('.t-flag, .pil-hari, .pil-lokasi') ? JSON.stringify(aktif.dataset) : '';
  GAMBAR[APP_STATE.menu]();
  const pengganti = fokus && qsa('.t-flag, .pil-hari, .menu-panel.active .pil-lokasi').find(el => JSON.stringify(el.dataset) === fokus);
  if (pengganti) pengganti.focus({ preventScroll: true });
}

/** Pilihan lokasi di atas matriks, daftar kelas, dan ekspor. `catatan` menghasilkan keterangan kecil di tiap pilihan. */
function gambarPilihanLokasi(wadah, catatan) {
  const nama = ['semua'].concat(SEMUA_LOKASI);
  qs(wadah).innerHTML = nama.map(l => {
    const isi = catatan(l === 'semua' ? SEMUA_LOKASI : [l]);
    return `<button class="pil-lokasi" data-lokasi="${esc(l)}" aria-pressed="${l === 'semua' ? lokasiTampil().length > 1 : APP_STATE.lokasi === l}">${
      l === 'semua' ? 'Semua lokasi' : esc(l)}${isi ? ` <em class="${isi.gaya || ''}">${esc(isi.teks)}</em>` : ''}</button>`;
  }).join('');
}

/** Tulisan untuk daftar kosong. Dibedakan antara memang kosong dan datanya belum sampai. */
function kalimatKosong(p, teks) {
  return p.ada ? teks : KEADAAN.mengambil ? 'Mengambil data pekan ini…' : 'Data pekan ini belum terbuka.';
}

// --- 1. Matriks Jadwal ---
function kalimatRingkas(p) {
  const v = p.validasi;
  if (!p.ada) return kalimatKosong(p, '');
  if (!p.jadwal.length) return 'Belum ada jadwal untuk pekan ini. Klik <strong>Generate Otomatis</strong> untuk menyusunnya.';
  const isi = v.totalKurang
    ? `<strong>${v.totalTarget - v.totalKurang} dari ${v.totalTarget} sesi</strong> terjadwal`
    : `<strong>${v.totalSesi} sesi</strong> terjadwal`;
  const bagian = [v.totalKonflik
    ? `${isi}, <a href="#conflictDetailCard" class="tautan-merah" data-gulir="conflictDetailCard">${v.totalKonflik} bentrok</a> perlu diperbaiki`
    : `${isi} tanpa bentrok`];
  if (v.totalKurang) bagian.push(`<a href="#shortageCard" data-gulir="shortageCard">${v.totalKurang} sesi belum terisi</a>`);
  return bagian.join('. ') + '.';
}

function renderMatrix() {
  const p = pekanIni();
  const v = p.validasi;
  qs('#panel-matriks').dataset.tampilan = APP_STATE.tampilan;
  qs('#panel-matriks').classList.toggle('memuat', !p.ada && KEADAAN.mengambil > 0);
  qsa('button[data-tampilan]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tampilan === APP_STATE.tampilan)));
  qsa('button[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === APP_STATE.mode)));

  const ringkas = qs('#matriksBanner');
  ringkas.className = 'ringkas ' + (!p.ada || !p.jadwal.length ? '' : v.totalKonflik ? 'merah' : v.totalKurang ? 'kuning' : 'hijau');
  ringkas.innerHTML = kalimatRingkas(p);

  const slot = {}, berisi = new Set();
  p.jadwal.forEach(j => { slot[kunciSlot(j)] = j; berisi.add(j.kode_kelas); });
  // Kelas yang hari dan jamnya belum diisi baru muncul di papan setelah diatur
  const belum = DATA.master.kelas.filter(k => k.belum_diatur && !berisi.has(k.kode_kelas));
  const kelasList = DATA.master.kelas.filter(k => !belum.includes(k));
  const lokasiSesi = {};
  DATA.master.kelas.forEach(k => { lokasiSesi[k.kode_kelas] = kelompokLokasi(k.lokasi); });
  gambarPilihanLokasi('#lokasiMatriks', lokasi => {
    const isi = p.jadwal.filter(j => lokasi.includes(lokasiSesi[j.kode_kelas]));
    const bentrok = isi.filter(j => v.conflictCellMap[kunciSlot(j)]).length;
    return bentrok ? { teks: bentrok, gaya: 'merah' } : null;
  });
  qs('#belumDiatur').hidden = !belum.length || !p.ada;
  qs('#belumDiatur').innerHTML = `${belum.length} kelas di ${esc(sebutDaftar(SEMUA_LOKASI.filter(l => kelasDi(belum, l).length)))} belum ikut dijadwalkan, karena hari, jam, dan materinya belum diisi.
    <a href="#kurikulum">Isi di menu Kelas</a>`;
  gambarPeringatanRencana(p);

  gambarTabelPekan(p, slot, kelasList);
  gambarPapanHari(p, slot, kelasList);

  qs('#conflictDetailCard').hidden = !v.conflicts.length;
  qs('#conflictList').innerHTML = v.conflicts.slice(0, 20).map(c =>
    `<button class="baris-daftar buka-slot" data-tgl="${esc(c.tanggal)}" data-sesi="${esc(c.sesi_ke)}" data-kelas="${esc(c.kode_kelas)}">
      <span class="chip chip-red">${esc(c.kode_kelas)}</span>
      <span><strong>${esc(getDayName(c.tanggal))}, ${esc(fmtDateId(c.tanggal))}, sesi ${esc(c.sesi_ke)}:</strong> ${esc(c.pesan)}</span>
    </button>`).join('') + (v.conflicts.length > 20 ? `<p class="muted catatan">Dan ${v.conflicts.length - 20} bentrok lain.</p>` : '');

  const kurang = p.jadwal.length ? (v.kekurangan || []) : [];
  qs('#shortageCard').hidden = !kurang.length;
  // Kelas dengan sebab dan saran yang sama dijadikan satu baris
  const kelompok = new Map();
  kurang.forEach(k => {
    const kunci = JSON.stringify([k.terjadwal, k.target, k.alasan, k.saran]);
    kelompok.set(kunci, (kelompok.get(kunci) || []).concat(k));
  });
  qs('#shortageList').innerHTML = Array.from(kelompok.values()).map(isi => {
    const k = isi[0];
    return `<div class="baris-daftar baris-kurang">
      <div class="saran-kelas">${isi.map(x => `<span class="chip chip-amber">${esc(x.kode_kelas)}</span>`).join('')}</div>
      <div><strong>${isi.length > 1 ? 'Masing-masing ' : ''}${esc(k.terjadwal)} dari ${esc(k.target)} sesi:</strong> ${esc(k.alasan)}.${
        (k.saran || []).length ? `<ul class="saran">${k.saran.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}</div>
    </div>`;
  }).join('');
}

/** ['A', 'B', 'C'] menjadi "A, B, dan C". */
const sebutDaftar = d => (d.length < 3 ? d.join(' dan ') : d.slice(0, -1).join(', ') + ', dan ' + d[d.length - 1]);

/** Kelas gaya dan keterangan satu slot terisi, dipakai tabel pekan dan papan hari. */
function sifatSlot(hit, p) {
  const alasan = (APP_STATE.mode === 'pengajar' && p.validasi.conflictCellMap[kunciSlot(hit)]) || [];
  const dikirim = p.dikirim.has(kunciSlot(hit));
  return {
    alasan: alasan,
    kelas: (dikirim ? ' dikirim' : alasan.length ? ' conflict' : hit.sumber === 'INVAL' && APP_STATE.mode === 'pengajar' ? ' inval-mark' : ''),
    tip: alasan.length && !dikirim ? alasan.join('; ')
      : `${namaMapel(hit.kode_mapel)} (${hit.inisial_pengajar})` + (hit.sumber === 'INVAL' ? ', pengajar pengganti' : hit.sumber === 'MANUAL' ? ', diisi manual' : '')
  };
}

/** Satu tabel untuk tiap lokasi, karena jam sesi dan siswanya berbeda. Saat dicetak, tiap lokasi mendapat halaman sendiri. */
function gambarTabelPekan(p, slot, kelasList) {
  const tampil = lokasiTampil();
  const blok = tampil.map(lokasi => ({ lokasi: lokasi, kelas: kelasDi(kelasList, lokasi) }))
    .filter((b, i) => b.kelas.length || tampil.length === 1 || (!kelasList.length && !i));
  qs('#tabelLokasi').innerHTML = blok.map((b, i) => {
    const id = i ? () => '' : nama => ` id="${nama}"`; // tabel pertama diberi nama
    const judul = `<div class="print-title"${id('printTitle')}>JADWAL KBM SSC ${esc(b.lokasi.toUpperCase())} · ${esc(fmtPekan(APP_STATE.periodeAktif))}</div>`;
    if (!b.kelas.length) return `<div class="blok-lokasi no-print">${judul}<div class="matrix-wrap"><p class="tabel-kosong">${kalimatTanpaKelas(b.lokasi)}</p></div></div>`;
    return `<div class="blok-lokasi" data-lokasi="${esc(b.lokasi)}" data-jumlah="${b.kelas.length}">${judul}
      ${blok.length > 1 || b.lokasi !== INDUK ? `<h3 class="judul-lokasi no-print">${esc(b.lokasi)} <span>${b.kelas.length} kelas</span></h3>` : ''}
      <div class="matrix-wrap"><table class="matrix"${id('matrixTable')}>${isiTabelPekan(p, slot, b.kelas, b.lokasi, id)}</table></div>
    </div>`;
  }).join('');
  aturLebarTabel();
}

function kalimatTanpaKelas(lokasi) {
  if (!DATA.diambil) return '';
  return kelasDi(DATA.master.kelas, lokasi).length
    ? `Kelas di ${esc(lokasi)} belum bisa dijadwalkan. Isi hari, jam, dan materinya di <a href="#kurikulum">menu Kelas</a>.`
    : `Belum ada kelas aktif di ${esc(lokasi)}. Tambahkan di <a href="#kurikulum">menu Kelas</a>.`;
}

function isiTabelPekan(p, slot, kelasList, lokasi, id) {
  const kepala = `<thead${id('matrixHead')}>
    <tr>
      <th class="kolom-hari" scope="col">Hari</th>
      <th class="kolom-jam" scope="col">Jam</th>
      ${kelasList.map(k => `<th scope="col">${esc(k.kode_kelas)}</th>`).join('')}
    </tr></thead>`;

  const isi = HARI.map((hari, dIdx) => {
    const tanggal = addDaysIso(APP_STATE.periodeAktif, dIdx);
    const libur = liburPada(tanggal);
    const kosongLibur = libur && !kelasList.some(k => [1, 2, 3].some(sesi => slot[`${tanggal}|${sesi}|${k.kode_kelas}`]));
    return [1, 2, 3].map(sesi => `<tr>${sesi === 1 ? `<th class="day-col kolom-hari" scope="rowgroup" rowspan="3"><div>${hari}<br><span>${esc(fmtDateId(tanggal))}</span>${
        libur && !kosongLibur ? '<br><span class="tanda-libur">Libur</span>' : ''}</div></th>` : ''}
      <td class="time-col kolom-jam">${esc(jamSesi(hari, sesi, '', lokasi))}</td>${
        kosongLibur ? (sesi === 1 ? `<td class="sel-libur" rowspan="3" colspan="${kelasList.length}"><strong>LIBUR</strong> ${esc(libur.keterangan)}</td>` : '')
        : kelasList.map(k => selPekan(p, slot, k, hari, tanggal, sesi)).join('')}</tr>`).join('');
  }).join('');

  return `${kepala}<tbody${id('matrixBody')}>${isi}</tbody>
    <tfoot${id('matrixFoot')}><tr><td colspan="2" class="kolom-hari">Ruangan</td>${kelasList.map(k => `<td>${esc(k.ruangan)}</td>`).join('')}</tr></tfoot>`;
}

function selPekan(p, slot, k, hari, tanggal, sesi) {
  const data = `data-tgl="${tanggal}" data-sesi="${sesi}" data-kelas="${esc(k.kode_kelas)}"`;
  const hit = slot[`${tanggal}|${sesi}|${k.kode_kelas}`];
  if (!hit) {
    return sesiKelas(k, hari).includes(sesi) ? `<td class="slot-cell buka-slot empty" ${data} title="Klik untuk mengisi">–</td>`
      : `<td class="slot-cell buka-slot empty tutup" ${data} title="${esc(k.kode_kelas)} tidak masuk pada jam ini"></td>`;
  }
  const s = sifatSlot(hit, p);
  return `<td class="slot-cell buka-slot${s.kelas}" ${data} title="${esc(s.tip)}"><span class="slot-mapel">${esc(namaMapel(hit.kode_mapel))}</span>${
    APP_STATE.mode === 'pengajar' ? `<span class="slot-guru">${esc(hit.inisial_pengajar)}</span>` : ''}</td>`;
}

/**
 * Kata tidak pernah dipotong, jadi huruf tabel mengikuti kata terpanjang yang sedang tampil.
 * Bila dengan huruf terkecil pun tidak muat, tabelnya digeser ke samping. Tabel berkolom sedikit tidak dilebarkan sampai tepi.
 */
const HURUF_SLOT_TERKECIL = 10.5, LEBAR_KOLOM_TERLEBAR = 190;
const pengukurHuruf = document.createElement('canvas').getContext('2d');
function aturLebarTabel() {
  const lebar = qs('#panel-matriks').clientWidth;
  if (!lebar) return;
  pengukurHuruf.font = '600 100px ' + getComputedStyle(document.body).fontFamily;
  const terpanjang = teks => Math.max(0, ...teks.join(' ').split(/\s+/).map(kata => pengukurHuruf.measureText(kata).width / 100)) * 1.02;
  qsa('.blok-lokasi[data-jumlah]').forEach(blok => {
    const jumlah = Number(blok.dataset.jumlah);
    const teks = el => el.textContent;
    const kata = terpanjang(Array.from(new Set(Array.from(blok.querySelectorAll('.slot-mapel'), teks))));
    const lebarKolom = Math.min(LEBAR_KOLOM_TERLEBAR, (lebar - 154) / jumlah) - 5; // 154 = kolom hari dan jam, 5 = jarak tepi sel
    const huruf = Math.min(14, kata ? lebarKolom / kata : 14, Math.max(HURUF_SLOT_TERKECIL, lebar * 0.135 / jumlah));
    const muat = huruf >= HURUF_SLOT_TERKECIL && lebarKolom >= terpanjang(Array.from(blok.querySelectorAll('thead th[scope]'), teks)) * 13;
    blok.classList.toggle('muat-selebar', muat);
    blok.style.setProperty('--lebar-tabel', `${154 + jumlah * LEBAR_KOLOM_TERLEBAR}px`);
    blok.style.setProperty('--huruf-slot', (muat ? Math.floor(huruf * 10) / 10 : 12) + 'px');
  });
}

function gambarPapanHari(p, slot, kelasList) {
  const papan = qs('#papanHari');
  if (APP_STATE.tampilan !== 'hari') { papan.innerHTML = ''; return; }
  const blok = lokasiTampil().map(lokasi => ({ lokasi: lokasi, kelas: kelasDi(kelasList, lokasi) })).filter(b => b.kelas.length);
  if (!blok.length) { papan.innerHTML = `<div class="card"><p class="muted">${kalimatTanpaKelas(lokasiTampil()[0])}</p></div>`; return; }
  const kelasTampil = new Set(blok.flatMap(b => b.kelas.map(k => k.kode_kelas)));
  const jadwal = p.jadwal.filter(j => kelasTampil.has(j.kode_kelas));
  const tab = HARI.map((hari, i) => {
    const tanggal = addDaysIso(APP_STATE.periodeAktif, i);
    const isi = jadwal.filter(j => j.tanggal === tanggal);
    const bentrok = isi.filter(j => p.validasi.conflictCellMap[kunciSlot(j)]).length;
    return `<button class="tab-hari" role="tab" data-hari="${i}" aria-selected="${i === APP_STATE.hari}">
      <strong>${hari}</strong><span>${esc(fmtDateId(tanggal).replace(/ \d{4}$/, ''))}</span>
      <em class="${bentrok ? 'merah' : ''}"${bentrok ? ` aria-label="${bentrok} bentrok"` : ''}>${bentrok ? bentrok + '<i> bentrok</i>' : isi.length ? isi.length + ' sesi' : liburPada(tanggal) ? 'libur' : 'kosong'}</em></button>`;
  }).join('');

  const hari = HARI[APP_STATE.hari];
  const tanggal = addDaysIso(APP_STATE.periodeAktif, APP_STATE.hari);
  const libur = liburPada(tanggal);
  const kepala = `<div class="tab-hari-baris" role="tablist" aria-label="Pilih hari">${tab}</div>` +
    (libur ? `<p class="kotak-libur"><strong>Libur</strong> ${esc(libur.keterangan)}</p>` : '');
  if (libur && !jadwal.some(j => j.tanggal === tanggal)) { papan.innerHTML = kepala; return; }
  const kolom = [1, 2, 3].map(sesi => {
    const kosong = [];
    const isi = blok.map(b => {
      const kartu = [];
      b.kelas.forEach(k => {
        const data = `data-tgl="${tanggal}" data-sesi="${sesi}" data-kelas="${esc(k.kode_kelas)}"`;
        const hit = slot[`${tanggal}|${sesi}|${k.kode_kelas}`];
        if (!hit) {
          if (sesiKelas(k, hari).includes(sesi)) kosong.push(`<button class="kelas-kosong buka-slot" ${data}>${esc(k.kode_kelas)}</button>`);
          return;
        }
        const s = sifatSlot(hit, p);
        kartu.push(`<button class="kartu-slot buka-slot${s.kelas}" ${data} title="${esc(s.tip)}">
          <span class="kartu-kelas">${esc(k.kode_kelas)}</span>
          <span class="kartu-mapel">${esc(namaMapel(hit.kode_mapel))}</span>
          <span class="kartu-bawah">${APP_STATE.mode === 'pengajar' ? `<span class="slot-guru">${esc(hit.inisial_pengajar)}</span>` : ''}<span class="kartu-ruang">${esc(k.ruangan)}</span></span>
          ${s.alasan.length ? `<span class="kartu-alasan">${esc(s.alasan.join('; '))}</span>` : ''}
        </button>`);
      });
      if (!kartu.length || blok.length === 1) return kartu.join('');
      const jam = jamSesi(hari, sesi, '', b.lokasi);
      return `<h4 class="sub-lokasi">${esc(b.lokasi)}${jam !== jamSesi(hari, sesi) ? ` <span>${esc(jam)}</span>` : ''}</h4>${kartu.join('')}`;
    }).join('');
    return `<section class="kolom-sesi">
      <h3>Sesi ${sesi} <span>${esc(jamSesi(hari, sesi, '', blok.length === 1 ? blok[0].lokasi : '') || 'tidak ada jam')}</span></h3>
      ${isi || '<p class="muted sesi-kosong">Tidak ada kelas pada sesi ini.</p>'}
      ${kosong.length ? `<div class="daftar-kosong"><span class="muted">Isi kelas lain:</span> ${kosong.join('')}</div>` : ''}
    </section>`;
  }).join('');
  papan.innerHTML = `${kepala}<div class="papan-sesi">${kolom}</div>`;
}

// --- Dialog ---
let pemicuDialog = null;
function bukaDialog(id) {
  pemicuDialog = document.activeElement;
  qs(id).classList.add('open');
  const isian = qs(id).querySelector('select, input');
  if (isian && window.matchMedia('(pointer: fine)').matches) isian.focus();
}
function tutupDialog() {
  qsa('.modal-backdrop.open').forEach(m => m.classList.remove('open'));
  if (pemicuDialog && document.contains(pemicuDialog)) pemicuDialog.focus({ preventScroll: true });
  pemicuDialog = null;
}

// --- Dialog Edit Slot ---
function openSlotModal(tanggal, sesi, kodeKelas) {
  const p = pekanIni();
  if (!p.ada) return;
  const slot = { tanggal: tanggal, sesi_ke: sesi, kode_kelas: kodeKelas };
  const ada = p.jadwal.find(j => kunciSlot(j) === kunciSlot(slot));
  const kelas = kelasObj(kodeKelas);
  APP_STATE.slotDibuka = slot;
  qs('#slotModalJudul').textContent = `${ada ? 'Ubah' : 'Isi'} slot ${kodeKelas}`;
  qs('#slotModalMeta').textContent = `${getDayName(tanggal)}, ${fmtDateId(tanggal)} · Sesi ${sesi} (${jamSesi(getDayName(tanggal), sesi, '', kelas && kelas.lokasi) || 'tanpa jam'}) · Ruang ${kelas ? kelas.ruangan : '-'}`
    + (kelas && !sesiKelas(kelas, getDayName(tanggal)).includes(sesi) ? ` · Di luar jam masuk ${kodeKelas}` : '')
    + (liburPada(tanggal) ? ` · Libur ${liburPada(tanggal).keterangan}` : '');

  const diajarkan = materiKelas(kodeKelas);
  const pilihan = diajarkan.length ? DATA.master.mapel.filter(m => diajarkan.includes(m.kode_mapel) || (ada && ada.kode_mapel === m.kode_mapel)) : DATA.master.mapel;
  qs('#slotMapel').innerHTML = '<option value="">Pilih mata pelajaran</option>' +
    pilihan.map(m => `<option value="${esc(m.kode_mapel)}">${esc(m.nama_mapel)}</option>`).join('');
  qs('#slotMapel').value = ada ? ada.kode_mapel : '';
  isiPilihanGuru(ada ? ada.inisial_pengajar : '');
  qs('#btnClearSlot').hidden = !ada;

  const alasan = p.validasi.conflictCellMap[kunciSlot(slot)] || [];
  qs('#slotConflictNote').textContent = alasan.length ? 'Bentrok: ' + alasan.join('; ') + '.' : '';
  bukaDialog('#slotModal');
}

/** Sesi kelas ini pada hari yang sama, tepat sebelum dan sesudah slot. */
function sesiTerdekat(jadwal, slot) {
  const sekelas = jadwal.filter(j => j.kode_kelas === slot.kode_kelas && j.tanggal === slot.tanggal).sort((a, b) => a.sesi_ke - b.sesi_ke);
  return [sekelas.filter(j => j.sesi_ke < slot.sesi_ke).pop(), sekelas.find(j => j.sesi_ke > slot.sesi_ke)].filter(Boolean);
}

/** Pengajar yang mengampu mapel terpilih ditaruh di atas. Yang sedang mengajar atau bertugas di luar kota diberi keterangan. */
function isiPilihanGuru(terpilih) {
  const s = APP_STATE.slotDibuka;
  const mapel = qs('#slotMapel').value;
  const halangan = {}, p = pekanIni(), hari = getDayName(s.tanggal);
  const kelas = kelasObj(s.kode_kelas), lokasi = kelas ? kelas.lokasi : '', kota = kotaLokasi(lokasi), izin = izinLokasi(lokasi);
  // Yang ditulis belakangan menggantikan keterangan sebelumnya
  if (p.luarKota.some(t => t.kota === kota) && kota !== INDUK) {
    DATA.master.pengajar.filter(g => !p.luarKota.some(t => t.kota === kota && t.inisial === g.inisial && t.hari.includes(hari)))
      .forEach(g => { halangan[g.inisial] = `belum dipilih ke ${kota} pada hari ini`; });
  }
  const aturan = DATA.master.aturan, terdekat = sesiTerdekat(p.jadwal, s);
  if (aturan.kembali !== 'bebas') {
    p.jadwal.filter(j => j.kode_kelas === s.kode_kelas && j.tanggal === s.tanggal && j.sesi_ke !== s.sesi_ke && !terdekat.includes(j))
      .forEach(j => { halangan[j.inisial_pengajar] = `sudah mengajar kelas ini di sesi ${j.sesi_ke}`; });
  }
  if (aturan.berurutan !== 'bebas') terdekat.forEach(j => { halangan[j.inisial_pengajar] = `berurutan dengan sesi ${j.sesi_ke}`; });
  p.jadwal.filter(j => j.tanggal === s.tanggal && j.kode_kelas !== s.kode_kelas).forEach(j => {
    const lain = kelasObj(j.kode_kelas), kotaLain = kotaLokasi(lain && lain.lokasi);
    if (kotaLain !== kota && !(guruObj(j.inisial_pengajar) || {}).boleh_dua_kota) halangan[j.inisial_pengajar] = `mengajar di ${kotaLain} pada hari ini`;
  });
  p.jadwal.forEach(j => {
    if (j.tanggal === s.tanggal && j.sesi_ke === s.sesi_ke && j.kode_kelas !== s.kode_kelas) halangan[j.inisial_pengajar] = 'mengajar ' + j.kode_kelas;
  });
  p.luarKota.filter(t => t.hari.includes(hari) && t.kota !== kota).forEach(t => { halangan[t.inisial] = 'bertugas di ' + t.kota; });
  DATA.master.pengajar.forEach(g => {
    if (!bisaMengajar(g, hari, s.sesi_ke)) halangan[g.inisial] = 'tidak bisa mengajar pada jam ini';
    if (sedangBerhalangan(g.inisial, s.tanggal, s.sesi_ke)) halangan[g.inisial] = 'berhalangan pada tanggal ini';
    if (!bolehMasukKelas(g, s.kode_kelas)) halangan[g.inisial] = 'tidak ditugaskan di kelas ini';
    if (izin && !g[izin[0]]) halangan[g.inisial] = 'belum berizin ' + izin[1];
  });
  const opsi = g => `<option value="${esc(g.inisial)}">${esc(namaPengajar(g))}${halangan[g.inisial] ? ` (${esc(halangan[g.inisial])})` : ''}</option>`;
  const pengampu = DATA.master.pengajar.filter(g => g.daftar_mapel.includes(mapel));
  const lain = DATA.master.pengajar.filter(g => !g.daftar_mapel.includes(mapel));
  qs('#slotGuru').innerHTML = '<option value="">Pilih pengajar</option>' + (mapel
    ? (pengampu.length ? `<optgroup label="Mengampu ${esc(namaMapel(mapel))}">${pengampu.map(opsi).join('')}</optgroup>` : '') +
      (lain.length ? `<optgroup label="Tidak mengampu ${esc(namaMapel(mapel))}">${lain.map(opsi).join('')}</optgroup>` : '')
    : DATA.master.pengajar.map(opsi).join(''));
  qs('#slotGuru').value = guruObj(terpilih) ? terpilih : '';
}

function saveSlotModal(kosongkan) {
  const isi = Object.assign({ periode_minggu: APP_STATE.periodeAktif, kosongkan: kosongkan }, APP_STATE.slotDibuka, {
    kode_mapel: kosongkan ? '' : qs('#slotMapel').value,
    inisial_pengajar: kosongkan ? '' : qs('#slotGuru').value
  });
  if (!kosongkan && (!isi.kode_mapel || !isi.inisial_pengajar)) {
    qs('#slotConflictNote').textContent = 'Pilih mata pelajaran dan pengajar lebih dulu.';
    return;
  }
  slotDikirim.push(isi);
  tutupDialog();
  gambarUlang();
  const selesai = () => { slotDikirim = slotDikirim.filter(s => s !== isi); };
  ubah('apiSaveManualSlot', [isi], {
    tempat: 'matriks',
    berhasil: res => { selesai(); terimaPekan(isi.periode_minggu, res); },
    batal: selesai
  });
}

function runAutoGenerate() {
  const periode = APP_STATE.periodeAktif;
  const tombol = qs('#btnGenerate');
  if (tombol.disabled || !periode) return;
  tombol.disabled = true;
  tombol.querySelector('span').textContent = 'Menyusun…';
  qs('#panel-matriks').classList.add('menyusun');
  ubah('apiGenerateSchedule', [periode, 'Admin'], {
    tempat: 'matriks',
    sibuk: 'Menyusun jadwal…',
    berhasil: res => {
      terimaPekan(periode, res);
      pesan('matriks', res.lengkap ? 'baik' : 'info', `Pekan ${fmtPekan(periode)} selesai disusun. ${res.message}`);
    },
    aksiGagal: { label: 'Coba lagi', lakukan: runAutoGenerate }
  }).then(() => {
    tombol.disabled = false;
    tombol.querySelector('span').textContent = 'Generate Otomatis';
    qs('#panel-matriks').classList.remove('menyusun');
  });
}

// --- 2. Dashboard Ringkasan ---
function renderDashboard() {
  const p = pekanIni();
  const v = p.validasi;
  const berangkat = Array.from(new Set(p.luarKota.map(x => x.inisial)));
  const kartu = (label, nilai, catatan, gaya) =>
    `<div class="kpi-card ${gaya || ''}"><div class="kpi-label">${label}</div><div class="kpi-value">${nilai}</div><div class="kpi-note">${catatan}</div></div>`;
  qs('#dashboardKpis').innerHTML =
    kartu('Sesi terjadwal', v.totalSesi, v.totalKurang ? `${v.totalKurang} sesi belum terisi` : `untuk ${DATA.master.kelas.filter(k => !k.belum_diatur).length} kelas`) +
    kartu('Bentrok', v.totalKonflik, v.totalKonflik ? 'Perlu diperbaiki di Matriks Jadwal' : 'Tidak ada yang bertabrakan', v.totalKonflik ? 'red' : '') +
    kartu('Tugas luar kota', p.luarKota.length, !berangkat.length ? 'pada pekan ini' : berangkat.length > 4 ? berangkat.length + ' pengajar' : esc(berangkat.join(', '))) +
    kartu('Sesi diganti', DATA.riwayatPengganti.filter(r => seninDari(r.tanggal) === APP_STATE.periodeAktif).length, 'pengajar pengganti pada pekan ini');

  const beban = {};
  p.jadwal.forEach(j => { beban[j.inisial_pengajar] = (beban[j.inisial_pengajar] || 0) + 1; });
  const urut = DATA.master.pengajar.map(g => ({ g: g, sesi: beban[g.inisial] || 0 })).sort((a, b) => b.sesi - a.sesi);
  qs('#workloadChart').innerHTML = urut.length ? urut.map(({ g, sesi }) => {
    const pct = Math.min(100, Math.round((sesi / g.max_sesi_per_minggu) * 100));
    return `<div class="bar-row" title="${esc(namaPengajar(g))}: ${sesi} dari ${g.max_sesi_per_minggu} sesi">
      <strong>${esc(g.inisial)}</strong>
      <div class="bar-track"><div class="bar-fill ${pct >= 95 ? 'max' : pct >= 75 ? 'high' : ''}" style="width:${pct}%"></div></div>
      <span class="muted">${sesi}/${g.max_sesi_per_minggu}</span>
    </div>`;
  }).join('') : '<div class="muted">Belum ada data pengajar.</div>';

  qs('#logTable tbody').innerHTML = DATA.logs.length ? DATA.logs.map(l => {
    const [tgl, jam] = String(l.timestamp).split(' ');
    return `<tr>
      <td class="muted">${esc(fmtDateId(tgl))}${jam ? '<br>' + esc(jam.replace(':', '.')) : ''}</td>
      <td><span class="chip chip-teal">${esc(NAMA_AKSI[l.aksi] || l.aksi)}</span></td>
      <td>${esc(l.ringkasan_perubahan)}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="3" class="muted">Belum ada perubahan yang tercatat.</td></tr>';
}
const NAMA_AKSI = {
  GENERATE_OTOMATIS: 'Generate', EDIT_MANUAL: 'Edit slot', INVAL: 'Pengganti', TAMBAH_LUAR_KOTA: 'Luar kota', UBAH_LUAR_KOTA: 'Luar kota', ATUR_PENGAJAR_KOTA: 'Luar kota',
  HAPUS_LUAR_KOTA: 'Luar kota', TAMBAH_PENGAJAR: 'Pengajar', EDIT_PENGAJAR: 'Pengajar', TAMBAH_KELAS: 'Kelas', EDIT_KELAS: 'Kelas',
  UBAH_JAM: 'Jam sesi', TAMBAH_RUANGAN: 'Ruangan', EDIT_RUANGAN: 'Ruangan', TAMBAH_LIBUR: 'Libur', UBAH_LIBUR: 'Libur', HAPUS_LIBUR: 'Libur',
  UBAH_ATURAN: 'Aturan', ISI_SEMUA_JAM: 'Kelas', TAMBAH_HALANGAN: 'Berhalangan', UBAH_HALANGAN: 'Berhalangan', HAPUS_HALANGAN: 'Berhalangan'
};

// --- 3. Tugas Luar Kota ---
/** `hari` = hari yang biasa dipakai untuk kota itu. Hanya usulan awal saat tugas baru dibuat. */
const KOTA = {
  Sipirok: { izin: 'bisa_sipirok', chip: 'chip-teal', hari: ['Senin', 'Selasa', 'Rabu', 'Kamis'] },
  Panyabungan: { izin: 'bisa_panyabungan', chip: 'chip-amber', hari: ['Jumat', 'Sabtu'] },
  Nias: { izin: 'bisa_nias', chip: 'chip-red', hari: ['Kamis', 'Jumat', 'Sabtu'] }
};

/** Isi ulang pilihan pada select tanpa mengubah yang sedang dipilih. */
function isiSelect(sel, html) {
  const lama = sel.value;
  sel.innerHTML = html;
  if (Array.from(sel.options).some(o => o.value === lama)) sel.value = lama;
}

function renderLuarKota() {
  const p = pekanIni();
  renderRencana(p);
  qs('#lkTable tbody').innerHTML = p.luarKota.length ? p.luarKota.map(lk => {
    const g = semuaPengajar().find(x => x.inisial === lk.inisial);
    const data = `data-inisial="${esc(lk.inisial)}" data-kota="${esc(lk.kota)}"`;
    return `<tr class="${lk.dikirim ? 'dikirim' : ''}">
      <td><strong>${esc(lk.inisial)}</strong> <span class="muted">${g ? esc(g.nama_lengkap) : ''}</span></td>
      <td><span class="chip ${(KOTA[lk.kota] || {}).chip || ''}">${esc(lk.kota)}</span></td>
      <td><div class="pil-hari-baris" role="group" aria-label="Hari tugas ${esc(lk.inisial)} ke ${esc(lk.kota)}">${HARI.map(h =>
        `<button class="pil-hari" ${data} data-hari="${h}" aria-pressed="${lk.hari.includes(h)}" aria-label="${h}" ${lk.menunggu ? 'disabled' : ''}>${h.slice(0, 3)}</button>`).join('')}</div></td>
      <td class="kolom-aksi">${lk.menunggu ? '<span class="muted">Menyimpan…</span>'
        : `<button class="btn btn-outline btn-sm btn-edit-lk" ${data}>${ikon('pencil')}<span>Edit</span></button>
           <button class="btn btn-outline-danger btn-sm btn-del-lk" ${data}>Hapus</button>`}</td>
    </tr>`;
  }).join('') : `<tr><td colspan="4" class="muted">${kalimatKosong(p, 'Belum ada tugas luar kota pada pekan ini.')}</td></tr>`;
}

/** Beri tahu bila perubahan data membuat jadwal yang sudah ada menjadi bentrok. */
function kabariBentrok(tempat, periode, sebelum) {
  const kini = DATA.pekan[periode] ? DATA.pekan[periode].validasi.totalKonflik : 0;
  if (kini > sebelum) {
    pesan(tempat, 'info', `Tersimpan. Jadwal pekan ${fmtPekan(periode)} kini punya ${kini} bentrok. Jalankan Generate Otomatis di Matriks Jadwal untuk menyusun ulang.`,
      { label: 'Buka matriks', lakukan: () => switchMenu('matriks') });
  }
}

const cariTugas = d => pekanIni().luarKota.find(t => t.inisial === d.inisial && t.kota === d.kota);

/** Tugas lain milik pengajar yang sama pada hari yang sama. Teks kosong berarti tidak ada. */
function tugasTabrakan(lama, baru) {
  const lain = pekanIni().luarKota.filter(t => t.inisial === baru.inisial && !(lama && tugasSama(t, lama)));
  if (lain.some(t => t.kota === baru.kota)) return `${baru.inisial} sudah tercatat bertugas ke ${baru.kota} pada pekan ini.`;
  const penuh = baru.hari.find(h => {
    const batas = (jumlahKota(baru.kota)[h] || {}).maks, sekota = lain.filter(t => t.kota === baru.kota && t.hari.includes(h)).length;
    return batas && sekota >= batas && !(lama && lama.kota === baru.kota && lama.hari.includes(h));
  });
  if (penuh) return `Pada hari ${penuh} paling banyak ${jumlahKota(baru.kota)[penuh].maks} pengajar ke ${baru.kota}. Jumlahnya bisa diubah di menu Aturan.`;
  const tabrak = lain.find(t => t.hari.some(h => baru.hari.includes(h)));
  return tabrak ? `${baru.inisial} sudah bertugas ke ${tabrak.kota} pada hari ${sebutHari(tabrak.hari.filter(h => baru.hari.includes(h)))}.` : '';
}

/** Simpan satu tugas. `lama` kosong berarti tugas baru, `baru` kosong berarti dihapus. */
function kirimTugas(lama, baru) {
  const periode = APP_STATE.periodeAktif;
  // Ketukan beruntun pada tugas yang sama cukup dikirim sekali, dengan hari yang terakhir dipilih.
  const antre = tugasDikirim[tugasDikirim.length - 1];
  if (antre && !antre.berangkat && antre.periode === periode && lama && baru && antre.baru && tugasSama(antre.baru, lama) && tugasSama(lama, baru)) {
    antre.baru = baru;
    pesan('luarkota', '', '');
    gambarUlang();
    return;
  }
  const entri = { periode: periode, lama: lama, baru: baru, berangkat: false };
  const sebelum = pekanIni().validasi.totalKonflik;
  const selesai = () => { tugasDikirim = tugasDikirim.filter(t => t !== entri); };
  tugasDikirim.push(entri);
  gambarUlang();
  ubah(baru ? 'apiSaveLuarKota' : 'apiDeleteLuarKota', () => {
    entri.berangkat = true;
    return baru ? [Object.assign({ periode_minggu: periode, lama: lama && { inisial: lama.inisial, kota: lama.kota } }, entri.baru)] : [periode, lama.inisial, lama.kota];
  }, {
    tempat: 'luarkota',
    berhasil: res => {
      selesai();
      terimaPekan(periode, res);
      kabariBentrok('luarkota', periode, sebelum);
      if (!baru) pesan('luarkota', 'baik', `Tugas ${lama.inisial} ke ${lama.kota} dihapus.`, { label: 'Kembalikan', lakukan: () => kirimTugas(null, { inisial: lama.inisial, kota: lama.kota, hari: lama.hari }) });
    },
    batal: selesai
  });
}

function ketukHari(btn) {
  const lama = cariTugas(btn.dataset);
  if (!lama) return;
  const hari = btn.dataset.hari;
  const baru = { inisial: lama.inisial, kota: lama.kota, hari: HARI.filter(h => (h === hari ? !lama.hari.includes(h) : lama.hari.includes(h))) };
  const masalah = !baru.hari.length ? 'Tugas luar kota perlu minimal satu hari. Untuk membatalkannya, klik Hapus.' : tugasTabrakan(lama, baru);
  if (masalah) { pesan('luarkota', 'info', masalah); return; }
  kirimTugas(lama, baru);
}

/** Buka formulir tugas. Tanpa `tugas` berarti tugas baru. */
function openLkModal(tugas) {
  APP_STATE.tugasDibuka = tugas ? { inisial: tugas.inisial, kota: tugas.kota, hari: tugas.hari } : null;
  qs('#lkModalJudul').textContent = tugas ? `Edit tugas ${tugas.inisial} ke ${tugas.kota}` : 'Tambah tugas luar kota';
  qs('#lkModalMeta').textContent = 'Pekan ' + fmtPekan(APP_STATE.periodeAktif);
  qs('#lkKota').innerHTML = Object.keys(KOTA).map(k => `<option>${k}</option>`).join('');
  qs('#lkKota').value = tugas ? tugas.kota : 'Sipirok';
  qs('#lkHari').innerHTML = HARI.map(h => `<label class="pil-mapel"><input type="checkbox" value="${h}" /><span>${h}</span></label>`).join('');
  qs('#lkHari').dataset.disentuh = tugas ? '1' : '';
  qs('#lkNote').textContent = '';
  isiFormTugas(tugas ? tugas.inisial : '', tugas ? tugas.hari : null);
  bukaDialog('#lkModal');
}

/** Sesuaikan pilihan pengajar dan usulan hari dengan kota yang dipilih. Hari yang sudah diatur sendiri tidak diubah. */
function isiFormTugas(inisial, hari) {
  const kota = qs('#lkKota').value, lama = APP_STATE.tugasDibuka;
  const boleh = g => g[KOTA[kota].izin] || (lama && lama.inisial === g.inisial && lama.kota === kota);
  const opsi = g => `<option value="${esc(g.inisial)}">${esc(namaPengajar(g))}</option>`;
  const bisa = DATA.master.pengajar.filter(boleh), belum = DATA.master.pengajar.filter(g => !boleh(g));
  qs('#lkGuru').innerHTML = '<option value="">Pilih pengajar</option>' + bisa.map(opsi).join('') +
    (belum.length ? `<optgroup label="Belum diizinkan ke ${kota}" disabled>${belum.map(opsi).join('')}</optgroup>` : '');
  qs('#lkGuru').value = bisa.some(g => g.inisial === inisial) ? inisial : '';
  qs('#lkIzin').textContent = bisa.length ? '' : `Belum ada pengajar yang diizinkan ke ${kota}. Izinnya diatur di menu Pengajar.`;
  if (hari || !qs('#lkHari').dataset.disentuh) qsa('#lkHari input').forEach(i => { i.checked = (hari || KOTA[kota].hari).includes(i.value); });
}

function saveLkModal() {
  const lama = APP_STATE.tugasDibuka;
  const baru = { inisial: qs('#lkGuru').value, kota: qs('#lkKota').value, hari: qsa('#lkHari input:checked').map(i => i.value) };
  const masalah = !baru.inisial ? 'Pilih pengajar lebih dulu.' : !baru.hari.length ? 'Pilih minimal satu hari.' : tugasTabrakan(lama, baru);
  qs('#lkNote').textContent = masalah;
  if (masalah) return;
  tutupDialog();
  if (!lama || !tugasSama(lama, baru) || lama.hari.join() !== baru.hari.join()) kirimTugas(lama, baru);
}

// --- 3b. Pengajar ke Sipirok dan Panyabungan ---
const KOTA_BERKELAS = Array.from(new Set(Object.values(LOKASI_LUAR).map(l => l.kota)));
/** Ringkasan satu kota dari server: { kota, ada, kelas: { Senin: 9 }, jumlah: { Senin: { butuh, maks } }, perlu, muat, jamKosong }. Kosong bila datanya belum sampai. */
const ringkasanKota = kota => (pekanIni().validasi.rencanaKota || []).find(r => r.kota === kota);
/** Jumlah pengajar ke satu kota pada tiap hari yang ada kelasnya: { Senin: { butuh, maks } }. */
const jumlahKota = kota => (ringkasanKota(kota) || { jumlah: {} }).jumlah;
/** Hari yang nama terpilihnya masih kurang dari yang dibutuhkan: ['Senin (4 dari 6)']. */
const hariKurang = (kota, tugas) => HARI.map(h => [h, jumlahKota(kota)[h], tugas.filter(t => t.hari.includes(h)).length])
  .filter(([, butuh, ada]) => butuh && ada < butuh.butuh).map(([h, butuh, ada]) => `${h} (${ada} dari ${butuh.butuh})`);
const batasLuar = g => Math.min(g.max_sesi_per_hari, g.max_sesi_luar_kota || g.max_sesi_per_hari);
const berizin = kota => DATA.master.pengajar.filter(g => g[KOTA[kota].izin]);
/** Peringatan bila nama yang dipilih belum cukup. Teks kosong berarti cukup. */
const kurangPengajar = (r, tugas) => {
  const hari = hariKurang(r.kota, tugas);
  return [
    hari.length ? `Pengajar yang dipilih ke ${r.kota} masih kurang pada hari ${sebutDaftar(hari)}.` : '',
    r.muat < r.perlu ? `${hari.length ? 'Nama itu' : `Pengajar yang dipilih ke ${r.kota}`} baru cukup untuk ${r.muat} dari ${r.perlu} sesi.` : ''
  ].filter(Boolean).join(' ');
};
const tanpaDaftar = kota => `Generate memilih sendiri dari ${berizin(kota).length} pengajar yang berizin.`;

function renderRencana(p) {
  const mengajar = {}, terjadwal = new Set(); // mengajar: 'Sipirok|Senin' -> { RM: { sesi: 3, materi: ['PU'] } }
  p.jadwal.filter(j => j.inisial_pengajar).forEach(j => {
    const kota = kotaLokasi((kelasObj(j.kode_kelas) || {}).lokasi), kunci = kota + '|' + getDayName(j.tanggal);
    const hariItu = mengajar[kunci] = mengajar[kunci] || {};
    const m = hariItu[j.inisial_pengajar] = hariItu[j.inisial_pengajar] || { sesi: 0, materi: [] };
    m.sesi++;
    if (!m.materi.includes(j.kode_mapel)) m.materi.push(j.kode_mapel);
    terjadwal.add(kota);
  });
  qs('#rencanaKota').innerHTML = KOTA_BERKELAS.map(kota => {
    const tugasnya = (h, i) => (mengajar[kota + '|' + h] || {})[i];
    const menganggur = (h, i) => terjadwal.has(kota) && !tugasnya(h, i);
    const r = ringkasanKota(kota), tugas = p.luarKota.filter(t => t.kota === kota), mengirim = tugas.some(t => t.dikirim);
    const jumlah = jumlahKota(kota), hari = HARI.filter(h => jumlah[h] || tugas.some(t => t.hari.includes(h)));
    const namaHari = h => (tugas.length ? tugas.filter(t => t.hari.includes(h)).map(t => t.inisial) : Object.keys(mengajar[kota + '|' + h] || {})).sort();
    const banyakMateri = hari.reduce((n, h) => n.concat(namaHari(h).filter(i => tugasnya(h, i) && tugasnya(h, i).materi.length > 1).map(i => `${i} pada hari ${h}`)), []);
    const kosong = p.validasi.kekurangan.filter(k => kotaLokasi((kelasObj(k.kode_kelas) || {}).lokasi) === kota).reduce((n, k) => n + k.target - k.terjadwal, 0);
    const keterangan = !r || mengirim ? '<p class="muted">Menghitung…</p>'
      : !r.perlu ? `<p class="muted">Kelas di ${kota} belum punya hari, jam, dan materi. <a href="#kurikulum">Isi di menu Kelas</a></p>`
      : !tugas.length ? `<p class="muted">Belum ada nama yang dipilih. ${tanpaDaftar(kota)}${terjadwal.has(kota) ? ' Nama di bawah ini hasil pilihannya.' : ''}</p>`
      : kurangPengajar(r, tugas) && (kosong || !terjadwal.has(kota)) ? `<p class="catatan-lokasi">${kurangPengajar(r, tugas)} Tambah pengajar atau harinya supaya tidak ada sesi yang kosong.</p>`
      : terjadwal.has(kota) && kosong ? `<p class="catatan-lokasi">${kosong} sesi di ${kota} belum terisi. Sebab dan sarannya ada di <a href="#matriks">Matriks Jadwal</a>.</p>`
      : `<p class="muted">${terjadwal.has(kota) ? `Semua ${r.perlu} sesi sudah terisi.` : `Perkiraan: nama yang dipilih cukup untuk ${r.perlu} sesi.`}</p>`;
    return `<section class="rencana">
      <div class="rencana-kepala"><h3>${kota}</h3><div><button class="btn btn-outline btn-sm btn-jumlah" data-kota="${kota}" aria-label="Jumlah pengajar ke ${kota}">Jumlah</button><button class="btn btn-outline btn-sm btn-rencana" data-kota="${kota}">${ikon('pencil')}<span>Pilih Pengajar</span></button></div></div>
      ${keterangan}
      ${r && r.jamKosong ? `<p class="muted">${r.jamKosong} jam masuk kelas di ${kota} tidak dipakai, karena sesi per pekan kelasnya lebih sedikit. <button type="button" class="tombol-teks btn-isi-jam" data-kota="${kota}">Isi semua jam</button></p>` : ''}
      ${hari.length ? `<dl class="rencana-hari${terjadwal.has(kota) ? ' lebar' : ''}">${hari.map(h => {
        const nama = namaHari(h);
        const j = jumlah[h];
        return `<div><dt>${h} <span class="${j && tugas.length && nama.length < j.butuh ? 'kurang' : ''}">${j ? `${nama.length} dari ${j.butuh}${j.maks > j.butuh ? `, maks. ${j.maks}` : ''}` : `${nama.length} pengajar`}</span></dt><dd class="${terjadwal.has(kota) ? 'rencana-materi' : ''}">${nama.map(i => {
          const chip = `<span class="chip ${menganggur(h, i) ? 'chip-tepi' : KOTA[kota].chip}">${esc(i)}</span>`, t = tugasnya(h, i);
          return terjadwal.has(kota) ? `<div>${chip}<small>${t ? `${esc(sebutDaftar(t.materi.map(namaMapel)))}, <span>${t.sesi} sesi</span>` : 'tidak mengajar'}</small></div>` : chip;
        }).join('') || '<span class="muted">kosong</span>'}</dd></div>`;
      }).join('')}</dl>` : ''}
      ${banyakMateri.length ? `<p class="muted">Lebih dari satu materi dalam sehari: ${esc(sebutDaftar(banyakMateri))}. Generate melakukannya hanya bila satu materi tidak cukup untuk mengisi sesinya.</p>` : ''}
      ${tugas.some(t => t.hari.some(h => menganggur(h, t.inisial))) ? '<p class="muted">Nama tanpa warna tidak mendapat sesi pada hari itu. Lepaskan harinya bila pengajar itu ingin dipakai di kota lain.</p>' : ''}
    </section>`;
  }).join('');
}

/** Di atas matriks: beri tahu sebelum Generate bila nama yang dipilih belum cukup, atau belum ada yang dipilih sama sekali. */
function gambarPeringatanRencana(p) {
  const kotaKelas = {};
  DATA.master.kelas.forEach(k => { kotaKelas[k.kode_kelas] = kotaLokasi(k.lokasi); });
  const baris = (p.validasi.rencanaKota || []).filter(r => r.perlu).map(r => {
    const kosong = p.validasi.kekurangan.some(k => kotaKelas[k.kode_kelas] === r.kota);
    const teks = r.ada ? (kosong ? kurangPengajar(r, p.luarKota.filter(t => t.kota === r.kota)) : '')
      : p.jadwal.some(j => kotaKelas[j.kode_kelas] === r.kota) ? '' : `Pengajar ke ${r.kota} belum dipilih, jadi ${tanpaDaftar(r.kota)}`;
    return teks && `${esc(teks)} <button type="button" class="tombol-teks btn-rencana" data-kota="${r.kota}">Pilih pengajar</button>`;
  }).filter(Boolean).map(b => `<div>${b}</div>`);
  qs('#rencanaKurang').hidden = !baris.length || !p.ada || p.luarKota.some(t => t.dikirim);
  qs('#rencanaKurang').innerHTML = baris.join('');
}

/** Buka daftar nama untuk satu kota. `isian` = pilihan yang gagal disimpan. */
function openRencanaModal(kota, isian) {
  const p = pekanIni(), tugas = isian || p.luarKota.filter(t => t.kota === kota);
  const masuk = jumlahKota(kota);
  let hari = HARI.filter(h => masuk[h] || tugas.some(t => t.hari.includes(h)));
  if (!hari.length) hari = KOTA[kota].hari;
  const kelas = DATA.master.kelas.filter(k => kotaLokasi(k.lokasi) === kota);
  const materi = g => g.daftar_mapel.filter(m => DATA.master.kurikulum.some(k => k.kode_mapel === m && bolehMasukKelas(g, k.kode_kelas) && kelas.some(x => x.kode_kelas === k.kode_kelas)));
  const bisaHari = (g, h) => {
    const tanggal = addDaysIso(APP_STATE.periodeAktif, HARI.indexOf(h));
    return !p.luarKota.some(t => t.inisial === g.inisial && t.kota !== kota && t.hari.includes(h)) &&
      [1, 2, 3].some(s => bisaMengajar(g, h, s) && !sedangBerhalangan(g.inisial, tanggal, s));
  };
  const baris = g => {
    const milik = tugas.find(t => t.inisial === g.inisial), ajar = materi(g).map(namaMapel);
    return `<div class="rencana-baris" data-inisial="${esc(g.inisial)}">
      <button type="button" class="rencana-nama"><strong>${esc(g.inisial)}</strong> ${esc(g.nama_lengkap)}<small>${
        ajar.length ? esc(ajar.join(', ')) : `Tidak mengampu materi kelas di ${kota}`}. ${
          g.utama_sesi_luar_kota && g.utama_sesi_luar_kota < batasLuar(g) ? `Diutamakan ${g.utama_sesi_luar_kota} sesi sehari, paling banyak ${batasLuar(g)}` : `Paling banyak ${batasLuar(g)} sesi sehari`}.</small></button>
      <div class="rencana-pilih">${hari.map(h => {
        const pilih = !!milik && milik.hari.includes(h);
        return `<label class="pil-mapel"><input type="checkbox" value="${h}" aria-label="${esc(g.inisial)} hari ${h}" ${pilih ? 'checked' : ''} ${pilih || bisaHari(g, h) ? '' : 'data-tidak-bisa disabled'} /><span>${h.slice(0, 3)}</span></label>`;
      }).join('')}</div>
    </div>`;
  };
  const punyaIzin = g => g[KOTA[kota].izin] || tugas.some(t => t.inisial === g.inisial);
  const urut = daftar => daftar.slice().sort((a, b) => !materi(a).length - !materi(b).length);
  const bisa = urut(DATA.master.pengajar.filter(punyaIzin)), belum = urut(DATA.master.pengajar.filter(g => !punyaIzin(g)));
  APP_STATE.rencanaDibuka = kota;
  qs('#rencanaJudul').textContent = 'Pengajar ke ' + kota;
  qs('#rencanaMeta').textContent = 'Pekan ' + fmtPekan(APP_STATE.periodeAktif);
  qs('#rencanaIsi').style.setProperty('--kolom', hari.length);
  qs('#rencanaIsi').innerHTML = `<div class="rencana-baris rencana-jumlah"><span></span><div class="rencana-pilih">${hari.map(h => `<span data-hari="${h}"></span>`).join('')}</div></div>
    ${bisa.map(baris).join('') || `<p class="muted">Belum ada pengajar yang berizin ke ${kota}.</p>`}
    ${belum.length ? `<details ${bisa.length ? '' : 'open'}><summary>${belum.length} pengajar belum berizin ke ${kota}</summary><p class="catatan muted">Bila dipilih, izinnya ikut dinyalakan.</p>${belum.map(baris).join('')}</details>` : ''}`;
  qs('#btnSalinRencana').disabled = false;
  hitungRencana();
  bukaDialog('#rencanaModal');
}

/** Hitung pengajar tiap hari. Hari yang sudah mencapai jumlah paling banyak tidak bisa ditambah lagi. */
function hitungRencana() {
  const batas = jumlahKota(APP_STATE.rencanaDibuka);
  qsa('#rencanaIsi [data-hari]').forEach(el => {
    const h = el.dataset.hari, kotak = qsa(`#rencanaIsi input[value="${h}"]`), jumlah = kotak.filter(i => i.checked).length;
    const { butuh, maks } = batas[h] || { butuh: 0, maks: Infinity };
    el.innerHTML = `${h.slice(0, 3)}<b>${jumlah}${butuh ? '/' + butuh : ''}</b>${maks > butuh && butuh ? `maks. ${maks}` : ''}`;
    el.classList.toggle('kurang', jumlah < butuh);
    kotak.forEach(i => { i.disabled = !i.checked && (i.dataset.tidakBisa !== undefined || jumlah >= maks); });
  });
  const dipilih = bacaRencana(), kurang = hariKurang(APP_STATE.rencanaDibuka, dipilih);
  qs('#rencanaNote').textContent = dipilih.length ? `${dipilih.length} pengajar dipilih.${kurang.length ? ` Masih kurang pada hari ${sebutDaftar(kurang)}.` : ' Jumlahnya sudah cukup.'}` : `Belum ada yang dipilih. ${tanpaDaftar(APP_STATE.rencanaDibuka)}`;
}
const bacaRencana = () => qsa('#rencanaIsi [data-inisial]').map(b => ({
  inisial: b.dataset.inisial, hari: Array.from(b.querySelectorAll('input:checked'), i => i.value)
})).filter(t => t.hari.length);

/** Ketuk nama: pilih semua hari yang masih bisa, atau lepaskan semuanya bila sudah terpilih. */
function ketukNamaRencana(nama) {
  const kotak = Array.from(nama.closest('.rencana-baris').querySelectorAll('input:not(:disabled)'));
  const semua = kotak.every(i => i.checked);
  kotak.forEach(i => { i.checked = !semua; });
  hitungRencana();
}

async function salinRencanaLalu() {
  const kota = APP_STATE.rencanaDibuka, lalu = addDaysIso(APP_STATE.periodeAktif, -7), tombol = qs('#btnSalinRencana');
  tombol.disabled = true;
  try {
    if (!DATA.pekan[lalu]) {
      qs('#rencanaNote').textContent = 'Mengambil pekan lalu…';
      terimaPekan(lalu, await minta('apiGetBootstrapData', [lalu]));
    }
    if (APP_STATE.rencanaDibuka !== kota || !qs('#rencanaModal').classList.contains('open')) return;
    const asal = DATA.pekan[lalu].luarKota.filter(t => t.kota === kota);
    if (asal.length) {
      qsa('#rencanaIsi input').forEach(i => { i.checked = false; });
      hitungRencana();
      asal.forEach(t => t.hari.forEach(h => {
        const i = qsa(`#rencanaIsi [data-inisial] input[value="${h}"]`).find(x => x.closest('[data-inisial]').dataset.inisial === t.inisial);
        if (i && !i.disabled) { i.checked = true; hitungRencana(); }
      }));
    } else {
      hitungRencana();
      qs('#rencanaNote').textContent = `Pekan lalu belum ada nama yang dipilih ke ${kota}.`;
    }
  } catch (err) {
    qs('#rencanaNote').textContent = kalimatGalat(err);
  } finally {
    tombol.disabled = false;
  }
}

function simpanRencana() {
  const kota = APP_STATE.rencanaDibuka, periode = APP_STATE.periodeAktif, pengajar = bacaRencana(), tempat = APP_STATE.menu;
  const sebut = daftar => daftar.map(t => t.inisial + t.hari.join()).sort().join(';');
  tutupDialog();
  if (sebut(pengajar) === sebut(pekanIni().luarKota.filter(t => t.kota === kota))) return;
  const entri = { periode: periode, rencana: { kota: kota, pengajar: pengajar } };
  const sebelum = pekanIni().validasi.totalKonflik;
  const selesai = () => { tugasDikirim = tugasDikirim.filter(t => t !== entri); };
  tugasDikirim.push(entri);
  gambarUlang();
  ubah('apiSaveRencanaKota', [{ periode_minggu: periode, kota: kota, pengajar: pengajar }], {
    tempat: tempat,
    berhasil: res => { selesai(); terimaMaster(res); terimaPekan(periode, res); kabariBentrok(tempat, periode, sebelum); },
    batal: selesai,
    aksiGagal: { label: 'Buka daftarnya lagi', lakukan: () => { if (APP_STATE.periodeAktif !== periode) muatPekan(periode); openRencanaModal(kota, pengajar); } }
  });
}

// --- 4. Pengajar Pengganti (Inval) ---
const PETUNJUK_INVAL = '<p class="muted">Pilih tanggal dan pengajar yang tidak masuk, lalu klik <strong>Cari Kandidat Pengganti</strong>.</p>';

function renderPengganti() {
  isiSelect(qs('#invalGuru'), DATA.master.pengajar.map(g => `<option value="${esc(g.inisial)}">${esc(namaPengajar(g))}</option>`).join(''));
  qs('#invalTanggal').min = APP_STATE.periodeAktif;
  qs('#invalTanggal').max = addDaysIso(APP_STATE.periodeAktif, 5);
  if (!qs('#invalTanggal').value) qs('#invalTanggal').value = APP_STATE.periodeAktif;
  if (!qs('#invalResultBox').children.length) qs('#invalResultBox').innerHTML = PETUNJUK_INVAL;

  qs('#invalHistoryTable tbody').innerHTML = DATA.riwayatPengganti.length ? DATA.riwayatPengganti.map(r => `<tr>
      <td>${esc(fmtDateId(r.tanggal))}</td>
      <td><strong>${esc(r.kode_kelas)}</strong>, sesi ${esc(r.sesi_ke)}</td>
      <td>${esc(namaMapel(r.mapel_awal))} (${esc(r.inisial_awal)})</td>
      <td><strong>${esc(namaMapel(r.mapel_baru))} (${esc(r.inisial_pengganti)})</strong></td>
      <td><span class="chip ${r.tipe === 'GANTI_GURU' ? 'chip-green' : 'chip-amber'}">${r.tipe === 'GANTI_GURU' ? 'Ganti pengajar' : 'Tukar materi'}</span></td>
      <td class="muted">${esc(r.alasan)}</td>
    </tr>`).join('') : '<tr><td colspan="6" class="muted">Belum ada riwayat penggantian pengajar.</td></tr>';
}

async function searchSubstitutes() {
  const tanggal = qs('#invalTanggal').value, inisial = qs('#invalGuru').value;
  pesan('pengganti', '', '');
  if (!tanggal || !inisial) { pesan('pengganti', 'gagal', 'Pilih tanggal dan pengajar lebih dulu.'); return; }
  if (seninDari(tanggal) !== APP_STATE.periodeAktif) {
    pesan('pengganti', 'gagal', `${fmtDateId(tanggal)} di luar pekan yang sedang dibuka.`, { label: 'Buka pekan itu', lakukan: () => { muatPekan(seninDari(tanggal)); qs('#invalTanggal').value = tanggal; } });
    return;
  }
  // Sesi yang terdampak sudah diketahui dari jadwal di layar, jadi langsung ditampilkan. Kandidatnya menyusul dari server.
  const terdampak = pekanIni().jadwal.filter(j => j.tanggal === tanggal && j.inisial_pengajar === inisial).sort((a, b) => a.sesi_ke - b.sesi_ke);
  gambarHasilInval(tanggal, inisial, terdampak.map(s => ({ slot: s })));
  if (!terdampak.length) return;
  const tombol = qs('#btnCariInval');
  tombol.disabled = true;
  KEADAAN.mengambil++;
  perbaruiStatus();
  try {
    await ekorAntrean;
    const res = await minta('apiFindSubstitutes', [tanggal, inisial, APP_STATE.periodeAktif]);
    gambarHasilInval(tanggal, inisial, res.results);
  } catch (err) {
    if (APP_STATE.kodeAkses) {
      qs('#invalResultBox').innerHTML = PETUNJUK_INVAL;
      pesan('pengganti', 'gagal', kalimatGalat(err), { label: 'Coba lagi', lakukan: searchSubstitutes });
    }
  } finally {
    KEADAAN.mengambil--;
    tombol.disabled = false;
    perbaruiStatus();
  }
}

/** `results` tanpa `candidates` berarti kandidatnya masih dicari. */
function gambarHasilInval(tanggal, inisial, results) {
  const kotak = qs('#invalResultBox');
  if (!results.length) {
    kotak.innerHTML = `<p class="muted"><strong>${esc(inisial)}</strong> tidak punya sesi yang perlu diganti pada ${esc(getDayName(tanggal))}, ${esc(fmtDateId(tanggal))}.</p>`;
    return;
  }
  const tombol = (s, mapel, guru, label, gaya) => `<button class="btn ${gaya} btn-sm btn-apply-inval" data-tgl="${esc(s.tanggal)}" data-sesi="${esc(s.sesi_ke)}"
    data-kelas="${esc(s.kode_kelas)}" data-mapel="${esc(mapel)}" data-guru-baru="${esc(guru)}" data-guru-awal="${esc(inisial)}">${label}</button>`;
  kotak.innerHTML = results.map(({ slot: s, candidates, swapOptions }) => {
    let isi = '<p class="muted mencari">Mencari kandidat…</p>';
    if (candidates) {
      isi = candidates.length ? candidates.map(c => `<div class="sub-cand">
          <span><strong>${esc(c.inisial)}</strong> ${esc(c.nama_lengkap)} <span class="muted">${esc(c.beban_minggu)} sesi pekan ini${c.kembali ? ', sudah mengajar kelas ini pada hari itu' : ''}</span></span>
          ${tombol(s, s.kode_mapel, c.inisial, 'Pilih', 'btn-primary')}
        </div>`).join('') : '<p class="muted">Tidak ada pengampu materi ini yang bebas pada sesi tersebut.</p>';
      if (swapOptions.length) {
        isi += `<div class="field-label opsi-tukar">Atau tukar materinya</div>` + swapOptions.map(o => `<div class="sub-cand">
          <span><strong>${esc(namaMapel(o.kode_mapel))}</strong> oleh <strong>${esc(o.inisial)}</strong> <span class="muted">${esc(o.beban)} sesi pekan ini</span></span>
          ${tombol(s, o.kode_mapel, o.inisial, 'Tukar', 'btn-outline')}
        </div>`).join('');
      }
    }
    return `<div class="sub-card">
      <div class="sub-judul"><strong>${esc(s.kode_kelas)}, sesi ${esc(s.sesi_ke)}</strong> <span class="muted">ruang ${esc(s.ruangan || '-')}</span> <span class="chip chip-red">${esc(namaMapel(s.kode_mapel))}</span></div>
      ${isi}
    </div>`;
  }).join('');
}

function applySubstitute(btn) {
  const ds = Object.assign({}, btn.dataset);
  const alasan = qs('#invalAlasan').value.trim() || 'Berhalangan hadir';
  const periode = APP_STATE.periodeAktif;
  qsa('.btn-apply-inval').forEach(b => { b.disabled = true; });
  btn.textContent = 'Menyimpan…';
  ubah('apiApplySubstitute', [{
    periode_minggu: periode, tanggal: ds.tgl, sesi_ke: Number(ds.sesi), kode_kelas: ds.kelas,
    mapel_baru: ds.mapel, inisial_awal: ds.guruAwal, inisial_pengganti: ds.guruBaru, alasan: alasan
  }], {
    tempat: 'pengganti',
    berhasil: res => {
      terimaPekan(periode, res);
      DATA.riwayatPengganti = res.riwayatPengganti || [];
      gambarHasilInval(ds.tgl, ds.guruAwal, (res.pencarian && res.pencarian.results) || []);
      pesan('pengganti', 'baik', `${ds.guruBaru} menggantikan ${ds.guruAwal} di ${ds.kelas} sesi ${ds.sesi}. Teks WhatsApp-nya sudah siap disalin.`);
      qs('#waInvalBox').textContent = [
        '*PEMBARUAN JADWAL KBM (INVAL) — SSC PADANGSIDIMPUAN*',
        `Hari/Tgl : ${getDayName(ds.tgl)}, ${fmtDateId(ds.tgl)}`,
        `Kelas    : ${ds.kelas} · Sesi ${ds.sesi}`,
        `Mapel    : ${mapelLabel(ds.mapel)}`,
        `Pengganti: ${ds.guruBaru} (menggantikan ${ds.guruAwal})`,
        `Catatan  : ${alasan}`,
        '',
        'Mohon pengajar dan admin grup terkait menyesuaikan. Terima kasih.'
      ].join('\n');
    },
    aksiGagal: { label: 'Cari ulang kandidat', lakukan: searchSubstitutes }
  });
}

// --- 5. Master Pengajar ---
const IZIN = [['bisa_sipirok', 'Sipirok', '#tSipirok'], ['bisa_panyabungan', 'Panyabungan', '#tPanya'], ['bisa_nias', 'Nias', '#tNias'], ['boleh_nurul_ilmi', 'SMAS NI', '#tNi']];

/** "Senin, Kamis mulai 15.15" lalu "Selasa mulai 17.00". Hari yang jamnya sama disebut bersama. */
function sebutJamMengajar(g) {
  const grup = {};
  hariMengajar(g).forEach(h => {
    const ada = [1, 2, 3].filter(s => jamSesi(h, s, 'pengajar'));
    const bisa = ada.filter(s => bisaMengajar(g, h, s));
    if (!bisa.length) return;
    const sampaiAkhir = bisa.length === ada.length - ada.indexOf(bisa[0]);
    const jam = sampaiAkhir ? 'mulai ' + jamSesi(h, bisa[0], 'pengajar').split('–')[0] : 'sesi ' + sebutDaftar(bisa.map(String)) + ' saja';
    (grup[jam] = grup[jam] || []).push(h);
  });
  return Object.keys(grup).map(jam => `${sebutHari(grup[jam])} ${jam}`);
}

function renderTeachers() {
  renderHalangan();
  const halangan = kelompokHalangan().filter(r => !halanganLewat(r));
  const tanggalHalangan = g => {
    const milik = halangan.filter(r => r.inisial === g.inisial).map(r => sebutTanggalHalangan(r) + (r.sesi.length ? ' ' + sebutSesiHalangan(r) : ''));
    return milik.slice(0, 2).join('; ') + (milik.length > 2 ? `; dan ${milik.length - 2} lagi` : '');
  };
  qs('#teacherTable tbody').innerHTML = semuaPengajar().map(g => `
    <tr class="${g.status_aktif ? '' : 'nonaktif'}${g.dikirim ? ' dikirim' : ''}">
      <td data-l="Inisial"><strong>${esc(g.inisial)}</strong></td>
      <td data-l="Nama">${g.nama_lengkap ? esc(g.nama_lengkap) : '<span class="muted">belum diisi</span>'}${g.status_aktif ? '' : ' <span class="chip">Nonaktif</span>'}</td>
      <td data-l="Mapel">${esc(g.daftar_mapel.map(namaMapel).join(', ')) || '<span class="chip chip-amber">belum diisi</span>'}<div class="kelas-diajar"><strong>Kelas:</strong> ${esc(kelasDiajar(g).join(', ')) || 'semua'}</div><div class="kelas-diajar"><strong>Jam:</strong> ${esc(sebutJamMengajar(g).join('; ')) || 'semua hari dan jam'}</div>${g.boleh_dua_kota ? '<div class="kelas-diajar"><strong>Kota:</strong> boleh lebih dari satu dalam sehari</div>' : ''}${
        tanggalHalangan(g) ? `<div class="kelas-diajar"><strong>Berhalangan:</strong> ${esc(tanggalHalangan(g))}</div>` : ''}</td>
      ${IZIN.map(([kolom, label]) => `<td data-l="${label}"><label class="switch"><input type="checkbox" class="t-flag" data-inisial="${esc(g.inisial)}" data-field="${kolom}"
        aria-label="Izin ${label} untuk ${esc(g.inisial)}" ${g[kolom] ? 'checked' : ''} ${g.dikirim ? 'disabled' : ''} /><span class="slider"></span></label></td>`).join('')}
      <td data-l="Batas sesi">${esc(g.max_sesi_per_hari)}/hari, ${esc(g.max_sesi_per_minggu)}/minggu${batasLuar(g) < g.max_sesi_per_hari ? `<div class="kelas-diajar">Sipirok dan Panyabungan ${batasLuar(g)}/hari</div>` : ''}</td>
      <td class="kolom-aksi"><button class="btn btn-outline btn-sm btn-edit-guru" data-inisial="${esc(g.inisial)}" ${g.dikirim ? 'disabled' : ''}>${ikon('pencil')}<span>${g.dikirim ? 'Menyimpan…' : 'Edit'}</span></button></td>
    </tr>`).join('') || '<tr><td colspan="9" class="muted">Belum ada pengajar.</td></tr>';
}

function ubahIzin(cb) {
  const { inisial, field } = cb.dataset;
  const nilai = cb.checked, periode = APP_STATE.periodeAktif;
  const g = semuaPengajar().find(x => x.inisial === inisial);
  const sebelum = pekanIni().validasi.totalKonflik;
  g[field] = nilai;
  ubah('apiToggleTeacherFlag', [inisial, field, nilai, periode], {
    tempat: 'pengajar',
    berhasil: res => { terimaPekan(periode, res); kabariBentrok('pengajar', periode, sebelum); },
    batal: () => { const kini = semuaPengajar().find(x => x.inisial === inisial); if (kini) kini[field] = !nilai; }
  });
}

/** Buka formulir pengajar. Tanpa inisial berarti pengajar baru. `isian` = ketikan yang gagal disimpan. */
function openTeacherModal(inisial, isian) {
  const lama = inisial ? semuaPengajar().find(g => g.inisial === inisial) : null;
  const g = isian || lama || { inisial: '', nama_lengkap: '', daftar_mapel: [], kelas_diajar: [], hari_mengajar: [], sesi_mengajar: {}, max_sesi_per_hari: 3, max_sesi_per_minggu: 12, status_aktif: true };
  APP_STATE.pengajarDibuka = lama ? lama.inisial : '';
  qs('#teacherModalJudul').textContent = lama ? `Edit pengajar ${lama.inisial}` : 'Tambah pengajar';
  qs('#tInisial').value = g.inisial;
  qs('#tNama').value = g.nama_lengkap;
  qs('#tMaxHari').value = g.max_sesi_per_hari;
  qs('#tMaxMinggu').value = g.max_sesi_per_minggu;
  qs('#tMaxLuar').value = g.max_sesi_luar_kota || 0;
  qs('#tUtama').value = g.utama_sesi_luar_kota || 0;
  IZIN.forEach(([kolom, , id]) => { qs(id).checked = !!g[kolom]; });
  qs('#tDuaKota').checked = !!g.boleh_dua_kota;
  qs('#tAktif').checked = g.status_aktif;
  qs('#tAktifBaris').hidden = !lama;
  qs('#teacherNote').textContent = '';
  periksaInisial();

  gambarPilihanMapel(qs('#tMapel'), g.daftar_mapel);
  gambarPilihanKelas(kelasDiajar(g));
  qs(hariMengajar(g).length ? '#tJamTertentu' : '#tJamSemua').checked = true;
  gambarKisiJam('#tJam', '', 'pengajar', (h, sesi) => bisaMengajar(g, h, sesi));
  aturJamMengajar();
  bukaDialog('#teacherModal');
}

/** Pilihan kelas untuk satu pengajar, dikelompokkan menurut lokasi. Kelas nonaktif hanya tampil bila sudah tercatat untuk pengajar itu. */
function gambarPilihanKelas(terpilih) {
  qs(terpilih.length ? '#tKelasTertentu' : '#tKelasSemua').checked = true;
  const semua = semuaKelas().filter(k => k.aktif || terpilih.includes(k.kode_kelas));
  qs('#tKelas').innerHTML = SEMUA_LOKASI.map(l => [l, kelasDi(semua, l)]).filter(([, isi]) => isi.length).map(([l, isi]) =>
    `<div class="kelompok-mapel"><span class="muted">${esc(l)}</span><div>${isi.map(k => {
      const izin = izinLokasi(k.lokasi);
      return `<label class="pil-mapel"><input type="checkbox" value="${esc(k.kode_kelas)}" data-izin="${izin ? izin[2] : ''}" ${terpilih.includes(k.kode_kelas) ? 'checked' : ''} /><span>${esc(k.kode_kelas)}</span></label>`;
    }).join('')}</div></div>`).join('');
  aturPilihanKelas();
}
/** Kelas di SMAS NI, Sipirok, dan Panyabungan baru bisa dipilih bila izin lokasinya menyala. */
function aturPilihanKelas() {
  qs('#tLuarBaris').hidden = qs('#tUtamaBaris').hidden = !qs('#tSipirok').checked && !qs('#tPanya').checked;
  qs('#tKelasBaris').hidden = !qs('#tKelasTertentu').checked;
  const kurang = new Set();
  qsa('#tKelas input').forEach(i => {
    i.disabled = !!i.dataset.izin && !qs(i.dataset.izin).checked;
    if (i.disabled) kurang.add(IZIN.find(x => x[2] === i.dataset.izin)[1]);
  });
  qs('#tKelasNi').textContent = kurang.size ? `Kelas bergaris putus-putus perlu izin ${sebutDaftar(Array.from(kurang))}.` : '';
  const bisa = qsa('#tKelas input:not(:disabled)');
  qs('#btnSemuaKelas').textContent = bisa.every(i => i.checked) ? 'Kosongkan' : 'Centang semua';
  qs('#tKelasJumlah').textContent = qs('#tKelasTertentu').checked ? `${bisa.filter(i => i.checked).length} dipilih` : '';
}
function centangSemuaKelas() {
  const bisa = qsa('#tKelas input:not(:disabled)');
  const semua = bisa.every(i => i.checked);
  bisa.forEach(i => { i.checked = !semua; });
  aturPilihanKelas();
}

/** Tampilkan tabel jam mengajar bila perlu, dan sebutkan hasilnya dengan kata-kata. */
function aturJamMengajar() {
  const tertentu = qs('#tJamTertentu').checked;
  qs('#tJamBaris').hidden = !tertentu;
  const pilihan = bacaKisiJam('#tJam', '');
  qs('#tJamRingkas').textContent = !pilihan.hari.length ? 'Belum ada jam yang dipilih.'
    : 'Bisa mengajar ' + sebutJamMengajar({ hari_mengajar: pilihan.hari, sesi_mengajar: pilihan.sebagian }).join('; ') + '.';
}

/** Pilihan materi yang dikelompokkan menurut rumpun. Kode yang tercatat di sheet tetapi tidak ada di MST_MAPEL tetap ditampilkan. */
function gambarPilihanMapel(wadah, terpilih, tambahan) {
  const dikenal = DATA.master.mapel.concat(tambahan || []);
  const daftar = dikenal.concat(terpilih.filter(k => !dikenal.some(m => m.kode_mapel === k)).map(k => ({ kode_mapel: k, nama_mapel: k, kategori: 'Tidak ada di MST_MAPEL' })));
  const rumpun = m => m.kategori || 'Lainnya';
  wadah.innerHTML = Array.from(new Set(daftar.map(rumpun))).map(r => `<div class="kelompok-mapel"><span class="muted">${esc(r)}</span><div>${
    daftar.filter(m => rumpun(m) === r).map(m => `<label class="pil-mapel"><input type="checkbox" value="${esc(m.kode_mapel)}" ${
      terpilih.includes(m.kode_mapel) ? 'checked' : ''} /><span>${esc(m.nama_mapel)}</span></label>`).join('')}</div></div>`).join('');
}

function periksaInisial() {
  const lama = APP_STATE.pengajarDibuka;
  qs('#tInisialCatatan').hidden = !lama || qs('#tInisial').value.trim().toUpperCase() === lama.toUpperCase();
}

function saveTeacher() {
  const lama = APP_STATE.pengajarDibuka, periode = APP_STATE.periodeAktif;
  const isi = {
    inisial_lama: lama,
    inisial: qs('#tInisial').value.trim().toUpperCase(),
    nama_lengkap: qs('#tNama').value.trim(),
    daftar_mapel: qsa('#tMapel input:checked').map(i => i.value),
    kelas_diajar: qs('#tKelasTertentu').checked ? qsa('#tKelas input:checked:not(:disabled)').map(i => i.value) : [],
    hari_mengajar: [],
    sesi_mengajar: {},
    max_sesi_per_hari: Number(qs('#tMaxHari').value) || 3,
    max_sesi_luar_kota: Number(qs('#tMaxLuar').value) || 0,
    utama_sesi_luar_kota: Number(qs('#tUtama').value) || 0,
    max_sesi_per_minggu: Math.min(18, Math.max(1, Math.round(Number(qs('#tMaxMinggu').value)) || 12)),
    status_aktif: !lama || qs('#tAktif').checked
  };
  IZIN.forEach(([kolom, , id]) => { isi[kolom] = qs(id).checked; });
  isi.boleh_dua_kota = qs('#tDuaKota').checked;
  const jam = bacaKisiJam('#tJam', '');
  if (qs('#tJamTertentu').checked && !jam.semuanya) Object.assign(isi, { hari_mengajar: jam.hari, sesi_mengajar: jam.sebagian });
  const kembar = semuaPengajar().find(g => g.inisial !== lama && g.inisial.toUpperCase() === isi.inisial);
  const masalah = !isi.inisial ? 'Inisial wajib diisi.' : !isi.nama_lengkap && !lama ? 'Nama lengkap wajib diisi.'
    : kembar ? `Inisial ${isi.inisial} sudah dipakai${kembar.nama_lengkap ? ' oleh ' + kembar.nama_lengkap : ''}. Gunakan inisial lain.`
    : qs('#tKelasTertentu').checked && !isi.kelas_diajar.length ? 'Pilih minimal satu kelas, atau pilih Semua kelas.'
    : qs('#tJamTertentu').checked && !jam.jumlah ? 'Pilih minimal satu jam mengajar, atau pilih Semua hari dan jam.' : '';
  qs('#teacherNote').textContent = masalah;
  if (masalah) return;

  // Tampilkan perubahannya langsung, lalu kirim ke server.
  const semula = { pengajar: DATA.master.pengajar, pengajarNonaktif: DATA.master.pengajarNonaktif };
  const sementara = Object.assign({}, isi, { dikirim: true });
  const susun = semuaPengajar();
  const urut = lama ? susun.findIndex(g => g.inisial === lama) : susun.length;
  susun[urut] = sementara;
  DATA.master.pengajar = susun.filter(g => g.status_aktif);
  DATA.master.pengajarNonaktif = susun.filter(g => !g.status_aktif);
  tutupDialog();
  gambarUlang();

  const sebelum = pekanIni().validasi.totalKonflik;
  const kiriman = Object.assign({}, isi, { daftar_mapel: isi.daftar_mapel.join(', ') });
  ubah(lama ? 'apiUpdateTeacher' : 'apiAddTeacher', [kiriman, periode], {
    tempat: 'pengajar',
    berhasil: res => {
      terimaMaster(res);
      if (lama && isi.inisial !== lama) DATA.pekan = {}; // pekan lain masih memuat inisial lama
      terimaPekan(periode, res);
      if (!DATA.pekan[APP_STATE.periodeAktif]) muatPekan(APP_STATE.periodeAktif);
      kabariBentrok('pengajar', periode, sebelum);
    },
    batal: () => Object.assign(DATA.master, semula),
    aksiGagal: { label: 'Buka formulirnya lagi', lakukan: () => openTeacherModal(lama, isi) }
  });
}

// Pengajar yang berhalangan pada tanggal tertentu
const kunciHalangan = k => [k.inisial, k.tanggal || k.hari, k.sesi_ke].join('|'); // sama dengan kunciHalangan_ di server
const daftarHalangan = () => (DATA.master.ketersediaan || []).filter(k => k.status === 'TIDAK_BISA');
const sedangBerhalangan = (inisial, tanggal, sesi) => daftarHalangan().some(k => k.inisial === inisial &&
  (k.tanggal ? k.tanggal === tanggal : k.hari === getDayName(tanggal)) && (!k.sesi_ke || k.sesi_ke === sesi));

/** Tanggal berurutan dengan pengajar, sesi, dan alasan yang sama menjadi satu kelompok. `sesi` kosong berarti semua sesi. */
function kelompokHalangan() {
  const perHari = {};
  daftarHalangan().filter(k => k.inisial && (k.tanggal || k.hari)).forEach(k => {
    const satu = [k.inisial, k.tanggal || k.hari, k.catatan].join('|');
    const r = perHari[satu] = perHari[satu] || { inisial: k.inisial, tanggal: k.tanggal ? [k.tanggal] : [], hari: k.tanggal ? '' : k.hari, sesi: [], catatan: k.catatan, kunci: [] };
    r.kunci.push(kunciHalangan(k));
    r.sesi.push(k.sesi_ke);
  });
  const hasil = [];
  Object.values(perHari).map(r => Object.assign(r, { sesi: r.sesi.includes(0) ? [] : Array.from(new Set(r.sesi)).sort() }))
    .map(r => [[r.inisial, r.catatan, r.sesi.join(), r.tanggal[0] || ''].join('|'), r]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).forEach(([, r]) => {
      const lalu = hasil[hasil.length - 1], akhir = lalu && lalu.tanggal[lalu.tanggal.length - 1];
      const sambung = akhir && r.tanggal.length && lalu.inisial === r.inisial && lalu.catatan === r.catatan && lalu.sesi.join() === r.sesi.join()
        && r.tanggal[0] === addDaysIso(akhir, urutanHari(akhir) === 5 ? 2 : 1);
      if (sambung) { lalu.tanggal.push(r.tanggal[0]); lalu.kunci.push(...r.kunci); } else hasil.push(r);
    });
  const urut = r => (r.tanggal[0] || '9999') + '|' + r.inisial;
  return hasil.sort((a, b) => (urut(a) < urut(b) ? -1 : 1));
}
const halanganLewat = r => r.tanggal.length > 0 && r.tanggal[r.tanggal.length - 1] < hariIniIso();
const sebutTanggalHalangan = r => (r.tanggal.length ? sebutTanggalLibur(r) : 'Setiap ' + r.hari);
const sebutSesiHalangan = r => (r.sesi.length ? 'sesi ' + sebutDaftar(r.sesi.map(String)) : 'semua sesi');

let halanganDikirim = 0; // perubahan yang belum dijawab server
function renderHalangan() {
  const semua = kelompokHalangan(), lewat = semua.filter(halanganLewat), nanti = semua.filter(r => !lewat.includes(r));
  const mati = halanganDikirim ? 'disabled' : '';
  const nama = inisial => { const g = semuaPengajar().find(x => x.inisial === inisial); return g && g.nama_lengkap ? ` <span class="muted">${esc(g.nama_lengkap)}</span>` : ''; };
  const baris = r => `<tr>
      <td><strong>${esc(r.inisial)}</strong>${nama(r.inisial)}</td>
      <td><strong>${esc(sebutTanggalHalangan(r))}</strong>${r.tanggal.length > 1 ? ` <span class="muted">${r.tanggal.length} hari KBM</span>` : ''}</td>
      <td><span class="chip ${r.sesi.length ? 'chip-teal' : ''}">${esc(sebutSesiHalangan(r).replace(/^s/, 'S'))}</span></td>
      <td>${esc(r.catatan)}</td>
      <td class="kolom-aksi">${r.tanggal.length ? `<button class="btn btn-outline btn-sm btn-edit-halangan" data-kunci="${esc(r.kunci[0])}" ${mati}>${ikon('pencil')}<span>Edit</span></button>` : ''}
        <button class="btn btn-outline-danger btn-sm btn-hapus-halangan" data-kunci="${esc(r.kunci[0])}" ${mati}>Hapus</button></td>
    </tr>`;
  qs('#halanganTable thead').hidden = !nanti.length;
  qs('#halanganTable tbody').innerHTML = nanti.map(baris).join('') || '<tr><td colspan="5" class="muted">Belum ada pengajar yang dicatat berhalangan mulai hari ini.</td></tr>';
  qs('#halanganLewat').hidden = !lewat.length;
  qs('#halanganLewat summary').textContent = `Sudah lewat (${lewat.length})`;
  qs('#halanganLewatTable tbody').innerHTML = lewat.reverse().map(baris).join('');
}
const cariHalangan = kunci => kelompokHalangan().find(r => r.kunci.includes(kunci));

/** Buka formulir berhalangan. `r` = kelompok yang diubah, kosong untuk yang baru. `isian` = ketikan yang gagal disimpan. */
function openHalanganModal(r, isian) {
  APP_STATE.halanganDibuka = r ? r.kunci : null;
  const isi = isian || (r ? { inisial: r.inisial, mulai: r.tanggal[0], selesai: r.tanggal.length > 1 ? r.tanggal[r.tanggal.length - 1] : '', sesi: r.sesi, catatan: r.catatan }
    : { inisial: '', mulai: '', selesai: '', sesi: [], catatan: '' });
  qs('#halanganModalJudul').textContent = r ? 'Edit pengajar berhalangan' : 'Tambah pengajar berhalangan';
  const pilihan = semuaPengajar().filter(g => g.status_aktif || g.inisial === isi.inisial);
  qs('#hGuru').innerHTML = '<option value="">Pilih pengajar</option>' + pilihan.map(g => `<option value="${esc(g.inisial)}">${esc(namaPengajar(g))}</option>`).join('');
  qs('#hGuru').value = isi.inisial;
  qs('#hMulai').value = isi.mulai;
  qs('#hSelesai').value = isi.selesai;
  qsa('#hSesi input').forEach(i => { i.checked = !isi.sesi.length || isi.sesi.includes(Number(i.value)); });
  qs('#hCatatan').value = isi.catatan;
  qs('#halanganNote').textContent = '';
  aturTanggalHalangan();
  bukaDialog('#halanganModal');
}
const aturTanggalHalangan = () => ringkasTanggal('#hMulai', '#hSelesai', '#hRingkas');

function saveHalangan() {
  const lama = APP_STATE.halanganDibuka;
  const sesi = qsa('#hSesi input:checked').map(i => Number(i.value));
  const isi = {
    lama: lama || [], inisial: qs('#hGuru').value, mulai: qs('#hMulai').value, selesai: qs('#hSelesai').value || qs('#hMulai').value,
    sesi: sesi.length === 3 ? [] : sesi, catatan: qs('#hCatatan').value.trim().replace(/\s+/g, ' ')
  };
  const tanggal = isi.mulai && isi.selesai >= isi.mulai ? tanggalKbm(isi.mulai, isi.selesai) : [];
  const lain = daftarHalangan().filter(k => !isi.lama.includes(kunciHalangan(k)));
  const buang = new Set(isi.lama), baru = [];
  tanggal.forEach(t => {
    const sudah = lain.filter(k => k.inisial === isi.inisial && k.tanggal === t);
    if (sudah.some(k => !k.sesi_ke)) return;
    if (!isi.sesi.length) sudah.forEach(k => buang.add(kunciHalangan(k)));
    (isi.sesi.length ? isi.sesi : [0]).filter(s => !sudah.some(k => k.sesi_ke === s))
      .forEach(s => baru.push({ inisial: isi.inisial, tanggal: t, hari: '', sesi_ke: s, status: 'TIDAK_BISA', catatan: isi.catatan }));
  });
  const masalah = !isi.inisial ? 'Pilih pengajarnya.'
    : !isi.mulai ? 'Pilih tanggal berhalangannya.'
    : isi.selesai < isi.mulai ? 'Tanggal selesai harus sama atau sesudah tanggal mulai.'
    : !tanggal.length ? 'Hari Minggu memang tidak ada KBM, jadi tidak perlu ditulis.'
    : !sesi.length ? 'Pilih minimal satu sesi.'
    : !baru.length ? `${isi.inisial} sudah tercatat berhalangan pada tanggal itu. Ubah yang sudah ada.` : '';
  qs('#halanganNote').textContent = masalah;
  if (masalah) return;
  tutupDialog();
  kirimHalangan('apiSaveHalangan', isi, buang, baru, res => kabariTerhalang(isi, res.terdampak || []),
    { label: 'Buka formulirnya lagi', lakukan: () => openHalanganModal(lama && { kunci: lama }, isi) });
}

/** Sesi yang terlanjur dijadwalkan pada tanggal itu disebutkan, beserta jalan pintas ke pencarian pengganti. */
function kabariTerhalang(isi, terdampak) {
  if (!terdampak.length) return;
  const satu = terdampak[0];
  const tanggal = Array.from(new Set(terdampak.map(s => s.tanggal)));
  const daftar = tanggal.slice(0, 3).map(t => `${getDayName(t)}, ${fmtDateId(t)} (${terdampak.filter(s => s.tanggal === t).map(s => s.kode_kelas).join(', ')})`)
    .concat(tanggal.length > 3 ? [`${tanggal.length - 3} hari lain`] : []);
  pesan('pengajar', 'info', `Tersimpan. ${isi.inisial} sudah terlanjur dijadwalkan pada ${sebutDaftar(daftar)}. Cari penggantinya, atau jalankan Generate Otomatis di pekan itu.`,
    { label: 'Cari pengganti', lakukan: async () => {
      switchMenu('pengganti');
      await muatPekan(satu.periode_minggu);
      qs('#invalTanggal').value = satu.tanggal;
      qs('#invalGuru').value = isi.inisial;
      qs('#invalAlasan').value = isi.catatan;
      searchSubstitutes();
    } });
}

function hapusHalangan(r) {
  const isi = { lama: [], inisial: r.inisial, mulai: r.tanggal[0], selesai: r.tanggal[r.tanggal.length - 1], sesi: r.sesi, catatan: r.catatan };
  const semula = daftarHalangan().filter(k => r.kunci.includes(kunciHalangan(k)));
  kirimHalangan('apiDeleteHalangan', r.kunci, new Set(r.kunci), [], () =>
    pesan('pengajar', 'baik', `${r.inisial}, ${sebutTanggalHalangan(r)}, dihapus.`, !r.tanggal.length ? undefined
      : { label: 'Kembalikan', lakukan: () => kirimHalangan('apiSaveHalangan', isi, new Set(), semula, () => {}) }));
}

function kirimHalangan(fnName, isi, buang, baru, sesudah, aksiGagal) {
  const periode = APP_STATE.periodeAktif;
  const cadangan = DATA.master.ketersediaan || [];
  DATA.master.ketersediaan = cadangan.filter(k => k.status !== 'TIDAK_BISA' || !buang.has(kunciHalangan(k))).concat(baru);
  halanganDikirim++;
  gambarUlang();
  ubah(fnName, [isi, periode], {
    tempat: 'pengajar',
    berhasil: res => { halanganDikirim--; terimaMaster(res); terimaPekan(periode, res); sesudah(res); },
    batal: () => { halanganDikirim--; DATA.master.ketersediaan = cadangan; },
    aksiGagal: aksiGagal
  });
}

// --- 6. Kelas dan Materi ---
/** Kelas dengan komposisi rumpun, diatur di menu Aturan. */
const isCampuran = kode => (DATA.master.aturan || { kelasCampuran: [] }).kelasCampuran.includes(String(kode).toUpperCase());
const sebutKomposisi = k => sebutDaftar(Object.keys(k).filter(r => k[r]).map(r => `${k[r]} ${r}`));

/** "Senin–Rabu 17.00" lalu "Kamis 17.00 dan 19.30". Bila semua sesi dipakai, cukup nama harinya. */
function sebutJadwalKelas(k) {
  const hari = hariMasuk(k);
  if (!Object.keys(k.sesi_kbm || {}).length) return [sebutHari(hari)];
  const grup = {};
  hari.forEach(h => {
    const jam = sesiKelas(k, h).map(s => jamSesi(h, s, 'siswa', k.lokasi).split('–')[0]).join(' dan ');
    (grup[jam] = grup[jam] || []).push(h);
  });
  return Object.keys(grup).filter(Boolean).map(jam => `${sebutHari(grup[jam])} ${jam}`);
}

function renderKurikulum() {
  const pemakai = {};
  DATA.master.kelas.forEach(k => { pemakai[k.ruangan] = (pemakai[k.ruangan] || 0) + 1; });
  const semua = semuaKelas(), tampil = lokasiTampil();
  gambarPilihanLokasi('#lokasiKelas', lokasi => {
    const belum = DATA.master.kelas.filter(k => k.belum_diatur && lokasi.includes(kelompokLokasi(k.lokasi))).length;
    return lokasi.length === 1 && belum ? { teks: belum + ' belum diatur', gaya: 'kuning' } : null;
  });

  const baris = k => `<tr class="${k.aktif ? '' : 'nonaktif'}${k.dikirim ? ' dikirim' : ''}">
      <td><strong>${esc(k.kode_kelas)}</strong>${k.aktif ? '' : ' <span class="chip">Nonaktif</span>'}</td>
      <td class="muted">${esc(k.program)}</td>
      <td>${esc(k.ruangan)}${k.lokasi && k.lokasi !== k.ruangan && !LOKASI_LUAR[k.lokasi] ? ` <span class="muted">${esc(k.lokasi)}</span>` : ''}${
        k.aktif && pemakai[k.ruangan] > (DATA.master.ruangan.find(r => r.kode_ruangan === k.ruangan) || { kapasitas: 1 }).kapasitas ? ' <span class="chip chip-amber">Bersama</span>' : ''}</td>
      <td>${k.belum_diatur ? '<span class="chip chip-amber">belum diatur</span>' : `<strong>${esc(k.sesi_per_minggu)} sesi</strong><br>${sebutJadwalKelas(k).map(esc).join('<br>')}`}</td>
      <td>${esc(materiKelas(k.kode_kelas).map(namaMapel).join(', ')) || '<span class="chip chip-amber">belum dipilih</span>'}</td>
      <td class="kolom-aksi"><button class="btn ${k.belum_diatur ? 'btn-primary' : 'btn-outline'} btn-sm btn-edit-kelas" data-kelas="${esc(k.kode_kelas)}" ${k.dikirim ? 'disabled' : ''}>${ikon('pencil')}<span>${k.dikirim ? 'Menyimpan…' : k.belum_diatur ? 'Atur' : 'Edit'}</span></button></td>
    </tr>`;
  qs('#kelasTable tbody').innerHTML = tampil.map(lokasi => {
    const isi = kelasDi(semua, lokasi);
    if (!isi.length) return tampil.length > 1 ? '' : `<tr><td colspan="6" class="muted">Belum ada kelas di ${esc(lokasi)}.</td></tr>`;
    return `<tr class="baris-lokasi"><th colspan="6" scope="rowgroup">${esc(lokasi)} <span>${isi.length} kelas</span></th></tr>` + isi.map(baris).join('');
  }).join('') || '<tr><td colspan="6" class="muted">Belum ada kelas.</td></tr>';

  qs('#jamSesi').innerHTML = tampil.map(lokasi => {
    const ikut = lokasi !== INDUK && ikutJamInduk(lokasi);
    return `<section class="blok-jam">
      <div class="blok-jam-kepala"><h3>${esc(lokasi)}</h3>${ikut ? '<span class="muted">sama dengan Padangsidimpuan</span>' : ''}
        <button class="btn btn-outline btn-sm btn-edit-jam" data-lokasi="${esc(lokasi)}">${ikon('pencil')}<span>Ubah jam</span></button></div>
      ${ikut ? '' : `<div class="table-wrap"><table class="data-table tabel-jam"${lokasi === INDUK ? ' id="waktuTable"' : ''}>
        <thead><tr><th>Hari</th><th>Sesi 1</th><th>Sesi 2</th><th>Sesi 3</th></tr></thead>
        <tbody>${HARI.map(hari => `<tr><td><strong>${hari}</strong></td>${[1, 2, 3].map(sesi => {
          const siswa = jamSesi(hari, sesi, 'siswa', lokasi), pengajar = jamSesi(hari, sesi, 'pengajar', lokasi);
          return `<td>${esc(siswa) || '<span class="muted">tidak ada</span>'}${pengajar !== siswa ? `<br><span class="muted">pengajar ${esc(pengajar)}</span>` : ''}</td>`;
        }).join('')}</tr>`).join('')}</tbody></table></div>`}
    </section>`;
  }).join('');

  const ruang = DATA.master.ruangan.filter(r => tampil.includes(kelompokLokasi(r.lokasi)));
  qs('#ruangTable tbody').innerHTML = ruang.map(r => {
    const isi = semua.filter(k => k.aktif && k.ruangan === r.kode_ruangan).map(k => k.kode_kelas);
    return `<tr class="${r.dikirim ? 'dikirim' : ''}">
      <td><strong>${esc(r.kode_ruangan)}</strong></td>
      <td>${esc(r.lokasi)}</td>
      <td>${esc(r.kapasitas)} kelas bersamaan</td>
      <td class="muted">${esc(isi.join(', ')) || 'belum dipakai'}</td>
      <td class="kolom-aksi"><button class="btn btn-outline btn-sm btn-edit-ruang" data-ruang="${esc(r.kode_ruangan)}" ${r.dikirim ? 'disabled' : ''}>${ikon('pencil')}<span>${r.dikirim ? 'Menyimpan…' : 'Edit'}</span></button></td>
    </tr>`;
  }).join('') || '<tr><td colspan="5" class="muted">Belum ada ruangan di lokasi ini.</td></tr>';
}

/** Buka formulir kelas. Tanpa kode berarti kelas baru. `isian` = ketikan yang gagal disimpan. */
function openKelasModal(kode, isian) {
  const lama = kode ? kelasObj(kode) : null;
  const k = isian || lama || { kode_kelas: '', program: '', ruangan: '', sesi_per_minggu: 4, hari_kbm: HARI.slice(0, 4), lokasi: '', aktif: true };
  const campuran = !!lama && isCampuran(lama.kode_kelas);
  APP_STATE.kelasDibuka = lama ? lama.kode_kelas : '';
  APP_STATE.mapelBaru = isian ? isian.mapel_baru : [];
  qs('#kelasModalJudul').textContent = lama ? `Edit kelas ${lama.kode_kelas}` : 'Tambah kelas';
  qs('#kKode').value = k.kode_kelas;
  qs('#kKode').disabled = campuran;
  qs('#kAturan').textContent = campuran ? `Kelas ${lama.kode_kelas} memakai aturan khusus: satu sesi per hari, dengan komposisi ${sebutKomposisi(DATA.master.aturan.komposisi)} tiap pekan. Bisa diubah di menu Aturan.` : '';
  qs('#kProgram').value = k.program;
  qs('#kRuangan').innerHTML = '<option value="">Pilih ruangan</option>' + SEMUA_LOKASI.map(l => {
    const isi = DATA.master.ruangan.filter(r => kelompokLokasi(r.lokasi) === l);
    return isi.length ? `<optgroup label="${esc(l)}">${isi.map(r => `<option value="${esc(r.kode_ruangan)}">${esc(r.kode_ruangan)}${
      l === INDUK && r.lokasi && r.lokasi !== r.kode_ruangan ? ` (${esc(r.lokasi)})` : ''}</option>`).join('')}</optgroup>` : '';
  }).join('');
  qs('#kRuangan').value = k.ruangan;
  qs('#kSesi').value = k.sesi_per_minggu || '';
  qs('#kSesi').dataset.disentuh = '';
  qs('#kSesi').dataset.otomatis = '';
  const contoh = semuaKelas().filter(x => x !== lama && !x.belum_diatur && !isCampuran(x.kode_kelas));
  qs('#kSalinBaris').hidden = !contoh.length || campuran;
  qs('#kSalin').innerHTML = '<option value="">Tidak menyalin</option>' + SEMUA_LOKASI.map(l => [l, kelasDi(contoh, l)]).filter(([, isi]) => isi.length)
    .sort((a, b) => (b[0] === kelompokLokasi(k.lokasi)) - (a[0] === kelompokLokasi(k.lokasi)))
    .map(([l, isi]) => `<optgroup label="${esc(l)}">${isi.map(x => `<option>${esc(x.kode_kelas)}</option>`).join('')}</optgroup>`).join('');
  APP_STATE.jamKelasBebas = !isian && (!lama || !hariMasuk(lama).length); // jamnya belum pernah diatur, jadi boleh diisi dengan jam bawaan lokasi
  gambarJamKelas(k);
  gambarPilihanMapel(qs('#kMapel'), isian ? isian.mapel : lama ? materiKelas(lama.kode_kelas) : [], APP_STATE.mapelBaru);
  bukaMapelBaru(false);
  qs('#kAktif').checked = k.aktif;
  qs('#kAktifBaris').hidden = !lama;
  qs('#kelasNote').textContent = '';
  periksaKodeKelas();
  hitungMateriKelas();
  hitungJamKelas();
  bukaDialog('#kelasModal');
}

/** Tabel hari dan sesi yang bisa diketuk. Dipakai untuk jam masuk kelas dan jam mengajar pengajar. */
function gambarKisiJam(wadah, lokasi, mode, nyala) {
  qs(wadah).innerHTML = `<span></span>${[1, 2, 3].map(s => `<button type="button" class="jam-judul" data-sesi="${s}">Sesi ${s}</button>`).join('')}` + HARI.map(h =>
    `<button type="button" class="jam-judul" data-hari="${h}">${h}</button>` + [1, 2, 3].map(s => {
      const jam = jamSesi(h, s, mode, lokasi);
      return jam ? `<label class="pil-mapel"><input type="checkbox" data-hari="${h}" data-sesi="${s}" aria-label="${h} sesi ${s}, ${esc(jam)}" ${nyala(h, s) ? 'checked' : ''} /><span>${esc(jam)}</span></label>`
        : '<span class="muted jam-tidak-ada">–</span>';
    }).join('')).join('');
}
/** Nama hari menyalakan atau mematikan sebaris. Nomor sesi melakukannya untuk semua hari, atau hanya hari yang sudah dipilih. */
function ketukJudulJam(wadah, tombol, hanyaHariTerpilih) {
  const { hari, sesi } = tombol.dataset;
  const semua = qsa(wadah + ' input');
  const hariNyala = hanyaHariTerpilih ? semua.filter(i => i.checked).map(i => i.dataset.hari) : [];
  const kena = semua.filter(i => (hari ? i.dataset.hari === hari : i.dataset.sesi === sesi && (!hariNyala.length || hariNyala.includes(i.dataset.hari))));
  const nyalakan = !kena.every(i => i.checked);
  kena.forEach(i => { i.checked = nyalakan; });
}
/** Isi tabel: harinya, sesi pada hari yang tidak dipilih penuh, dan jumlah jamnya. */
function bacaKisiJam(wadah, lokasi) {
  const sesi = {};
  qsa(wadah + ' input:checked').forEach(i => { (sesi[i.dataset.hari] = sesi[i.dataset.hari] || []).push(Number(i.dataset.sesi)); });
  const hari = HARI.filter(h => sesi[h]);
  return {
    hari: hari,
    sesi: sesi,
    sebagian: Object.fromEntries(hari.filter(h => sesi[h].length < [1, 2, 3].filter(s => jamSesi(h, s, '', lokasi)).length).map(h => [h, sesi[h]])),
    jumlah: hari.reduce((n, h) => n + sesi[h].length, 0),
    semuanya: qsa(wadah + ' input').every(i => i.checked)
  };
}

const lokasiRuang = kode => (DATA.master.ruangan.find(r => r.kode_ruangan === kode) || { lokasi: '' }).lokasi;
/** Jam di formulir kelas mengikuti lokasi ruangan yang dipilih. */
function gambarJamKelas(k) {
  const lokasi = lokasiRuang(qs('#kRuangan').value) || k.lokasi;
  gambarKisiJam('#kJam', lokasi, 'siswa', (h, s) => sesiKelas(Object.assign({}, k, { lokasi: lokasi }), h).includes(s));
  if (APP_STATE.jamKelasBebas) pakaiJamBawaan();
}
function gantiRuangKelas() {
  const { hari, sesi } = bacaKisiJam('#kJam', '');
  gambarKisiJam('#kJam', lokasiRuang(qs('#kRuangan').value), 'siswa', (h, s) => hari.includes(h) && sesi[h].includes(s));
  if (APP_STATE.jamKelasBebas) pakaiJamBawaan();
  hitungJamKelas();
}

/** Aturan jam di lokasi ruangan yang dipilih. Sesi khusus kelas 12 dilepas bila kode atau program kelasnya menyebut 10 atau 11. */
function jamBawaanKelas() {
  const b = (DATA.master.jamBawaan || {})[lokasiRuang(qs('#kRuangan').value)];
  if (!b) return null;
  const bukan12 = /(^|\D)1[01](\D|$)/.test(qs('#kKode').value) || (!/\d\d/.test(qs('#kKode').value) && /(^|\D)1[01](\D|$)/.test(qs('#kProgram').value));
  const kelas = Object.fromEntries(HARI.filter(h => b.kelas[h]).map(h => [h, b.kelas[h].filter(s => !bukan12 || !b.kelas_12.includes(s))]));
  return { kelas: kelas, kelas_12: b.kelas_12 };
}
function pakaiJamBawaan() {
  const b = jamBawaanKelas();
  if (!b) return;
  qsa('#kJam input').forEach(i => { i.checked = (b.kelas[i.dataset.hari] || []).includes(Number(i.dataset.sesi)); });
  if (APP_STATE.jamKelasBebas && !qs('#kSesi').dataset.disentuh) qs('#kSesi').dataset.otomatis = '1';
}
/** Sebutkan aturan jam di lokasi itu, dan tawarkan memakainya bila pilihan di tabel berbeda. */
function gambarJamBawaan() {
  const b = jamBawaanKelas();
  qs('#kJamBawaan').hidden = !b;
  if (!b) return;
  const kelompok = [];
  HARI.filter(h => b.kelas[h]).forEach(h => {
    const sesi = b.kelas[h].join(), akhir = kelompok[kelompok.length - 1];
    if (akhir && akhir.sesi === sesi) akhir.hari.push(h); else kelompok.push({ sesi: sesi, hari: [h] });
  });
  const beda = qsa('#kJam input').some(i => i.checked !== (b.kelas[i.dataset.hari] || []).includes(Number(i.dataset.sesi)));
  qs('#kJamBawaanTeks').textContent = 'Jam bawaan di lokasi ini: ' + kelompok.map(x => `${sebutHari(x.hari)} sesi ${sebutDaftar(x.sesi.split(','))}`).join('; ') + '.' +
    (b.kelas_12.length ? ` Sesi ${b.kelas_12.join(' dan ')} hanya untuk kelas 12.` : '');
  qs('#btnJamBawaan').hidden = !beda;
}
/** Isi jumlah sesi, jam masuk, dan materi dari kelas lain. Semuanya masih bisa diubah sebelum disimpan. */
function salinKelas() {
  const asal = kelasObj(qs('#kSalin').value);
  if (!asal) return;
  qs('#kSesi').value = asal.sesi_per_minggu;
  qs('#kSesi').dataset.disentuh = '1';
  APP_STATE.jamKelasBebas = false;
  gambarJamKelas(Object.assign({}, asal, { lokasi: '' }));
  gambarPilihanMapel(qs('#kMapel'), materiKelas(asal.kode_kelas), APP_STATE.mapelBaru);
  hitungMateriKelas();
  hitungJamKelas();
}
/** Jam yang dicentang, dan berapa sesi yang muat di dalamnya. Kelas campuran paling banyak satu sesi per hari. */
function bacaJamKelas() {
  const jam = bacaKisiJam('#kJam', lokasiRuang(qs('#kRuangan').value));
  const campuran = isCampuran(qs('#kKode').value.trim());
  return Object.assign(jam, { muat: jam.hari.reduce((n, h) => n + (campuran ? 1 : jam.sesi[h].length), 0) });
}
function hitungJamKelas() {
  const jam = bacaJamKelas(), sesi = qs('#kSesi');
  if (sesi.dataset.otomatis && !sesi.dataset.disentuh) sesi.value = jam.muat || ''; // kelas yang belum diatur: ikut jam yang dicentang
  const perlu = Math.round(Number(sesi.value)) || 0;
  gambarJamBawaan();
  // Di luar Padangsidimpuan semua jam masuk biasanya dipakai, jadi jumlah sesinya bisa disamakan sekali ketuk
  qs('#btnIsiJam').hidden = !LOKASI_LUAR[lokasiRuang(qs('#kRuangan').value)] || jam.muat <= perlu;
  qs('#kJamRingkas').textContent = !jam.jumlah ? 'Belum ada jam yang dipilih.'
    : !perlu ? `${jam.jumlah} jam dipilih. Isi juga jumlah sesi per pekannya di atas.`
    : jam.muat < perlu ? `Baru cukup untuk ${jam.muat} sesi, padahal kelas ini perlu ${perlu} sesi per pekan.`
    : jam.jumlah === perlu ? `${jam.jumlah} jam untuk ${perlu} sesi, jadi kelas ini selalu masuk pada jam tersebut.`
    : `${jam.jumlah} jam dipilih untuk ${perlu} sesi per pekan. Generate Otomatis memilih ${perlu} di antaranya.`;
}

function periksaKodeKelas() {
  const lama = APP_STATE.kelasDibuka;
  qs('#kKodeCatatan').hidden = !lama || qs('#kKode').value.trim().toUpperCase() === lama.toUpperCase();
  if (APP_STATE.jamKelasBebas) pakaiJamBawaan();
  hitungJamKelas();
}
function hitungMateriKelas() {
  qs('#kMapelJumlah').textContent = qsa('#kMapel input:checked').length + ' dipilih';
}

/** Isian untuk materi yang belum ada di daftar. */
function bukaMapelBaru(buka) {
  qs('#mapelBaruIsian').hidden = !buka;
  qs('#btnMapelBaru').hidden = buka;
  ['#mbNama', '#mbKode', '#mbRumpun'].forEach(id => { qs(id).value = ''; });
  qs('#mbKode').dataset.disentuh = '';
  if (buka) qs('#mbNama').focus();
}
/** "Kimia" menjadi KIM, "Sejarah Indonesia" menjadi SI. */
function usulKodeMapel(nama) {
  const kata = nama.toUpperCase().replace(/[^A-Z0-9 ]/g, '').split(' ').filter(Boolean);
  return kata.length > 1 ? kata.map(k => k[0]).join('').slice(0, 5) : (kata[0] || '').slice(0, 3);
}
function tambahMapelBaru() {
  const m = { kode_mapel: qs('#mbKode').value.trim().toUpperCase(), nama_mapel: qs('#mbNama').value.trim(), kategori: qs('#mbRumpun').value };
  const kembar = DATA.master.mapel.concat(APP_STATE.mapelBaru)
    .find(x => x.kode_mapel.toUpperCase() === m.kode_mapel || x.nama_mapel.toUpperCase() === m.nama_mapel.toUpperCase());
  const masalah = !m.nama_mapel || !m.kode_mapel ? 'Isi nama dan kode materi barunya.'
    : kembar ? (kembar.nama_mapel.toUpperCase() === m.nama_mapel.toUpperCase() ? `${kembar.nama_mapel} sudah ada di daftar materi.` : `Kode ${m.kode_mapel} sudah dipakai untuk ${kembar.nama_mapel}. Gunakan kode lain.`) : '';
  qs('#kelasNote').textContent = masalah;
  if (masalah) return false;
  const terpilih = qsa('#kMapel input:checked').map(i => i.value).concat(m.kode_mapel);
  APP_STATE.mapelBaru = APP_STATE.mapelBaru.concat([m]);
  gambarPilihanMapel(qs('#kMapel'), terpilih, APP_STATE.mapelBaru);
  bukaMapelBaru(false);
  hitungMateriKelas();
  return true;
}

function saveKelas() {
  // Materi baru yang sudah diketik tetapi belum ditambahkan ke daftar ikut disimpan
  if (!qs('#mapelBaruIsian').hidden && qs('#mbNama').value.trim() && !tambahMapelBaru()) return;
  const lama = APP_STATE.kelasDibuka, periode = APP_STATE.periodeAktif;
  const semula = lama ? kelasObj(lama) : null;
  const mapel = qsa('#kMapel input:checked').map(i => i.value);
  const jam = bacaJamKelas();
  const isi = {
    kode_lama: lama,
    kode_kelas: qs('#kKode').value.trim().toUpperCase(),
    program: qs('#kProgram').value.trim(),
    ruangan: qs('#kRuangan').value,
    sesi_per_minggu: Math.round(Number(qs('#kSesi').value)) || 0,
    hari_kbm: jam.hari,
    sesi_kbm: jam.sebagian,
    aktif: !lama || qs('#kAktif').checked,
    mapel: mapel,
    mapel_baru: APP_STATE.mapelBaru.filter(m => mapel.includes(m.kode_mapel))
  };
  const kembar = semuaKelas().find(k => k !== semula && k.kode_kelas.toUpperCase() === isi.kode_kelas);
  const masalah = !isi.kode_kelas ? 'Kode kelas wajib diisi.'
    : kembar ? `Kode ${isi.kode_kelas} sudah dipakai kelas lain${kembar.aktif ? '' : ' yang nonaktif'}. Gunakan kode lain.`
    : !isi.ruangan ? 'Pilih ruangan kelas.'
    : !isi.hari_kbm.length ? 'Pilih minimal satu jam masuk.'
    : isi.sesi_per_minggu < 1 ? 'Isi jumlah sesi per pekan.'
    : isi.sesi_per_minggu > jam.muat ? `Jam masuk yang dipilih hanya cukup untuk ${jam.muat} sesi. Tambah jamnya, atau kurangi sesi per pekan.` : '';
  qs('#kelasNote').textContent = masalah;
  if (masalah) return;

  // Tampilkan perubahannya langsung, lalu kirim ke server.
  const cadangan = {};
  ['kelas', 'kelasNonaktif', 'kurikulum', 'mapel'].forEach(k => { cadangan[k] = DATA.master[k]; });
  const materiLama = lama ? materiKelas(lama) : [];
  const ruang = DATA.master.ruangan.find(r => r.kode_ruangan === isi.ruangan);
  const sementara = Object.assign({}, semula, isi, { lokasi: ruang.lokasi, belum_diatur: false, dikirim: true });
  const susun = semuaKelas();
  susun[lama ? susun.indexOf(semula) : susun.length] = sementara;
  const urut = urutkanKelas(susun);
  DATA.master.kelas = urut.filter(k => k.aktif);
  DATA.master.kelasNonaktif = urut.filter(k => !k.aktif);
  DATA.master.mapel = DATA.master.mapel.concat(isi.mapel_baru);
  DATA.master.kurikulum = DATA.master.kurikulum.filter(x => x.kode_kelas !== lama)
    .concat(mapel.map(m => ({ kode_kelas: isi.kode_kelas, kode_mapel: m })));
  tutupDialog();
  gambarUlang();

  const sebelum = pekanIni().validasi.totalKonflik;
  ubah('apiSaveKelas', [isi, periode], {
    tempat: 'kurikulum',
    berhasil: res => {
      terimaMaster(res);
      if (lama && isi.kode_kelas !== lama) DATA.pekan = {}; // pekan lain masih memuat kode lama
      terimaPekan(periode, res);
      if (!DATA.pekan[APP_STATE.periodeAktif]) muatPekan(APP_STATE.periodeAktif);
      kabariBentrok('kurikulum', periode, sebelum);
      const kini = kelasObj(isi.kode_kelas);
      const jamLama = kini && kini.aktif && DATA.pekan[periode] ? DATA.pekan[periode].jadwal.filter(j =>
        j.kode_kelas === isi.kode_kelas && j.sumber === 'AUTO' && !sesiKelas(kini, getDayName(j.tanggal)).includes(j.sesi_ke)).length : 0;
      const izin = izinLokasi(ruang.lokasi);
      const bisaMasuk = g => bolehMasukKelas(g, isi.kode_kelas) && (!izin || g[izin[0]]);
      const tanpaPengajar = mapel.filter(m => (!materiLama.includes(m) || !semula || semula.lokasi !== ruang.lokasi) && !DATA.master.pengajar.some(g => g.daftar_mapel.includes(m) && bisaMasuk(g)));
      if (jamLama) {
        pesan('kurikulum', 'info', `Tersimpan. ${jamLama} sesi ${isi.kode_kelas} pada pekan ${fmtPekan(periode)} masih memakai jam lama. Jalankan Generate Otomatis untuk menyusunnya ulang.`,
          { label: 'Buka matriks', lakukan: () => switchMenu('matriks') });
      }
      if (tanpaPengajar.length) {
        pesan('kurikulum', 'info', `Kelas ${isi.kode_kelas} tersimpan. Belum ada pengajar${izin ? ' berizin ' + izin[1] : ''} untuk ${tanpaPengajar.map(namaMapel).join(', ')}, jadi belum bisa dijadwalkan. ${izin ? 'Nyalakan izin' : 'Pilih materi'} dan kelasnya di data pengajar.`,
          { label: 'Buka Pengajar', lakukan: () => switchMenu('pengajar') });
      } else if (res.catatan && !jamLama) {
        pesan('kurikulum', 'info', `Kelas ${isi.kode_kelas} tersimpan. ${res.catatan}`);
      }
    },
    batal: () => Object.assign(DATA.master, cadangan),
    aksiGagal: { label: 'Buka formulirnya lagi', lakukan: () => openKelasModal(lama, isi) }
  });
}

// Ruangan
function openRuangModal(kode, isian) {
  const lama = kode ? DATA.master.ruangan.find(r => r.kode_ruangan === kode) : null;
  const r = isian || lama || { kode_ruangan: '', lokasi: APP_STATE.lokasi === INDUK ? 'Pusat' : LOKASI_LUAR[APP_STATE.lokasi] ? APP_STATE.lokasi : '', kapasitas: 1 };
  APP_STATE.ruangDibuka = lama ? lama.kode_ruangan : '';
  qs('#ruangModalJudul').textContent = lama ? `Edit ruangan ${lama.kode_ruangan}` : 'Tambah ruangan';
  qs('#rKode').value = r.kode_ruangan;
  const daftar = LOKASI_INDUK.concat(Object.keys(LOKASI_LUAR));
  qs('#rLokasi').innerHTML = '<option value="">Pilih lokasi</option>' + (r.lokasi && !daftar.includes(r.lokasi) ? [r.lokasi] : []).concat(daftar).map(l => `<option>${esc(l)}</option>`).join('');
  qs('#rLokasi').value = r.lokasi;
  qs('#rKapasitas').value = r.kapasitas;
  qs('#ruangNote').textContent = '';
  bukaDialog('#ruangModal');
}

function saveRuang() {
  const kodeLama = APP_STATE.ruangDibuka, periode = APP_STATE.periodeAktif;
  const isi = { kode_lama: kodeLama, kode_ruangan: qs('#rKode').value.trim(), lokasi: qs('#rLokasi').value, kapasitas: Math.round(Number(qs('#rKapasitas').value)) || 0 };
  const lama = DATA.master.ruangan.find(r => r.kode_ruangan === kodeLama);
  const masalah = !isi.kode_ruangan ? 'Nama ruangan wajib diisi.'
    : DATA.master.ruangan.some(r => r !== lama && r.kode_ruangan.toUpperCase() === isi.kode_ruangan.toUpperCase()) ? `Ruangan ${isi.kode_ruangan} sudah ada.`
    : !isi.lokasi ? 'Pilih lokasi ruangan.'
    : isi.kapasitas < 1 || isi.kapasitas > 20 ? 'Isi jumlah kelas bersamaan, dari 1 sampai 20.' : '';
  qs('#ruangNote').textContent = masalah;
  if (masalah) return;

  const cadangan = {};
  ['ruangan', 'kelas', 'kelasNonaktif'].forEach(k => { cadangan[k] = DATA.master[k]; });
  const baru = { kode_ruangan: isi.kode_ruangan, lokasi: isi.lokasi, kapasitas: isi.kapasitas, dikirim: true };
  DATA.master.ruangan = lama ? DATA.master.ruangan.map(r => (r === lama ? baru : r)) : DATA.master.ruangan.concat([baru]);
  if (lama) {
    const pindah = daftar => daftar.map(k => (k.ruangan === kodeLama ? Object.assign({}, k, { ruangan: isi.kode_ruangan, lokasi: isi.lokasi }) : k));
    DATA.master.kelas = urutkanKelas(pindah(DATA.master.kelas));
    DATA.master.kelasNonaktif = urutkanKelas(pindah(DATA.master.kelasNonaktif));
  }
  tutupDialog();
  gambarUlang();
  const sebelum = pekanIni().validasi.totalKonflik;
  ubah('apiSaveRuangan', [isi, periode], {
    tempat: 'kurikulum',
    berhasil: res => { terimaMaster(res); terimaPekan(periode, res); kabariBentrok('kurikulum', periode, sebelum); },
    batal: () => Object.assign(DATA.master, cadangan),
    aksiGagal: { label: 'Buka formulirnya lagi', lakukan: () => openRuangModal(kodeLama, isi) }
  });
}

// Jam sesi
/** `isian` = ketikan yang gagal disimpan: { ikut, jam: [{ hari, sesi_ke, jam }] }. */
function openJamModal(lokasi, isian) {
  APP_STATE.jamDibuka = lokasi;
  qs('#jamModalJudul').textContent = `Jam sesi ${lokasi}`;
  qs('#jPilihan').hidden = lokasi === INDUK;
  const ikut = lokasi !== INDUK && (isian ? !!isian.ikut : ikutJamInduk(lokasi));
  qs(ikut ? '#jIkut' : '#jSendiri').checked = true;
  const bawaan = (ikut && !isian && (DATA.master.jamBawaan || {})[lokasi]) || { jam: [] };
  qs('#jBawaan').hidden = !bawaan.jam.length;
  qs('#jIsian').innerHTML = HARI.map(h => `<div class="jam-hari"><strong>${h}</strong><div>${[1, 2, 3].map(s => {
    const tertulis = ((isian && isian.jam) || bawaan.jam).find(x => x.hari === h && x.sesi_ke === s);
    const [mulai, selesai] = (tertulis ? tertulis.jam : jamSesi(h, s, 'siswa', lokasi)).split('–').map(j => j.trim().replace('.', ':').padStart(5, '0'));
    const input = (ujung, nilai) => `<input type="time" class="input" data-hari="${h}" data-sesi="${s}" data-ujung="${ujung}" value="${/^\d\d:\d\d$/.test(nilai) ? nilai : ''}" aria-label="${h} sesi ${s}, jam ${ujung}" />`;
    return `<div class="jam-sesi"><span>Sesi ${s}</span>${input('mulai', mulai)}<span>–</span>${input('selesai', selesai)}</div>`;
  }).join('')}</div></div>`).join('');
  qs('#jamNote').textContent = '';
  aturIsianJam();
  bukaDialog('#jamModal');
}
function aturIsianJam() {
  qs('#jBaris').hidden = !qs('#jSendiri').checked;
  qs('#jamNote').textContent = '';
}
const isianJam = (hari, sesi, ujung) => qs(`#jIsian input[data-hari="${hari}"][data-sesi="${sesi}"][data-ujung="${ujung}"]`);
/** Jam selesai diusulkan 90 menit sesudah jam mulai, selama belum diisi. */
function usulJamSelesai(mulai) {
  const selesai = isianJam(mulai.dataset.hari, mulai.dataset.sesi, 'selesai');
  if (!mulai.value || selesai.value) return;
  const [j, m] = mulai.value.split(':').map(Number), menit = j * 60 + m + 90;
  if (menit < 1440) selesai.value = `${String(Math.floor(menit / 60)).padStart(2, '0')}:${String(menit % 60).padStart(2, '0')}`;
}
function terapkanJamSenin() {
  qsa('#jIsian input').forEach(i => { i.value = isianJam('Senin', i.dataset.sesi, i.dataset.ujung).value; });
}

function saveJam() {
  const lokasi = APP_STATE.jamDibuka, periode = APP_STATE.periodeAktif;
  const ikut = lokasi !== INDUK && qs('#jIkut').checked;
  const jam = [];
  let masalah = '';
  if (!ikut) {
    HARI.forEach(h => {
      let akhir = '';
      [1, 2, 3].forEach(s => {
        const mulai = isianJam(h, s, 'mulai').value, selesai = isianJam(h, s, 'selesai').value;
        const salah = !mulai !== !selesai ? `Lengkapi jam mulai dan selesai ${h} sesi ${s}, atau kosongkan keduanya.`
          : mulai && selesai <= mulai ? `Jam selesai ${h} sesi ${s} harus sesudah jam mulai.`
          : mulai && akhir && mulai < akhir ? `${h} sesi ${s} harus mulai sesudah sesi sebelumnya selesai.` : '';
        masalah = masalah || salah;
        if (selesai) akhir = selesai;
        jam.push({ hari: h, sesi_ke: s, jam: mulai && selesai ? `${mulai}–${selesai}`.replace(/:/g, '.') : '' });
      });
    });
    if (!masalah && !jam.some(x => x.jam)) masalah = 'Isi minimal satu sesi.';
  }
  qs('#jamNote').textContent = masalah;
  if (masalah) return;

  const isi = { lokasi: lokasi, ikut: ikut, jam: jam };
  const cadangan = { waktu: DATA.master.waktu, waktuLokasi: DATA.master.waktuLokasi };
  const baris = jam.filter(x => x.jam).map(x => ({ hari: x.hari, sesi_ke: x.sesi_ke, jam_siswa: x.jam, jam_pengajar: x.jam, aktif: true }));
  if (lokasi === INDUK) DATA.master.waktu = baris;
  else {
    DATA.master.waktuLokasi = Object.assign({}, DATA.master.waktuLokasi);
    if (ikut) delete DATA.master.waktuLokasi[lokasi];
    else DATA.master.waktuLokasi[lokasi] = baris;
  }
  tutupDialog();
  gambarUlang();
  const sebelum = pekanIni().validasi.totalKonflik;
  ubah('apiSaveWaktu', [isi, periode], {
    tempat: 'kurikulum',
    berhasil: res => { terimaMaster(res); terimaPekan(periode, res); kabariBentrok('kurikulum', periode, sebelum); },
    batal: () => Object.assign(DATA.master, cadangan),
    aksiGagal: { label: 'Buka formulirnya lagi', lakukan: () => openJamModal(lokasi, isi) }
  });
}

// --- Aturan Generate ---
const TINGKAT_LARANGAN = [['wajib', 'Dilarang'], ['utamakan', 'Hindari'], ['bebas', 'Boleh']];
const TINGKAT_ANJURAN = [['wajib', 'Wajib'], ['utamakan', 'Utamakan'], ['bebas', 'Bebas']];
/** "Senin, Selasa, dan Rabu 6; Kamis 3, paling banyak 4" */
function sebutJumlahPengajar(kota) {
  const kelompok = [], jumlah = DATA.master.jumlahPengajar[kota] || {};
  HARI.filter(h => jumlah[h]).forEach(h => {
    const { butuh, maks } = jumlah[h], teks = maks > butuh ? `${butuh}, paling banyak ${maks}` : String(butuh), akhir = kelompok[kelompok.length - 1];
    if (akhir && akhir.teks === teks) akhir.hari.push(h); else kelompok.push({ teks: teks, hari: [h] });
  });
  return kelompok.map(k => `${sebutHari(k.hari)} ${k.teks}`).join('; ') || 'Mengikuti jumlah kelas yang belajar bersamaan';
}
/** Pengajar yang jumlah sesinya di luar kota diutamakan: [{ inisial, utama }]. */
const daftarUtama = () => DATA.master.pengajar.filter(g => g.utama_sesi_luar_kota).map(g => ({ inisial: g.inisial, utama: g.utama_sesi_luar_kota }));
const sebutUtama = daftar => sebutDaftar(daftar.map(k => `${k.inisial} ${k.utama} sesi`));
/** Semua nilai yang bisa dikirim ke server, untuk dibandingkan dengan bawaannya dan untuk mengembalikannya. */
const semuaAturan = () => Object.assign({}, DATA.master.aturan, { jumlahPengajar: DATA.master.jumlahPengajar, sesiUtama: daftarUtama() });
const teksUrut = x => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(n => [n, v[n]])) : v));

function renderAturan() {
  const a = DATA.master.aturan;
  if (!a) { qs('#aturanIsi').innerHTML = '<p class="muted">Mengambil aturan…</p>'; qs('#aturanUrutan').innerHTML = ''; return; }
  qs('#btnAturanBawaan').disabled = teksUrut(semuaAturan()) === teksUrut(DATA.master.aturanBawaan);
  const utama = daftarUtama(), campuran = a.kelasCampuran;
  const pilih = (nama, pilihan) => `<div class="segmented" role="group" aria-label="${esc(JUDUL_ATURAN[nama][0])}">${pilihan.map(([nilai, teks]) =>
    `<button type="button" data-aturan="${nama}" data-nilai="${nilai}" aria-pressed="${String(a[nama]) === String(nilai)}">${teks}</button>`).join('')}</div>`;
  const ubahLewat = (kelas, data, judul) => `<button type="button" class="btn btn-outline btn-sm ${kelas}" ${data} aria-label="Ubah ${esc(judul)}">${ikon('pencil')}<span>Ubah</span></button>`;
  const baris = (judul, isi, kendali) => `<div class="aturan-baris"><div><strong>${judul}</strong><small>${isi}</small></div>${kendali}</div>`;
  const biasa = (nama, kendali) => baris(JUDUL_ATURAN[nama][0], JUDUL_ATURAN[nama][1], kendali);
  qs('#aturanIsi').innerHTML = [
    ['Pengajar di satu kelas pada hari yang sama', biasa('berurutan', pilih('berurutan', TINGKAT_LARANGAN)) + biasa('kembali', pilih('kembali', TINGKAT_LARANGAN))],
    ['Pembagian sesi', biasa('minSesi', pilih('minSesi', [[1, '1'], [2, '2'], [3, '3']])) +
      biasa('jarakMateri', `<select class="select" data-aturan="jarakMateri" aria-label="${JUDUL_ATURAN.jarakMateri[0]}">${Array.from({ length: 14 }, (x, i) => `<option value="${i + 1}" ${a.jarakMateri === i + 1 ? 'selected' : ''}>${i + 1} hari</option>`).join('')}</select>`) +
      biasa('kelasPadat', pilih('kelasPadat', [[true, 'Boleh'], [false, 'Tidak']])) +
      baris(campuran.length ? `Komposisi rumpun untuk kelas ${esc(sebutDaftar(campuran))}` : 'Komposisi rumpun materi', campuran.length ? `Satu sesi sehari, dengan ${sebutKomposisi(a.komposisi)} dalam sepekan.` : 'Belum ada kelas yang memakainya.', ubahLewat('btn-komposisi', '', 'komposisi rumpun'))],
    ['Sipirok dan Panyabungan', KOTA_BERKELAS.map(kota => baris(`Jumlah pengajar ke ${kota} tiap hari`, sebutJumlahPengajar(kota) + '.', ubahLewat('btn-jumlah', `data-kota="${kota}"`, `jumlah pengajar ke ${kota}`))).join('') +
      biasa('satuMateri', pilih('satuMateri', TINGKAT_ANJURAN)) +
      baris('Sesi yang diutamakan per pengajar', utama.length ? `${esc(sebutUtama(utama))} sehari. Boleh lebih bila tanpa itu ada sesi yang kosong.` : 'Tidak ada. Semua pengajar diperlakukan sama, sampai batas sesinya masing-masing.', ubahLewat('btn-utama', '', 'sesi yang diutamakan per pengajar'))]
  ].map(([judul, isi]) => `<section class="aturan-kelompok"><h3>${judul}</h3>${isi}</section>`).join('');

  const u = urutanAturan(a, utama);
  const daftar = isi => `<ol>${isi.map(x => `<li>${x}</li>`).join('')}</ol>`;
  qs('#aturanUrutan').innerHTML = `<section><h3>1. Tidak pernah dilanggar</h3><p class="muted">Lebih baik sesinya kosong daripada aturan ini dilanggar. Sesi kosong dilaporkan bersama sarannya.</p>${daftar(u.mutlak)}</section>
    <div><section><h3>2. Semua sesi terisi</h3><p class="muted">Selama aturan nomor 1 dipatuhi, Generate mencari cara mengisi semua sesi. Untuk itu, yang ada di nomor 3 boleh dilewati.</p></section>
    <section><h3>3. Diutamakan</h3><p class="muted">Dari yang paling didahulukan.</p>${daftar(u.utama)}</section></div>`;
}
const JUDUL_ATURAN = {
  berurutan: ['Pengajar yang sama dua sesi berurutan', 'Misalnya sesi 1 dan 2 di satu kelas diisi pengajar yang sama, walaupun materinya berbeda.'],
  kembali: ['Pengajar yang sama di sesi 1 dan 3', 'Sesi 2 diisi pengajar lain, lalu pengajar sesi 1 masuk lagi. “Hindari” berarti hanya dipakai bila sesinya akan kosong.'],
  minSesi: ['Minimal sesi pengajar dalam sehari', 'Pengajar yang sudah masuk pada satu hari diisi dulu sampai sejumlah ini, baru pengajar lain.'],
  jarakMateri: ['Jarak materi yang sama di satu kelas', 'Dihitung juga dari pekan sebelum dan sesudahnya.'],
  kelasPadat: ['Kelas lebih padat dari biasanya pada satu hari', 'Dipakai hanya bila tanpa itu ada sesi yang kosong, misalnya karena hari libur.'],
  satuMateri: ['Satu pengajar satu materi dalam sehari', 'Berlaku di Sipirok dan Panyabungan.']
};
/** Aturan yang sedang berlaku dengan kata-kata, dari yang mutlak sampai yang diutamakan. Urutannya mengikuti biaya di Scheduler.gs. */
function urutanAturan(a, utama) {
  const di = (menu, teks) => ` <a href="#${menu}">${teks}</a>`;
  const kalimat = {
    berurutan: 'Pengajar yang sama tidak masuk dua sesi berurutan di satu kelas pada hari yang sama.',
    kembali: 'Tiga sesi sehari di satu kelas diisi tiga pengajar berbeda.',
    satuMateri: 'Di Sipirok dan Panyabungan, satu pengajar membawa satu materi dalam sehari.',
    kelasPadat: 'Sesi satu kelas dibagi rata ke hari-hari masuknya, tidak menumpuk pada satu hari.'
  };
  const bila = (nama, tingkat) => (a[nama] === tingkat ? [kalimat[nama]] : []);
  return {
    mutlak: [
      `Pengajar, kelas, dan ruangan tidak bentrok pada jam yang sama.${di('kurikulum', 'Kapasitas ruangan')}`,
      `Kelas hanya masuk pada hari dan jamnya, dan tidak pada hari libur.${di('kurikulum', 'Jam kelas')}${di('libur', 'Hari libur')}`,
      `Pengajar hanya mengajar materi, kelas, dan lokasi yang diizinkan, pada jam ia bisa mengajar, dan tidak saat berhalangan.${di('pengajar', 'Data pengajar')}`,
      `Batas sesi pengajar dalam sehari, sepekan, dan di luar kota tidak terlewati.${di('pengajar', 'Batas sesi')}`,
      'Dalam sehari pengajar hanya mengajar di satu kota, kecuali yang diizinkan di dua kota.',
      `Begitu ada nama yang dipilih ke Sipirok atau Panyabungan, hanya nama itu yang dipakai di sana. Jumlahnya tidak lebih dari yang diatur di atas.${di('luarkota', 'Pilih nama')}`,
      ...bila('berurutan', 'wajib'), ...bila('kembali', 'wajib'), ...bila('satuMateri', 'wajib'), ...(a.kelasPadat ? [] : [kalimat.kelasPadat]),
      `Materi yang sama di satu kelas berjarak minimal ${a.jarakMateri} hari.`,
      ...(a.kelasCampuran.length ? [`Kelas ${esc(sebutDaftar(a.kelasCampuran))} masuk satu sesi sehari, dengan ${sebutKomposisi(a.komposisi)} dalam sepekan.`] : [])
    ],
    utama: [
      ...bila('berurutan', 'utamakan'), ...bila('kembali', 'utamakan'), ...(a.kelasPadat ? [kalimat.kelasPadat] : []),
      ...(utama.length ? [`Di Sipirok dan Panyabungan, ${esc(sebutUtama(utama))} sehari.`] : []),
      'Pengajar yang berangkat ke Sipirok dan Panyabungan tidak lebih dari yang dibutuhkan. Tambahannya dipakai hanya bila perlu.',
      ...bila('satuMateri', 'utamakan'),
      ...(a.minSesi > 1 ? [`Pengajar yang sudah masuk pada satu hari mendapat minimal ${a.minSesi} sesi, baru pengajar lain.`] : []),
      'Materi yang belum ada pada pekan ini didahulukan, lalu yang paling lama tidak diajarkan.',
      'Sesi dibagi rata antar pengajar, berdekatan jamnya, dan tidak berpindah lokasi.'
    ]
  };
}

/** Kirim aturan yang berubah saja. Layar berubah seketika, dan kembali seperti semula bila gagal tersimpan. */
function kirimAturan(isi, berhasil) {
  const m = DATA.master, periode = APP_STATE.periodeAktif, tempat = APP_STATE.menu;
  const cadangan = {};
  ['aturan', 'jumlahPengajar', 'pengajar', 'kurikulum'].forEach(k => { cadangan[k] = m[k]; });
  m.aturan = Object.assign({}, m.aturan, Object.fromEntries(Object.keys(isi).filter(k => k in m.aturan).map(k => [k, isi[k]])));
  if (isi.jumlahPengajar) m.jumlahPengajar = Object.assign({}, m.jumlahPengajar, isi.jumlahPengajar);
  if (isi.sesiUtama) m.pengajar = m.pengajar.map(g => Object.assign({}, g, { utama_sesi_luar_kota: (isi.sesiUtama.find(k => k.inisial === g.inisial) || { utama: 0 }).utama }));
  gambarUlang();
  const sebelum = pekanIni().validasi.totalKonflik;
  ubah('apiSaveAturan', [isi, periode], {
    tempat: tempat,
    berhasil: res => { terimaMaster(res); terimaPekan(periode, res); kabariBentrok(tempat, periode, sebelum); if (berhasil) berhasil(); },
    batal: () => Object.assign(m, cadangan)
  });
}
function ketukAturan(el) {
  const nama = el.dataset.aturan, teks = el.dataset.nilai || el.value;
  const nilai = nama === 'kelasPadat' ? teks === 'true' : /^\d+$/.test(teks) ? Number(teks) : teks;
  if (DATA.master.aturan[nama] === nilai) return;
  kirimAturan({ [nama]: nilai });
  const kini = qs(`[data-aturan="${nama}"][data-nilai="${teks}"], select[data-aturan="${nama}"]`); // tombolnya digambar ulang
  if (kini) kini.focus({ preventScroll: true });
}
function kembalikanAturan() {
  const semula = semuaAturan();
  kirimAturan(DATA.master.aturanBawaan, () => pesan('aturan', 'baik', 'Semua aturan kembali ke bawaan.', { label: 'Batalkan', lakukan: () => kirimAturan(semula) }));
}

function openJumlahModal(kota) {
  const diatur = DATA.master.jumlahPengajar[kota] || {}, kini = jumlahKota(kota);
  const hari = HARI.filter(h => kini[h] || diatur[h] || KOTA[kota].hari.includes(h));
  APP_STATE.jumlahDibuka = kota;
  qs('#jumlahJudul').textContent = `Jumlah pengajar ke ${kota}`;
  qs('#jumlahIsi').innerHTML = '<span></span><span class="field-label">Butuh</span><span class="field-label">Paling banyak</span>' + hari.map(h => {
    const n = diatur[h] || kini[h] || { butuh: '', maks: '' };
    const isian = (jenis, teks) => `<input type="number" class="input" min="1" max="30" inputmode="numeric" data-hari="${h}" data-jenis="${jenis}" value="${n[jenis]}" aria-label="${h}, ${teks}" />`;
    return `<strong>${h}</strong>${isian('butuh', 'jumlah yang dibutuhkan')}${isian('maks', 'jumlah paling banyak')}${
      diatur[h] && kini[h] && kini[h].butuh < diatur[h].butuh ? `<small class="muted">Kelas yang belajar bersamaan pada hari ${h} hanya ${kini[h].butuh}, jadi yang dipakai ${kini[h].butuh}${kini[h].maks > kini[h].butuh ? ` sampai ${kini[h].maks}` : ''}.</small>` : ''}`;
  }).join('');
  qs('#jumlahNote').textContent = '';
  bukaDialog('#jumlahModal');
}
/** Jumlah paling banyak ikut naik bila yang dibutuhkan dinaikkan melewatinya. */
function jumlahDiubah(el) {
  if (el.dataset.jenis !== 'butuh') return;
  const maks = qs(`#jumlahIsi [data-hari="${el.dataset.hari}"][data-jenis="maks"]`);
  if (Number(maks.value) < Number(el.value)) maks.value = el.value;
}
function simpanJumlah() {
  const kota = APP_STATE.jumlahDibuka, jumlah = {}, lama = DATA.master.jumlahPengajar[kota] || {};
  let masalah = '';
  qsa('#jumlahIsi [data-jenis="butuh"]').forEach(el => {
    const h = el.dataset.hari, maks = qs(`#jumlahIsi [data-hari="${h}"][data-jenis="maks"]`).value;
    if (!el.value && !maks) return; // hari tanpa kelas boleh dikosongkan
    const n = { butuh: Math.round(Number(el.value)), maks: Math.round(Number(maks || el.value)) };
    masalah = masalah || (n.butuh < 1 || n.maks > 30 ? `Jumlah hari ${h} harus 1 sampai 30.` : n.maks < n.butuh ? `Jumlah paling banyak hari ${h} tidak boleh kurang dari yang dibutuhkan.` : '');
    jumlah[h] = n;
  });
  qs('#jumlahNote').textContent = masalah;
  if (masalah) return;
  tutupDialog();
  const baru = Object.assign({}, lama, jumlah);
  if (teksUrut(baru) !== teksUrut(lama)) kirimAturan({ jumlahPengajar: { [kota]: baru } });
}

function openUtamaModal() {
  APP_STATE.utamaDibuka = daftarUtama();
  gambarUtama();
  bukaDialog('#utamaModal');
}
function gambarUtama() {
  const pilihan = APP_STATE.utamaDibuka;
  qs('#utamaIsi').innerHTML = pilihan.map((k, i) => `<div><span><strong>${esc(k.inisial)}</strong> ${esc((guruObj(k.inisial) || { nama_lengkap: '' }).nama_lengkap)}</span>
      <select class="select" data-ke="${i}" aria-label="Sesi yang diutamakan untuk ${esc(k.inisial)}">${[1, 2, 3].map(n => `<option value="${n}" ${k.utama === n ? 'selected' : ''}>${n} sesi</option>`).join('')}</select>
      <button type="button" class="btn btn-outline-danger btn-sm" data-lepas="${i}" aria-label="Lepaskan ${esc(k.inisial)}">Lepas</button></div>`).join('') || '<p class="muted">Belum ada pengajar yang diatur.</p>';
  qs('#utamaTambah').innerHTML = '<option value="">Pilih pengajar</option>' + DATA.master.pengajar.filter(g => !pilihan.some(k => k.inisial === g.inisial))
    .map(g => `<option value="${esc(g.inisial)}">${esc(namaPengajar(g))}</option>`).join('');
}
function simpanUtama() {
  const urut = daftar => teksUrut(daftar.slice().sort((a, b) => a.inisial.localeCompare(b.inisial))), daftar = APP_STATE.utamaDibuka;
  tutupDialog();
  if (urut(daftar) !== urut(daftarUtama())) kirimAturan({ sesiUtama: daftar });
}

function openKomposisiModal() {
  const a = DATA.master.aturan;
  qs('#komposisiAngka').innerHTML = Object.keys(a.komposisi).map(r => `<label>${r}<input type="number" class="input" min="0" max="6" inputmode="numeric" data-rumpun="${r}" value="${a.komposisi[r]}" /></label>`).join('');
  qs('#komposisiKelas').innerHTML = kelasDi(semuaKelas(), INDUK).filter(k => k.aktif || isCampuran(k.kode_kelas))
    .map(k => `<label class="pil-mapel"><input type="checkbox" value="${esc(k.kode_kelas)}" ${isCampuran(k.kode_kelas) ? 'checked' : ''} /><span>${esc(k.kode_kelas)}</span></label>`).join('');
  qs('#komposisiNote').textContent = '';
  bukaDialog('#komposisiModal');
}
function simpanKomposisi() {
  const a = DATA.master.aturan;
  const komposisi = Object.fromEntries(qsa('#komposisiAngka input').map(i => [i.dataset.rumpun, Math.round(Number(i.value)) || 0]));
  const kelas = qsa('#komposisiKelas input:checked').map(i => i.value.toUpperCase());
  const jumlah = Object.values(komposisi).reduce((n, x) => n + x, 0);
  const lebih = kelas.map(kelasObj).filter(k => k && k.sesi_per_minggu > jumlah);
  const masalah = Object.values(komposisi).some(x => x < 0) || jumlah < 1 || jumlah > 6 ? 'Jumlah materinya harus 1 sampai 6 dalam sepekan.'
    : lebih.length ? `Komposisinya baru ${jumlah} materi, padahal kelas ${sebutDaftar(lebih.map(k => k.kode_kelas))} masuk ${lebih[0].sesi_per_minggu} sesi per pekan. Tambah materinya, atau kurangi sesi kelasnya di menu Kelas.` : '';
  qs('#komposisiNote').textContent = masalah;
  if (masalah) return;
  tutupDialog();
  const isi = {};
  if (teksUrut(komposisi) !== teksUrut(a.komposisi)) isi.komposisi = komposisi;
  if (kelas.slice().sort().join() !== a.kelasCampuran.slice().sort().join()) isi.kelasCampuran = kelas;
  if (Object.keys(isi).length) kirimAturan(isi);
}

/** Samakan sesi per pekan kelas di satu kota dengan jam masuknya. */
function isiSemuaJam(kota) {
  const periode = APP_STATE.periodeAktif, sebelum = DATA.master.kelas;
  ubah('apiIsiSemuaJamKota', [kota, periode], {
    tempat: 'luarkota',
    sibuk: 'Menyimpan…',
    berhasil: res => {
      terimaMaster(res);
      terimaPekan(periode, res);
      const naik = DATA.master.kelas.filter(k => { const l = sebelum.find(x => x.kode_kelas === k.kode_kelas); return l && l.sesi_per_minggu !== k.sesi_per_minggu; });
      pesan('luarkota', 'baik', `Sesi per pekan ${naik.length} kelas di ${kota} sekarang sebanyak jam masuknya. Jalankan Generate Otomatis untuk mengisinya.`, { label: 'Buka matriks', lakukan: () => switchMenu('matriks') });
    }
  });
}

// --- 7. Hari Libur ---
/** Tanggal libur berurutan yang namanya sama menjadi satu rentang. Hari Minggu di tengahnya tidak memutus rentang. */
function rentangLibur() {
  const hasil = [];
  (DATA.master.daftarLibur || []).forEach(l => {
    const r = hasil[hasil.length - 1], akhir = r && r.tanggal[r.tanggal.length - 1];
    if (r && r.keterangan === l.keterangan && r.kbm_libur === l.kbm_libur && l.tanggal === addDaysIso(akhir, urutanHari(akhir) === 5 ? 2 : 1)) r.tanggal.push(l.tanggal);
    else hasil.push({ tanggal: [l.tanggal], keterangan: l.keterangan, kbm_libur: l.kbm_libur });
  });
  return hasil;
}
const sebutTanggalLibur = r => {
  const tgl = t => `${getDayName(t)}, ${fmtDateId(t)}`;
  return r.tanggal.length === 1 ? tgl(r.tanggal[0]) : `${tgl(r.tanggal[0])} s.d. ${tgl(r.tanggal[r.tanggal.length - 1])}`;
};

function renderLibur() {
  const semua = rentangLibur(), hariIni = hariIniIso();
  const lewat = semua.filter(r => r.tanggal[r.tanggal.length - 1] < hariIni), nanti = semua.filter(r => !lewat.includes(r));
  const menunggu = liburDikirim > 0;
  const baris = r => `<tr>
      <td><strong>${esc(sebutTanggalLibur(r))}</strong>${r.tanggal.length > 1 ? ` <span class="muted">${r.tanggal.length} hari KBM</span>` : ''}</td>
      <td>${esc(r.keterangan)}</td>
      <td><span class="chip ${r.kbm_libur ? 'chip-teal' : ''}">${r.kbm_libur ? 'KBM libur' : 'Tetap masuk'}</span></td>
      <td class="kolom-aksi"><button class="btn btn-outline btn-sm btn-edit-libur" data-mulai="${r.tanggal[0]}" ${menunggu ? 'disabled' : ''}>${ikon('pencil')}<span>Edit</span></button>
        <button class="btn btn-outline-danger btn-sm btn-hapus-libur" data-mulai="${r.tanggal[0]}" ${menunggu ? 'disabled' : ''}>Hapus</button></td>
    </tr>`;
  qs('#liburTable tbody').innerHTML = nanti.map(baris).join('') || '<tr><td colspan="4" class="muted">Belum ada hari libur mulai hari ini. Klik Tambah Libur untuk menulisnya.</td></tr>';
  qs('#liburLewat').hidden = !lewat.length;
  qs('#liburLewat summary').textContent = `Sudah lewat (${lewat.length})`;
  qs('#liburLewatTable tbody').innerHTML = lewat.reverse().map(baris).join('');
}

/** Buka formulir libur. `r` = rentang yang diubah, kosong untuk libur baru. `isian` = ketikan yang gagal disimpan. */
function openLiburModal(r, isian) {
  APP_STATE.liburDibuka = r ? r.tanggal : null;
  const isi = isian || (r ? { mulai: r.tanggal[0], selesai: r.tanggal.length > 1 ? r.tanggal[r.tanggal.length - 1] : '', keterangan: r.keterangan, kbm_libur: r.kbm_libur }
    : { mulai: '', selesai: '', keterangan: '', kbm_libur: true });
  qs('#liburModalJudul').textContent = r ? 'Edit hari libur' : 'Tambah hari libur';
  qs('#lNama').value = isi.keterangan;
  qs('#lMulai').value = isi.mulai;
  qs('#lSelesai').value = isi.selesai;
  qs('#lLibur').checked = isi.kbm_libur;
  qs('#liburNote').textContent = '';
  aturTanggalLibur();
  bukaDialog('#liburModal');
}
const aturTanggalLibur = () => ringkasTanggal('#lMulai', '#lSelesai', '#lRingkas');
/** Sebutkan rentang tanggal yang dipilih di formulir, beserta jumlah hari KBM-nya. */
function ringkasTanggal(selMulai, selSelesai, selRingkas) {
  const mulai = qs(selMulai).value, selesai = qs(selSelesai).value;
  qs(selSelesai).min = mulai;
  const jumlah = !mulai || (selesai && selesai < mulai) ? 0 : tanggalKbm(mulai, selesai || mulai).length;
  qs(selRingkas).textContent = !mulai ? '' : !jumlah ? (selesai && selesai < mulai ? 'Tanggal selesai lebih awal daripada tanggal mulai.' : 'Hari Minggu memang tidak ada KBM.')
    : `${sebutTanggalLibur({ tanggal: selesai && selesai !== mulai ? [mulai, selesai] : [mulai] })}, ${jumlah} hari KBM.`;
}
/** Tanggal Senin sampai Sabtu di antara dua tanggal, paling banyak 120 hari. */
function tanggalKbm(mulai, selesai) {
  const hasil = [];
  for (let t = mulai, n = 0; t <= selesai && n < 120; t = addDaysIso(t, 1), n++) if (urutanHari(t) < 6) hasil.push(t);
  return hasil;
}

let liburDikirim = 0; // perubahan hari libur yang belum dijawab server
function pasangLibur(daftar) {
  DATA.master.daftarLibur = daftar.sort((a, b) => (a.tanggal < b.tanggal ? -1 : 1));
  DATA.master.libur = daftar.filter(l => l.kbm_libur);
}

function saveLibur() {
  const lama = APP_STATE.liburDibuka;
  const isi = { lama: lama || [], mulai: qs('#lMulai').value, selesai: qs('#lSelesai').value || qs('#lMulai').value, keterangan: qs('#lNama').value.trim().replace(/\s+/g, ' '), kbm_libur: qs('#lLibur').checked };
  const semua = DATA.master.daftarLibur || [];
  const tanggal = isi.mulai && isi.selesai >= isi.mulai ? tanggalKbm(isi.mulai, isi.selesai) : [];
  const lain = semua.filter(l => !isi.lama.includes(l.tanggal));
  const ada = lain.filter(l => tanggal.includes(l.tanggal));
  const masalah = !isi.keterangan ? 'Isi nama hari liburnya.'
    : !isi.mulai ? 'Pilih tanggal liburnya.'
    : isi.selesai < isi.mulai ? 'Tanggal selesai harus sama atau sesudah tanggal mulai.'
    : !tanggal.length ? 'Hari Minggu memang tidak ada KBM, jadi tidak perlu ditulis.'
    : ada.length === tanggal.length ? `${fmtDateId(ada[0].tanggal)} sudah tercatat sebagai ${ada[0].keterangan}. Ubah yang sudah ada.` : '';
  qs('#liburNote').textContent = masalah;
  if (masalah) return;
  const baru = lain.map(l => (isi.kbm_libur && tanggal.includes(l.tanggal) ? Object.assign({}, l, { kbm_libur: true }) : l))
    .concat(tanggal.filter(t => !ada.some(l => l.tanggal === t)).map(t => ({ tanggal: t, keterangan: isi.keterangan, kbm_libur: isi.kbm_libur })));
  tutupDialog();
  kirimLibur('apiSaveLibur', isi, baru, res => {
    const n = (res.terdampak || []).reduce((jumlah, t) => jumlah + t.jumlah, 0);
    if (!n) return;
    const pekan = res.terdampak[0].periode_minggu;
    pesan('libur', 'info', `Libur tersimpan. ${n} sesi sudah terlanjur dijadwalkan pada tanggal itu, di pekan ${sebutDaftar(res.terdampak.map(t => fmtPekan(t.periode_minggu)))}. Buka pekannya, lalu jalankan Generate Otomatis.`,
      { label: 'Buka pekan ' + fmtPekan(pekan), lakukan: () => { switchMenu('matriks'); muatPekan(pekan); } });
  }, { label: 'Buka formulirnya lagi', lakukan: () => openLiburModal(lama && { tanggal: lama }, isi) });
}

function hapusLibur(r) {
  const isi = { lama: [], mulai: r.tanggal[0], selesai: r.tanggal[r.tanggal.length - 1], keterangan: r.keterangan, kbm_libur: r.kbm_libur };
  const semua = DATA.master.daftarLibur;
  kirimLibur('apiDeleteLibur', r.tanggal, semua.filter(l => !r.tanggal.includes(l.tanggal)), () =>
    pesan('libur', 'baik', `${r.keterangan} dihapus.`, { label: 'Kembalikan', lakukan: () => kirimLibur('apiSaveLibur', isi, semua.slice(), () => {}) }));
}

function kirimLibur(fnName, isi, daftarBaru, sesudah, aksiGagal) {
  const periode = APP_STATE.periodeAktif;
  const cadangan = { libur: DATA.master.libur, daftarLibur: DATA.master.daftarLibur };
  pasangLibur(daftarBaru);
  liburDikirim++;
  gambarUlang();
  ubah(fnName, [isi, periode], {
    tempat: 'libur',
    berhasil: res => { liburDikirim--; terimaMaster(res); terimaPekan(periode, res); sesudah(res); },
    batal: () => { liburDikirim--; Object.assign(DATA.master, cadangan); },
    aksiGagal: aksiGagal
  });
}

// --- 8. Ekspor & WA ---
function renderExportSummary() {
  const p = pekanIni();
  const { luarKota, validasi: v } = p;
  const lokasiSesi = {};
  DATA.master.kelas.forEach(k => { lokasiSesi[k.kode_kelas] = kelompokLokasi(k.lokasi); });
  const sesiDi = lokasi => p.jadwal.filter(j => lokasi.includes(lokasiSesi[j.kode_kelas])).length;
  gambarPilihanLokasi('#lokasiEkspor', () => null);

  const tampil = lokasiTampil(), berisi = SEMUA_LOKASI.filter(l => sesiDi([l]));
  const satu = tampil.length === 1;
  const pekan = [0, 1, 2, 3, 4, 5].map(i => addDaysIso(APP_STATE.periodeAktif, i));
  const libur = pekan.map(liburPada).filter(Boolean);
  const kurang = satu ? (v.kekurangan || []).filter(k => lokasiSesi[k.kode_kelas] === tampil[0]).reduce((n, k) => n + k.kurang, 0) : v.totalKurang;
  const bentrok = satu ? v.conflicts.filter(c => lokasiSesi[c.kode_kelas] === tampil[0]).length : v.totalKonflik;
  const kota = kotaLokasi(tampil[0]);
  const tugas = satu && kota !== INDUK ? luarKota.filter(lk => lk.kota === kota) : luarKota;
  const tabSiswa = (satu ? tampil : berisi).map(l => (LOKASI_LUAR[l] ? LOKASI_LUAR[l].tab : 'JADWAL_SISWA'));
  qs('#waWeeklyBox').textContent = !p.ada ? kalimatKosong(p, '') : [
    `*JADWAL KBM SSC ${(satu ? tampil[0] : INDUK).toUpperCase()}*`,
    `Pekan Mulai : Senin, ${fmtDateId(APP_STATE.periodeAktif)}`,
    `Total Sesi  : ${satu ? sesiDi(tampil) : v.totalSesi} sesi`,
    ...(!satu && berisi.length > 1 ? berisi.map(l => `- ${l}: ${sesiDi([l])} sesi`) : []),
    ...(kurang ? [`Belum Ada   : ${kurang} sesi`] : []),
    `Status Cek  : ${!bentrok ? 'AMAN (0 bentrok)' : bentrok + ' konflik'}`,
    ...(libur.length ? ['', '*Hari Libur:*', ...libur.map(l => `- ${getDayName(l.tanggal)}, ${fmtDateId(l.tanggal)}: ${l.keterangan}`)] : []),
    '',
    '*Penugasan Luar Kota:*',
    ...(tugas.length ? tugas.map(lk => `- ${lk.inisial}: ${lk.kota} (${sebutHari(lk.hari)})`) : ['- Tidak ada penugasan luar kota.']),
    '',
    `Silakan cek tab ${sebutDaftar(tabSiswa.length ? tabSiswa : ['JADWAL_SISWA'])} (untuk grup siswa) dan JADWAL_PENGAJAR (untuk grup pengajar) di Google Sheets.`
  ].join('\n');
}

function syncToSheets(btn) {
  const tempat = APP_STATE.menu;
  btn.disabled = true;
  ubah('apiExportToSheets', [APP_STATE.periodeAktif], {
    tempat: tempat,
    berhasil: res => { pesan(tempat, 'baik', res.message); tandaiTombol(btn, 'Tersinkron'); },
    aksiGagal: { label: 'Coba lagi', lakukan: () => syncToSheets(btn) }
  }).then(() => { btn.disabled = false; });
}

/** Satu berkas untuk lokasi yang dipilih. Tiap lokasi mendapat tabelnya sendiri, karena jam dan kelasnya berbeda. */
function downloadCsv(mode, btn) {
  const slot = {};
  pekanIni().jadwal.forEach(j => { slot[kunciSlot(j)] = j; });
  const semua = DATA.master.kelas.filter(k => !k.belum_diatur);
  const tampil = lokasiTampil().filter((l, i, d) => kelasDi(semua, l).length || d.length === 1);
  const rows = [];
  tampil.forEach(lokasi => {
    const kelasList = kelasDi(semua, lokasi);
    if (tampil.length > 1) rows.push(...(rows.length ? [['']] : []), [lokasi.toUpperCase()]);
    rows.push(['HARI_TANGGAL', 'WAKTU', ...kelasList.map(k => k.kode_kelas)]);
    HARI.forEach((hari, dIdx) => {
      const tanggal = addDaysIso(APP_STATE.periodeAktif, dIdx), libur = liburPada(tanggal);
      [1, 2, 3].forEach(sesi => {
        rows.push([`${hari}, ${fmtDateId(tanggal)}${libur ? ' (LIBUR ' + libur.keterangan + ')' : ''}`, jamSesi(hari, sesi, mode, lokasi), ...kelasList.map(k => {
          const hit = slot[`${tanggal}|${sesi}|${k.kode_kelas}`];
          return !hit ? '' : mode === 'siswa' ? mapelLabel(hit.kode_mapel) : `${mapelLabel(hit.kode_mapel)} (${hit.inisial_pengajar})`;
        })]);
      });
    });
  });
  const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  const a = document.createElement('a');
  a.href = url;
  const nama = tampil.length === 1 && tampil[0] !== INDUK ? '_' + tampil[0].toUpperCase().replace(/\W+/g, '_') : '';
  a.download = `JADWAL_${mode.toUpperCase()}${nama}_${APP_STATE.periodeAktif}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  tandaiTombol(btn, 'Terunduh');
}

async function copyText(btn, str) {
  try {
    await navigator.clipboard.writeText(str);
    tandaiTombol(btn, 'Tersalin');
  } catch (err) {
    pesan(APP_STATE.menu, 'gagal', 'Peramban ini tidak mengizinkan salin otomatis. Blok teksnya, lalu salin secara manual.');
  }
}

/** Yang dicetak selalu tabel sepekan. */
function cetak() {
  switchMenu('matriks');
  setTimeout(() => { sesuaikanCetak(); window.print(); }, 150);
}

// --- Mulai ---
/**
 * Mencari ukuran huruf terbesar yang membuat enam hari tetap muat di satu halaman A4 mendatar.
 * Ukuran halaman, lebar kolom hari dan jam, serta jarak tepi sel sama dengan bagian @media print di style.css.
 */
function sesuaikanCetak() {
  qsa('.blok-lokasi[data-jumlah]').forEach(blok => sesuaikanCetakTabel(blok, Number(blok.dataset.jumlah)));
}
function sesuaikanCetakTabel(blok, jumlahKelas) {
  const baris = Array.from(blok.querySelectorAll('tbody tr'), tr => [...tr.querySelectorAll('td.slot-cell:not(.empty)')]);
  const lebarSel = (1082 - 28 - 54) / jumlahKelas - 3;
  const ukur = document.createElement('div');
  ukur.className = 'ukur-cetak';
  ukur.style.width = `${lebarSel}px`;
  ukur.innerHTML = baris.map(sel => sel.map(td => `<div>${td.innerHTML}</div>`).join('')).join('');
  document.body.appendChild(ukur);
  const kotak = [...ukur.children];
  let huruf = jumlahKelas > 8 ? 11 : 14; // tabel berkolom sedikit boleh memakai huruf yang lebih besar
  let tinggi = 0;
  for (; huruf > 6; huruf -= 0.25) {
    ukur.style.fontSize = `${huruf}px`;
    let ke = 0;
    tinggi = 0;
    let melebar = false;
    baris.forEach(sel => {
      let tertinggi = 11;
      sel.forEach(() => {
        const k = kotak[ke++];
        tertinggi = Math.max(tertinggi, k.getBoundingClientRect().height);
        if (k.scrollWidth > k.clientWidth) melebar = true;
      });
      tinggi += tertinggi + 5;
    });
    if (tinggi <= 680 && !melebar) break;
  }
  ukur.remove();
  // Sisa tinggi halaman dibagi rata supaya baris tidak berdempetan
  const longgar = Math.max(0, Math.min(8, (674 - tinggi) / baris.length));
  blok.style.setProperty('--huruf-cetak', `${huruf}px`);
  blok.style.setProperty('--jarak-cetak', `${(2 + longgar / 2).toFixed(2)}px`);
}

function pasangKejadian() {
  window.addEventListener('beforeprint', sesuaikanCetak);
  window.addEventListener('resize', () => requestAnimationFrame(aturLebarTabel));
  const klik = (sel, fn) => qsa(sel).forEach(el => el.addEventListener('click', () => fn(el)));
  klik('.nav-btn[data-menu]', b => switchMenu(b.dataset.menu));
  klik('.tombol-menu', () => bukaMenu(!document.body.classList.contains('menu-terbuka')));
  klik('#sidebarLatar', () => bukaMenu(false));
  klik('.tombol-keluar', keluar);

  klik('#btnMuat', () => muatPekan(APP_STATE.periodeAktif));
  klik('#btnPekanLalu', () => muatPekan(addDaysIso(APP_STATE.periodeAktif, -7)));
  klik('#btnPekanDepan', () => muatPekan(addDaysIso(APP_STATE.periodeAktif, 7)));
  qs('#periodeInput').addEventListener('change', e => { if (e.target.value) muatPekan(seninDari(e.target.value)); });
  qs('#periodeInput').addEventListener('click', e => { try { e.target.showPicker(); } catch (err) { /* peramban membuka pemilih tanggal sendiri */ } });

  klik('#btnGenerate', runAutoGenerate);
  klik('button[data-mode]', b => { APP_STATE.mode = b.dataset.mode; simpanTampilan(); gambarUlang(); });
  klik('button[data-tampilan]', b => { APP_STATE.tampilan = b.dataset.tampilan; simpanTampilan(); gambarUlang(); });
  klik('#btnSyncFromMatrix, #btnExportSheets', syncToSheets);
  klik('#btnPrintMatrix, #btnPrintFromExport', cetak);
  klik('#btnExportCsvSiswa', b => downloadCsv('siswa', b));
  klik('#btnExportCsvPengajar', b => downloadCsv('pengajar', b));
  klik('#btnCopyWaWeekly', b => copyText(b, qs('#waWeeklyBox').textContent));
  klik('#btnCopyWaInval', b => copyText(b, qs('#waInvalBox').textContent));

  klik('#btnOpenAddLk', () => openLkModal(null));
  qs('#lkForm').addEventListener('submit', e => { e.preventDefault(); saveLkModal(); });
  qs('#lkKota').addEventListener('change', () => isiFormTugas(qs('#lkGuru').value, null));
  qs('#lkHari').addEventListener('change', () => { qs('#lkHari').dataset.disentuh = '1'; });
  qs('#rencanaForm').addEventListener('submit', e => { e.preventDefault(); simpanRencana(); });
  qs('#rencanaIsi').addEventListener('change', hitungRencana);
  klik('#btnSalinRencana', salinRencanaLalu);
  klik('#btnAturanBawaan', kembalikanAturan);
  qs('#jumlahForm').addEventListener('submit', e => { e.preventDefault(); simpanJumlah(); });
  qs('#jumlahIsi').addEventListener('input', e => jumlahDiubah(e.target));
  qs('#utamaForm').addEventListener('submit', e => { e.preventDefault(); simpanUtama(); });
  qs('#utamaIsi').addEventListener('change', e => { APP_STATE.utamaDibuka[e.target.dataset.ke].utama = Number(e.target.value); });
  qs('#utamaIsi').addEventListener('click', e => { const b = e.target.closest('[data-lepas]'); if (b) { APP_STATE.utamaDibuka.splice(Number(b.dataset.lepas), 1); gambarUtama(); } });
  qs('#utamaTambah').addEventListener('change', e => { if (e.target.value) { APP_STATE.utamaDibuka.push({ inisial: e.target.value, utama: 1 }); gambarUtama(); } });
  qs('#komposisiForm').addEventListener('submit', e => { e.preventDefault(); simpanKomposisi(); });
  klik('#btnCariInval', searchSubstitutes);
  klik('#btnSaveSlot', () => saveSlotModal(false));
  klik('#btnClearSlot', () => saveSlotModal(true));
  qs('#slotMapel').addEventListener('change', () => isiPilihanGuru(qs('#slotGuru').value));
  klik('#btnOpenAddTeacher', () => openTeacherModal(''));
  qs('#teacherForm').addEventListener('submit', e => { e.preventDefault(); saveTeacher(); });
  qs('#tInisial').addEventListener('input', periksaInisial);
  ['#tKelasSemua', '#tKelasTertentu', '#tKelas', '#tNi', '#tSipirok', '#tPanya'].forEach(id => qs(id).addEventListener('change', aturPilihanKelas));
  ['#tJamSemua', '#tJamTertentu', '#tJam'].forEach(id => qs(id).addEventListener('change', aturJamMengajar));
  qs('#tJam').addEventListener('click', e => { const t = e.target.closest('.jam-judul'); if (t) { ketukJudulJam('#tJam', t, false); aturJamMengajar(); } });
  klik('#btnSemuaKelas', centangSemuaKelas);
  klik('#btnOpenAddKelas', () => openKelasModal(''));
  qs('#kelasForm').addEventListener('submit', e => { e.preventDefault(); saveKelas(); });
  qs('#kKode').addEventListener('input', periksaKodeKelas);
  qs('#kProgram').addEventListener('input', periksaKodeKelas);
  qs('#btnJamBawaan').addEventListener('click', () => { pakaiJamBawaan(); hitungJamKelas(); });
  const jamKelasDiubah = () => { APP_STATE.jamKelasBebas = false; hitungJamKelas(); };
  qs('#kJam').addEventListener('change', jamKelasDiubah);
  qs('#kSesi').addEventListener('input', () => { qs('#kSesi').dataset.disentuh = '1'; hitungJamKelas(); });
  qs('#btnIsiJam').addEventListener('click', () => { qs('#kSesi').value = bacaJamKelas().muat; qs('#kSesi').dataset.disentuh = '1'; hitungJamKelas(); });
  qs('#kJam').addEventListener('click', e => { const t = e.target.closest('.jam-judul'); if (t) { ketukJudulJam('#kJam', t, true); jamKelasDiubah(); } });
  qs('#kRuangan').addEventListener('change', gantiRuangKelas);
  qs('#kSalin').addEventListener('change', salinKelas);
  qs('#kMapel').addEventListener('change', hitungMateriKelas);
  klik('#btnMapelBaru', () => bukaMapelBaru(true));
  klik('#btnBatalMapelBaru', () => bukaMapelBaru(false));
  klik('#btnTambahMapelBaru', tambahMapelBaru);
  qs('#mbNama').addEventListener('input', () => { if (!qs('#mbKode').dataset.disentuh) qs('#mbKode').value = usulKodeMapel(qs('#mbNama').value); });
  qs('#mbKode').addEventListener('input', () => { qs('#mbKode').dataset.disentuh = '1'; });
  qs('#mapelBaruIsian').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); tambahMapelBaru(); } });
  klik('#btnOpenAddRuang', () => openRuangModal(''));
  qs('#ruangForm').addEventListener('submit', e => { e.preventDefault(); saveRuang(); });
  qs('#jamForm').addEventListener('submit', e => { e.preventDefault(); saveJam(); });
  qs('#jSendiri').addEventListener('change', aturIsianJam);
  qs('#jIkut').addEventListener('change', aturIsianJam);
  qs('#jIsian').addEventListener('change', e => { if (e.target.dataset.ujung === 'mulai') usulJamSelesai(e.target); });
  klik('#btnJamSemuaHari', terapkanJamSenin);
  klik('#btnOpenAddLibur', () => openLiburModal(null));
  qs('#liburForm').addEventListener('submit', e => { e.preventDefault(); saveLibur(); });
  qs('#lMulai').addEventListener('change', aturTanggalLibur);
  qs('#lSelesai').addEventListener('change', aturTanggalLibur);
  klik('#btnOpenAddHalangan', () => openHalanganModal(null));
  qs('#halanganForm').addEventListener('submit', e => { e.preventDefault(); saveHalangan(); });
  qs('#hMulai').addEventListener('change', aturTanggalHalangan);
  qs('#hSelesai').addEventListener('change', aturTanggalHalangan);
  klik('.tutup-dialog', tutupDialog);

  // Isi yang digambar ulang: satu pendengar untuk seluruh halaman
  document.addEventListener('click', e => {
    const cari = sel => e.target.closest(sel);
    let el;
    if ((el = cari('.buka-slot'))) openSlotModal(el.dataset.tgl, Number(el.dataset.sesi), el.dataset.kelas);
    else if ((el = cari('.tab-hari'))) { APP_STATE.hari = Number(el.dataset.hari); gambarUlang(); simpanKePerangkat(); qs(`.tab-hari[data-hari="${APP_STATE.hari}"]`).focus(); }
    else if ((el = cari('[data-gulir]'))) { e.preventDefault(); qs('#' + el.dataset.gulir).scrollIntoView({ block: 'start' }); }
    else if ((el = cari('.pil-hari'))) ketukHari(el);
    else if ((el = cari('.pil-lokasi'))) { APP_STATE.lokasi = el.dataset.lokasi; simpanTampilan(); gambarUlang(); }
    else if ((el = cari('.btn-edit-ruang'))) openRuangModal(el.dataset.ruang);
    else if ((el = cari('.btn-edit-jam'))) openJamModal(el.dataset.lokasi);
    else if ((el = cari('.btn-edit-libur'))) openLiburModal(rentangLibur().find(r => r.tanggal[0] === el.dataset.mulai));
    else if ((el = cari('.btn-hapus-libur'))) hapusLibur(rentangLibur().find(r => r.tanggal[0] === el.dataset.mulai));
    else if ((el = cari('.btn-edit-halangan'))) openHalanganModal(cariHalangan(el.dataset.kunci));
    else if ((el = cari('.btn-hapus-halangan'))) hapusHalangan(cariHalangan(el.dataset.kunci));
    else if ((el = cari('.btn-rencana'))) openRencanaModal(el.dataset.kota);
    else if ((el = cari('.btn-jumlah'))) openJumlahModal(el.dataset.kota);
    else if ((el = cari('.btn-isi-jam'))) isiSemuaJam(el.dataset.kota);
    else if ((el = cari('.btn-utama'))) openUtamaModal();
    else if ((el = cari('.btn-komposisi'))) openKomposisiModal();
    else if ((el = cari('button[data-aturan]'))) ketukAturan(el);
    else if ((el = cari('.rencana-nama'))) ketukNamaRencana(el);
    else if ((el = cari('.btn-edit-lk'))) openLkModal(cariTugas(el.dataset));
    else if ((el = cari('.btn-del-lk'))) kirimTugas(cariTugas(el.dataset), null);
    else if ((el = cari('.btn-edit-kelas'))) openKelasModal(el.dataset.kelas);
    else if ((el = cari('.btn-apply-inval'))) applySubstitute(el);
    else if ((el = cari('.btn-edit-guru'))) openTeacherModal(el.dataset.inisial);
    else if (e.target.classList.contains('modal-backdrop')) tutupDialog();
  });
  document.addEventListener('change', e => {
    if (e.target.classList.contains('t-flag')) ubahIzin(e.target);
    else if (e.target.matches('select[data-aturan]')) ketukAturan(e.target);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { tutupDialog(); bukaMenu(false); } });

  qs('#loginForm').addEventListener('submit', e => { e.preventDefault(); kirimKode(); });
  klik('#btnCekServer', cekServer);
  window.addEventListener('hashchange', () => switchMenu(location.hash.slice(1)));
  // Satu perubahan yang sedang dikirim tetap sampai. Yang masih mengantre akan hilang, jadi peramban diminta bertanya dulu.
  window.addEventListener('beforeunload', e => { if (KEADAAN.mengirim > 1) e.preventDefault(); });
  window.addEventListener('offline', () => { KEADAAN.gagal = 'Tidak ada internet'; perbaruiStatus(); });
  window.addEventListener('online', () => { if (APP_STATE.kodeAkses) muatPekan(APP_STATE.periodeAktif); });
}

function mulai() {
  const tata = ['A', 'B', 'C'].includes(PENGATURAN.TATA_LETAK) ? PENGATURAN.TATA_LETAK : 'B';
  document.documentElement.dataset.tata = tata;
  APP_STATE.tampilan = tata === 'C' || (tata === 'B' && LAYAR_KECIL.matches) ? 'hari' : 'pekan';
  pasangKejadian();
  qs('#loginVersi').textContent = 'Versi sistem ' + VERSI;
  pulihkanSimpanan();
  if (APP_STATE.kodeAkses) {
    // Kode masih diingat: langsung ke halaman terakhir, isinya diperbarui di belakang layar.
    tampilkanAplikasi();
    switchMenu(location.hash.slice(1));
    const masihDikirim = baca(false, KUNCI_KIRIM);
    tulis(false, KUNCI_KIRIM, '');
    muatPekan(APP_STATE.periodeAktif).then(() => {
      // Halaman dimuat ulang saat ada perubahan yang sedang disimpan, jadi datanya diperiksa sekali lagi.
      if (masihDikirim && APP_STATE.kodeAkses) setTimeout(() => muatPekan(APP_STATE.periodeAktif), 4000);
    });
  } else {
    switchMenu(location.hash.slice(1));
    tampilkanLogin('');
    cekServer();
  }
}
mulai();
