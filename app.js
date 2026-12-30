/* Penyusun Jadwal KBM SSC Padangsidimpuan. Tampilan di GitHub Pages, data dan mesin jadwal di Apps Script. */
'use strict';

const VERSI = '2026.12.30-24'; // Harus sama dengan APP_VERSION di Config.gs
const PENGATURAN = window.JADWAL_CONFIG || {};

/** Pilihan tampilan di perangkat ini. */
const APP_STATE = {
  menu: 'matriks',
  mode: 'pengajar',   // 'pengajar' memuat inisial, 'siswa' tidak
  tampilan: 'pekan',  // 'pekan' = tabel enam hari, 'hari' = kartu satu hari
  lokasiAturan: 'Padangsidimpuan', // lokasi yang aturannya dibuka di menu Aturan
  hari: 0,            // urutan hari pada tampilan 'hari', 0 = Senin
  lokasi: 'semua',    // lokasi yang ditampilkan di matriks, kelas, dan ekspor
  bagian: 'data',     // bagian menu Pengajar yang dibuka: data, aturan, atau halangan
  bagianLuar: 'tugas', // bagian menu Luar Kota yang dibuka: tugas, hasil, atau lokasi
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

const VALIDASI_KOSONG = { totalSesi: 0, totalTarget: 0, totalKurang: 0, totalKonflik: 0, totalSelMerah: 0, conflicts: [], conflictCellMap: {}, kekurangan: [], berulang: [], totalLibur: 0, rencanaKota: [], mingguLalu: null };
const HARI = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
/** Lokasi di luar Padangsidimpuan. Jadwal siswanya dipisah, sedangkan jadwal pengajarnya tetap satu. Isinya diganti daftar dari server di terapkanLokasi. */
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
  matriks: { title: 'Jadwal KBM', sub: '', pekan: true },
  dashboard: { title: 'Ringkasan', sub: 'Beban mengajar, bentrok, tugas luar kota, dan perubahan terbaru.', pekan: true },
  luarkota: { title: 'Penugasan Luar Kota', sub: 'Pengajar yang bertugas ke luar kota, jumlah sesinya, serta daftar sekolah dan lokasinya.', pekan: true },
  pengganti: { title: 'Pengajar Pengganti', sub: 'Cari pengganti yang tidak bentrok saat pengajar berhalangan mendadak.', pekan: true },
  pengajar: { title: 'Pengajar', sub: 'Data pengajar, batas sesi, aturan pengajar, dan tanggal berhalangan.' },
  kurikulum: { title: 'Kelas dan Materi', sub: 'Kelas, materi, jam sesi, dan ruangan di tiap lokasi.' },
  libur: { title: 'Hari Libur', sub: 'KBM di semua lokasi tidak dijadwalkan pada tanggal ini.' },
  aturan: { title: 'Aturan Kelas', sub: 'Aturan kelas di tiap lokasi saat jadwal disusun otomatis. Aturan pengajar ada di menu Pengajar.' },
  ekspor: { title: 'Ekspor dan Bagikan', sub: 'Tampilkan jadwal di Google Sheets, unduh, cetak, atau bagikan ke WhatsApp.', pekan: true }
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
    terapkanLokasi();
    bukaPekan(isi.periode);
    APP_STATE.hari = isi.hari;
  } catch (e) { /* simpanan rusak, data diambil dari server */ }
}

/** Simpan salinan data. Hanya minggu yang sedang dibuka yang diingat, agar simpanannya kecil. */
function simpanKePerangkat() {
  if (!APP_STATE.kodeAkses) return;
  tulis(APP_STATE.ingat, KUNCI_KODE, APP_STATE.kodeAkses);
  if (!DATA.diambil) return;
  const p = APP_STATE.periodeAktif;
  const data = Object.assign({}, DATA, { pekan: DATA.pekan[p] ? { [p]: DATA.pekan[p] } : {} });
  tulis(APP_STATE.ingat, KUNCI_DATA, JSON.stringify({ versi: VERSI, periode: p, hari: APP_STATE.hari, data: data }));
}
function simpanTampilan() {
  tulis(true, KUNCI_TAMPILAN + document.documentElement.dataset.tata, JSON.stringify({ mode: APP_STATE.mode, tampilan: APP_STATE.tampilan, lokasi: APP_STATE.lokasi, bagian: APP_STATE.bagian, bagianLuar: APP_STATE.bagianLuar, lokasiAturan: APP_STATE.lokasiAturan }));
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
    ? `. Permintaan terakhir memerlukan ${detik(KEADAAN.lamaTotal)}, termasuk ${detik(KEADAAN.lamaServer)} untuk membaca dan menulis Google Sheets.` : '');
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
    throw new GalatServer('Alamat server belum diisi', 'Tempelkan URL aplikasi web Apps Script yang berakhiran /exec di berkas config.js pada repositori GitHub.');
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
      if (!bolehUlang) galat.message += ' Sebelum mencoba lagi, muat ulang datanya karena perubahan terakhir mungkin sudah tersimpan.';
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
      : new GalatServer('Server memakai kode lama', 'Di Apps Script, buka Terapkan > Kelola deployment > Edit, pilih Versi baru, lalu tekan Terapkan.');
  } catch (e) { /* lanjut ke pemeriksaan berikutnya */ }
  try {
    // Bila akses deployment dibatasi, Google mengalihkan ke halaman masuk akun. Jawabannya tidak terbaca, tetapi server terjangkau.
    await kirim(API_URL, { method: 'GET', mode: 'no-cors' }, 20000);
    return new GalatServer('Server menolak halaman ini', 'Di Apps Script, buka Terapkan > Kelola deployment > Edit. Pastikan "Jalankan sebagai" berisi Saya, "Yang memiliki akses" berisi Siapa saja, dan Versi baru sudah dipilih. Pastikan juga URL di config.js sama dengan URL deployment tersebut.');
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
  if (!res || !res.ok) throw new Error((res && res.message) || 'Jawaban server tidak dapat dibaca.');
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
  const pengingat = setTimeout(() => tampilkanMasalahServer('Menunggu server', 'Jika berkas Google Sheets masih kosong, semua tabnya sedang dibuat. Proses ini hanya terjadi sekali.'), 8000);
  try {
    const info = await tungguTabSiap(pengingat);
    if (!info || !info.versi) tampilkanMasalahServer('Server memakai kode lama', 'Di Apps Script, buka Terapkan > Kelola deployment > Edit, pilih Versi baru, lalu tekan Terapkan.');
    else if (!info.siap) tampilkanMasalahServer('Server belum siap', info.catatan);
    else if (info.versi !== VERSI) tampilkanMasalahServer('Versi server berbeda', `Server memakai versi ${info.versi}, sedangkan halaman ini memakai versi ${VERSI}. Perbarui versi yang lebih lama.`);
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
    tampilkanMasalahServer('Google Sheets sedang disiapkan', info.catatan + ' Halaman ini menunggu sampai selesai.');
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

const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
function fmtDateId(iso) {
  const bagian = String(iso || '').split('-').map(Number);
  return bagian.length === 3 ? `${bagian[2]} ${BULAN[bagian[1] - 1]} ${bagian[0]}` : String(iso || '');
}
/** "4 s.d. 9 Januari 2027", atau "28 Desember 2026 s.d. 2 Januari 2027" bila berganti bulan. */
function fmtPekan(senin) {
  if (!senin) return '';
  const a = senin.split('-').map(Number), b = addDaysIso(senin, 5).split('-').map(Number);
  if (a[1] === b[1]) return `${a[2]} s.d. ${b[2]} ${BULAN[a[1] - 1]} ${a[0]}`;
  return `${a[2]} ${BULAN[a[1] - 1]}${a[0] === b[0] ? '' : ' ' + a[0]} s.d. ${b[2]} ${BULAN[b[1] - 1]} ${b[0]}`;
}
/** Seragamkan tanda rentang jam, misalnya "19.30-21.00" menjadi "19.30—21.00". */
function fmtJam(jam) { return String(jam || '').replace(/\s*[-–—]\s*/, '—'); }
/** "pukul 19.30—21.00". Jam yang belum diatur tidak disebut. */
function sebutPukul(jam) { return jam ? 'pukul ' + jam : ''; }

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
const izinLokasi = lokasi => IZIN.find(i => i[0] === (lokasi === 'SMAS NI' ? 'boleh_nurul_ilmi' : (KOTA[kotaLokasi(lokasi)] || {}).izin)) || null;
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
const namaPengajar = g => g.inisial + (g.nama_lengkap ? ', ' + g.nama_lengkap : '');

/** ['Senin', 'Selasa', 'Rabu', 'Jumat'] menjadi "Senin—Rabu dan Jumat". Dua hari yang bersebelahan disebut satu per satu. */
function sebutHari(hari) {
  const urut = HARI.filter(h => hari.includes(h)).map(h => HARI.indexOf(h));
  return sebutDaftar(urut.filter((n, i) => urut[i - 1] !== n - 1).reduce((hasil, awal) => {
    let akhir = awal;
    while (urut.includes(akhir + 1)) akhir++;
    return hasil.concat(akhir - awal > 1 ? [`${HARI[awal]}—${HARI[akhir]}`] : akhir > awal ? [HARI[awal], HARI[akhir]] : [HARI[awal]]);
  }, []));
}

/** Jam satu sesi. Lokasi yang jamnya tidak diatur sendiri mengikuti jam Padangsidimpuan. */
function jamSesi(hari, sesi, mode, lokasi) {
  const w = ((DATA.master.waktuLokasi || {})[lokasi] || DATA.master.waktu).find(x => x.hari === hari && x.sesi_ke === sesi);
  return w ? fmtJam((mode || APP_STATE.mode) === 'siswa' ? w.jam_siswa : w.jam_pengajar) : '';
}

/** Data minggu yang sedang dibuka. Perubahan slot dan tugas luar kota yang masih dikirim sudah ikut terlihat. */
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
  if (!lama.jadwal && !res.jadwal) return; // minggu ini belum pernah dibuka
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
  if (res.lokasiLuar) terapkanLokasi();
}
function terimaSemua(res) {
  DATA.master = res.master;
  terapkanLokasi();
  DATA.riwayatPengganti = res.riwayatPengganti || [];
  DATA.logs = res.logs || [];
  DATA.diambil = Date.now();
  terimaPekan(res.periodeAktif, res);
  if (APP_STATE.periodeAktif !== res.periodeAktif) bukaPekan(res.periodeAktif);
  KEADAAN.kabar = 'Data terbaru ' + jamSekarang();
  KEADAAN.gagal = '';
  if (res.versi !== VERSI) {
    pesan(APP_STATE.menu, 'info', 'Versi server berbeda dengan versi halaman ini. Di Apps Script, ganti isi Code.gs, buka Terapkan > Kelola deployment > Edit, pilih Versi baru, lalu tekan Terapkan.');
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

/** Tampilkan minggu yang dipilih. Bila datanya pernah diambil, langsung tampil lalu diperbarui di belakang layar. */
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
  document.title = meta.title + ' | SSC Padangsidimpuan';
  document.body.dataset.menu = menuKey;
  qs('#pageTitle').textContent = meta.title;
  qs('#pageSub').textContent = meta.sub;
  aturPilihanPekan();
  qs('#btnGenerate').hidden = menuKey !== 'matriks';
  bukaMenu(false);
  gambarPanel();
  if (pindah) window.scrollTo(0, 0);
}
/** Pilihan minggu hanya tampil di halaman yang isinya berbeda tiap pekan. Di menu Pengajar, hanya di bagian pengajar luar kota. */
function aturPilihanPekan() {
  qs('.pekan').hidden = !MENU_META[APP_STATE.menu].pekan || (APP_STATE.menu === 'luarkota' && APP_STATE.bagianLuar === 'lokasi');
}
function bukaMenu(buka) {
  document.body.classList.toggle('menu-terbuka', buka);
  qsa('.tombol-menu').forEach(b => b.setAttribute('aria-expanded', String(buka)));
}

// --- Gambar Layar ---
// Hanya panel yang sedang dibuka yang digambar. Panel lain digambar saat dibuka.
const GAMBAR = {
  matriks: renderMatrix, dashboard: renderDashboard, luarkota: renderLuarKota, pengganti: renderPengganti,
  pengajar: renderPengajar, kurikulum: renderKurikulum, libur: renderLibur, aturan: renderAturan, ekspor: renderExportSummary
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
  if (DATA.master.aturan) qs('#jarakMateri').textContent = sebutJarak();
  const bentrok = pekanIni().validasi.totalKonflik;
  qs('#badgeKonflik').hidden = !bentrok;
  qs('#badgeKonflik').textContent = bentrok;
  qs('#badgeKonflik').title = 'Bentrok pada minggu ini: ' + bentrok;
  document.body.classList.toggle('tanpa-data', !DATA.diambil);
  qs('#menungguData').textContent = KEADAAN.mengambil ? 'Mengambil data dari Google Sheets…' : 'Data belum terbuka.';
  if (!DATA.diambil || !perluDigambar.delete(APP_STATE.menu)) return;

  // Sakelar izin dan tombol hari digambar ulang setelah diketuk, jadi fokus papan ketiknya dikembalikan.
  const aktif = document.activeElement;
  const fokus = aktif && aktif.matches('.t-flag, .pil-hari, .pil-batas, .pil-lokasi') ? JSON.stringify(aktif.dataset) : '';
  GAMBAR[APP_STATE.menu]();
  const pengganti = fokus && qsa('.t-flag, .menu-panel.active .pil-hari, .pil-batas, .menu-panel.active .pil-lokasi').find(el => JSON.stringify(el.dataset) === fokus);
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
  return p.ada ? teks : KEADAAN.mengambil ? 'Mengambil data minggu ini…' : 'Data minggu ini belum terbuka.';
}

// --- 1. Matriks Jadwal ---
function kalimatRingkas(p) {
  const v = p.validasi;
  if (!p.ada) return kalimatKosong(p, '');
  if (!p.jadwal.length) return 'Belum ada jadwal untuk minggu ini. Tekan <strong>Susun Otomatis</strong> untuk menyusunnya.';
  const isi = v.totalKurang
    ? `Terjadwal <strong>${v.totalTarget - v.totalKurang} dari ${v.totalTarget} sesi</strong>`
    : `Terjadwal <strong>${v.totalSesi} sesi</strong>`;
  const bagian = [v.totalKonflik
    ? `${isi}, <a href="#conflictDetailCard" class="tautan-merah" data-gulir="conflictDetailCard">${v.totalKonflik} bentrok</a> yang perlu diperbaiki`
    : `${isi}, tanpa bentrok`];
  if (v.totalKurang) bagian.push(`<a href="#shortageCard" data-gulir="shortageCard">Sebanyak ${v.totalKurang} sesi belum terisi</a>`);
  if (v.totalLibur) bagian.push(`Sebanyak ${v.totalLibur} sesi tidak dijadwalkan karena hari libur`);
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
  qs('#belumDiatur').innerHTML = `Sebanyak ${belum.length} kelas di ${esc(sebutDaftar(SEMUA_LOKASI.filter(l => kelasDi(belum, l).length)))} belum dijadwalkan karena hari, jam, dan materinya belum diisi.
    <a href="#kurikulum">Isi di menu Kelas</a>`;
  gambarPeringatanRencana(p);
  gambarCatatanMateri(p);
  gambarMingguLalu(p);

  gambarTabelPekan(p, slot, kelasList);
  gambarPapanHari(p, slot, kelasList);

  qs('#conflictDetailCard').hidden = !v.conflicts.length;
  qs('#conflictList').innerHTML = v.conflicts.slice(0, 20).map(c =>
    `<button class="baris-daftar buka-slot" data-tgl="${esc(c.tanggal)}" data-sesi="${esc(c.sesi_ke)}" data-kelas="${esc(c.kode_kelas)}">
      <span class="chip chip-red">${esc(c.kode_kelas)}</span>
      <span><strong>${esc(getDayName(c.tanggal))}, ${esc(fmtDateId(c.tanggal))}, sesi ${esc(c.sesi_ke)}:</strong> ${esc(c.pesan)}</span>
    </button>`).join('') + (v.conflicts.length > 20 ? `<p class="muted catatan">Masih ada ${v.conflicts.length - 20} bentrok lain.</p>` : '');

  const kurang = p.jadwal.length ? (v.kekurangan || []) : [];
  qs('#shortageCard').hidden = !kurang.length;
  const lokasiKurang = kurang.map(k => (kelasObj(k.kode_kelas) || {}).lokasi), diLuar = lokasiKurang.some(l => kotaLokasi(l) !== INDUK);
  qs('#shortageAksi').hidden = !DATA.master.aturan || DATA.master.aturan.tambahan === 'semua' || !(diLuar || lokasiKurang.some(izinLokasi));
  // Bila pengajar yang ditugaskan sudah sebanyak yang diperbolehkan, menambah pengajar bukan jalan keluarnya
  const kotaKurang = lokasiKurang.map(kotaLokasi).filter((k, i, semua) => k !== INDUK && semua.indexOf(k) === i);
  qs('#btnLengkapi').hidden = !diLuar || bolehTambahan() || kotaKurang.every(k => sudahPas(p, k));
  if (kotaKurang.length && lokasiKurang.every(l => kotaLokasi(l) !== INDUK) && kotaKurang.every(k => sudahPas(p, k))) qs('#shortageAksi').hidden = true;
  qs('#shortageAksiTeks').textContent = (qs('#btnLengkapi').hidden ? '' : `Penugasan luar kota dapat dilengkapi sekali ini dengan pengajar lain yang berizin. Namanya dicatat di menu Luar Kota. `) +
    'Jika semua pengajar dipakai, izin yang belum ada otomatis diaktifkan.';
  const izinkan = kurang.reduce((n, k) => n.concat(k.izinkan || []), []).filter((l, i, semua) => semua.indexOf(l) === i);
  qs('#izinkanAksi').hidden = !izinkan.length;
  qs('#izinkanAksi').innerHTML = !izinkan.length ? '' : `<span>Dengan jarak materi yang berlaku sekarang, sebagian sesi di ${esc(sebutDaftar(izinkan))} pasti kosong, siapa pun pengajarnya. Materi dapat diizinkan berulang lebih dekat khusus di sana. Aturan di lokasi lain tidak berubah.</span>
    <div><button class="btn btn-outline btn-sm btn-izinkan" data-lokasi="${esc(JSON.stringify(izinkan))}">Izinkan di ${esc(sebutDaftar(izinkan))}, lalu susun lagi</button>
    <button class="btn btn-outline btn-sm" data-lokasi-aturan="${esc(izinkan[0])}">Buka aturannya</button></div>`;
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
      <div><strong>${isi.length > 1 ? 'Masing-masing terisi ' : 'Terisi '}${esc(k.terjadwal)} dari ${esc(k.target)} sesi:</strong> ${esc(k.alasan)}.${
        (k.saran || []).length ? `<ul class="saran">${k.saran.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}</div>
    </div>`;
  }).join('');
}

/** Benar bila tiap hari yang ada kelasnya di kota itu sudah mendapat pengajar sebanyak jumlah maksimalnya. */
function sudahPas(p, kota) {
  const r = (p.validasi.rencanaKota || []).find(x => x.kota === kota), hari = r ? HARI.filter(h => r.kelas[h] && r.jumlah[h]) : [];
  return hari.length > 0 && hari.every(h => p.luarKota.filter(t => t.kota === kota && t.hari.includes(h)).length >= r.jumlah[h].maks);
}

/** ['A', 'B', 'C'] menjadi "A, B, dan C". */
const sebutDaftar = d => (d.length < 3 ? d.join(' dan ') : d.slice(0, -1).join(', ') + ', dan ' + d[d.length - 1]);

/** Materi yang berulang lebih dekat dari jarak minimalnya, dan materi yang belum punya pengajar. Keduanya bukan bentrok. */
function gambarCatatanMateri(p) {
  const tanpa = {};
  DATA.master.kelas.filter(k => !k.belum_diatur).forEach(k => materiKelas(k.kode_kelas).forEach(m => {
    const izin = izinLokasi(k.lokasi);
    if (!DATA.master.pengajar.some(g => g.daftar_mapel.includes(m) && bolehMasukKelas(g, k.kode_kelas) && (!izin || g[izin[0]]))) (tanpa[m] = tanpa[m] || []).push(k.kode_kelas);
  }));
  const berulang = {};
  (p.validasi.berulang || []).forEach(b => { const kunci = `${b.kode_kelas} ${namaMapel(b.kode_mapel)}`; (berulang[kunci] = berulang[kunci] || []).push(getDayName(b.tanggal)); });
  const daftar = [
    [Object.keys(berulang).length, `Sebanyak ${(p.validasi.berulang || []).length} sesi mengulang materi yang sama sebelum jarak minimalnya agar tidak ada sesi yang kosong`,
      Object.keys(berulang).map(k => `${k} (${berulang[k].join(', ')})`), `<a href="#aturan" data-lokasi-aturan="${esc(kelompokLokasi((kelasObj(((p.validasi.berulang || [])[0] || {}).kode_kelas) || {}).lokasi))}">Atur di menu Aturan</a>`],
    [Object.keys(tanpa).length, `Sebanyak ${Object.keys(tanpa).length} materi belum memiliki pengajar sehingga sesinya diisi materi lain di kelas itu`,
      Object.keys(tanpa).map(m => `${namaMapel(m)} (${tanpa[m].join(', ')})`), '<a href="#pengajar" data-bagian="data">Tambahkan pengajarnya di menu Pengajar</a>']
  ].filter(([ada]) => ada);
  qs('#catatanMateri').hidden = !p.jadwal.length || !daftar.length;
  qs('#catatanMateri').innerHTML = daftar.map(([, judul, isi, tautan]) => `<details><summary>${esc(judul)}</summary><p>${esc(isi.join('; '))}. ${tautan}</p></details>`).join('');
}

/** Hasil pemeriksaan jadwal minggu sebelumnya: sesi yang kosong, dan materi yang belum diajarkan beserta terjadwal tidaknya pada minggu ini. */
function gambarMingguLalu(p) {
  const lalu = p.validasi.mingguLalu, wadah = qs('#mingguLalu'), terbuka = wadah.querySelector('details') && wadah.querySelector('details').open;
  wadah.hidden = !p.ada || !lalu;
  if (wadah.hidden) { wadah.innerHTML = ''; return; }
  const ada = DATA.master.kelas.filter(k => (lalu.kelas[k.kode_kelas] || {}).dijadwalkan && lokasiTampil().includes(kelompokLokasi(k.lokasi)));
  const kini = {};
  p.jadwal.forEach(j => { (kini[j.kode_kelas] = kini[j.kode_kelas] || new Set()).add(j.kode_mapel); });
  const kosong = ada.filter(k => lalu.kelas[k.kode_kelas].kurang), jumlah = daftar => daftar.reduce((n, k) => n + lalu.kelas[k.kode_kelas].kurang, 0);
  const baris = ada.map(k => ({ k: k, l: lalu.kelas[k.kode_kelas], isi: kini[k.kode_kelas] || new Set() })).filter(x => x.l.didahulukan.length || x.l.kurang);
  const sebutMateri = (daftar, isi) => daftar.map(m => `<span class="chip ${isi.has(m.kode_mapel) ? 'chip-green' : ''}" title="${m.terakhir ? 'Terakhir ' + esc(fmtDateId(m.terakhir)) : 'Belum pernah dijadwalkan'}">${esc(namaMapel(m.kode_mapel))}</span>`).join('');
  wadah.innerHTML = `<details${terbuka ? ' open' : ''}><summary>Jadwal minggu sebelumnya (${esc(fmtPekan(lalu.periode))}) sudah diperiksa: ${kosong.length ? `${jumlah(kosong)} sesi kosong di ${esc(sebutDaftar(kosong.slice(0, 4).map(k => k.kode_kelas).concat(kosong.length > 4 ? [kosong.length - 4 + ' kelas lain'] : [])))}` : 'semua sesi terisi'}</summary>
    <p>Materi berikut belum diajarkan pada minggu itu sehingga didahulukan saat jadwal disusun. ${p.jadwal.length ? 'Yang berwarna hijau sudah terjadwal pada minggu ini.' : 'Tekan Susun Otomatis untuk menjadwalkannya.'} Rekap yang sama ada di tab REKAP_MINGGUAN pada Google Sheets.</p>
    <div class="daftar-minggu-lalu">${baris.map(x => `<div class="baris-daftar"><strong>${esc(x.k.kode_kelas)}</strong><div>${x.l.kurang ? `<span class="muted">Terisi ${x.l.terjadwal} dari ${x.l.target} sesi.</span> ` : ''}${sebutMateri(x.l.didahulukan, x.isi) || '<span class="muted">Semua materinya sudah diajarkan.</span>'}</div></div>`).join('')}</div></details>`;
}

/** Kelas gaya dan keterangan satu slot terisi, dipakai tabel minggu dan papan hari. */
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
    const judul = `<div class="print-title"${id('printTitle')}>JADWAL KBM SSC ${esc(b.lokasi.toUpperCase())}<span>Tanggal ${esc(fmtPekan(APP_STATE.periodeAktif))}</span></div>`;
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

/**
 * Hari dan sesi yang ditampilkan untuk satu lokasi: { Jumat: [2, 3] }. Di luar kota hanya yang dimasuki kelas atau sudah berisi jadwal,
 * jadi ikut berubah bila jam masuk kelasnya diubah. Padangsidimpuan selalu lengkap.
 */
function jamTampil(lokasi, kelasList, jadwal) {
  const kode = new Set(kelasList.map(k => k.kode_kelas)), out = {};
  HARI.forEach((hari, i) => {
    const tanggal = addDaysIso(APP_STATE.periodeAktif, i);
    const sesi = [1, 2, 3].filter(s => lokasi === INDUK || kelasList.some(k => sesiKelas(k, hari).includes(s)) ||
      jadwal.some(j => j.tanggal === tanggal && Number(j.sesi_ke) === s && kode.has(j.kode_kelas)));
    if (sesi.length) out[hari] = sesi;
  });
  return Object.keys(out).length ? out : Object.fromEntries(HARI.map(h => [h, [1, 2, 3]]));
}

function isiTabelPekan(p, slot, kelasList, lokasi, id) {
  const kepala = `<thead${id('matrixHead')}>
    <tr>
      <th class="kolom-hari" scope="col">Hari</th>
      <th class="kolom-jam" scope="col">Waktu</th>
      ${kelasList.map(k => `<th scope="col">${esc(k.kode_kelas)}</th>`).join('')}
    </tr></thead>`;

  const tampil = jamTampil(lokasi, kelasList, p.jadwal);
  const isi = Object.keys(tampil).map(hari => {
    const tanggal = addDaysIso(APP_STATE.periodeAktif, HARI.indexOf(hari)), daftarSesi = tampil[hari];
    const libur = liburPada(tanggal);
    const kosongLibur = libur && !kelasList.some(k => [1, 2, 3].some(sesi => slot[`${tanggal}|${sesi}|${k.kode_kelas}`]));
    return daftarSesi.map((sesi, ke) => `<tr class="${ke === daftarSesi.length - 1 ? 'akhir-hari' : ''}">${!ke ? `<th class="day-col kolom-hari" scope="rowgroup" rowspan="${daftarSesi.length}"><div>${hari}<br><span>${esc(fmtDateId(tanggal))}</span>${
        libur && !kosongLibur ? '<br><span class="tanda-libur">Libur</span>' : ''}</div></th>` : ''}
      <td class="time-col kolom-jam">${esc(jamSesi(hari, sesi, '', lokasi))}</td>${
        kosongLibur ? (!ke ? `<td class="sel-libur" rowspan="${daftarSesi.length}" colspan="${kelasList.length}"><strong>LIBUR</strong> ${esc(libur.keterangan)}</td>` : '')
        : kelasList.map(k => selPekan(p, slot, k, hari, tanggal, sesi)).join('')}</tr>`).join('');
  }).join('');

  return `${kepala}<tbody${id('matrixBody')}>${isi}</tbody>
    <tfoot${id('matrixFoot')}><tr><td colspan="2" class="kolom-hari">Ruangan</td>${kelasList.map(k => `<td>${esc(k.ruangan)}</td>`).join('')}</tr></tfoot>`;
}

function selPekan(p, slot, k, hari, tanggal, sesi) {
  const data = `data-tgl="${tanggal}" data-sesi="${sesi}" data-kelas="${esc(k.kode_kelas)}"`;
  const hit = slot[`${tanggal}|${sesi}|${k.kode_kelas}`];
  if (!hit) {
    return sesiKelas(k, hari).includes(sesi) ? `<td class="slot-cell buka-slot empty" ${data} title="Tekan untuk mengisi" aria-label="Kosong">—</td>`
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
  // Bila yang tampil hanya lokasi luar kota, cukup hari yang dipakai di sana
  const hariTab = HARI.filter(h => blok.some(b => jamTampil(b.lokasi, b.kelas, p.jadwal)[h]));
  const dipilih = hariTab.includes(HARI[APP_STATE.hari]) ? APP_STATE.hari : HARI.indexOf(hariTab[0]);
  const tab = hariTab.map(hari => {
    const i = HARI.indexOf(hari), tanggal = addDaysIso(APP_STATE.periodeAktif, i);
    const isi = jadwal.filter(j => j.tanggal === tanggal);
    const bentrok = isi.filter(j => p.validasi.conflictCellMap[kunciSlot(j)]).length;
    return `<button class="tab-hari" role="tab" data-hari="${i}" aria-selected="${i === dipilih}">
      <strong>${hari}</strong><span>${esc(fmtDateId(tanggal)).replace(/( \S+) \d{4}$/, '<i>$1</i>')}</span>
      <em class="${bentrok ? 'merah' : ''}"${bentrok ? ` aria-label="${bentrok} bentrok"` : ''}>${bentrok ? bentrok + '<i> bentrok</i>' : isi.length ? isi.length + ' sesi' : liburPada(tanggal) ? 'libur' : 'kosong'}</em></button>`;
  }).join('');

  const hari = HARI[dipilih];
  const tanggal = addDaysIso(APP_STATE.periodeAktif, dipilih);
  const libur = liburPada(tanggal);
  const kepala = `<div class="tab-hari-baris" role="tablist" aria-label="Pilih hari">${tab}</div>` +
    (libur ? `<p class="kotak-libur"><strong>Libur</strong> ${esc(libur.keterangan)}</p>` : '');
  if (libur && !jadwal.some(j => j.tanggal === tanggal)) { papan.innerHTML = kepala; return; }
  const kolom = [1, 2, 3].filter(sesi => blok.some(b => (jamTampil(b.lokasi, b.kelas, p.jadwal)[hari] || []).includes(sesi))).map(sesi => {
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
      <h3>Sesi ${sesi} <span>${esc(jamSesi(hari, sesi, '', blok.length === 1 ? blok[0].lokasi : '') || 'tidak ada waktu')}</span></h3>
      ${isi || '<p class="muted sesi-kosong">Tidak ada kelas pada sesi ini.</p>'}
      ${kosong.length ? `<div class="daftar-kosong"><span class="muted">Isi sesi kelas lain:</span> ${kosong.join('')}</div>` : ''}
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
  qs('#slotModalJudul').textContent = `${ada ? 'Ubah' : 'Isi'} Sesi ${kodeKelas}`;
  qs('#slotModalMeta').textContent = `${getDayName(tanggal)}, ${fmtDateId(tanggal)}, sesi ${sesi} (${sebutPukul(jamSesi(getDayName(tanggal), sesi, '', kelas && kelas.lokasi)) || 'waktunya belum diatur'}), ruang ${kelas ? kelas.ruangan : '-'}`
    + (kelas && !sesiKelas(kelas, getDayName(tanggal)).includes(sesi) ? `, di luar jam masuk ${kodeKelas}` : '')
    + (liburPada(tanggal) ? `, libur ${liburPada(tanggal).keterangan}` : '');

  const diajarkan = materiKelas(kodeKelas);
  const pilihan = diajarkan.length ? DATA.master.mapel.filter(m => diajarkan.includes(m.kode_mapel) || (ada && ada.kode_mapel === m.kode_mapel)) : DATA.master.mapel;
  qs('#slotMapel').innerHTML = '<option value="">Pilih mata pelajaran</option>' +
    pilihan.map(m => `<option value="${esc(m.kode_mapel)}">${esc(m.nama_mapel)}</option>`).join('');
  qs('#slotMapel').value = ada ? ada.kode_mapel : '';
  isiPilihanGuru(ada ? ada.inisial_pengajar : '');
  qs('#btnClearSlot').hidden = !ada;
  // Hanya berlaku bila sesi lain di lokasi itu disusun otomatis. Jadwal yang seluruhnya diisi sendiri tidak ikut diubah
  const lokasi = kelompokLokasi(kelas && kelas.lokasi);
  qs('#slotSesuaikanBaris').hidden = !kelas || !p.jadwal.some(j => j.sumber === 'AUTO' && kelompokLokasi((kelasObj(j.kode_kelas) || {}).lokasi) === lokasi);
  qs('#slotSesuaikan').checked = true;
  qs('#slotSesuaikanTeks').textContent = `Sesuaikan sesi lain di ${lokasi} agar tidak ada yang bentrok atau kosong`;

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
      .forEach(g => { halangan[g.inisial] = `belum ditugaskan ke ${kota} pada hari itu`; });
  }
  const aturan = DATA.master.aturan, terdekat = sesiTerdekat(p.jadwal, s);
  if (aturan.kembali !== 'bebas') {
    p.jadwal.filter(j => j.kode_kelas === s.kode_kelas && j.tanggal === s.tanggal && j.sesi_ke !== s.sesi_ke && !terdekat.includes(j))
      .forEach(j => { halangan[j.inisial_pengajar] = `sudah mengajar kelas ini di sesi ${j.sesi_ke}`; });
  }
  if (aturan.berurutan !== 'bebas') terdekat.forEach(j => { halangan[j.inisial_pengajar] = `berurutan dengan sesi ${j.sesi_ke}`; });
  p.jadwal.filter(j => j.tanggal === s.tanggal && j.kode_kelas !== s.kode_kelas).forEach(j => {
    const lain = kelasObj(j.kode_kelas), kotaLain = kotaLokasi(lain && lain.lokasi);
    if (kotaLain !== kota && !(guruObj(j.inisial_pengajar) || {}).boleh_dua_kota) halangan[j.inisial_pengajar] = `mengajar di ${kotaLain} pada hari itu`;
  });
  p.jadwal.forEach(j => {
    if (j.tanggal === s.tanggal && j.sesi_ke === s.sesi_ke && j.kode_kelas !== s.kode_kelas) halangan[j.inisial_pengajar] = 'mengajar ' + j.kode_kelas;
  });
  p.luarKota.filter(t => t.hari.includes(hari) && t.kota !== kota && !bolehDuaKota(guruObj(t.inisial), t.kota)).forEach(t => { halangan[t.inisial] = 'bertugas di ' + t.kota; });
  DATA.master.pengajar.forEach(g => {
    if (!bisaMengajar(g, hari, s.sesi_ke) && !ditugaskan(g.inisial, kota, hari)) halangan[g.inisial] = 'tidak bisa mengajar pada jam itu';
    if (sedangBerhalangan(g.inisial, s.tanggal, s.sesi_ke)) halangan[g.inisial] = 'berhalangan pada tanggal itu';
    if (!bolehMasukKelas(g, s.kode_kelas)) halangan[g.inisial] = 'tidak ditugaskan di kelas ini';
    if (izin && !g[izin[0]]) halangan[g.inisial] = 'belum memiliki izin ' + izin[1];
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
    inisial_pengajar: kosongkan ? '' : qs('#slotGuru').value,
    sesuaikan: !kosongkan && !qs('#slotSesuaikanBaris').hidden && qs('#slotSesuaikan').checked
  });
  if (!kosongkan && (!isi.kode_mapel || !isi.inisial_pengajar)) {
    qs('#slotConflictNote').textContent = 'Pilih mata pelajaran dan pengajarnya terlebih dahulu.';
    return;
  }
  slotDikirim.push(isi);
  tutupDialog();
  gambarUlang();
  const selesai = () => { slotDikirim = slotDikirim.filter(s => s !== isi); };
  ubah('apiSaveManualSlot', [isi], {
    tempat: 'matriks',
    sibuk: isi.sesuaikan ? 'Menyesuaikan jadwal…' : '',
    berhasil: res => {
      selesai();
      terimaPekan(isi.periode_minggu, res);
      if (res.message) pesan('matriks', res.lengkap ? 'baik' : 'info', res.message);
    },
    batal: selesai
  });
}

/** `lengkapi` = 'berizin' atau 'semua': penugasan luar kota dilengkapi untuk penyusunan ini saja, tanpa mengubah aturannya. */
function runAutoGenerate(lengkapi) {
  const periode = APP_STATE.periodeAktif;
  const tombol = qs('#btnGenerate');
  if (tombol.disabled || !periode) return;
  tombol.disabled = true;
  tombol.querySelector('span').textContent = 'Menyusun…';
  qs('#panel-matriks').classList.add('menyusun');
  ubah('apiGenerateSchedule', [periode, 'Admin'].concat(lengkapi ? [{ lengkapi: lengkapi }] : []), {
    tempat: 'matriks',
    sibuk: 'Menyusun jadwal…',
    berhasil: res => {
      terimaMaster(res);
      terimaPekan(periode, res);
      pesan('matriks', res.lengkap ? 'baik' : 'info', `Jadwal tanggal ${fmtPekan(periode)} selesai disusun. ${res.message}`);
    },
    aksiGagal: { label: 'Coba lagi', lakukan: () => runAutoGenerate(lengkapi) }
  }).then(() => {
    tombol.disabled = false;
    tombol.querySelector('span').textContent = 'Susun Otomatis';
    qs('#panel-matriks').classList.remove('menyusun');
  });
}

/** Izinkan materi berulang lebih dekat di lokasi yang pasti kurang, lalu susun lagi. Hanya berjalan bila tombolnya ditekan. */
function izinkanLaluSusun(daftar) {
  const m = DATA.master, semula = m.aturan, periode = APP_STATE.periodeAktif;
  m.aturan = Object.assign({}, semula, { lokasi: Object.assign({}, semula.lokasi, Object.fromEntries(daftar.map(l => [l, Object.assign({}, milikLokasi(l), { ulangDekat: true })]))) });
  // Dikirim berurutan. Penyusunan baru dimulai sesudah aturannya tersimpan
  Promise.all(daftar.map(l => ubah('apiSaveAturan', [{ lokasi: l, ulangDekat: true }, periode], {
    tempat: 'matriks', berhasil: res => { terimaMaster(res); terimaPekan(periode, res); }, batal: () => { m.aturan = semula; }
  }))).then(hasil => { if (hasil.every(Boolean) && APP_STATE.periodeAktif === periode) runAutoGenerate(); });
}

/** Lengkapi penugasan luar kota lalu susun jadwalnya. Hasilnya ada di papan jadwal, jadi menunya dibuka. */
function lengkapiPenugasan() {
  if (APP_STATE.menu !== 'matriks') switchMenu('matriks');
  runAutoGenerate('berizin');
}

// --- 2. Dashboard Ringkasan ---
function renderDashboard() {
  const p = pekanIni();
  const v = p.validasi;
  const berangkat = Array.from(new Set(p.luarKota.map(x => x.inisial)));
  const kartu = (label, nilai, catatan, gaya) =>
    `<div class="kpi-card ${gaya || ''}"><div class="kpi-label">${label}</div><div class="kpi-value">${nilai}</div><div class="kpi-note">${catatan}</div></div>`;
  qs('#dashboardKpis').innerHTML =
    kartu('Sesi terjadwal', v.totalSesi, v.totalKurang ? `Belum terisi ${v.totalKurang} sesi` : `Untuk ${DATA.master.kelas.filter(k => !k.belum_diatur).length} kelas`) +
    kartu('Bentrok', v.totalKonflik, v.totalKonflik ? 'Perlu diperbaiki di menu Jadwal' : 'Tidak ada yang bertabrakan', v.totalKonflik ? 'red' : '') +
    kartu('Tugas luar kota', p.luarKota.length, !berangkat.length ? 'Pada minggu ini' : berangkat.length > 4 ? berangkat.length + ' pengajar' : esc(berangkat.join(', '))) +
    kartu('Sesi diganti', DATA.riwayatPengganti.filter(r => seninDari(r.tanggal) === APP_STATE.periodeAktif).length, 'Oleh pengajar pengganti pada minggu ini');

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
      <td class="muted">${esc(fmtDateId(tgl))}${jam ? '<br> ' + esc(jam.replace(':', '.')) : ''}</td>
      <td><span class="chip chip-teal">${esc(NAMA_AKSI[l.aksi] || l.aksi)}</span></td>
      <td>${esc(l.ringkasan_perubahan)}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="3" class="muted">Belum ada perubahan yang tercatat.</td></tr>';
}
const NAMA_AKSI = {
  GENERATE_OTOMATIS: 'Susun otomatis', EDIT_MANUAL: 'Ubah sesi', INVAL: 'Pengganti', TAMBAH_LUAR_KOTA: 'Luar kota', UBAH_LUAR_KOTA: 'Luar kota', ATUR_PENGAJAR_KOTA: 'Luar kota',
  HAPUS_LUAR_KOTA: 'Luar kota', TAMBAH_PENGAJAR: 'Pengajar', EDIT_PENGAJAR: 'Pengajar', TAMBAH_KELAS: 'Kelas', EDIT_KELAS: 'Kelas', TAMBAH_LOKASI: 'Lokasi', EDIT_LOKASI: 'Lokasi',
  UBAH_JAM: 'Jam sesi', TAMBAH_RUANGAN: 'Ruangan', EDIT_RUANGAN: 'Ruangan', TAMBAH_LIBUR: 'Libur', UBAH_LIBUR: 'Libur', HAPUS_LIBUR: 'Libur',
  UBAH_ATURAN: 'Aturan', ISI_SEMUA_JAM: 'Kelas', TAMBAH_HALANGAN: 'Berhalangan', UBAH_HALANGAN: 'Berhalangan', HAPUS_HALANGAN: 'Berhalangan'
};

// --- 3. Tugas Luar Kota ---
/** `hari` = hari yang biasa dipakai untuk kota itu. Hanya usulan awal saat tugas baru dibuat. `izin` kosong berarti kota itu tidak memerlukan izin khusus. */
const KOTA = {
  Sipirok: { izin: 'bisa_sipirok', chip: 'chip-teal', hari: ['Senin', 'Selasa', 'Rabu', 'Kamis'] },
  Panyabungan: { izin: 'bisa_panyabungan', chip: 'chip-amber', hari: ['Jumat', 'Sabtu'] },
  Nias: { izin: 'bisa_nias', chip: 'chip-red', hari: ['Kamis', 'Jumat', 'Sabtu'] }
};
const KOTA_AWAL = Object.assign({}, KOTA);
/** Kota yang punya kelas, dan kota yang hanya dicatat tugasnya. */
const KOTA_BERKELAS = Array.from(new Set(Object.values(LOKASI_LUAR).map(l => l.kota)));
const KOTA_LAIN = Object.keys(KOTA).filter(k => !KOTA_BERKELAS.includes(k));

/** Pakai daftar sekolah luar kota dari server. Isi tetapan di atas diganti di tempat, sehingga seluruh halaman mengikutinya. */
function terapkanLokasi() {
  const daftar = DATA.master.lokasiLuar, ganti = (larik, isi) => larik.splice(0, larik.length, ...isi);
  if (!daftar) return; // server versi lama: pakai daftar bawaan
  const aktif = daftar.filter(l => l.aktif);
  Object.keys(LOKASI_LUAR).forEach(l => { delete LOKASI_LUAR[l]; });
  aktif.forEach(l => { LOKASI_LUAR[l.nama] = { kota: l.kota, tab: l.tab }; });
  ganti(SEMUA_LOKASI, [INDUK].concat(aktif.map(l => l.nama)));
  ganti(KOTA_BERKELAS, Array.from(new Set(aktif.map(l => l.kota))));
  const kolomDipakai = daftar.map(l => l.izin), awal = izin => Object.keys(KOTA_AWAL).find(k => KOTA_AWAL[k].izin === izin);
  Object.keys(KOTA).forEach(k => { delete KOTA[k]; });
  daftar.forEach(l => { KOTA[l.kota] = KOTA[l.kota] || Object.assign({ chip: 'chip-teal', hari: HARI }, KOTA_AWAL[l.kota] || KOTA_AWAL[awal(l.izin)], { izin: l.izin }); });
  Object.keys(KOTA_AWAL).filter(k => !KOTA[k] && !kolomDipakai.includes(KOTA_AWAL[k].izin)).forEach(k => { KOTA[k] = KOTA_AWAL[k]; });
  ganti(KOTA_LAIN, Object.keys(KOTA).filter(k => !daftar.some(l => l.kota === k)));
  // Nama izin mengikuti nama kotanya
  IZIN.forEach(i => { const kota = daftar.find(l => l.izin === i[0]); i[1] = i[0] === 'boleh_nurul_ilmi' ? 'SMAS NI' : kota ? kota.kota : awal(i[0]); });
}
/** Benar bila pengajar boleh bertugas ke kota itu menurut izinnya. */
const berizinKe = (g, kota) => !(KOTA[kota] || {}).izin || !!g[KOTA[kota].izin];
/** Benar bila pada minggu ini pengajar ditugaskan ke kota itu pada hari tersebut. */
const ditugaskan = (inisial, kota, hari) => pekanIni().luarKota.some(t => t.inisial === inisial && t.kota === kota && t.hari.includes(hari));
/** Benar bila pengajar boleh mengajar di dua kota dalam sehari dan semua kota yang disebut punya kelas. */
const bolehDuaKota = (g, ...kota) => !!g && !!g.boleh_dua_kota && kota.every(k => KOTA_BERKELAS.includes(k));

/** Isi ulang pilihan pada select tanpa mengubah yang sedang dipilih. */
function isiSelect(sel, html) {
  const lama = sel.value;
  sel.innerHTML = html;
  if (Array.from(sel.options).some(o => o.value === lama)) sel.value = lama;
}

const BAGIAN_LUAR = { tugas: renderPenugasan, hasil: renderRekapKota, lokasi: renderLokasi };
function renderLuarKota() {
  const bagian = BAGIAN_LUAR[APP_STATE.bagianLuar] ? APP_STATE.bagianLuar : 'tugas';
  qsa('#panel-luarkota .tab-bagian').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.luar === bagian)));
  qsa('#panel-luarkota [data-isi]').forEach(el => { el.hidden = el.dataset.isi !== bagian || (el.id === 'kartuTugasLain' && !KOTA_LAIN.length); });
  BAGIAN_LUAR[bagian]();
}
/** Buka satu bagian menu Luar Kota, dari tombolnya sendiri atau dari menu lain. */
function bukaBagianLuar(bagian) {
  APP_STATE.bagianLuar = bagian;
  simpanTampilan();
  perluDigambar.add('luarkota');
  if (APP_STATE.menu !== 'luarkota') { switchMenu('luarkota'); return; }
  aturPilihanPekan();
  gambarPanel();
}

function renderPenugasan() {
  renderKotaPengajar();
  const p = pekanIni(), tugas = p.luarKota.filter(t => !KOTA_BERKELAS.includes(t.kota));
  qs('#judulTugasLain').textContent = 'Tugas ke ' + sebutDaftar(KOTA_LAIN);
  qs('#lkTable tbody').innerHTML = tugas.length ? tugas.map(lk => {
    const g = semuaPengajar().find(x => x.inisial === lk.inisial);
    const data = `data-inisial="${esc(lk.inisial)}" data-kota="${esc(lk.kota)}"`;
    return `<tr class="${lk.dikirim ? 'dikirim' : ''}">
      <td><strong>${esc(lk.inisial)}</strong> <span class="muted">${g ? esc(g.nama_lengkap) : ''}</span></td>
      <td><span class="chip ${(KOTA[lk.kota] || {}).chip || ''}">${esc(lk.kota)}</span></td>
      <td>${tombolHari(lk, HARI)}</td>
      <td class="kolom-aksi">${lk.menunggu ? '<span class="muted">Menyimpan…</span>'
        : `<button class="btn btn-outline btn-sm btn-edit-lk" ${data}>${ikon('pencil')}<span>Ubah</span></button>
           <button class="btn btn-outline-danger btn-sm btn-del-lk" ${data}>Hapus</button>`}</td>
    </tr>`;
  }).join('') : `<tr><td colspan="4" class="muted">${kalimatKosong(p, `Belum ada tugas ke ${sebutDaftar(KOTA_LAIN)} pada minggu ini.`)}</td></tr>`;
}

/** Tombol hari satu tugas. Hari yang pengajarnya tidak bisa mengajar bergaris putus-putus, tetapi yang sudah terpilih tetap bisa dilepas. */
function tombolHari(t, hari, tidakBisa) {
  return `<div class="pil-hari-baris" style="--hari:${hari.length > 4 ? 3 : hari.length}" role="group" aria-label="Hari tugas ${esc(t.inisial)} ke ${esc(t.kota)}">${hari.map(h => {
    const pilih = t.hari.includes(h), halangan = !pilih && tidakBisa && tidakBisa(h);
    return `<button class="pil-hari${halangan ? ' tidak-bisa' : ''}" data-inisial="${esc(t.inisial)}" data-kota="${esc(t.kota)}" data-hari="${h}" aria-pressed="${pilih}" aria-label="${h}" ${t.menunggu || halangan ? 'disabled' : ''}>${h}</button>`;
  }).join('')}</div>`;
}

/** Beri tahu bila perubahan data membuat jadwal yang sudah ada menjadi bentrok. */
function kabariBentrok(tempat, periode, sebelum) {
  const kini = DATA.pekan[periode] ? DATA.pekan[periode].validasi.totalKonflik : 0;
  if (kini > sebelum) {
    pesan(tempat, 'info', `Tersimpan. Pada jadwal tanggal ${fmtPekan(periode)} kini ada ${kini} bentrok. Tekan Susun Otomatis di menu Jadwal untuk menyusunnya ulang.`,
      { label: 'Buka jadwal', lakukan: () => switchMenu('matriks') });
  }
}

const cariTugas = d => pekanIni().luarKota.find(t => t.inisial === d.inisial && t.kota === d.kota);

/** Tugas lain milik pengajar yang sama pada hari yang sama. Teks kosong berarti tidak ada. */
function tugasTabrakan(lama, baru) {
  const lain = pekanIni().luarKota.filter(t => t.inisial === baru.inisial && !(lama && tugasSama(t, lama)));
  if (lain.some(t => t.kota === baru.kota)) return `Pengajar ${baru.inisial} sudah tercatat bertugas ke ${baru.kota} pada minggu ini.`;
  const penuh = baru.hari.find(h => {
    const batas = (jumlahKota(baru.kota)[h] || {}).maks, sekota = lain.filter(t => t.kota === baru.kota && t.hari.includes(h)).length;
    return batas && sekota >= batas && !(lama && lama.kota === baru.kota && lama.hari.includes(h));
  });
  if (penuh) return `Pada hari ${penuh}, maksimal ${jumlahKota(baru.kota)[penuh].maks} pengajar bertugas ke ${baru.kota}. Jumlahnya dapat diubah melalui tombol Jumlah Pengajar.`;
  const guru = guruObj(baru.inisial), tabrak = lain.find(t => !bolehDuaKota(guru, t.kota, baru.kota) && t.hari.some(h => baru.hari.includes(h)));
  return tabrak ? `Pengajar ${baru.inisial} sudah bertugas ke ${tabrak.kota} pada hari ${sebutHari(tabrak.hari.filter(h => baru.hari.includes(h)))}.` : '';
}

/** Simpan satu tugas. `lama` kosong berarti tugas baru, `baru` kosong berarti dihapus. */
function kirimTugas(lama, baru) {
  const periode = APP_STATE.periodeAktif, tempat = APP_STATE.menu;
  // Ketukan beruntun pada tugas yang sama cukup dikirim sekali, dengan hari yang terakhir dipilih.
  const antre = tugasDikirim[tugasDikirim.length - 1];
  if (antre && !antre.berangkat && antre.periode === periode && lama && baru && antre.baru && tugasSama(antre.baru, lama) && tugasSama(lama, baru)) {
    antre.baru = baru;
    pesan(tempat, '', '');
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
    tempat: tempat,
    berhasil: res => {
      selesai();
      terimaPekan(periode, res);
      kabariBentrok(tempat, periode, sebelum);
      if (!baru) pesan(tempat, 'baik', `Tugas ${lama.inisial} ke ${lama.kota} sudah dihapus.`, { label: 'Kembalikan', lakukan: () => kirimTugas(null, { inisial: lama.inisial, kota: lama.kota, hari: lama.hari, maks: lama.maks }) });
    },
    batal: selesai
  });
}

function ketukHari(btn) {
  const lama = cariTugas(btn.dataset);
  if (!lama) return;
  const hari = btn.dataset.hari;
  const baru = { inisial: lama.inisial, kota: lama.kota, maks: lama.maks, hari: HARI.filter(h => (h === hari ? !lama.hari.includes(h) : lama.hari.includes(h))) };
  const masalah = !baru.hari.length ? 'Pilih minimal satu hari. Untuk membatalkan semuanya, tekan Hapus.' : tugasTabrakan(lama, baru);
  if (masalah) { pesan(APP_STATE.menu, 'info', masalah); return; }
  kirimTugas(lama, baru);
}

/** Buka formulir tugas. Tanpa `tugas` berarti tugas baru. */
function openLkModal(tugas) {
  APP_STATE.tugasDibuka = tugas ? { inisial: tugas.inisial, kota: tugas.kota, hari: tugas.hari } : null;
  qs('#lkModalJudul').textContent = tugas ? `Ubah Tugas ${tugas.inisial} ke ${tugas.kota}` : `Tambah Tugas ke ${sebutDaftar(KOTA_LAIN)}`;
  qs('#lkModalMeta').textContent = 'Tanggal ' + fmtPekan(APP_STATE.periodeAktif);
  qs('#lkKota').innerHTML = KOTA_LAIN.map(k => `<option>${k}</option>`).join('');
  qs('#lkKota').value = tugas ? tugas.kota : KOTA_LAIN[0];
  qs('#lkKotaBaris').hidden = KOTA_LAIN.length < 2;
  qs('#lkHari').innerHTML = HARI.map(h => `<label class="pil-mapel"><input type="checkbox" value="${h}" /><span>${h}</span></label>`).join('');
  qs('#lkHari').dataset.disentuh = tugas ? '1' : '';
  qs('#lkNote').textContent = '';
  isiFormTugas(tugas ? tugas.inisial : '', tugas ? tugas.hari : null);
  bukaDialog('#lkModal');
}

/** Sesuaikan pilihan pengajar dan usulan hari dengan kota yang dipilih. Hari yang sudah diatur sendiri tidak diubah. */
function isiFormTugas(inisial, hari) {
  const kota = qs('#lkKota').value, lama = APP_STATE.tugasDibuka;
  const boleh = g => berizinKe(g, kota) || (lama && lama.inisial === g.inisial && lama.kota === kota);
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
  const masalah = !baru.inisial ? 'Pilih pengajarnya terlebih dahulu.' : !baru.hari.length ? 'Pilih minimal satu hari.' : tugasTabrakan(lama, baru);
  qs('#lkNote').textContent = masalah;
  if (masalah) return;
  tutupDialog();
  if (!lama || !tugasSama(lama, baru) || lama.hari.join() !== baru.hari.join()) kirimTugas(lama, baru);
}

// --- 3b. Pengajar yang ditugaskan ke kota yang punya kelas ---
/** Ringkasan satu kota dari server: { kota, ada, kelas: { Senin: 9 }, jumlah: { Senin: { butuh, maks } }, harian: { Senin: { perlu, muat } }, perlu, muat, jamKosong }. Kosong bila datanya belum sampai. */
const ringkasanKota = kota => (pekanIni().validasi.rencanaKota || []).find(r => r.kota === kota);
/** Jumlah pengajar ke satu kota pada tiap hari yang ada kelasnya: { Senin: { butuh, maks } }. */
const jumlahKota = kota => (ringkasanKota(kota) || { jumlah: {} }).jumlah;
/** Paling banyak berapa sesi sehari dalam satu penugasan. Ini banyaknya sesi, bukan nomor sesinya. Bila belum diatur, sama dengan batas harian pengajarnya. */
const batasTugas = t => t.maks || (guruObj(t.inisial) || {}).max_sesi_per_hari || 3;
/** Benar bila pengajar ini bisa mengisi sedikitnya satu sesi di kota itu pada hari tersebut, menurut materi dan kelasnya. */
const bisaMengisi = (g, h, kota) => !!g && DATA.master.kelas.some(k => kotaLokasi(k.lokasi) === kota && !k.belum_diatur && bolehMasukKelas(g, k.kode_kelas) &&
  materiKelas(k.kode_kelas).some(m => g.daftar_mapel.includes(m)) && sesiKelas(k, h).length > 0);
/** Banyaknya pengajar yang ditugaskan dan benar-benar bisa mengajar pada satu hari. */
const hitungTerpilih = (kota, tugas, h) => tugas.filter(t => t.hari.includes(h) && bisaMengisi(guruObj(t.inisial), h, kota)).length;
/** Yang ditugaskan, tetapi tidak bisa mengisi satu sesi pun: ['AB (Senin dan Rabu)']. */
const tidakTerpakai = (kota, tugas) => tugas.map(t => [t.inisial, t.hari.filter(h => jumlahKota(kota)[h] && !bisaMengisi(guruObj(t.inisial), h, kota))])
  .filter(([, hari]) => hari.length).map(([i, hari]) => `${i} (${sebutDaftar(hari)})`);
const sebutTidakTerpakai = (kota, tugas) => {
  const nama = tidakTerpakai(kota, tugas);
  return nama.length ? `Tidak dihitung karena materi atau kelas yang boleh dimasukinya tidak cocok dengan kelas di ${kota}: ${sebutDaftar(nama)}.` : '';
};
/** Hari yang pengajarnya masih kurang dari yang dibutuhkan: ['Senin (4 dari 6)']. */
const hariKurang = (kota, tugas) => HARI.map(h => [h, jumlahKota(kota)[h], hitungTerpilih(kota, tugas, h)])
  .filter(([, butuh, ada]) => butuh && ada < butuh.butuh).map(([h, butuh, ada]) => `${h} (${ada} dari ${butuh.butuh})`);
/** Hari yang jumlah batas sesi semua pengajarnya kurang dari sesi yang harus terisi: { Senin: 'Senin (10 dari 12 sesi)' }. */
const batasKurang = (kota, tugas) => Object.fromEntries(HARI.map(h => {
  const perlu = (((ringkasanKota(kota) || {}).harian || {})[h] || { perlu: 0 }).perlu;
  const muat = tugas.filter(t => t.hari.includes(h)).reduce((n, t) => n + batasTugas(t), 0);
  return [h, muat < perlu ? `${h} (${muat} dari ${perlu} sesi)` : ''];
}).filter(([, teks]) => teks));
/** Susun Otomatis boleh memakai pengajar lain bila yang ditugaskan tidak cukup. */
const bolehTambahan = () => ((DATA.master.aturan || {}).tambahan || 'terpilih') !== 'terpilih';
const berizin = kota => DATA.master.pengajar.filter(g => berizinKe(g, kota));
/** Peringatan bila pengajar yang ditugaskan belum cukup. Teks kosong berarti cukup. */
const kurangPengajar = (r, tugas) => {
  const nama = hariKurang(r.kota, tugas), batas = batasKurang(r.kota, tugas), harian = r.harian || {};
  const lain = HARI.filter(h => harian[h] && !batas[h] && harian[h].muat < harian[h].perlu).map(h => `${h} (${harian[h].muat} dari ${harian[h].perlu} sesi)`);
  const kalimat = [
    nama.length ? `Pengajar yang ditugaskan ke ${r.kota} masih kurang pada hari ${sebutDaftar(nama)}.` : '',
    Object.keys(batas).length ? `Batas sesi pengajar yang ditugaskan ke ${r.kota} belum cukup untuk hari ${sebutDaftar(Object.values(batas))}.` : '',
    lain.length ? `Berdasarkan materi dan kelasnya, pengajar yang ditugaskan ke ${r.kota} belum cukup untuk hari ${sebutDaftar(lain)}.` : ''
  ].filter(Boolean);
  return kalimat.length ? kalimat.join(' ') : r.muat < r.perlu ? `Pengajar yang ditugaskan ke ${r.kota} baru cukup untuk ${r.muat} dari ${r.perlu} sesi.` : '';
};
const tanpaDaftar = kota => (bolehTambahan() ? `Susun Otomatis akan memilih sendiri dari ${berizin(kota).length} pengajar yang berizin.` : `Kelas di ${kota} tidak disusun sebelum ada pengajar yang ditugaskan.`);

/** Siapa mengajar apa di tiap kota pada jadwal minggu ini: { isi: { 'Sipirok|Senin': { RM: { sesi: 3, materi: ['PU'] } } }, terjadwal: Set kota }. */
function bacaMengajarKota(p) {
  const isi = {}, terjadwal = new Set();
  p.jadwal.filter(j => j.inisial_pengajar).forEach(j => {
    const kota = kotaLokasi((kelasObj(j.kode_kelas) || {}).lokasi), kunci = kota + '|' + getDayName(j.tanggal);
    const hariItu = isi[kunci] = isi[kunci] || {};
    const m = hariItu[j.inisial_pengajar] = hariItu[j.inisial_pengajar] || { sesi: 0, materi: [] };
    m.sesi++;
    if (!m.materi.includes(j.kode_mapel)) m.materi.push(j.kode_mapel);
    terjadwal.add(kota);
  });
  return { isi: isi, terjadwal: terjadwal };
}

/** Satu kalimat tentang cukup tidaknya pengajar ke satu kota pada minggu ini. */
function keteranganKota(p, kota, terjadwal) {
  const r = ringkasanKota(kota), tugas = p.luarKota.filter(t => t.kota === kota);
  const kosong = p.validasi.kekurangan.filter(k => kotaLokasi((kelasObj(k.kode_kelas) || {}).lokasi) === kota).reduce((n, k) => n + k.target - k.terjadwal, 0);
  if (!r || batasDikirim || tugas.some(t => t.dikirim)) return `<p class="muted">${kalimatKosong(p, 'Menghitung…')}</p>`;
  if (!r.perlu) return `<p class="muted">Kelas di ${kota} belum memiliki hari, jam, dan materi. <a href="#kurikulum">Isi di menu Kelas</a></p>`;
  if (!tugas.length) return `<p class="catatan-lokasi">Belum ada pengajar yang ditugaskan ke ${esc(kota)} pada minggu ini. ${esc(tanpaDaftar(kota))}</p>`;
  const kurang = kurangPengajar(r, tugas), sia = sebutTidakTerpakai(kota, tugas), catatanSia = sia ? `<p class="catatan-lokasi">${esc(sia)}</p>` : '';
  if (kurang && (kosong || !terjadwal)) return `<p class="catatan-lokasi">${esc(kurang)} ${terjadwal || !bolehTambahan() ? 'Tambahkan pengajar, harinya, atau maksimal sesinya agar tidak ada sesi yang kosong.' : 'Kekurangannya akan diisi pengajar lain oleh Susun Otomatis.'}</p>${catatanSia}`;
  if (terjadwal && kosong) return `<p class="catatan-lokasi">Sebanyak ${kosong} sesi di ${kota} belum terisi. Penyebab dan sarannya ada di <a href="#matriks">menu Jadwal</a>.</p>${catatanSia}`;
  return `<p class="muted">${terjadwal ? `Seluruh ${r.perlu} sesi sudah terisi.` : `Pengajar yang ditugaskan diperkirakan cukup untuk ${r.perlu} sesi.`}</p>${catatanSia}`;
}

/** Penugasan ke kota yang punya kelas: siapa yang berangkat, harinya, dan paling banyak berapa sesi sehari. Setiap ketukan langsung tersimpan. */
function renderKotaPengajar() {
  const p = pekanIni(), { terjadwal } = bacaMengajarKota(p);
  qs('#kotaPekan').textContent = `Penugasan ini berlaku untuk tanggal ${fmtPekan(APP_STATE.periodeAktif)}. Maksimal sesinya otomatis dipakai lagi pada minggu berikutnya.`;
  qs('#kotaPengajar').innerHTML = KOTA_BERKELAS.map(kota => {
    const jumlah = jumlahKota(kota), tugas = p.luarKota.filter(t => t.kota === kota).sort((a, b) => a.inisial.localeCompare(b.inisial));
    const hari = HARI.filter(h => jumlah[h] || tugas.some(t => t.hari.includes(h))), k = esc(kota), r = ringkasanKota(kota), sekolah = SEMUA_LOKASI.filter(l => l !== INDUK && kotaLokasi(l) === kota);
    const hitung = h => {
      const ada = hitungTerpilih(kota, tugas, h), j = jumlah[h];
      return `<span class="${j && ada < j.butuh ? 'kurang' : ''}">${h}<b>${ada}${j ? '/' + j.butuh : ''}</b>${j && j.maks > j.butuh ? `maksimal ${j.maks}` : ''}</span>`;
    };
    const baris = t => {
      const g = semuaPengajar().find(x => x.inisial === t.inisial), data = `data-inisial="${esc(t.inisial)}" data-kota="${k}"`;
      return `<div class="kota-baris" data-inisial="${esc(t.inisial)}">
        <div class="kota-nama"><strong>${esc(t.inisial)}</strong> ${g ? esc(g.nama_lengkap) : ''}<small>${g ? esc(materiDiKota(g, kota).map(namaMapel).join(', ')) || `Tidak mengampu materi kelas di ${k}` : ''}${g && sebutUtamaLuar(g, t) ? `. Diutamakan ${g.utama_sesi_luar_kota} sesi per hari` : ''}</small></div>
        ${tombolHari(t, hari, h => !g || !bisaKeKota(g, h, kota))}
        <div class="kota-batas"><span>Maksimal sesi per hari</span><div class="segmented" role="group" aria-label="Maksimal sesi per hari ${esc(t.inisial)} di ${k}">${[1, 2, 3].map(n =>
          `<button type="button" class="pil-batas" ${data} data-maks="${n}" aria-pressed="${batasTugas(t) === n}" ${t.menunggu ? 'disabled' : ''}>${n}</button>`).join('')}</div></div>
        <button class="btn btn-outline-danger btn-sm btn-del-lk" ${data} aria-label="Hapus ${esc(t.inisial)} dari penugasan ${k}" ${t.menunggu ? 'disabled' : ''}>Hapus</button>
      </div>`;
    };
    return `<section class="rencana" data-kota="${k}">
      <div class="rencana-kepala"><div class="rencana-judul"><h3>${k}</h3>${sekolah.join() === kota ? '' : `<small>${esc(sebutDaftar(sekolah))}</small>`}</div><div><button class="btn btn-outline btn-sm btn-jumlah" data-kota="${k}" aria-label="Jumlah pengajar ke ${k}">Jumlah Pengajar</button><button class="btn btn-primary btn-sm btn-rencana" data-kota="${k}">${ikon('pencil')}<span>Tugaskan Pengajar</span></button></div></div>
      ${r && r.perlu ? `<p class="muted">Dibutuhkan: ${sebutJumlahPengajar(kota)}.</p>` : ''}
      ${keteranganKota(p, kota, terjadwal.has(kota))}
      ${tugas.length ? `<div class="kota-daftar"><div class="kota-baris kota-hitung"><span></span><div class="pil-hari-baris" style="--hari:${hari.length > 4 ? 3 : hari.length}">${hari.map(hitung).join('')}</div><span class="kota-judul-batas">Maksimal sesi per hari</span><span></span></div>${tugas.map(baris).join('')}</div>`
        : p.ada && r && r.perlu ? `<div class="kota-aksi"><button class="btn btn-outline btn-sm btn-salin-kota" data-kota="${k}">Salin dari minggu sebelumnya</button><button class="btn btn-outline btn-sm btn-lengkapi">Lengkapi otomatis</button></div>` : ''}
    </section>`;
  }).join('') || '<p class="muted">Belum ada sekolah di luar kota yang aktif. Tambahkan melalui bagian Sekolah dan Lokasi.</p>';
}

/** Pengajar yang sesi luar kotanya diutamakan lebih sedikit daripada batas penugasannya. */
const sebutUtamaLuar = (g, tugas) => (g.utama_sesi_luar_kota && g.utama_sesi_luar_kota < batasTugas(tugas) ? `Diutamakan ${g.utama_sesi_luar_kota}, maksimal` : '');
/** Materi kelas di satu kota yang diampu pengajar ini. */
function materiDiKota(g, kota) {
  const kelas = new Set(DATA.master.kelas.filter(k => kotaLokasi(k.lokasi) === kota).map(k => k.kode_kelas));
  return g.daftar_mapel.filter(m => DATA.master.kurikulum.some(k => k.kode_mapel === m && kelas.has(k.kode_kelas) && bolehMasukKelas(g, k.kode_kelas)));
}
/** Pengajar tidak berhalangan sepanjang hari itu dan tidak bertugas di kota lain. Jam mengajarnya hanya berlaku di Padangsidimpuan. */
function bisaKeKota(g, h, kota) {
  const tanggal = addDaysIso(APP_STATE.periodeAktif, HARI.indexOf(h));
  return !pekanIni().luarKota.some(t => t.inisial === g.inisial && t.kota !== kota && t.hari.includes(h) && !bolehDuaKota(g, t.kota, kota)) &&
    [1, 2, 3].some(s => !sedangBerhalangan(g.inisial, tanggal, s));
}

let batasDikirim = 0; // perubahan batas sesi yang belum dijawab server
function ketukBatas(btn) {
  const { inisial, kota } = btn.dataset, maks = Number(btn.dataset.maks), periode = APP_STATE.periodeAktif, semula = cariTugas(btn.dataset);
  if (!semula || batasTugas(semula) === maks) return;
  const lama = semula.maks, sebelum = pekanIni().validasi.totalKonflik;
  const pasang = nilai => {
    const p = DATA.pekan[periode];
    if (p) p.luarKota = p.luarKota.map(t => (t.inisial === inisial && t.kota === kota ? Object.assign({}, t, { maks: nilai }) : t));
  };
  pasang(maks);
  batasDikirim++;
  pesan('luarkota', '', '');
  gambarUlang();
  ubah('apiSaveBatasKota', [{ inisial: inisial, kota: kota, maks: maks }, periode], {
    tempat: 'luarkota',
    berhasil: res => { batasDikirim--; terimaPekan(periode, batasDikirim ? { validasi: res.validasi } : res); kabariBentrok('luarkota', periode, sebelum); },
    batal: () => { batasDikirim--; pasang(lama); }
  });
}

/** Hasil minggu ini: ringkasan yang hanya dibaca. */
function renderRekapKota() {
  const p = pekanIni(), { isi: mengajar, terjadwal } = bacaMengajarKota(p);
  qs('#rencanaKota').innerHTML = KOTA_BERKELAS.map(kota => {
    const tugasnya = (h, i) => (mengajar[kota + '|' + h] || {})[i];
    const menganggur = (h, i) => terjadwal.has(kota) && !tugasnya(h, i);
    const r = ringkasanKota(kota), tugas = p.luarKota.filter(t => t.kota === kota);
    const jumlah = jumlahKota(kota), hari = HARI.filter(h => jumlah[h] || tugas.some(t => t.hari.includes(h)));
    const namaHari = h => (tugas.length ? tugas.filter(t => t.hari.includes(h)).map(t => t.inisial) : Object.keys(mengajar[kota + '|' + h] || {})).sort();
    const banyakMateri = hari.reduce((n, h) => n.concat(namaHari(h).filter(i => tugasnya(h, i) && tugasnya(h, i).materi.length > 1).map(i => `${i} pada hari ${h}`)), []);
    return `<section class="rencana">
      <h3>${esc(kota)}</h3>
      ${keteranganKota(p, kota, terjadwal.has(kota))}
      ${!tugas.length && terjadwal.has(kota) ? '<p class="muted">Pengajar di bawah ini belum tercatat dalam penugasan.</p>' : ''}
      ${r && r.jamKosong ? `<p class="muted">Sebanyak ${r.jamKosong} jam masuk kelas di ${kota} tidak dipakai karena jumlah sesi per minggu kelasnya lebih sedikit. <a href="#aturan" data-lokasi-aturan="${esc(SEMUA_LOKASI.find(l => (r.jamKosongLokasi || {})[l]) || INDUK)}">Isi semua jam di menu Aturan</a></p>` : ''}
      ${hari.length ? `<dl class="rencana-hari${terjadwal.has(kota) ? ' lebar' : ''}">${hari.map(h => {
        const nama = namaHari(h);
        const j = jumlah[h];
        return `<div><dt>${h} <span class="${j && tugas.length && nama.length < j.butuh ? 'kurang' : ''}">${j ? `${nama.length} dari ${j.butuh}${j.maks > j.butuh ? `, maksimal ${j.maks}` : ''}` : `${nama.length} pengajar`}</span></dt><dd class="${terjadwal.has(kota) ? 'rencana-materi' : ''}">${nama.map(i => {
          const chip = `<span class="chip ${menganggur(h, i) ? 'chip-tepi' : KOTA[kota].chip}">${esc(i)}</span>`, t = tugasnya(h, i);
          return terjadwal.has(kota) ? `<div>${chip}<small>${t ? `${esc(sebutDaftar(t.materi.map(namaMapel)))}, <span>${t.sesi} sesi</span>` : 'tidak mengajar'}</small></div>` : chip;
        }).join('') || '<span class="muted">kosong</span>'}</dd></div>`;
      }).join('')}</dl>` : ''}
      ${banyakMateri.length ? `<p class="muted">Lebih dari satu materi dalam sehari: ${esc(sebutDaftar(banyakMateri))}. Hal ini hanya dilakukan jika satu materi tidak cukup untuk mengisi sesinya.</p>` : ''}
      ${tugas.some(t => t.hari.some(h => menganggur(h, t.inisial))) ? '<p class="muted">Nama tanpa warna tidak mendapat sesi pada hari itu. Lepaskan harinya di bagian Penugasan jika pengajar tersebut ingin ditugaskan di tempat lain.</p>' : ''}
    </section>`;
  }).join('');
}

/** Di atas matriks: beri tahu bila pengajar yang ditugaskan belum cukup, atau belum ada yang ditugaskan sama sekali. */
function gambarPeringatanRencana(p) {
  const kotaKelas = {};
  DATA.master.kelas.forEach(k => { kotaKelas[k.kode_kelas] = kotaLokasi(k.lokasi); });
  const baris = (p.validasi.rencanaKota || []).filter(r => r.perlu).map(r => {
    const kosong = p.validasi.kekurangan.some(k => kotaKelas[k.kode_kelas] === r.kota);
    const teks = r.ada ? (kosong ? kurangPengajar(r, p.luarKota.filter(t => t.kota === r.kota)) : '')
      : p.jadwal.some(j => kotaKelas[j.kode_kelas] === r.kota) ? '' : `Belum ada pengajar yang ditugaskan ke ${r.kota}. ${tanpaDaftar(r.kota)}`;
    return teks && `${esc(teks)} <button type="button" class="tombol-teks btn-rencana" data-kota="${esc(r.kota)}">Tugaskan pengajar</button>${r.ada ? ' atau <a href="#luarkota" data-luar="tugas">atur maksimal sesinya</a>' : bolehTambahan() ? '' : ' atau <button type="button" class="tombol-teks btn-lengkapi">lengkapi otomatis</button>'}`;
  }).filter(Boolean).map(b => `<div>${b}</div>`);
  qs('#rencanaKurang').hidden = !baris.length || !p.ada || batasDikirim > 0 || p.luarKota.some(t => t.dikirim);
  qs('#rencanaKurang').innerHTML = baris.join('');
}

/** Buka daftar nama untuk satu kota. `isian` = pilihan yang gagal disimpan. */
function openRencanaModal(kota, isian) {
  const p = pekanIni(), tugas = isian || p.luarKota.filter(t => t.kota === kota);
  const masuk = jumlahKota(kota);
  let hari = HARI.filter(h => masuk[h] || tugas.some(t => t.hari.includes(h)));
  if (!hari.length) hari = KOTA[kota].hari;
  const baris = g => {
    const milik = tugas.find(t => t.inisial === g.inisial), ajar = materiDiKota(g, kota).map(namaMapel);
    return `<div class="rencana-baris" data-inisial="${esc(g.inisial)}">
      <button type="button" class="rencana-nama"><strong>${esc(g.inisial)}</strong> ${esc(g.nama_lengkap)}<small>${
        ajar.length ? esc(ajar.join(', ')) : `Tidak mengampu materi kelas di ${esc(kota)}`}.${
          milik ? ` ${sebutUtamaLuar(g, milik) || 'Maksimal'} ${batasTugas(milik)} sesi per hari.` : ''}</small></button>
      <div class="rencana-pilih">${hari.map(h => {
        const pilih = !!milik && milik.hari.includes(h);
        return `<label class="pil-mapel"><input type="checkbox" value="${h}" aria-label="${esc(g.inisial)} hari ${h}" ${pilih ? 'checked' : ''} ${pilih || bisaKeKota(g, h, kota) ? '' : 'data-tidak-bisa disabled'} /><span>${h}</span></label>`;
      }).join('')}</div>
    </div>`;
  };
  const punyaIzin = g => berizinKe(g, kota) || tugas.some(t => t.inisial === g.inisial);
  const urut = daftar => daftar.slice().sort((a, b) => !materiDiKota(a, kota).length - !materiDiKota(b, kota).length);
  const bisa = urut(DATA.master.pengajar.filter(punyaIzin)), belum = urut(DATA.master.pengajar.filter(g => !punyaIzin(g)));
  APP_STATE.rencanaDibuka = kota;
  qs('#rencanaJudul').textContent = 'Tugaskan Pengajar ke ' + kota;
  qs('#rencanaMeta').textContent = 'Tanggal ' + fmtPekan(APP_STATE.periodeAktif);
  qs('#rencanaIsi').style.setProperty('--kolom', hari.length);
  qs('#rencanaIsi').innerHTML = `<div class="rencana-baris rencana-jumlah"><span></span><div class="rencana-pilih">${hari.map(h => `<span data-hari="${h}"></span>`).join('')}</div></div>
    ${bisa.map(baris).join('') || `<p class="muted">Belum ada pengajar yang berizin ke ${kota}.</p>`}
    ${belum.length ? `<details ${bisa.length ? '' : 'open'}><summary>Pengajar yang belum berizin ke ${kota} (${belum.length})</summary><p class="catatan muted">Jika dipilih, izinnya otomatis diaktifkan.</p>${belum.map(baris).join('')}</details>` : ''}`;
  qs('#btnSalinRencana').disabled = false;
  hitungRencana();
  bukaDialog('#rencanaModal');
}

/** Hitung pengajar tiap hari. Hari yang sudah mencapai jumlah paling banyak tidak bisa ditambah lagi. */
function hitungRencana() {
  const batas = jumlahKota(APP_STATE.rencanaDibuka);
  qsa('#rencanaIsi [data-hari]').forEach(el => {
    const h = el.dataset.hari, kotak = qsa(`#rencanaIsi input[value="${h}"]`), jumlah = hitungTerpilih(APP_STATE.rencanaDibuka, bacaRencana(), h);
    const { butuh, maks } = batas[h] || { butuh: 0, maks: Infinity };
    el.innerHTML = `${h}<b>${jumlah}${butuh ? '/' + butuh : ''}</b>${maks > butuh && butuh ? `maksimal ${maks}` : ''}`;
    el.classList.toggle('kurang', jumlah < butuh);
    kotak.forEach(i => { i.disabled = !i.checked && (i.dataset.tidakBisa !== undefined || jumlah >= maks); });
  });
  const dipilih = bacaRencana(), kurang = hariKurang(APP_STATE.rencanaDibuka, dipilih), batasnya = Object.values(batasKurang(APP_STATE.rencanaDibuka, dipilih));
  qs('#rencanaNote').textContent = dipilih.length ? `Sudah ditugaskan ${dipilih.length} pengajar.${kurang.length ? ` Masih kurang pada hari ${sebutDaftar(kurang)}.` : batasnya.length ? '' : ' Jumlahnya sudah cukup.'}${
    batasnya.length ? ` Batas sesinya belum cukup untuk hari ${sebutDaftar(batasnya)}.` : ''} ${sebutTidakTerpakai(APP_STATE.rencanaDibuka, dipilih)}`.trim() : `Belum ada yang ditugaskan. ${tanpaDaftar(APP_STATE.rencanaDibuka)}`;
}
/** Maksimal sesinya mengikuti penugasan yang sudah ada, atau minggu lalu bila disalin. Kosong berarti server memakai angka yang terakhir dipakai. */
const bacaRencana = () => qsa('#rencanaIsi [data-inisial]').map(b => ({
  inisial: b.dataset.inisial, hari: Array.from(b.querySelectorAll('input:checked'), i => i.value),
  maks: Number(b.dataset.maks) || (pekanIni().luarKota.find(t => t.inisial === b.dataset.inisial && t.kota === APP_STATE.rencanaDibuka) || {}).maks || 0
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
      qs('#rencanaNote').textContent = 'Mengambil penugasan minggu sebelumnya…';
      terimaPekan(lalu, await minta('apiGetBootstrapData', [lalu]));
    }
    if (APP_STATE.rencanaDibuka !== kota || !qs('#rencanaModal').classList.contains('open')) return;
    const asal = DATA.pekan[lalu].luarKota.filter(t => t.kota === kota);
    if (asal.length) {
      qsa('#rencanaIsi input').forEach(i => { i.checked = false; });
      hitungRencana();
      asal.forEach(t => {
        const baris = qsa('#rencanaIsi [data-inisial]').find(b => b.dataset.inisial === t.inisial);
        if (!baris) return;
        baris.dataset.maks = t.maks || '';
        t.hari.forEach(h => {
          const i = baris.querySelector(`input[value="${h}"]`);
          if (i && !i.disabled) { i.checked = true; hitungRencana(); }
        });
      });
    } else {
      hitungRencana();
      qs('#rencanaNote').textContent = `Pada minggu sebelumnya, belum ada pengajar yang ditugaskan ke ${kota}.`;
    }
  } catch (err) {
    qs('#rencanaNote').textContent = kalimatGalat(err);
  } finally {
    tombol.disabled = false;
  }
}

function simpanRencana() {
  const kota = APP_STATE.rencanaDibuka, periode = APP_STATE.periodeAktif, pengajar = bacaRencana(), tempat = APP_STATE.menu;
  const sebut = daftar => daftar.map(t => t.inisial + t.hari.join() + (t.maks || '')).sort().join(';');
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

// --- 3c. Sekolah dan lokasi di luar kota ---
const kelasLokasi = nama => DATA.master.kelas.concat(DATA.master.kelasNonaktif || []).filter(k => k.lokasi === nama);

function renderLokasi() {
  const daftar = DATA.master.lokasiLuar;
  qs('#btnOpenAddLokasi').disabled = !daftar;
  qs('#lokasiTable tbody').innerHTML = !daftar ? '<tr><td colspan="4" class="muted">Mengambil daftar sekolah…</td></tr>' : daftar.map(l => {
    const kelas = kelasLokasi(l.nama), aktif = kelas.filter(k => DATA.master.kelas.includes(k)).map(k => k.kode_kelas);
    return `<tr class="${l.aktif ? '' : 'nonaktif'}${l.dikirim ? ' dikirim' : ''}">
      <td data-l="Sekolah atau lokasi"><strong>${esc(l.nama)}</strong>${l.aktif ? '' : ' <span class="chip">Nonaktif</span>'}</td>
      <td data-l="Kota"><span class="chip ${(KOTA[l.kota] || {}).chip || 'chip-teal'}">${esc(l.kota)}</span></td>
      <td data-l="Kelas">${aktif.length ? esc(aktif.join(', ')) : l.aktif ? '<span class="muted">Belum ada kelas.</span> <a href="#kurikulum">Tambah di menu Kelas</a>' : `<span class="muted">${kelas.length} kelas tidak dijadwalkan</span>`}</td>
      <td class="kolom-aksi"><button class="btn btn-outline btn-sm btn-edit-lokasi" data-nama="${esc(l.nama)}" ${l.dikirim ? 'disabled' : ''}>${ikon('pencil')}<span>${l.dikirim ? 'Menyimpan…' : 'Ubah'}</span></button></td>
    </tr>`;
  }).join('') || '<tr><td colspan="4" class="muted">Belum ada sekolah di luar kota.</td></tr>';
}

/** Buka formulir sekolah. Tanpa nama berarti sekolah baru. `isian` = ketikan yang gagal disimpan. */
function openLokasiModal(nama, isian) {
  const lama = nama ? DATA.master.lokasiLuar.find(l => l.nama === nama) : null, l = isian || lama || { nama: '', kota: '', aktif: true };
  APP_STATE.lokasiDibuka = lama ? lama.nama : '';
  qs('#lokasiJudul').textContent = lama ? `Ubah ${lama.nama}` : 'Tambah Sekolah atau Lokasi';
  qs('#loNama').value = l.nama;
  qs('#loKota').value = l.kota;
  qs('#loAktif').checked = l.aktif;
  qs('#loAktifBaris').hidden = !lama;
  qs('#daftarKota').innerHTML = Object.keys(KOTA).map(k => `<option value="${esc(k)}"></option>`).join('');
  qs('#lokasiNote').textContent = '';
  jelaskanLokasi();
  bukaDialog('#lokasiModal');
}
const bacaLokasi = () => ({ nama: qs('#loNama').value.trim().replace(/\s+/g, ' '), kota: qs('#loKota').value.trim().replace(/\s+/g, ' '), aktif: !APP_STATE.lokasiDibuka || qs('#loAktif').checked });

/** Akibat perubahannya disebut sebelum disimpan. */
function jelaskanLokasi() {
  const lama = DATA.master.lokasiLuar.find(l => l.nama === APP_STATE.lokasiDibuka), isi = bacaLokasi(), teks = [];
  const sekota = DATA.master.lokasiLuar.filter(l => l !== lama && l.kota.toUpperCase() === isi.kota.toUpperCase()).map(l => l.nama);
  if (!lama) teks.push(sekota.length ? `Pengajar yang ditugaskan ke ${isi.kota} dapat mengajar di ${sebutDaftar(sekota)} dan di sekolah ini pada hari yang sama.` : 'Sekolah di kota yang sama memakai penugasan pengajar yang sama.');
  else {
    if (isi.nama !== lama.nama) teks.push('Nama baru dipakai di kelas, ruangan, jam sesi, dan tab jadwalnya.');
    if (isi.kota !== lama.kota) teks.push(sekota.length || DATA.master.lokasiLuar.some(l => l !== lama && l.kota === lama.kota) ? `Kelasnya mengikuti penugasan pengajar ke ${isi.kota || 'kota yang baru'}.` : `Penugasan pengajar ke ${lama.kota} ikut berganti nama.`);
    if (lama.aktif && !isi.aktif) teks.push(`Sebanyak ${kelasLokasi(lama.nama).length} kelasnya tidak dijadwalkan dan tidak ditampilkan. Datanya tetap tersimpan sehingga dapat diaktifkan lagi.`);
  }
  qs('#lokasiAkibat').textContent = teks.join(' ');
}

function saveLokasi() {
  const nama = APP_STATE.lokasiDibuka, periode = APP_STATE.periodeAktif, isi = bacaLokasi(), semula = DATA.master.lokasiLuar;
  const lama = semula.find(l => l.nama === nama), sama = (a, b) => a.toUpperCase() === b.toUpperCase();
  const masalah = !isi.nama ? 'Nama sekolah atau lokasi wajib diisi.' : !isi.kota ? 'Kota wajib diisi.'
    : sama(isi.kota, INDUK) ? `Daftar ini hanya untuk lokasi di luar ${INDUK}. Ruangan di ${INDUK} diatur di menu Kelas.`
    : semula.some(l => l !== lama && sama(l.nama, isi.nama)) || LOKASI_INDUK.concat(INDUK).some(l => sama(l, isi.nama)) ? `Lokasi ${isi.nama} sudah ada.` : '';
  qs('#lokasiNote').textContent = masalah;
  if (masalah) return;
  tutupDialog();
  if (lama && lama.nama === isi.nama && lama.kota === isi.kota && lama.aktif === isi.aktif) return;
  // Baris di daftar langsung berubah. Kelas dan jadwalnya mengikuti setelah server selesai.
  DATA.master.lokasiLuar = lama ? semula.map(l => (l === lama ? Object.assign({}, l, { dikirim: true }) : l)) : semula.concat([Object.assign({ dikirim: true }, isi)]);
  gambarUlang();
  const sebelum = pekanIni().validasi.totalKonflik;
  ubah('apiSaveLokasi', [Object.assign({ nama_lama: nama }, isi), periode], {
    tempat: 'luarkota',
    berhasil: res => {
      terimaMaster(res);
      terimaPekan(periode, res);
      if (nama && APP_STATE.lokasi === nama) APP_STATE.lokasi = isi.aktif ? res.nama : 'semua';
      if (lama) kabariBentrok('luarkota', periode, sebelum);
      else pesan('luarkota', 'baik', `${res.nama} sudah ditambahkan. Berikutnya, atur jam sesinya dan tambahkan kelasnya di menu Kelas, lalu tugaskan pengajarnya di sini.`, { label: 'Buka menu Kelas', lakukan: () => { APP_STATE.lokasi = res.nama; switchMenu('kurikulum'); } });
    },
    batal: () => { DATA.master.lokasiLuar = semula; },
    aksiGagal: { label: 'Buka formulirnya lagi', lakukan: () => openLokasiModal(nama, isi) }
  });
}

// --- 4. Pengajar Pengganti (Inval) ---
const PETUNJUK_INVAL = '<p class="muted">Pilih tanggal dan pengajar yang tidak masuk, lalu tekan <strong>Cari Kandidat Pengganti</strong>.</p>';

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
  if (!tanggal || !inisial) { pesan('pengganti', 'gagal', 'Pilih tanggal dan pengajarnya terlebih dahulu.'); return; }
  if (seninDari(tanggal) !== APP_STATE.periodeAktif) {
    pesan('pengganti', 'gagal', `Tanggal ${fmtDateId(tanggal)} berada di luar minggu yang sedang dibuka.`, { label: 'Buka minggu itu', lakukan: () => { muatPekan(seninDari(tanggal)); qs('#invalTanggal').value = tanggal; } });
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
    kotak.innerHTML = `<p class="muted"><strong>${esc(inisial)}</strong> tidak memiliki sesi yang perlu diganti pada ${esc(getDayName(tanggal))}, ${esc(fmtDateId(tanggal))}.</p>`;
    return;
  }
  const tombol = (s, mapel, guru, label, gaya) => `<button class="btn ${gaya} btn-sm btn-apply-inval" data-tgl="${esc(s.tanggal)}" data-sesi="${esc(s.sesi_ke)}"
    data-kelas="${esc(s.kode_kelas)}" data-mapel="${esc(mapel)}" data-guru-baru="${esc(guru)}" data-guru-awal="${esc(inisial)}">${label}</button>`;
  kotak.innerHTML = results.map(({ slot: s, candidates, swapOptions }) => {
    let isi = '<p class="muted mencari">Mencari kandidat…</p>';
    if (candidates) {
      isi = candidates.length ? candidates.map(c => `<div class="sub-cand">
          <span><strong>${esc(c.inisial)}</strong> ${esc(c.nama_lengkap)} <span class="muted">${esc(c.beban_minggu)} sesi minggu ini${c.kembali ? ', sudah mengajar kelas ini pada hari itu' : ''}</span></span>
          ${tombol(s, s.kode_mapel, c.inisial, 'Pilih', 'btn-primary')}
        </div>`).join('') : '<p class="muted">Tidak ada pengampu materi ini yang bebas pada sesi tersebut.</p>';
      if (swapOptions.length) {
        isi += `<div class="field-label opsi-tukar">Atau tukar materinya</div>` + swapOptions.map(o => `<div class="sub-cand">
          <span><strong>${esc(namaMapel(o.kode_mapel))}</strong> oleh <strong>${esc(o.inisial)}</strong> <span class="muted">${esc(o.beban)} sesi minggu ini</span></span>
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
      pesan('pengganti', 'baik', `${ds.guruBaru} menggantikan ${ds.guruAwal} di ${ds.kelas} sesi ${ds.sesi}. Teks WhatsApp sudah siap disalin.`);
      qs('#waInvalBox').textContent = [
        '*PERUBAHAN JADWAL KBM SSC PADANGSIDIMPUAN*',
        `Hari, tanggal: ${getDayName(ds.tgl)}, ${fmtDateId(ds.tgl)}`,
        `Kelas: ${ds.kelas}, sesi ${ds.sesi}`,
        `Mata pelajaran: ${namaMapel(ds.mapel)}`,
        `Pengajar pengganti: ${ds.guruBaru} (menggantikan ${ds.guruAwal})`,
        `Alasan: ${alasan}`,
        '',
        'Mohon pengajar dan admin grup terkait menyesuaikan jadwalnya. Terima kasih.'
      ].join('\n');
    },
    aksiGagal: { label: 'Cari ulang kandidat', lakukan: searchSubstitutes }
  });
}

// --- 5. Master Pengajar ---
const IZIN = [['bisa_sipirok', 'Sipirok', '#tSipirok'], ['bisa_panyabungan', 'Panyabungan', '#tPanya'], ['bisa_nias', 'Nias', '#tNias'], ['boleh_nurul_ilmi', 'SMAS NI', '#tNi']];

/** "Senin dan Kamis mulai pukul 15.15" lalu "Selasa mulai pukul 17.00". Hari yang jamnya sama disebut bersama. */
function sebutJamMengajar(g) {
  const grup = {};
  hariMengajar(g).forEach(h => {
    const ada = [1, 2, 3].filter(s => jamSesi(h, s, 'pengajar'));
    const bisa = ada.filter(s => bisaMengajar(g, h, s));
    if (!bisa.length) return;
    const sampaiAkhir = bisa.length === ada.length - ada.indexOf(bisa[0]);
    const jam = sampaiAkhir ? 'mulai pukul ' + jamSesi(h, bisa[0], 'pengajar').split('—')[0] : 'sesi ' + sebutDaftar(bisa.map(String)) + ' saja';
    (grup[jam] = grup[jam] || []).push(h);
  });
  return Object.keys(grup).map(jam => `${sebutHari(grup[jam])} ${jam}`);
}

const BAGIAN_PENGAJAR = { data: renderTeachers, aturan: renderAturanPengajar, halangan: renderHalangan };
function renderPengajar() {
  const bagian = BAGIAN_PENGAJAR[APP_STATE.bagian] ? APP_STATE.bagian : 'data';
  qsa('#panel-pengajar .tab-bagian').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.bagian === bagian)));
  qsa('#panel-pengajar [data-isi]').forEach(el => { el.hidden = el.dataset.isi !== bagian; });
  const berhalangan = kelompokHalangan().filter(r => !halanganLewat(r)).length;
  qs('#jumlahHalangan').hidden = !berhalangan;
  qs('#jumlahHalangan').textContent = berhalangan;
  BAGIAN_PENGAJAR[bagian]();
}
/** Buka satu bagian menu Pengajar, dari tombolnya sendiri atau dari menu lain. */
function bukaBagian(bagian) {
  APP_STATE.bagian = bagian;
  simpanTampilan();
  perluDigambar.add('pengajar');
  if (APP_STATE.menu !== 'pengajar') { switchMenu('pengajar'); return; }
  aturPilihanPekan();
  gambarPanel();
}

/** Nama izin lokasi di judul tabel dan formulir mengikuti nama kota di daftar sekolah. */
const namaiIzin = () => qsa('[data-izin-nama]').forEach(el => { el.textContent = IZIN.find(i => i[0] === el.dataset.izinNama)[1]; });

function renderTeachers() {
  const halangan = kelompokHalangan().filter(r => !halanganLewat(r));
  const tanggalHalangan = g => {
    const milik = halangan.filter(r => r.inisial === g.inisial).map(r => sebutTanggalHalangan(r) + (r.sesi.length ? ' ' + sebutSesiHalangan(r) : ''));
    return milik.slice(0, 2).join('; ') + (milik.length > 2 ? `; dan ${milik.length - 2} tanggal lain` : '');
  };
  namaiIzin();
  qs('#teacherTable tbody').innerHTML = semuaPengajar().map(g => `
    <tr class="${g.status_aktif ? '' : 'nonaktif'}${g.dikirim ? ' dikirim' : ''}">
      <td data-l="Inisial"><strong>${esc(g.inisial)}</strong></td>
      <td data-l="Nama">${g.nama_lengkap ? esc(g.nama_lengkap) : '<span class="muted">belum diisi</span>'}${g.status_aktif ? '' : ' <span class="chip">Nonaktif</span>'}</td>
      <td data-l="Mata Pelajaran">${esc(g.daftar_mapel.map(namaMapel).join(', ')) || '<span class="chip chip-amber">belum diisi</span>'}<div class="kelas-diajar"><strong>Kelas:</strong> ${esc(kelasDiajar(g).join(', ')) || 'semua'}</div><div class="kelas-diajar"><strong>Jam:</strong> ${esc(sebutJamMengajar(g).join('; ')) || 'semua hari dan jam'}</div>${g.boleh_dua_kota ? '<div class="kelas-diajar"><strong>Kota:</strong> boleh lebih dari satu kota dalam sehari</div>' : ''}${
        tanggalHalangan(g) ? `<div class="kelas-diajar"><strong>Berhalangan:</strong> ${esc(tanggalHalangan(g))}</div>` : ''}</td>
      ${IZIN.map(([kolom, label]) => `<td data-l="${label}"><label class="switch"><input type="checkbox" class="t-flag" data-inisial="${esc(g.inisial)}" data-field="${kolom}"
        aria-label="Izin ${label} untuk ${esc(g.inisial)}" ${g[kolom] ? 'checked' : ''} ${g.dikirim ? 'disabled' : ''} /><span class="slider"></span></label></td>`).join('')}
      <td data-l="Batas sesi">${esc(g.max_sesi_per_hari)} per hari, ${esc(g.max_sesi_per_minggu)} per minggu</td>
      <td class="kolom-aksi"><button class="btn btn-outline btn-sm btn-edit-guru" data-inisial="${esc(g.inisial)}" ${g.dikirim ? 'disabled' : ''}>${ikon('pencil')}<span>${g.dikirim ? 'Menyimpan…' : 'Ubah'}</span></button></td>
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
  qs('#teacherModalJudul').textContent = lama ? `Ubah Data Pengajar ${lama.inisial}` : 'Tambah Pengajar';
  qs('#tInisial').value = g.inisial;
  qs('#tNama').value = g.nama_lengkap;
  qs('#tMaxHari').value = g.max_sesi_per_hari;
  qs('#tMaxMinggu').value = g.max_sesi_per_minggu;
  namaiIzin();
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
/** Kelas yang lokasinya memerlukan izin baru bisa dipilih bila izinnya menyala. */
function aturPilihanKelas() {
  qs('#tUtamaBaris').hidden = !KOTA_BERKELAS.some(k => { const i = IZIN.find(x => x[0] === KOTA[k].izin); return !i || qs(i[2]).checked; });
  qs('#tKelasBaris').hidden = !qs('#tKelasTertentu').checked;
  const kurang = new Set();
  qsa('#tKelas input').forEach(i => {
    i.disabled = !!i.dataset.izin && !qs(i.dataset.izin).checked;
    if (i.disabled) kurang.add(IZIN.find(x => x[2] === i.dataset.izin)[1]);
  });
  qs('#tKelasNi').textContent = kurang.size ? `Kelas dengan garis putus-putus memerlukan izin ${sebutDaftar(Array.from(kurang))}.` : '';
  const bisa = qsa('#tKelas input:not(:disabled)');
  qs('#btnSemuaKelas').textContent = bisa.every(i => i.checked) ? 'Kosongkan' : 'Pilih semua';
  qs('#tKelasJumlah').textContent = qs('#tKelasTertentu').checked ? `Dipilih ${bisa.filter(i => i.checked).length} kelas` : '';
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
    : qs('#tKelasTertentu').checked && !isi.kelas_diajar.length ? 'Pilih minimal satu kelas atau pilih Semua kelas.'
    : qs('#tJamTertentu').checked && !jam.jumlah ? 'Pilih minimal satu jam mengajar atau pilih Semua hari dan jam.' : '';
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
      if (lama && isi.inisial !== lama) DATA.pekan = {}; // minggu lain masih memuat inisial lama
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
      <td class="kolom-aksi">${r.tanggal.length ? `<button class="btn btn-outline btn-sm btn-edit-halangan" data-kunci="${esc(r.kunci[0])}" ${mati}>${ikon('pencil')}<span>Ubah</span></button>` : ''}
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
  qs('#halanganModalJudul').textContent = r ? 'Ubah Pengajar Berhalangan' : 'Tambah Pengajar Berhalangan';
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
  const masalah = !isi.inisial ? 'Pilih pengajar yang berhalangan.'
    : !isi.mulai ? 'Pilih tanggal pengajar berhalangan.'
    : isi.selesai < isi.mulai ? 'Tanggal selesai harus sama dengan atau sesudah tanggal mulai.'
    : !tanggal.length ? 'Pada hari Minggu tidak ada KBM sehingga tanggalnya tidak perlu dicatat.'
    : !sesi.length ? 'Pilih minimal satu sesi.'
    : !baru.length ? `${isi.inisial} sudah tercatat berhalangan pada tanggal itu. Ubah catatan yang sudah ada.` : '';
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
  pesan('pengajar', 'info', `Tersimpan. ${isi.inisial} sudah telanjur dijadwalkan pada ${sebutDaftar(daftar)}. Cari penggantinya atau tekan Susun Otomatis pada minggu itu.`,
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
    pesan('pengajar', 'baik', `Catatan berhalangan ${r.inisial}, ${sebutTanggalHalangan(r)}, sudah dihapus.`, !r.tanggal.length ? undefined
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

/** "Senin—Rabu pukul 17.00" lalu "Kamis pukul 17.00 dan 19.30". Bila semua sesi dipakai, cukup nama harinya. */
function sebutJadwalKelas(k) {
  const hari = hariMasuk(k);
  if (!Object.keys(k.sesi_kbm || {}).length) return [sebutHari(hari)];
  const grup = {};
  hari.forEach(h => {
    const jam = sebutDaftar(sesiKelas(k, h).map(s => jamSesi(h, s, 'siswa', k.lokasi).split('—')[0]));
    (grup[jam] = grup[jam] || []).push(h);
  });
  return Object.keys(grup).filter(Boolean).map(jam => `${sebutHari(grup[jam])} pukul ${jam}`);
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
      <td class="kolom-aksi"><button class="btn ${k.belum_diatur ? 'btn-primary' : 'btn-outline'} btn-sm btn-edit-kelas" data-kelas="${esc(k.kode_kelas)}" ${k.dikirim ? 'disabled' : ''}>${ikon('pencil')}<span>${k.dikirim ? 'Menyimpan…' : k.belum_diatur ? 'Atur' : 'Ubah'}</span></button></td>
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
      <td class="kolom-aksi"><button class="btn btn-outline btn-sm btn-edit-ruang" data-ruang="${esc(r.kode_ruangan)}" ${r.dikirim ? 'disabled' : ''}>${ikon('pencil')}<span>${r.dikirim ? 'Menyimpan…' : 'Ubah'}</span></button></td>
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
  qs('#kelasModalJudul').textContent = lama ? `Ubah Kelas ${lama.kode_kelas}` : 'Tambah Kelas';
  qs('#kKode').value = k.kode_kelas;
  qs('#kKode').disabled = campuran;
  qs('#kAturan').textContent = campuran ? `Kelas ${lama.kode_kelas} memakai aturan khusus, yaitu satu sesi per hari dengan komposisi ${sebutKomposisi(aturanDi(kelompokLokasi(lama.lokasi)).komposisi)} tiap minggu. Aturan ini dapat diubah di menu Aturan.` : '';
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
        : '<span class="muted jam-tidak-ada">—</span>';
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
    (b.kelas_12.length ? ` Sesi ${sebutDaftar(b.kelas_12.map(String))} hanya untuk kelas 12.` : '');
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
    : !perlu ? `Sudah dipilih ${jam.jumlah} jam. Isi juga jumlah sesi per minggu di atas.`
    : jam.muat < perlu ? `Jam yang dipilih baru cukup untuk ${jam.muat} sesi, padahal kelas ini memerlukan ${perlu} sesi per minggu.`
    : jam.jumlah === perlu ? `Jumlah jam yang dipilih sama dengan jumlah sesinya, yaitu ${perlu}. Kelas ini selalu masuk pada jam tersebut.`
    : `Sudah dipilih ${jam.jumlah} jam untuk ${perlu} sesi per minggu. Susun Otomatis akan memakai ${perlu} di antaranya.`;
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
  const masalah = !m.nama_mapel || !m.kode_mapel ? 'Isi nama dan kode materi baru.'
    : kembar ? (kembar.nama_mapel.toUpperCase() === m.nama_mapel.toUpperCase() ? `Materi ${kembar.nama_mapel} sudah ada di daftar.` : `Kode ${m.kode_mapel} sudah dipakai untuk ${kembar.nama_mapel}. Gunakan kode lain.`) : '';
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
    : isi.sesi_per_minggu < 1 ? 'Isi jumlah sesi per minggu.'
    : isi.sesi_per_minggu > jam.muat ? `Jam masuk yang dipilih hanya cukup untuk ${jam.muat} sesi. Tambah jam masuknya atau kurangi sesi per pekannya.` : '';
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
      if (lama && isi.kode_kelas !== lama) DATA.pekan = {}; // minggu lain masih memuat kode lama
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
        pesan('kurikulum', 'info', `Tersimpan. Pada tanggal ${fmtPekan(periode)}, masih ada ${jamLama} sesi ${isi.kode_kelas} yang memakai jam lama. Tekan Susun Otomatis untuk menyusunnya ulang.`,
          { label: 'Buka jadwal', lakukan: () => switchMenu('matriks') });
      }
      if (tanpaPengajar.length) {
        pesan('kurikulum', 'info', `Kelas ${isi.kode_kelas} tersimpan. Belum ada pengajar${izin ? ' berizin ' + izin[1] : ''} untuk ${sebutDaftar(tanpaPengajar.map(namaMapel))} sehingga materinya belum dapat dijadwalkan. ${izin ? 'Aktifkan izin' : 'Pilih materi'} dan kelasnya di data pengajar.`,
          { label: 'Buka menu Pengajar', lakukan: () => switchMenu('pengajar') });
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
  qs('#ruangModalJudul').textContent = lama ? `Ubah Ruangan ${lama.kode_ruangan}` : 'Tambah Ruangan';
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
    : isi.kapasitas < 1 || isi.kapasitas > 20 ? 'Isi jumlah kelas bersamaan antara 1 dan 20.' : '';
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
  qs('#jamModalJudul').textContent = `Jam Sesi ${lokasi}`;
  qs('#jPilihan').hidden = lokasi === INDUK;
  const ikut = lokasi !== INDUK && (isian ? !!isian.ikut : ikutJamInduk(lokasi));
  qs(ikut ? '#jIkut' : '#jSendiri').checked = true;
  const bawaan = (ikut && !isian && (DATA.master.jamBawaan || {})[lokasi]) || { jam: [] };
  qs('#jBawaan').hidden = !bawaan.jam.length;
  qs('#jIsian').innerHTML = HARI.map(h => `<div class="jam-hari"><strong>${h}</strong><div>${[1, 2, 3].map(s => {
    const tertulis = ((isian && isian.jam) || bawaan.jam).find(x => x.hari === h && x.sesi_ke === s);
    const [mulai, selesai] = (tertulis ? tertulis.jam : jamSesi(h, s, 'siswa', lokasi)).split(/[–—]/).map(j => j.trim().replace('.', ':').padStart(5, '0'));
    const input = (ujung, nilai) => `<input type="time" class="input" data-hari="${h}" data-sesi="${s}" data-ujung="${ujung}" value="${/^\d\d:\d\d$/.test(nilai) ? nilai : ''}" aria-label="${h} sesi ${s}, jam ${ujung}" />`;
    return `<div class="jam-sesi"><span>Sesi ${s}</span>${input('mulai', mulai)}<span>—</span>${input('selesai', selesai)}</div>`;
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
        const salah = !mulai !== !selesai ? `Lengkapi waktu mulai dan selesai ${h} sesi ${s} atau kosongkan keduanya.`
          : mulai && selesai <= mulai ? `Waktu selesai ${h} sesi ${s} harus sesudah waktu mulainya.`
          : mulai && akhir && mulai < akhir ? `Sesi ${s} hari ${h} harus dimulai sesudah sesi sebelumnya selesai.` : '';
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

// --- Aturan Generate: aturan pengajar di menu Pengajar, pengaturan kelas di menu Aturan ---
const ISI_ATURAN = { pengajar: ['berurutan', 'kembali', 'minSesi', 'satuMateri', 'tambahan'], kelas: ['jarakMateri', 'ulangDekat', 'kelasPadat', 'sesuaikanRuang', 'kelasCampuran', 'komposisi'] };
const ambilAturan = (sumber, bagian) => Object.fromEntries(ISI_ATURAN[bagian].map(nama => [nama, sumber[nama]]));
const TINGKAT_LARANGAN = [['wajib', 'Dilarang'], ['utamakan', 'Hindari'], ['bebas', 'Boleh']];
const TINGKAT_ANJURAN = [['wajib', 'Wajib'], ['utamakan', 'Utamakan'], ['bebas', 'Bebas']];
/** "6 pengajar pada Senin—Rabu dan 3 pengajar pada Kamis (maksimal 4)" */
function sebutJumlahPengajar(kota) {
  const kelompok = [], jumlah = DATA.master.jumlahPengajar[kota] || {};
  HARI.filter(h => jumlah[h]).forEach(h => {
    const { butuh, maks } = jumlah[h], teks = `${butuh}/${maks}`, akhir = kelompok[kelompok.length - 1];
    if (akhir && akhir.teks === teks) akhir.hari.push(h); else kelompok.push({ teks: teks, butuh: butuh, maks: maks, hari: [h] });
  });
  return sebutDaftar(kelompok.map(k => `${k.butuh} pengajar pada ${sebutHari(k.hari)}${k.maks > k.butuh ? ` (maksimal ${k.maks})` : ''}`)) || 'sebanyak kelas yang belajar bersamaan';
}
/** Pengajar yang jumlah sesinya di luar kota diutamakan: [{ inisial, utama }]. */
const daftarUtama = () => DATA.master.pengajar.filter(g => g.utama_sesi_luar_kota).map(g => ({ inisial: g.inisial, utama: g.utama_sesi_luar_kota }));
const sebutUtama = daftar => sebutDaftar(daftar.map(k => `${k.inisial} ${k.utama} sesi`));
/** Aturan kelas yang berlaku di satu lokasi. Yang tidak diatur di sana mengikuti Padangsidimpuan. */
const aturanDi = lokasi => Object.assign({}, DATA.master.aturan, milikLokasi(lokasi));
const milikLokasi = lokasi => ((DATA.master.aturan || {}).lokasi || {})[lokasi] || {};
/** Lokasi yang aturannya sedang dibuka. Lokasi yang sudah tidak dipakai kembali ke Padangsidimpuan. */
const lokasiAturan = () => (SEMUA_LOKASI.includes(APP_STATE.lokasiAturan) ? APP_STATE.lokasiAturan : INDUK);
/** "4 hari", atau "3 hari (Panyabungan 2 hari)" bila ada lokasi yang berbeda. */
function sebutJarak() {
  const beda = SEMUA_LOKASI.filter(l => aturanDi(l).jarakMateri !== DATA.master.aturan.jarakMateri);
  return `${DATA.master.aturan.jarakMateri} hari` + (beda.length ? ` (${beda.map(l => `${l} ${aturanDi(l).jarakMateri} hari`).join(', ')})` : '');
}
const teksUrut = x => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(n => [n, v[n]])) : v));

const barisAturan = (judul, isi, kendali) => `<div class="aturan-baris"><div><strong>${judul}</strong><small>${isi}</small></div>${kendali}</div>`;
/** Aturan pengajar sama di semua lokasi, sedangkan aturan kelas menurut lokasi yang dibuka. */
const nilaiAturan = nama => (ISI_ATURAN.kelas.includes(nama) ? aturanDi(lokasiAturan()) : DATA.master.aturan)[nama];
/** Keterangan di luar Padangsidimpuan: aturan ini mengikuti Padangsidimpuan, atau diatur sendiri dan bisa disamakan lagi. `sebut` mengubah nilainya menjadi kata-kata. */
function asalAturan(nama, sebut) {
  const lokasi = lokasiAturan();
  if (lokasi === INDUK) return '';
  if (!(nama in milikLokasi(lokasi))) return `<span class="asal-aturan">Sama dengan ${INDUK}</span>`;
  return `<span class="asal-aturan khusus">Khusus ${esc(lokasi)}. Di ${INDUK}: ${esc(sebut(DATA.master.aturan[nama]))}. <button type="button" class="tombol-teks btn-samakan" data-nama="${nama}" aria-label="Samakan ${esc(JUDUL_ATURAN[nama] ? JUDUL_ATURAN[nama][0].toLowerCase() : 'komposisi rumpun')} dengan ${INDUK}">Samakan</button></span>`;
}
const pilihAturan = (nama, pilihan) => barisAturan(JUDUL_ATURAN[nama][0], keteranganAturan(nama) + (ISI_ATURAN.kelas.includes(nama) ? asalAturan(nama, v => (pilihan.find(x => x[0] === v) || [])[1] || v) : ''), `<div class="segmented" role="group" aria-label="${esc(JUDUL_ATURAN[nama][0])}">${pilihan.map(([nilai, teks]) =>
  `<button type="button" data-aturan="${nama}" data-nilai="${nilai}" aria-pressed="${String(nilaiAturan(nama)) === String(nilai)}">${teks}</button>`).join('')}</div>`);
/** Isi satu halaman aturan: kelompok-kelompok pilihannya, tombol bawaan, dan urutan yang diikuti Generate. */
function gambarAturan(bagian, wadah, tombol, kelompok) {
  const lokasi = bagian === 'kelas' ? lokasiAturan() : INDUK, luar = lokasi !== INDUK;
  qs(tombol).textContent = luar ? `Samakan dengan ${INDUK}` : 'Kembalikan ke pengaturan awal';
  qs(tombol).disabled = luar ? !Object.keys(milikLokasi(lokasi)).length : teksUrut(ambilAturan(DATA.master.aturan, bagian)) === teksUrut(ambilAturan(DATA.master.aturanBawaan, bagian));
  qs(wadah).innerHTML = kelompok.filter(([, isi]) => isi).map(([judul, isi]) => `<section class="aturan-kelompok"><h3>${judul}</h3>${isi}</section>`).join('');
  const u = urutanAturan(luar ? aturanDi(lokasi) : DATA.master.aturan, daftarUtama(), bagian, lokasi);
  const daftar = isi => `<ol>${isi.map(x => `<li>${x}</li>`).join('')}</ol>`;
  qs(wadah + 'Urutan').innerHTML = `<section><h3>1. Tidak pernah dilanggar</h3><p class="muted">Sesi dibiarkan kosong daripada melanggar aturan ini. Sesi yang kosong dilaporkan bersama saran perbaikannya.</p>${daftar(u.mutlak)}</section>
    <div><section><h3>2. Semua sesi terisi</h3><p class="muted">Selama aturan nomor 1 dipatuhi, semua sesi diusahakan terisi. Untuk itu, aturan nomor 3 boleh dilewati.</p></section>
    <section><h3>3. Diutamakan</h3><p class="muted">Dari yang paling didahulukan.</p>${daftar(u.utama)}</section></div>`;
}
function belumAdaAturan(wadah) {
  if (DATA.master.aturan) return false;
  qs(wadah).innerHTML = '<p class="muted">Mengambil aturan…</p>';
  qs(wadah + 'Urutan').innerHTML = '';
  return true;
}

function renderAturanPengajar() {
  if (belumAdaAturan('#aturanPengajar')) return;
  gambarAturan('pengajar', '#aturanPengajar', '#btnAturanPengajarBawaan', [
    ['Pengajar di satu kelas pada hari yang sama', pilihAturan('berurutan', TINGKAT_LARANGAN) + pilihAturan('kembali', TINGKAT_LARANGAN)],
    ['Pembagian sesi', pilihAturan('minSesi', [[1, '1'], [2, '2'], [3, '3']])],
    ['Pengisian sesi yang kosong', pilihAturan('tambahan', [['terpilih', 'Jangan'], ['berizin', 'Yang berizin'], ['semua', 'Siapa saja']])],
    ['Luar kota', pilihAturan('satuMateri', TINGKAT_ANJURAN) +
      barisAturan('Pengajar yang ditugaskan, harinya, dan maksimal sesinya', 'Termasuk jumlah pengajar yang dibutuhkan tiap hari. Semuanya diatur di menu Luar Kota.', '<button type="button" class="btn btn-outline btn-sm" data-luar="tugas">Atur</button>')]
  ]);
}

function renderAturan() {
  if (belumAdaAturan('#aturanKelas')) return;
  const lokasi = lokasiAturan(), a = aturanDi(lokasi), campuran = campuranDi(lokasi);
  qs('#lokasiAturan').innerHTML = SEMUA_LOKASI.map(l => {
    const khusus = Object.keys(milikLokasi(l)).length;
    return `<button type="button" class="tab-bagian" data-lokasi-aturan="${esc(l)}" aria-pressed="${l === lokasi}">${esc(l)}${khusus ? ` <em class="hijau" title="Banyaknya aturan yang berbeda dari ${INDUK}">${khusus} khusus</em>` : ''}</button>`;
  }).join('');
  qs('#aturanLokasi').textContent = 'Aturan untuk Kelas di ' + lokasi;
  qs('#aturanLokasiSub').textContent = lokasi === INDUK
    ? 'Setiap perubahan langsung tersimpan dan dipakai pada penyusunan otomatis berikutnya. Lokasi lain mengikuti aturan ini, kecuali yang diatur sendiri.'
    : `Yang diubah di sini hanya berlaku untuk ${lokasi}. Aturan lainnya tetap mengikuti ${INDUK}.`;
  qs('#aturanUrutanLokasi').textContent = 'Urutan Aturan Kelas saat Jadwal Disusun Otomatis' + (lokasi === INDUK ? '' : ' di ' + lokasi);
  const jamKosong = lokasi === INDUK ? 0 : (pekanIni().validasi.rencanaKota || []).reduce((n, r) => n + ((r.jamKosongLokasi || {})[lokasi] || 0), 0);
  gambarAturan('kelas', '#aturanKelas', '#btnAturanBawaan', [
    ['Materi', barisAturan(JUDUL_ATURAN.jarakMateri[0], JUDUL_ATURAN.jarakMateri[1] + asalAturan('jarakMateri', v => v + ' hari'), `<select class="select" data-aturan="jarakMateri" aria-label="${JUDUL_ATURAN.jarakMateri[0]}">${
        Array.from({ length: 14 }, (x, i) => `<option value="${i + 1}" ${a.jarakMateri === i + 1 ? 'selected' : ''}>${i + 1} hari</option>`).join('')}</select>`) +
      pilihAturan('ulangDekat', [[true, 'Boleh'], [false, 'Tidak']]) +
      barisAturan(campuran.length ? `Komposisi rumpun untuk kelas ${esc(sebutDaftar(campuran))}` : 'Komposisi rumpun materi',
        campuran.length ? `Satu sesi per hari dengan ${sebutKomposisi(a.komposisi)} dalam seminggu.${asalAturan('komposisi', sebutKomposisi)}` : 'Belum ada kelas di lokasi ini yang memakainya.',
        `<button type="button" class="btn btn-outline btn-sm btn-komposisi" aria-label="Ubah komposisi rumpun">${ikon('pencil')}<span>Ubah</span></button>`)],
    ['Sesi dan ruangan', pilihAturan('kelasPadat', [[true, 'Boleh'], [false, 'Tidak']]) + pilihAturan('sesuaikanRuang', [[true, 'Boleh'], [false, 'Tidak']]) +
      (jamKosong ? barisAturan(`Jam masuk kelas di ${esc(lokasi)}`, `Sebanyak ${jamKosong} jam masuk tidak dipakai karena jumlah sesi per minggu kelasnya lebih sedikit.`,
        `<button type="button" class="btn btn-outline btn-sm btn-isi-jam" data-kota="${esc(lokasi)}">Isi semua jam</button>`) : '')],
    ['Diatur di menu lain', barisAturan('Hari dan jam masuk, sesi per minggu, materi, dan ruangan tiap kelas', 'Termasuk jam sesi di tiap lokasi.', '<a class="btn btn-outline btn-sm" href="#kurikulum">Buka menu Kelas</a>') +
      barisAturan('Tanggal libur', 'Kelas tidak dijadwalkan pada tanggal itu.', '<a class="btn btn-outline btn-sm" href="#libur">Buka menu Libur</a>')]
  ]);
}
/** Buka aturan kelas satu lokasi, dari menu mana pun. */
function bukaAturanLokasi(lokasi) {
  APP_STATE.lokasiAturan = lokasi;
  simpanTampilan();
  perluDigambar.add('aturan');
  if (APP_STATE.menu !== 'aturan') { switchMenu('aturan'); return; }
  gambarPanel();
  const kini = qsa('[data-lokasi-aturan]').find(b => b.dataset.lokasiAturan === lokasi);
  if (kini) kini.focus({ preventScroll: true });
}
/** Kelas dengan komposisi rumpun yang belajar di satu lokasi. */
const campuranDi = lokasi => DATA.master.aturan.kelasCampuran.filter(k => kelompokLokasi((kelasObj(k) || {}).lokasi) === lokasi);
const keteranganAturan = nama => (nama === 'sesuaikanRuang' && lokasiAturan() !== INDUK
  ? 'Hanya dipakai jika tanpa itu ada sesi yang kosong. Kapasitas ruangan di lokasi ini dinaikkan agar beberapa kelas dapat belajar bersamaan.' : JUDUL_ATURAN[nama][1]);
const JUDUL_ATURAN = {
  berurutan: ['Pengajar yang sama pada dua sesi berurutan', 'Misalnya, sesi 1 dan 2 di satu kelas diisi pengajar yang sama walaupun materinya berbeda.'],
  kembali: ['Pengajar yang sama pada sesi 1 dan 3', 'Sesi 2 diisi pengajar lain, lalu pengajar sesi 1 masuk lagi. Pilihan “Hindari” berarti cara ini hanya dipakai jika tanpa itu ada sesi yang kosong.'],
  minSesi: ['Minimal sesi pengajar dalam sehari', 'Pengajar yang sudah masuk pada suatu hari didahulukan sampai jumlah sesinya mencapai angka ini, kemudian barulah pengajar lain.'],
  jarakMateri: ['Jarak materi yang sama di satu kelas', 'Minggu sebelum dan sesudahnya ikut dihitung.'],
  ulangDekat: ['Materi berulang sebelum jarak minimal', 'Hanya dipakai jika tanpa itu ada sesi yang kosong, misalnya karena sebagian materi belum memiliki pengajar. Materi yang sama tidak pernah masuk dua kali dalam sehari. Komposisi rumpun juga boleh dilewati.'],
  kelasPadat: ['Kelas lebih padat pada satu hari', 'Hanya dipakai jika tanpa itu ada sesi yang kosong, misalnya karena hari libur.'],
  sesuaikanRuang: ['Penyesuaian ruangan', 'Hanya dipakai jika tanpa itu ada sesi yang kosong. Kapasitas ruangan di sekolah mitra, misalnya SMAS NI, dinaikkan agar beberapa kelas dapat belajar bersamaan. Kelas di Pusat dipindahkan ke ruangan yang kosong pada semua jam masuknya.'],
  tambahan: ['Pengajar lain untuk mengisi sesi yang kosong', 'Dengan “Jangan”, kelas di luar kota hanya diisi pengajar yang ditugaskan di menu Luar Kota. Pilihan lain menambahkan pengajar jika yang ditugaskan tidak cukup, dan namanya otomatis dicatat dalam penugasan minggu itu. Dengan “Siapa saja”, pengajar yang belum berizin, termasuk untuk SMAS NI, juga dipakai dan izinnya otomatis diaktifkan.'],
  satuMateri: ['Satu pengajar satu materi dalam sehari', 'Berlaku di luar kota.']
};
/** Aturan yang sedang berlaku dengan kata-kata, dari yang mutlak sampai yang diutamakan. Urutannya mengikuti biaya di Scheduler.gs. */
function urutanAturan(a, utama, bagian, lokasi) {
  const di = (menu, teks) => ` <a href="#${menu}">${teks}</a>`, diBagian = (isi, teks) => ` <a href="#pengajar" data-bagian="${isi}">${teks}</a>`, keLuar = teks => ` <a href="#luarkota" data-luar="tugas">${teks}</a>`;
  const kalimat = {
    berurutan: 'Pengajar yang sama tidak mengajar dua sesi berurutan di satu kelas pada hari yang sama.',
    kembali: 'Tiga sesi dalam sehari di satu kelas diisi tiga pengajar yang berbeda.',
    satuMateri: 'Di luar kota, satu pengajar hanya membawakan satu materi dalam sehari.',
    kelasPadat: 'Sesi suatu kelas dibagi rata pada hari-hari masuknya dan tidak menumpuk pada satu hari.'
  };
  const campuran = bagian === 'kelas' ? campuranDi(lokasi) : [], ruang = lokasi === INDUK ? 'kapasitas di sekolah mitra dinaikkan atau kelas di Pusat dipindahkan terlebih dahulu' : 'kapasitasnya dinaikkan terlebih dahulu';
  const bila = (nama, tingkat) => (a[nama] === tingkat ? [kalimat[nama]] : []), jarak = `Materi yang sama di satu kelas berjarak minimal ${a.jarakMateri} hari.`;
  return bagian === 'kelas' ? {
    mutlak: [
      `Satu kelas hanya mendapat satu materi pada satu jam dan ruangan tidak dipakai melebihi kapasitasnya${a.sesuaikanRuang ? '. Jika perlu, ' + ruang : ''}.${di('kurikulum', 'Kapasitas ruangan')}`,
      `Kelas hanya masuk pada hari dan jam yang sudah diatur serta tidak masuk pada hari libur.${di('kurikulum', 'Jam kelas')}${di('libur', 'Hari libur')}`,
      ...(a.kelasPadat ? [] : [kalimat.kelasPadat]),
      'Materi yang sama tidak masuk dua kali sehari di satu kelas. Sesi hanya diisi materi kelas itu yang sudah memiliki pengajar.',
      ...(a.ulangDekat ? [] : [jarak]),
      ...(campuran.length ? [`Kelas ${esc(sebutDaftar(campuran))} masuk satu sesi per hari${a.ulangDekat ? '' : ` dengan ${sebutKomposisi(a.komposisi)} dalam seminggu`}.`] : [])
    ],
    utama: [...(a.ulangDekat ? [jarak, ...(campuran.length ? [`Kelas ${esc(sebutDaftar(campuran))} mendapat ${sebutKomposisi(a.komposisi)} dalam seminggu.`] : [])] : []), ...(a.kelasPadat ? [kalimat.kelasPadat] : []), 'Materi yang belum diajarkan pada minggu sebelumnya didahulukan, kemudian materi yang paling lama tidak diajarkan.', 'Jika tetap ada sesi yang kosong, kelas yang sudah kosong pada minggu sebelumnya diisi lebih dulu.']
  } : {
    mutlak: [
      'Pengajar tidak bentrok pada jam yang sama.',
      `Pengajar hanya mengajar pada materi, kelas, ${a.tambahan === 'semua' ? '' : 'lokasi, '}dan jam yang diizinkan serta tidak dijadwalkan saat berhalangan. Pada hari tugas luar kota, jam mengajarnya tidak membatasi.${diBagian('data', 'Data pengajar')}`,
      `Batas sesi pengajar per hari dan per minggu tidak terlampaui.${diBagian('data', 'Batas sesi')} Pada hari tugas luar kota, yang berlaku adalah maksimal sesi dalam penugasannya. Angka itu adalah banyaknya sesi, bukan nomor sesi.${keLuar('Maksimal sesi')}`,
      'Dalam sehari, pengajar hanya mengajar di satu kota, kecuali pengajar yang diizinkan di dua kota.',
      ...(a.tambahan === 'terpilih' ? [`Kelas di luar kota hanya diisi pengajar yang ditugaskan ke sana pada hari itu.${keLuar('Penugasan')}`] : []),
      ...bila('berurutan', 'wajib'), ...bila('kembali', 'wajib'), ...bila('satuMateri', 'wajib')
    ],
    utama: [
      ...(a.tambahan === 'terpilih' ? [] : [`Kelas di luar kota diisi pengajar yang ditugaskan ke sana. ${a.tambahan === 'semua' ? 'Pengajar lain' : 'Pengajar lain yang berizin'} hanya ditambahkan jika tanpa itu ada sesi yang kosong.${keLuar('Penugasan')}`]),
      ...bila('berurutan', 'utamakan'), ...bila('kembali', 'utamakan'),
      ...(utama.length ? [`Di luar kota, diutamakan ${esc(sebutUtama(utama))} per hari.`] : []),
      'Jumlah pengajar yang berangkat ke luar kota tidak melebihi kebutuhan. Pengajar tambahan hanya dipakai jika perlu.',
      ...bila('satuMateri', 'utamakan'),
      ...(a.minSesi > 1 ? [`Pengajar yang sudah masuk pada suatu hari mendapat minimal ${a.minSesi} sesi terlebih dahulu, kemudian barulah pengajar lain.`] : []),
      'Sesi dibagi rata antarpengajar, waktunya berdekatan, dan lokasinya tidak berpindah-pindah.'
    ]
  };
}

/** Kirim aturan yang berubah saja. Layar berubah seketika, dan kembali seperti semula bila gagal tersimpan. */
function kirimAturan(isi, berhasil) {
  const m = DATA.master, periode = APP_STATE.periodeAktif, tempat = APP_STATE.menu;
  const cadangan = {};
  ['aturan', 'jumlahPengajar', 'kurikulum'].forEach(k => { cadangan[k] = m[k]; });
  const nilai = Object.fromEntries(Object.keys(isi).filter(k => k in m.aturan && k !== 'lokasi').map(k => [k, isi[k]]));
  if (isi.lokasi) {
    // Null berarti aturan itu kembali mengikuti Padangsidimpuan. Daftar kelas dengan komposisi rumpun tetap satu untuk semua lokasi
    const milik = Object.assign({}, milikLokasi(isi.lokasi), nilai);
    Object.keys(milik).filter(k => milik[k] === null || k === 'kelasCampuran').forEach(k => { delete milik[k]; });
    m.aturan = Object.assign({}, m.aturan, nilai.kelasCampuran ? { kelasCampuran: nilai.kelasCampuran } : {}, { lokasi: Object.assign({}, m.aturan.lokasi, { [isi.lokasi]: milik }) });
  } else m.aturan = Object.assign({}, m.aturan, nilai);
  if (isi.jumlahPengajar) m.jumlahPengajar = Object.assign({}, m.jumlahPengajar, isi.jumlahPengajar);
  gambarUlang();
  const sebelum = pekanIni().validasi.totalKonflik;
  ubah('apiSaveAturan', [isi, periode], {
    tempat: tempat,
    berhasil: res => { terimaMaster(res); terimaPekan(periode, res); kabariBentrok(tempat, periode, sebelum); if (berhasil) berhasil(); },
    batal: () => Object.assign(m, cadangan)
  });
}
/** Bagian isian yang menyebut lokasinya, bila aturan kelas yang diubah milik lokasi di luar Padangsidimpuan. */
const diLokasi = nama => (ISI_ATURAN.kelas.includes(nama) && lokasiAturan() !== INDUK ? { lokasi: lokasiAturan() } : {});
/** Aturan ini, atau semua aturan bila tidak disebut, kembali mengikuti Padangsidimpuan di lokasi yang dibuka. */
function samakanAturan(nama) {
  const lokasi = lokasiAturan(), semula = milikLokasi(lokasi), diubah = nama ? [nama] : Object.keys(semula);
  const balik = Object.fromEntries(diubah.map(k => [k, semula[k]]));
  kirimAturan(Object.assign(Object.fromEntries(diubah.map(k => [k, null])), { lokasi: lokasi }),
    () => pesan('aturan', 'baik', `${nama ? 'Aturan itu' : 'Semua aturan'} di ${lokasi} sudah disamakan dengan ${INDUK}.`, { label: 'Batalkan', lakukan: () => kirimAturan(Object.assign({ lokasi: lokasi }, balik)) }));
}
function ketukAturan(el) {
  const nama = el.dataset.aturan, teks = el.dataset.nilai || el.value;
  const nilai = /^(true|false)$/.test(teks) ? teks === 'true' : /^\d+$/.test(teks) ? Number(teks) : teks;
  if (nilaiAturan(nama) === nilai) return;
  kirimAturan(Object.assign({ [nama]: nilai }, diLokasi(nama)));
  const kini = qs(`.menu-panel.active [data-aturan="${nama}"][data-nilai="${teks}"], select[data-aturan="${nama}"]`); // tombolnya digambar ulang
  if (kini) kini.focus({ preventScroll: true });
}
function kembalikanAturan(bagian) {
  if (bagian === 'kelas' && lokasiAturan() !== INDUK) { samakanAturan(''); return; }
  const semula = ambilAturan(DATA.master.aturan, bagian), tempat = APP_STATE.menu;
  kirimAturan(ambilAturan(DATA.master.aturanBawaan, bagian), () => pesan(tempat, 'baik', `Semua aturan ${bagian} sudah dikembalikan ke pengaturan awal.`, { label: 'Batalkan', lakukan: () => kirimAturan(semula) }));
}

function openJumlahModal(kota) {
  const diatur = DATA.master.jumlahPengajar[kota] || {}, kini = jumlahKota(kota);
  const hari = HARI.filter(h => kini[h] || diatur[h] || (KOTA_AWAL[kota] || (Object.keys(kini).length ? { hari: [] } : KOTA[kota])).hari.includes(h));
  APP_STATE.jumlahDibuka = kota;
  qs('#jumlahJudul').textContent = `Jumlah Pengajar ke ${kota}`;
  qs('#jumlahIsi').innerHTML = '<span></span><span class="field-label">Dibutuhkan</span><span class="field-label">Maksimal</span>' + hari.map(h => {
    const n = diatur[h] || kini[h] || { butuh: '', maks: '' };
    const isian = (jenis, teks) => `<input type="number" class="input" min="1" max="30" inputmode="numeric" data-hari="${h}" data-jenis="${jenis}" value="${n[jenis]}" aria-label="${h}, ${teks}" />`;
    return `<strong>${h}</strong>${isian('butuh', 'jumlah yang dibutuhkan')}${isian('maks', 'jumlah maksimal')}${
      diatur[h] && kini[h] && kini[h].butuh < diatur[h].butuh ? `<small class="muted">Pada hari ${h}, kelas yang belajar bersamaan hanya ${kini[h].butuh} sehingga pengajar yang dipakai ${kini[h].butuh}${kini[h].maks > kini[h].butuh ? ` sampai ${kini[h].maks}` : ''}.</small>` : ''}`;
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
    masalah = masalah || (n.butuh < 1 || n.maks > 30 ? `Jumlah pengajar pada hari ${h} harus antara 1 dan 30.` : n.maks < n.butuh ? `Jumlah maksimal pada hari ${h} tidak boleh kurang dari jumlah yang dibutuhkan.` : '');
    jumlah[h] = n;
  });
  qs('#jumlahNote').textContent = masalah;
  if (masalah) return;
  tutupDialog();
  const baru = Object.assign({}, lama, jumlah);
  if (teksUrut(baru) !== teksUrut(lama)) kirimAturan({ jumlahPengajar: { [kota]: baru } });
}

function openKomposisiModal() {
  const lokasi = lokasiAturan(), a = aturanDi(lokasi);
  qs('#komposisiAngka').innerHTML = Object.keys(a.komposisi).map(r => `<label>${r}<input type="number" class="input" min="0" max="6" inputmode="numeric" data-rumpun="${r}" value="${a.komposisi[r]}" /></label>`).join('');
  qs('#komposisiKelas').innerHTML = kelasDi(semuaKelas(), lokasi).filter(k => k.aktif || isCampuran(k.kode_kelas))
    .map(k => `<label class="pil-mapel"><input type="checkbox" value="${esc(k.kode_kelas)}" ${isCampuran(k.kode_kelas) ? 'checked' : ''} /><span>${esc(k.kode_kelas)}</span></label>`).join('');
  qs('#komposisiNote').textContent = '';
  bukaDialog('#komposisiModal');
}
function simpanKomposisi() {
  const lokasi = lokasiAturan(), a = aturanDi(lokasi), dulu = campuranDi(lokasi);
  const komposisi = Object.fromEntries(qsa('#komposisiAngka input').map(i => [i.dataset.rumpun, Math.round(Number(i.value)) || 0]));
  const kelas = qsa('#komposisiKelas input:checked').map(i => i.value.toUpperCase());
  const jumlah = Object.values(komposisi).reduce((n, x) => n + x, 0);
  const lebih = kelas.map(kelasObj).filter(k => k && k.sesi_per_minggu > jumlah);
  const masalah = Object.values(komposisi).some(x => x < 0) || jumlah < 1 || jumlah > 6 ? 'Jumlah materi dalam seminggu harus antara 1 dan 6.'
    : lebih.length ? `Komposisinya baru ${jumlah} materi, padahal kelas ${sebutDaftar(lebih.map(k => k.kode_kelas))} masuk ${lebih[0].sesi_per_minggu} sesi per minggu. Tambah materinya atau kurangi jumlah sesi kelasnya di menu Kelas.` : '';
  qs('#komposisiNote').textContent = masalah;
  if (masalah) return;
  tutupDialog();
  const isi = {};
  if (teksUrut(komposisi) !== teksUrut(a.komposisi)) isi.komposisi = komposisi;
  if (kelas.slice().sort().join() !== dulu.slice().sort().join()) isi.kelasCampuran = a.kelasCampuran.filter(k => !dulu.includes(k)).concat(kelas);
  if (Object.keys(isi).length) kirimAturan(Object.assign(isi, diLokasi('komposisi')));
}

/** Samakan sesi per minggu kelas di satu lokasi atau kota dengan jam masuknya. */
function isiSemuaJam(kota) {
  const periode = APP_STATE.periodeAktif, sebelum = DATA.master.kelas;
  ubah('apiIsiSemuaJamKota', [kota, periode], {
    tempat: 'aturan',
    sibuk: 'Menyimpan…',
    berhasil: res => {
      terimaMaster(res);
      terimaPekan(periode, res);
      const naik = DATA.master.kelas.filter(k => { const l = sebelum.find(x => x.kode_kelas === k.kode_kelas); return l && l.sesi_per_minggu !== k.sesi_per_minggu; });
      pesan('aturan', 'baik', `Jumlah sesi per minggu untuk ${naik.length} kelas di ${kota} kini sama dengan jumlah jam masuknya. Tekan Susun Otomatis untuk mengisinya.`, { label: 'Buka jadwal', lakukan: () => switchMenu('matriks') });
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
      <td class="kolom-aksi"><button class="btn btn-outline btn-sm btn-edit-libur" data-mulai="${r.tanggal[0]}" ${menunggu ? 'disabled' : ''}>${ikon('pencil')}<span>Ubah</span></button>
        <button class="btn btn-outline-danger btn-sm btn-hapus-libur" data-mulai="${r.tanggal[0]}" ${menunggu ? 'disabled' : ''}>Hapus</button></td>
    </tr>`;
  qs('#liburTable tbody').innerHTML = nanti.map(baris).join('') || '<tr><td colspan="4" class="muted">Belum ada hari libur mulai hari ini. Tekan Tambah Libur untuk mencatatnya.</td></tr>';
  qs('#liburLewat').hidden = !lewat.length;
  qs('#liburLewat summary').textContent = `Sudah lewat (${lewat.length})`;
  qs('#liburLewatTable tbody').innerHTML = lewat.reverse().map(baris).join('');
}

/** Buka formulir libur. `r` = rentang yang diubah, kosong untuk libur baru. `isian` = ketikan yang gagal disimpan. */
function openLiburModal(r, isian) {
  APP_STATE.liburDibuka = r ? r.tanggal : null;
  const isi = isian || (r ? { mulai: r.tanggal[0], selesai: r.tanggal.length > 1 ? r.tanggal[r.tanggal.length - 1] : '', keterangan: r.keterangan, kbm_libur: r.kbm_libur }
    : { mulai: '', selesai: '', keterangan: '', kbm_libur: true });
  qs('#liburModalJudul').textContent = r ? 'Ubah Hari Libur' : 'Tambah Hari Libur';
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
  qs(selRingkas).textContent = !mulai ? '' : !jumlah ? (selesai && selesai < mulai ? 'Tanggal selesai lebih awal daripada tanggal mulai.' : 'Pada hari Minggu tidak ada KBM.')
    : `${sebutTanggalLibur({ tanggal: selesai && selesai !== mulai ? [mulai, selesai] : [mulai] })}, sebanyak ${jumlah} hari KBM.`;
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
  const masalah = !isi.keterangan ? 'Isi nama hari libur.'
    : !isi.mulai ? 'Pilih tanggal libur.'
    : isi.selesai < isi.mulai ? 'Tanggal selesai harus sama dengan atau sesudah tanggal mulai.'
    : !tanggal.length ? 'Pada hari Minggu tidak ada KBM sehingga tanggalnya tidak perlu dicatat.'
    : ada.length === tanggal.length ? `Tanggal ${fmtDateId(ada[0].tanggal)} sudah tercatat sebagai ${ada[0].keterangan}. Ubah catatan yang sudah ada.` : '';
  qs('#liburNote').textContent = masalah;
  if (masalah) return;
  const baru = lain.map(l => (isi.kbm_libur && tanggal.includes(l.tanggal) ? Object.assign({}, l, { kbm_libur: true }) : l))
    .concat(tanggal.filter(t => !ada.some(l => l.tanggal === t)).map(t => ({ tanggal: t, keterangan: isi.keterangan, kbm_libur: isi.kbm_libur })));
  tutupDialog();
  kirimLibur('apiSaveLibur', isi, baru, res => {
    const n = (res.terdampak || []).reduce((jumlah, t) => jumlah + t.jumlah, 0);
    if (!n) return;
    const pekan = res.terdampak[0].periode_minggu;
    pesan('libur', 'info', `Hari libur tersimpan. Sebanyak ${n} sesi sudah telanjur dijadwalkan pada tanggal itu, yaitu pada jadwal tanggal ${sebutDaftar(res.terdampak.map(t => fmtPekan(t.periode_minggu)))}. Buka jadwal itu, lalu tekan Susun Otomatis.`,
      { label: 'Buka jadwal tanggal ' + fmtPekan(pekan), lakukan: () => { switchMenu('matriks'); muatPekan(pekan); } });
  }, { label: 'Buka formulirnya lagi', lakukan: () => openLiburModal(lama && { tanggal: lama }, isi) });
}

function hapusLibur(r) {
  const isi = { lama: [], mulai: r.tanggal[0], selesai: r.tanggal[r.tanggal.length - 1], keterangan: r.keterangan, kbm_libur: r.kbm_libur };
  const semua = DATA.master.daftarLibur;
  kirimLibur('apiDeleteLibur', r.tanggal, semua.filter(l => !r.tanggal.includes(l.tanggal)), () =>
    pesan('libur', 'baik', `Hari libur ${r.keterangan} sudah dihapus.`, { label: 'Kembalikan', lakukan: () => kirimLibur('apiSaveLibur', isi, semua.slice(), () => {}) }));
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
    `Tanggal: ${fmtPekan(APP_STATE.periodeAktif)}`,
    `Jumlah sesi: ${satu ? sesiDi(tampil) : v.totalSesi}`,
    ...(!satu && berisi.length > 1 ? berisi.map(l => `- ${l}: ${sesiDi([l])} sesi`) : []),
    ...(kurang ? [`Sesi yang belum terisi: ${kurang}`] : []),
    `Bentrok: ${bentrok || 'tidak ada'}`,
    ...(libur.length ? ['', '*Hari Libur*', ...libur.map(l => `- ${getDayName(l.tanggal)}, ${fmtDateId(l.tanggal)}: ${l.keterangan}`)] : []),
    '',
    '*Tugas Luar Kota*',
    ...(tugas.length ? tugas.map(lk => `- ${lk.inisial}: ${lk.kota} (${sebutHari(lk.hari)})`) : ['- Tidak ada tugas luar kota.']),
    '',
    `Jadwal lengkap dapat dilihat di Google Sheets pada tab ${sebutDaftar(tabSiswa.length ? tabSiswa : ['JADWAL_SISWA'])} (untuk grup siswa) dan JADWAL_PENGAJAR (untuk grup pengajar).`
  ].join('\n');
}

function syncToSheets(btn) {
  const tempat = APP_STATE.menu;
  btn.disabled = true;
  ubah('apiExportToSheets', [APP_STATE.periodeAktif], {
    tempat: tempat,
    berhasil: res => { pesan(tempat, 'baik', res.message); tandaiTombol(btn, 'Sudah tampil'); },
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
  const nama = tampil.length === 1 && tampil[0] !== INDUK ? '_' + tampil[0].toUpperCase().replace(/\W+/g, '_') : '';
  unduhBerkas(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), `JADWAL_${mode.toUpperCase()}${nama}_${APP_STATE.periodeAktif}.csv`);
  tandaiTombol(btn, 'Terunduh');
}

function unduhBerkas(isi, nama) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(isi);
  a.download = nama;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

async function copyText(btn, str) {
  try {
    await navigator.clipboard.writeText(str);
    tandaiTombol(btn, 'Tersalin');
  } catch (err) {
    pesan(APP_STATE.menu, 'gagal', 'Peramban ini tidak mengizinkan penyalinan otomatis. Pilih teksnya, lalu salin secara manual.');
  }
}

/** Yang dicetak selalu tabel sepekan. */
function cetak() {
  switchMenu('matriks');
  setTimeout(() => { sesuaikanCetak(); window.print(); }, 150);
}

// --- Gambar PNG ---
/**
 * Satu gambar untuk tiap lokasi yang dipilih, berisi tabel sepekan seperti hasil cetak. Tabelnya disusun sendiri di luar layar,
 * jadi hasilnya sama di laptop dan ponsel.
 */
async function unduhPng(btn) {
  const p = pekanIni(), tempat = APP_STATE.menu, slot = {};
  p.jadwal.forEach(j => { slot[kunciSlot(j)] = j; });
  const lokasi = lokasiTampil().filter(l => p.jadwal.some(j => kelompokLokasi((kelasObj(j.kode_kelas) || {}).lokasi) === l));
  if (!lokasi.length) { pesan(tempat, 'gagal', kalimatKosong(p, 'Belum ada jadwal yang dapat disimpan sebagai gambar.')); return; }
  btn.disabled = true;
  try {
    for (const l of lokasi) {
      const kelas = kelasDi(DATA.master.kelas.filter(k => !k.belum_diatur || p.jadwal.some(j => j.kode_kelas === k.kode_kelas)), l);
      const isi = await gambarTabel(l, kelas, isiTabelPekan(p, slot, kelas, l, () => ''));
      unduhBerkas(isi, `JADWAL_${APP_STATE.mode.toUpperCase()}_${l.toUpperCase().replace(/\W+/g, '_')}_${APP_STATE.periodeAktif}.png`);
      if (lokasi.length > 1) await new Promise(lanjut => setTimeout(lanjut, 400)); // beberapa peramban melewatkan unduhan yang terlalu rapat
    }
    pesan(tempat, '', '');
    tandaiTombol(btn, lokasi.length > 1 ? `${lokasi.length} gambar terunduh` : 'Terunduh');
  } catch (err) {
    console.error(err);
    pesan(tempat, 'gagal', 'Gambar gagal dibuat di peramban ini. Gunakan Cetak/PDF atau coba peramban lain.');
  } finally {
    btn.disabled = false;
  }
}

function gambarTabel(lokasi, kelas, isiTabel) {
  const wadah = document.createElement('div');
  wadah.className = 'gambar-png';
  wadah.innerHTML = `<h3>JADWAL KBM SSC ${esc(lokasi.toUpperCase())}</h3><p>Tanggal ${esc(fmtPekan(APP_STATE.periodeAktif))}</p><table class="matrix">${isiTabel}</table>`;
  document.body.appendChild(wadah);
  // Kata tidak dipotong, jadi kolom minimal selebar kata terpanjang
  pengukurHuruf.font = '600 13px ' + getComputedStyle(document.body).fontFamily;
  const kata = [...wadah.querySelectorAll('.slot-mapel, th[scope="col"], tfoot td')].flatMap(el => el.textContent.split(/\s+/));
  const kolom = Math.max(kelas.length > 8 ? 96 : 150, ...kata.map(k => Math.ceil(pengukurHuruf.measureText(k).width) + 14));
  wadah.style.width = `${Math.max(560, 184 + kelas.length * kolom + 40)}px`;
  try {
    // Dua kali lebih tajam, asal tidak melewati batas ukuran kanvas di ponsel
    const kanvas = lukis(wadah, Math.min(2, Math.sqrt(16e6 / (wadah.offsetWidth * wadah.offsetHeight))));
    return new Promise((selesai, gagal) => kanvas.toBlob(isi => (isi ? selesai(isi) : gagal(new Error('Gambar kosong'))), 'image/png'));
  } finally {
    wadah.remove();
  }
}

/** Memindahkan latar, garis, dan tulisan sebuah bagian halaman ke kanvas, kata demi kata pada letak yang sama. */
function lukis(akar, skala) {
  const batas = akar.getBoundingClientRect(), kanvas = document.createElement('canvas'), g = kanvas.getContext('2d');
  kanvas.width = Math.ceil(batas.width * skala);
  kanvas.height = Math.ceil(batas.height * skala);
  g.scale(skala, skala);
  g.translate(-batas.left, -batas.top);
  [akar, ...akar.querySelectorAll('*')].forEach(el => {
    const r = el.getBoundingClientRect(), gaya = getComputedStyle(el), sudut = parseFloat(gaya.borderTopLeftRadius) || 0;
    if (!/, 0\)$|transparent/.test(gaya.backgroundColor)) {
      g.fillStyle = gaya.backgroundColor;
      g.beginPath();
      if (sudut && g.roundRect) g.roundRect(r.left, r.top, r.width, r.height, sudut); else g.rect(r.left, r.top, r.width, r.height);
      g.fill();
    }
    if (parseFloat(gaya.borderBottomWidth)) { g.fillStyle = gaya.borderBottomColor; g.fillRect(r.left, r.bottom - 1, r.width, 1); }
    if (parseFloat(gaya.borderRightWidth)) { g.fillStyle = gaya.borderRightColor; g.fillRect(r.right - 1, r.top, 1, r.height); }
    g.fillStyle = gaya.color;
    g.font = `${gaya.fontWeight} ${gaya.fontSize} ${gaya.fontFamily}`;
    el.childNodes.forEach(n => {
      if (n.nodeType !== Node.TEXT_NODE) return;
      for (const kata of n.data.matchAll(/\S+/g)) {
        const letak = document.createRange();
        letak.setStart(n, kata.index);
        letak.setEnd(n, kata.index + kata[0].length);
        const k = letak.getBoundingClientRect();
        g.fillText(kata[0], k.left, k.top + g.measureText(kata[0]).fontBoundingBoxAscent);
      }
    });
  });
  return kanvas;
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
  const semuaBaris = [...blok.querySelectorAll('tbody tr')], baris = semuaBaris.map(tr => [...tr.querySelectorAll('td.slot-cell:not(.empty)')]);
  const lebarSel = (1082 - 28 - 54) / jumlahKelas - 3;
  const ukur = document.createElement('div');
  ukur.className = 'ukur-cetak';
  ukur.style.width = `${lebarSel}px`;
  ukur.innerHTML = baris.map(sel => sel.map(td => `<div>${td.innerHTML}</div>`).join('')).join('');
  document.body.appendChild(ukur);
  const kotak = [...ukur.children];
  // Nama hari dan tanggal dicetak tegak, jadi baris-baris satu hari tidak bisa lebih pendek daripada panjang tulisannya
  const tegak = document.createElement('div');
  tegak.className = 'ukur-cetak';
  tegak.style.cssText = 'width: auto; white-space: nowrap; font-size: 9px; font-weight: 700;';
  document.body.appendChild(tegak);
  const minimalHari = semuaBaris.map(tr => {
    const nama = tr.querySelector('.day-col div');
    if (!nama) return 0;
    tegak.innerHTML = nama.innerHTML;
    return Math.ceil(tegak.getBoundingClientRect().width) + 9;
  });
  tegak.remove();
  let huruf = jumlahKelas > 8 ? 11 : 14; // tabel berkolom sedikit boleh memakai huruf yang lebih besar
  let tinggi = 0;
  for (; huruf > 6; huruf -= 0.25) {
    ukur.style.fontSize = `${huruf}px`;
    let ke = 0;
    tinggi = 0;
    let melebar = false, sehari = 0, minimal = 0;
    baris.forEach((sel, i) => {
      if (minimalHari[i]) { tinggi += Math.max(sehari, minimal); sehari = 0; minimal = minimalHari[i]; }
      let tertinggi = 11;
      sel.forEach(() => {
        const k = kotak[ke++];
        tertinggi = Math.max(tertinggi, k.getBoundingClientRect().height);
        if (k.scrollWidth > k.clientWidth) melebar = true;
      });
      sehari += tertinggi + 5;
    });
    tinggi += Math.max(sehari, minimal);
    if (tinggi <= 672 && !melebar) break;
  }
  ukur.remove();
  // Sisa tinggi halaman dibagi rata supaya baris tidak berdempetan
  const longgar = Math.max(0, Math.min(8, (666 - tinggi) / baris.length));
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

  klik('#btnGenerate', () => runAutoGenerate());
  klik('#btnIsiSemua', () => runAutoGenerate('semua'));
  klik('#btnLengkapi', lengkapiPenugasan);
  klik('button[data-mode]', b => { APP_STATE.mode = b.dataset.mode; simpanTampilan(); gambarUlang(); });
  klik('button[data-tampilan]', b => { APP_STATE.tampilan = b.dataset.tampilan; simpanTampilan(); gambarUlang(); });
  klik('#btnSyncFromMatrix, #btnExportSheets', syncToSheets);
  klik('#btnPrintMatrix, #btnPrintFromExport', cetak);
  klik('#btnPngMatrix, #btnPngFromExport', unduhPng);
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
  klik('#btnOpenAddLokasi', () => openLokasiModal(''));
  qs('#lokasiForm').addEventListener('submit', e => { e.preventDefault(); saveLokasi(); });
  qs('#lokasiForm').addEventListener('input', jelaskanLokasi);
  klik('#btnAturanBawaan', () => kembalikanAturan('kelas'));
  klik('#btnAturanPengajarBawaan', () => kembalikanAturan('pengajar'));
  qs('#jumlahForm').addEventListener('submit', e => { e.preventDefault(); simpanJumlah(); });
  qs('#jumlahIsi').addEventListener('input', e => jumlahDiubah(e.target));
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
    else if ((el = cari('.btn-salin-kota'))) { openRencanaModal(el.dataset.kota); salinRencanaLalu(); }
    else if ((el = cari('.pil-batas'))) ketukBatas(el);
    else if ((el = cari('.btn-lengkapi'))) lengkapiPenugasan();
    else if ((el = cari('.btn-edit-lokasi'))) openLokasiModal(el.dataset.nama);
    else if ((el = cari('[data-luar]'))) { e.preventDefault(); bukaBagianLuar(el.dataset.luar); }
    else if ((el = cari('[data-bagian]'))) { e.preventDefault(); bukaBagian(el.dataset.bagian); }
    else if ((el = cari('[data-lokasi-aturan]'))) { e.preventDefault(); bukaAturanLokasi(el.dataset.lokasiAturan); }
    else if ((el = cari('.btn-samakan'))) samakanAturan(el.dataset.nama);
    else if ((el = cari('.btn-izinkan'))) izinkanLaluSusun(JSON.parse(el.dataset.lokasi));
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
