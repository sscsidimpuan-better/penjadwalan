/* Generator Jadwal KBM SSC Padangsidimpuan. Tampilan di GitHub Pages, data dan mesin jadwal di Apps Script. */
'use strict';

const VERSI = '2026.12.28-10'; // Harus sama dengan APP_VERSION di Config.gs
const PENGATURAN = window.JADWAL_CONFIG || {};

/** Pilihan tampilan di perangkat ini. */
const APP_STATE = {
  menu: 'matriks',
  mode: 'pengajar',   // 'pengajar' memuat inisial, 'siswa' tidak
  tampilan: 'pekan',  // 'pekan' = tabel enam hari, 'hari' = kartu satu hari
  hari: 0,            // urutan hari pada tampilan 'hari', 0 = Senin
  periodeAktif: '',
  kodeAkses: '',
  ingat: false,
  slotDibuka: null,
  pengajarDibuka: null,
  tugasDibuka: null, // tugas luar kota yang sedang diubah, null untuk tugas baru
  kelasDibuka: '',
  mapelBaru: []      // materi baru yang diketik di formulir kelas dan belum disimpan
};

/** Data terakhir dari server. Disimpan di perangkat supaya halaman langsung terisi saat dimuat ulang. */
const DATA = {
  master: { kelas: [], kelasNonaktif: [], ruangan: [], mapel: [], kurikulum: [], pengajar: [], pengajarNonaktif: [], waktu: [] },
  pekan: {}, // "2027-01-04" -> { jadwal, luarKota, validasi }
  riwayatPengganti: [],
  logs: [],
  diambil: 0
};

const VALIDASI_KOSONG = { totalSesi: 0, totalTarget: 0, totalKurang: 0, totalKonflik: 0, totalSelMerah: 0, conflicts: [], conflictCellMap: {}, kekurangan: [] };
const HARI = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const LAYAR_KECIL = window.matchMedia('(max-width: 767.98px)');

const MENU_META = {
  matriks: { title: 'Matriks Jadwal', sub: '', pekan: true },
  dashboard: { title: 'Dashboard Ringkasan', sub: 'Beban mengajar, bentrok, tugas luar kota, dan perubahan terbaru.', pekan: true },
  luarkota: { title: 'Tugas Luar Kota', sub: 'Pengajar tidak dijadwalkan mengajar pada hari tugasnya.', pekan: true },
  pengganti: { title: 'Pengajar Pengganti', sub: 'Cari pengganti yang tidak bentrok saat pengajar berhalangan mendadak.', pekan: true },
  pengajar: { title: 'Master Pengajar', sub: 'Mapel, kelas, izin lokasi, dan batas sesi tiap pengajar.' },
  kurikulum: { title: 'Kelas dan Materi', sub: 'Ruangan, jam masuk, dan materi tiap kelas.' },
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
  tulis(true, KUNCI_TAMPILAN + document.documentElement.dataset.tata, JSON.stringify({ mode: APP_STATE.mode, tampilan: APP_STATE.tampilan }));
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
const hariMasuk = k => (k.hari_kbm.length ? k.hari_kbm : HARI.slice(0, 5));
/** Sesi yang dipakai kelas ini pada satu hari. Kosong berarti kelas tidak masuk. */
const sesiKelas = (k, hari) => {
  const pilihan = (k.sesi_kbm || {})[hari];
  return hariMasuk(k).includes(hari) ? [1, 2, 3].filter(s => jamSesi(hari, s) && (!pilihan || pilihan.includes(s))) : [];
};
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

function jamSesi(hari, sesi, mode) {
  const w = DATA.master.waktu.find(x => x.hari === hari && x.sesi_ke === sesi);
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
  tugasDikirim.filter(t => t.periode === APP_STATE.periodeAktif).forEach(({ lama, baru }) => {
    // Hanya hari yang berubah boleh terus diketuk. Tugas yang belum pasti ada di server menunggu dulu.
    const tampil = baru && Object.assign({ dikirim: true, menunggu: !lama || !tugasSama(lama, baru) }, baru);
    if (!lama) luarKota = luarKota.concat([tampil]);
    else luarKota = luarKota.map(t => (tugasSama(t, lama) ? tampil : t)).filter(Boolean);
  });
  return { ada: !!p, jadwal: jadwal, luarKota: luarKota, validasi: dasar.validasi, dikirim: new Set(dikirim.map(kunciSlot)) };
}
let slotDikirim = []; // perubahan slot yang belum dijawab server
let tugasDikirim = []; // perubahan tugas luar kota yang belum dijawab server: { periode, lama, baru, berangkat }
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
  pengajar: renderTeachers, kurikulum: renderKurikulum, ekspor: renderExportSummary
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
  const bentrok = pekanIni().validasi.totalKonflik;
  qs('#badgeKonflik').hidden = !bentrok;
  qs('#badgeKonflik').textContent = bentrok;
  qs('#badgeKonflik').title = bentrok + ' bentrok pada pekan ini';
  document.body.classList.toggle('tanpa-data', !DATA.diambil);
  qs('#menungguData').textContent = KEADAAN.mengambil ? 'Mengambil data dari Google Sheets…' : 'Data belum terbuka.';
  if (!DATA.diambil || !perluDigambar.delete(APP_STATE.menu)) return;

  // Sakelar izin dan tombol hari digambar ulang setelah diketuk, jadi fokus papan ketiknya dikembalikan.
  const aktif = document.activeElement;
  const fokus = aktif && aktif.matches('.t-flag, .pil-hari') ? JSON.stringify(aktif.dataset) : '';
  GAMBAR[APP_STATE.menu]();
  const pengganti = fokus && qsa('.t-flag, .pil-hari').find(el => JSON.stringify(el.dataset) === fokus);
  if (pengganti) pengganti.focus({ preventScroll: true });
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
  const kelasList = DATA.master.kelas;
  qs('#panel-matriks').dataset.tampilan = APP_STATE.tampilan;
  qs('#panel-matriks').classList.toggle('memuat', !p.ada && KEADAAN.mengambil > 0);
  qsa('button[data-tampilan]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tampilan === APP_STATE.tampilan)));
  qsa('button[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === APP_STATE.mode)));

  const ringkas = qs('#matriksBanner');
  ringkas.className = 'ringkas ' + (!p.ada || !p.jadwal.length ? '' : v.totalKonflik ? 'merah' : v.totalKurang ? 'kuning' : 'hijau');
  ringkas.innerHTML = kalimatRingkas(p);
  qs('#printTitle').textContent = `JADWAL KBM SSC PADANGSIDIMPUAN · ${fmtPekan(APP_STATE.periodeAktif)}`;

  const slot = {};
  p.jadwal.forEach(j => { slot[kunciSlot(j)] = j; });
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
  qs('#shortageList').innerHTML = kurang.map(k =>
    `<div class="baris-daftar">
      <span class="chip chip-amber">${esc(k.kode_kelas)}</span>
      <span><strong>${esc(k.terjadwal)} dari ${esc(k.target)} sesi:</strong> ${esc(k.alasan)}</span>
    </div>`).join('');
}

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

function gambarTabelPekan(p, slot, kelasList) {
  if (!kelasList.length) {
    qs('#matrixHead').innerHTML = '';
    qs('#matrixFoot').innerHTML = '';
    qs('#matrixBody').innerHTML = `<tr><td class="tabel-kosong">${DATA.diambil ? 'Belum ada kelas aktif. Tambahkan di menu Kelas.' : ''}</td></tr>`;
    return;
  }
  qs('#matrixHead').innerHTML = `
    <tr>
      <th class="kolom-hari" scope="col">Hari</th>
      <th class="kolom-jam" scope="col">Jam</th>
      ${kelasList.map(k => `<th scope="col">${esc(k.kode_kelas)}</th>`).join('')}
    </tr>`;

  qs('#matrixBody').innerHTML = HARI.map((hari, dIdx) => {
    const tanggal = addDaysIso(APP_STATE.periodeAktif, dIdx);
    return [1, 2, 3].map(sesi => `<tr>${sesi === 1 ? `<th class="day-col kolom-hari" scope="rowgroup" rowspan="3"><div>${hari}<br><span>${esc(fmtDateId(tanggal))}</span></div></th>` : ''}
      <td class="time-col kolom-jam">${esc(jamSesi(hari, sesi))}</td>${kelasList.map(k => {
        const data = `data-tgl="${tanggal}" data-sesi="${sesi}" data-kelas="${esc(k.kode_kelas)}"`;
        const hit = slot[`${tanggal}|${sesi}|${k.kode_kelas}`];
        if (!hit) {
          return sesiKelas(k, hari).includes(sesi) ? `<td class="slot-cell buka-slot empty" ${data} title="Klik untuk mengisi">–</td>`
            : `<td class="slot-cell buka-slot empty tutup" ${data} title="${esc(k.kode_kelas)} tidak masuk pada jam ini"></td>`;
        }
        const s = sifatSlot(hit, p);
        return `<td class="slot-cell buka-slot${s.kelas}" ${data} title="${esc(s.tip)}"><span class="slot-mapel">${esc(namaMapel(hit.kode_mapel))}</span>${
          APP_STATE.mode === 'pengajar' ? `<span class="slot-guru">${esc(hit.inisial_pengajar)}</span>` : ''}</td>`;
      }).join('')}</tr>`).join('');
  }).join('');

  qs('#matrixFoot').innerHTML = `<tr><td colspan="2" class="kolom-hari">Ruangan</td>${kelasList.map(k => `<td>${esc(k.ruangan)}</td>`).join('')}</tr>`;
  aturLebarTabel();
}

/**
 * Kata tidak pernah dipotong, jadi huruf tabel mengikuti kata terpanjang yang sedang tampil.
 * Bila dengan huruf terkecil pun tidak muat, tabelnya digeser ke samping.
 */
const HURUF_SLOT_TERKECIL = 10.5;
const pengukurHuruf = document.createElement('canvas').getContext('2d');
function aturLebarTabel() {
  const panel = qs('#panel-matriks');
  const kelasList = DATA.master.kelas;
  if (!kelasList.length || !panel.clientWidth) return;
  pengukurHuruf.font = '600 100px ' + getComputedStyle(document.body).fontFamily;
  const terpanjang = teks => Math.max(0, ...teks.join(' ').split(/\s+/).map(kata => pengukurHuruf.measureText(kata).width / 100)) * 1.02;
  const kata = terpanjang(Array.from(new Set(pekanIni().jadwal.map(j => namaMapel(j.kode_mapel)))));
  const lebarKolom = (panel.clientWidth - 154) / kelasList.length - 5; // 154 = kolom hari dan jam, 5 = jarak tepi sel
  const huruf = Math.min(14, kata ? lebarKolom / kata : 14, Math.max(HURUF_SLOT_TERKECIL, panel.clientWidth * 0.135 / kelasList.length));
  const muat = huruf >= HURUF_SLOT_TERKECIL && lebarKolom >= terpanjang(kelasList.map(k => k.kode_kelas)) * 13;
  panel.classList.toggle('muat-selebar', muat);
  qs('#matrixTable').style.setProperty('--huruf-slot', (muat ? Math.floor(huruf * 10) / 10 : 12) + 'px');
}

function gambarPapanHari(p, slot, kelasList) {
  const papan = qs('#papanHari');
  if (!kelasList.length || APP_STATE.tampilan !== 'hari') { papan.innerHTML = ''; return; }
  const tab = HARI.map((hari, i) => {
    const tanggal = addDaysIso(APP_STATE.periodeAktif, i);
    const isi = p.jadwal.filter(j => j.tanggal === tanggal);
    const bentrok = isi.filter(j => p.validasi.conflictCellMap[kunciSlot(j)]).length;
    return `<button class="tab-hari" role="tab" data-hari="${i}" aria-selected="${i === APP_STATE.hari}">
      <strong>${hari}</strong><span>${esc(fmtDateId(tanggal).replace(/ \d{4}$/, ''))}</span>
      <em class="${bentrok ? 'merah' : ''}">${bentrok ? bentrok + ' bentrok' : isi.length ? isi.length + ' sesi' : 'kosong'}</em></button>`;
  }).join('');

  const hari = HARI[APP_STATE.hari];
  const tanggal = addDaysIso(APP_STATE.periodeAktif, APP_STATE.hari);
  const kolom = [1, 2, 3].map(sesi => {
    const jam = jamSesi(hari, sesi);
    const isi = [], kosong = [];
    kelasList.forEach(k => {
      const data = `data-tgl="${tanggal}" data-sesi="${sesi}" data-kelas="${esc(k.kode_kelas)}"`;
      const hit = slot[`${tanggal}|${sesi}|${k.kode_kelas}`];
      if (!hit) {
        if (sesiKelas(k, hari).includes(sesi)) kosong.push(`<button class="kelas-kosong buka-slot" ${data}>${esc(k.kode_kelas)}</button>`);
        return;
      }
      const s = sifatSlot(hit, p);
      isi.push(`<button class="kartu-slot buka-slot${s.kelas}" ${data} title="${esc(s.tip)}">
        <span class="kartu-kelas">${esc(k.kode_kelas)}</span>
        <span class="kartu-mapel">${esc(namaMapel(hit.kode_mapel))}</span>
        <span class="kartu-bawah">${APP_STATE.mode === 'pengajar' ? `<span class="slot-guru">${esc(hit.inisial_pengajar)}</span>` : ''}<span class="kartu-ruang">${esc(k.ruangan)}</span></span>
        ${s.alasan.length ? `<span class="kartu-alasan">${esc(s.alasan.join('; '))}</span>` : ''}
      </button>`);
    });
    return `<section class="kolom-sesi">
      <h3>Sesi ${sesi} <span>${esc(jam || 'tidak ada jam')}</span></h3>
      ${isi.join('') || '<p class="muted sesi-kosong">Tidak ada kelas pada sesi ini.</p>'}
      ${kosong.length ? `<div class="daftar-kosong"><span class="muted">Isi kelas lain:</span> ${kosong.join('')}</div>` : ''}
    </section>`;
  }).join('');
  papan.innerHTML = `<div class="tab-hari-baris" role="tablist" aria-label="Pilih hari">${tab}</div><div class="papan-sesi">${kolom}</div>`;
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
  qs('#slotModalMeta').textContent = `${getDayName(tanggal)}, ${fmtDateId(tanggal)} · Sesi ${sesi} (${jamSesi(getDayName(tanggal), sesi) || 'tanpa jam'}) · Ruang ${kelas ? kelas.ruangan : '-'}`
    + (kelas && !sesiKelas(kelas, getDayName(tanggal)).includes(sesi) ? ` · Di luar jam masuk ${kodeKelas}` : '');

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

/** Pengajar yang mengampu mapel terpilih ditaruh di atas. Yang sedang mengajar atau bertugas di luar kota diberi keterangan. */
function isiPilihanGuru(terpilih) {
  const s = APP_STATE.slotDibuka;
  const mapel = qs('#slotMapel').value;
  const halangan = {}, p = pekanIni();
  p.jadwal.forEach(j => {
    if (j.tanggal === s.tanggal && j.sesi_ke === s.sesi_ke && j.kode_kelas !== s.kode_kelas) halangan[j.inisial_pengajar] = 'mengajar ' + j.kode_kelas;
  });
  p.luarKota.filter(t => t.hari.includes(getDayName(s.tanggal))).forEach(t => { halangan[t.inisial] = 'bertugas di ' + t.kota; });
  DATA.master.pengajar.filter(g => !bolehMasukKelas(g, s.kode_kelas)).forEach(g => { halangan[g.inisial] = 'tidak ditugaskan di kelas ini'; });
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
    kartu('Sesi terjadwal', v.totalSesi, v.totalKurang ? `${v.totalKurang} sesi belum terisi` : `untuk ${DATA.master.kelas.length} kelas`) +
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
  GENERATE_OTOMATIS: 'Generate', EDIT_MANUAL: 'Edit slot', INVAL: 'Pengganti', TAMBAH_LUAR_KOTA: 'Luar kota', UBAH_LUAR_KOTA: 'Luar kota',
  HAPUS_LUAR_KOTA: 'Luar kota', TAMBAH_PENGAJAR: 'Pengajar', EDIT_PENGAJAR: 'Pengajar', TAMBAH_KELAS: 'Kelas', EDIT_KELAS: 'Kelas'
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
          <span><strong>${esc(c.inisial)}</strong> ${esc(c.nama_lengkap)} <span class="muted">${esc(c.beban_minggu)} sesi pekan ini</span></span>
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

function renderTeachers() {
  qs('#teacherTable tbody').innerHTML = semuaPengajar().map(g => `
    <tr class="${g.status_aktif ? '' : 'nonaktif'}${g.dikirim ? ' dikirim' : ''}">
      <td data-l="Inisial"><strong>${esc(g.inisial)}</strong></td>
      <td data-l="Nama">${g.nama_lengkap ? esc(g.nama_lengkap) : '<span class="muted">belum diisi</span>'}${g.status_aktif ? '' : ' <span class="chip">Nonaktif</span>'}</td>
      <td data-l="Mapel">${esc(g.daftar_mapel.map(namaMapel).join(', ')) || '<span class="chip chip-amber">belum diisi</span>'}<div class="kelas-diajar"><strong>Kelas:</strong> ${esc(kelasDiajar(g).join(', ')) || 'semua'}</div></td>
      ${IZIN.map(([kolom, label]) => `<td data-l="${label}"><label class="switch"><input type="checkbox" class="t-flag" data-inisial="${esc(g.inisial)}" data-field="${kolom}"
        aria-label="Izin ${label} untuk ${esc(g.inisial)}" ${g[kolom] ? 'checked' : ''} ${g.dikirim ? 'disabled' : ''} /><span class="slider"></span></label></td>`).join('')}
      <td data-l="Batas sesi">${esc(g.max_sesi_per_hari)}/hari, ${esc(g.max_sesi_per_minggu)}/minggu</td>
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
  const g = isian || lama || { inisial: '', nama_lengkap: '', daftar_mapel: [], kelas_diajar: [], max_sesi_per_hari: 3, max_sesi_per_minggu: 12, status_aktif: true };
  APP_STATE.pengajarDibuka = lama ? lama.inisial : '';
  qs('#teacherModalJudul').textContent = lama ? `Edit pengajar ${lama.inisial}` : 'Tambah pengajar';
  qs('#tInisial').value = g.inisial;
  qs('#tNama').value = g.nama_lengkap;
  qs('#tMaxHari').value = g.max_sesi_per_hari;
  qs('#tMaxMinggu').value = g.max_sesi_per_minggu;
  IZIN.forEach(([kolom, , id]) => { qs(id).checked = !!g[kolom]; });
  qs('#tAktif').checked = g.status_aktif;
  qs('#tAktifBaris').hidden = !lama;
  qs('#teacherNote').textContent = '';
  periksaInisial();

  gambarPilihanMapel(qs('#tMapel'), g.daftar_mapel);
  gambarPilihanKelas(kelasDiajar(g));
  bukaDialog('#teacherModal');
}

/** Pilihan kelas untuk satu pengajar. Kelas nonaktif hanya tampil bila sudah tercatat untuk pengajar itu. */
function gambarPilihanKelas(terpilih) {
  qs(terpilih.length ? '#tKelasTertentu' : '#tKelasSemua').checked = true;
  qs('#tKelas').innerHTML = semuaKelas().filter(k => k.aktif || terpilih.includes(k.kode_kelas)).map(k =>
    `<label class="pil-mapel"><input type="checkbox" value="${esc(k.kode_kelas)}" data-lokasi="${esc(k.lokasi)}" ${terpilih.includes(k.kode_kelas) ? 'checked' : ''} /><span>${esc(k.kode_kelas)}</span></label>`).join('');
  aturPilihanKelas();
}
/** Kelas di SMAS NI baru bisa dipilih bila izin SMAS NI menyala. */
function aturPilihanKelas() {
  qs('#tKelasBaris').hidden = !qs('#tKelasTertentu').checked;
  const izinNi = qs('#tNi').checked;
  const kelasNi = qsa('#tKelas input[data-lokasi="SMAS NI"]');
  kelasNi.forEach(i => { i.disabled = !izinNi; });
  qs('#tKelasNi').textContent = kelasNi.length && !izinNi ? `${kelasNi.map(i => i.value).join(' dan ')} perlu izin SMAS NI.` : '';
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
    max_sesi_per_hari: Number(qs('#tMaxHari').value) || 3,
    max_sesi_per_minggu: Math.min(18, Math.max(1, Math.round(Number(qs('#tMaxMinggu').value)) || 12)),
    status_aktif: !lama || qs('#tAktif').checked
  };
  IZIN.forEach(([kolom, , id]) => { isi[kolom] = qs(id).checked; });
  const kembar = semuaPengajar().find(g => g.inisial !== lama && g.inisial.toUpperCase() === isi.inisial);
  const masalah = !isi.inisial ? 'Inisial wajib diisi.' : !isi.nama_lengkap && !lama ? 'Nama lengkap wajib diisi.'
    : kembar ? `Inisial ${isi.inisial} sudah dipakai${kembar.nama_lengkap ? ' oleh ' + kembar.nama_lengkap : ''}. Gunakan inisial lain.`
    : qs('#tKelasTertentu').checked && !isi.kelas_diajar.length ? 'Pilih minimal satu kelas, atau pilih Semua kelas.' : '';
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
      DATA.master.pengajar = res.pengajar;
      DATA.master.pengajarNonaktif = res.pengajarNonaktif;
      if (res.riwayatPengganti) DATA.riwayatPengganti = res.riwayatPengganti;
      if (lama && isi.inisial !== lama) DATA.pekan = {}; // pekan lain masih memuat inisial lama
      terimaPekan(periode, res);
      if (!DATA.pekan[APP_STATE.periodeAktif]) muatPekan(APP_STATE.periodeAktif);
      kabariBentrok('pengajar', periode, sebelum);
    },
    batal: () => Object.assign(DATA.master, semula),
    aksiGagal: { label: 'Buka formulirnya lagi', lakukan: () => openTeacherModal(lama, isi) }
  });
}

// --- 6. Kelas dan Materi ---
const KELAS_CAMPURAN = ['201', '202']; // aturan 3 Wajib, 1 Saintek, dan 1 Soshum di server terikat pada kode ini

/** "Senin–Rabu 17.00" lalu "Kamis 17.00 dan 19.30". Bila semua sesi dipakai, cukup nama harinya. */
function sebutJadwalKelas(k) {
  const hari = hariMasuk(k);
  if (!Object.keys(k.sesi_kbm || {}).length) return [sebutHari(hari)];
  const grup = {};
  hari.forEach(h => {
    const jam = sesiKelas(k, h).map(s => jamSesi(h, s, 'siswa').split('–')[0]).join(' dan ');
    (grup[jam] = grup[jam] || []).push(h);
  });
  return Object.keys(grup).filter(Boolean).map(jam => `${sebutHari(grup[jam])} ${jam}`);
}

function renderKurikulum() {
  const pemakai = {};
  DATA.master.kelas.forEach(k => { pemakai[k.ruangan] = (pemakai[k.ruangan] || 0) + 1; });
  qs('#kelasTable tbody').innerHTML = semuaKelas().map(k => `<tr class="${k.aktif ? '' : 'nonaktif'}${k.dikirim ? ' dikirim' : ''}">
      <td><strong>${esc(k.kode_kelas)}</strong>${k.aktif ? '' : ' <span class="chip">Nonaktif</span>'}</td>
      <td class="muted">${esc(k.program)}</td>
      <td>${esc(k.ruangan)}${k.lokasi && k.lokasi !== k.ruangan ? ` <span class="muted">${esc(k.lokasi)}</span>` : ''}${
        k.aktif && pemakai[k.ruangan] > 1 ? ' <span class="chip chip-amber">Bersama</span>' : ''}</td>
      <td><strong>${esc(k.sesi_per_minggu)} sesi</strong><br>${sebutJadwalKelas(k).map(esc).join('<br>')}</td>
      <td>${esc(materiKelas(k.kode_kelas).map(namaMapel).join(', ')) || '<span class="chip chip-amber">belum dipilih</span>'}</td>
      <td class="kolom-aksi"><button class="btn btn-outline btn-sm btn-edit-kelas" data-kelas="${esc(k.kode_kelas)}" ${k.dikirim ? 'disabled' : ''}>${ikon('pencil')}<span>${k.dikirim ? 'Menyimpan…' : 'Edit'}</span></button></td>
    </tr>`).join('') || '<tr><td colspan="6" class="muted">Belum ada kelas.</td></tr>';
  qs('#waktuTable tbody').innerHTML = HARI.map(hari => `<tr>
      <td><strong>${hari}</strong></td>${[1, 2, 3].map(sesi => {
        const siswa = jamSesi(hari, sesi, 'siswa'), pengajar = jamSesi(hari, sesi, 'pengajar');
        return `<td>${esc(siswa) || '<span class="muted">tidak ada</span>'}${pengajar !== siswa ? `<br><span class="muted">pengajar ${esc(pengajar)}</span>` : ''}</td>`;
      }).join('')}
    </tr>`).join('');
}

/** Buka formulir kelas. Tanpa kode berarti kelas baru. `isian` = ketikan yang gagal disimpan. */
function openKelasModal(kode, isian) {
  const lama = kode ? kelasObj(kode) : null;
  const k = isian || lama || { kode_kelas: '', program: '', ruangan: '', sesi_per_minggu: 4, hari_kbm: HARI.slice(0, 4), aktif: true };
  const campuran = !!lama && KELAS_CAMPURAN.includes(lama.kode_kelas);
  APP_STATE.kelasDibuka = lama ? lama.kode_kelas : '';
  APP_STATE.mapelBaru = isian ? isian.mapel_baru : [];
  qs('#kelasModalJudul').textContent = lama ? `Edit kelas ${lama.kode_kelas}` : 'Tambah kelas';
  qs('#kKode').value = k.kode_kelas;
  qs('#kKode').disabled = campuran;
  qs('#kAturan').textContent = campuran ? `Kelas ${lama.kode_kelas} memakai aturan khusus: satu sesi per hari, dengan 3 materi Wajib, 1 Saintek, dan 1 Soshum tiap pekan.` : '';
  qs('#kProgram').value = k.program;
  qs('#kRuangan').innerHTML = '<option value="">Pilih ruangan</option>' + DATA.master.ruangan.map(r =>
    `<option value="${esc(r.kode_ruangan)}">${esc(r.kode_ruangan)}${r.lokasi && r.lokasi !== r.kode_ruangan ? ` (${esc(r.lokasi)})` : ''}</option>`).join('');
  qs('#kRuangan').value = k.ruangan;
  qs('#kSesi').value = k.sesi_per_minggu;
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

/** Tabel hari dan sesi untuk memilih jam masuk satu kelas. */
function gambarJamKelas(k) {
  qs('#kJam').innerHTML = `<span></span>${[1, 2, 3].map(s => `<button type="button" class="jam-judul" data-sesi="${s}">Sesi ${s}</button>`).join('')}` + HARI.map(h =>
    `<button type="button" class="jam-judul" data-hari="${h}">${h}</button>` + [1, 2, 3].map(s => {
      const jam = jamSesi(h, s, 'siswa');
      return jam ? `<label class="pil-mapel"><input type="checkbox" data-hari="${h}" data-sesi="${s}" aria-label="${h} sesi ${s}, ${esc(jam)}" ${sesiKelas(k, h).includes(s) ? 'checked' : ''} /><span>${esc(jam)}</span></label>`
        : '<span class="muted jam-tidak-ada">–</span>';
    }).join('')).join('');
}
/** Nama hari menyalakan atau mematikan sebaris. Nomor sesi melakukannya untuk semua hari masuk. */
function ketukJudulJam(tombol) {
  const { hari, sesi } = tombol.dataset;
  const semua = qsa('#kJam input');
  const hariNyala = semua.filter(i => i.checked).map(i => i.dataset.hari);
  const kena = semua.filter(i => (hari ? i.dataset.hari === hari : i.dataset.sesi === sesi && (!hariNyala.length || hariNyala.includes(i.dataset.hari))));
  const nyalakan = !kena.every(i => i.checked);
  kena.forEach(i => { i.checked = nyalakan; });
  hitungJamKelas();
}
/** Jam yang dicentang, dan berapa sesi yang muat di dalamnya. Kelas campuran paling banyak satu sesi per hari. */
function bacaJamKelas() {
  const sesi = {};
  qsa('#kJam input:checked').forEach(i => { (sesi[i.dataset.hari] = sesi[i.dataset.hari] || []).push(Number(i.dataset.sesi)); });
  const hari = HARI.filter(h => sesi[h]);
  const campuran = KELAS_CAMPURAN.includes(qs('#kKode').value.trim());
  return {
    hari: hari,
    sebagian: Object.fromEntries(hari.filter(h => sesi[h].length < [1, 2, 3].filter(s => jamSesi(h, s)).length).map(h => [h, sesi[h]])),
    muat: hari.reduce((n, h) => n + (campuran ? 1 : sesi[h].length), 0),
    jumlah: hari.reduce((n, h) => n + sesi[h].length, 0)
  };
}
function hitungJamKelas() {
  const jam = bacaJamKelas(), perlu = Math.round(Number(qs('#kSesi').value)) || 0;
  qs('#kJamRingkas').textContent = !jam.jumlah ? 'Belum ada jam yang dipilih.'
    : jam.muat < perlu ? `Baru cukup untuk ${jam.muat} sesi, padahal kelas ini perlu ${perlu} sesi per pekan.`
    : jam.jumlah === perlu ? `${jam.jumlah} jam untuk ${perlu} sesi, jadi kelas ini selalu masuk pada jam tersebut.`
    : `${jam.jumlah} jam dipilih untuk ${perlu} sesi per pekan. Generate Otomatis memilih ${perlu} di antaranya.`;
}

function periksaKodeKelas() {
  const lama = APP_STATE.kelasDibuka;
  qs('#kKodeCatatan').hidden = !lama || qs('#kKode').value.trim().toUpperCase() === lama.toUpperCase();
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
  const sementara = Object.assign({}, semula, isi, { lokasi: ruang.lokasi, dikirim: true });
  const susun = semuaKelas();
  susun[lama ? susun.indexOf(semula) : susun.length] = sementara;
  DATA.master.kelas = susun.filter(k => k.aktif);
  DATA.master.kelasNonaktif = susun.filter(k => !k.aktif);
  DATA.master.mapel = DATA.master.mapel.concat(isi.mapel_baru);
  DATA.master.kurikulum = DATA.master.kurikulum.filter(x => x.kode_kelas !== lama)
    .concat(mapel.map(m => ({ kode_kelas: isi.kode_kelas, kode_mapel: m })));
  tutupDialog();
  gambarUlang();

  const sebelum = pekanIni().validasi.totalKonflik;
  ubah('apiSaveKelas', [isi, periode], {
    tempat: 'kurikulum',
    berhasil: res => {
      ['kelas', 'kelasNonaktif', 'kurikulum', 'mapel'].forEach(k => { DATA.master[k] = res[k]; });
      if (res.riwayatPengganti) DATA.riwayatPengganti = res.riwayatPengganti;
      if (lama && isi.kode_kelas !== lama) DATA.pekan = {}; // pekan lain masih memuat kode lama
      terimaPekan(periode, res);
      if (!DATA.pekan[APP_STATE.periodeAktif]) muatPekan(APP_STATE.periodeAktif);
      kabariBentrok('kurikulum', periode, sebelum);
      const kini = kelasObj(isi.kode_kelas);
      const jamLama = kini && kini.aktif && DATA.pekan[periode] ? DATA.pekan[periode].jadwal.filter(j =>
        j.kode_kelas === isi.kode_kelas && j.sumber === 'AUTO' && !sesiKelas(kini, getDayName(j.tanggal)).includes(j.sesi_ke)).length : 0;
      const tanpaPengajar = mapel.filter(m => !materiLama.includes(m) && !DATA.master.pengajar.some(g => g.daftar_mapel.includes(m) && bolehMasukKelas(g, isi.kode_kelas)));
      if (jamLama) {
        pesan('kurikulum', 'info', `Tersimpan. ${jamLama} sesi ${isi.kode_kelas} pada pekan ${fmtPekan(periode)} masih memakai jam lama. Jalankan Generate Otomatis untuk menyusunnya ulang.`,
          { label: 'Buka matriks', lakukan: () => switchMenu('matriks') });
      }
      if (tanpaPengajar.length) {
        pesan('kurikulum', 'info', `Kelas ${isi.kode_kelas} tersimpan. Belum ada pengajar untuk ${tanpaPengajar.map(namaMapel).join(', ')}, jadi belum bisa dijadwalkan. Pilih materi dan kelasnya di data pengajar.`,
          { label: 'Buka Pengajar', lakukan: () => switchMenu('pengajar') });
      } else if (res.catatan && !jamLama) {
        pesan('kurikulum', 'info', `Kelas ${isi.kode_kelas} tersimpan. ${res.catatan}`);
      }
    },
    batal: () => Object.assign(DATA.master, cadangan),
    aksiGagal: { label: 'Buka formulirnya lagi', lakukan: () => openKelasModal(lama, isi) }
  });
}

// --- 7. Ekspor & WA ---
function renderExportSummary() {
  const p = pekanIni();
  const { luarKota, validasi: v } = p;
  qs('#waWeeklyBox').textContent = !p.ada ? kalimatKosong(p, '') : [
    '*JADWAL KBM SSC PADANGSIDIMPUAN*',
    `Pekan Mulai : Senin, ${fmtDateId(APP_STATE.periodeAktif)}`,
    `Total Sesi  : ${v.totalSesi} sesi`,
    ...(v.totalKurang ? [`Belum Ada   : ${v.totalKurang} sesi`] : []),
    `Status Cek  : ${v.totalKonflik === 0 ? 'AMAN (0 bentrok)' : v.totalKonflik + ' konflik'}`,
    '',
    '*Penugasan Luar Kota:*',
    ...(luarKota.length ? luarKota.map(lk => `- ${lk.inisial}: ${lk.kota} (${sebutHari(lk.hari)})`) : ['- Tidak ada penugasan luar kota.']),
    '',
    'Silakan cek tab JADWAL_SISWA (untuk grup siswa) dan JADWAL_PENGAJAR (untuk grup pengajar) di Google Sheets.'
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

function downloadCsv(mode, btn) {
  const kelasList = DATA.master.kelas;
  const slot = {};
  pekanIni().jadwal.forEach(j => { slot[kunciSlot(j)] = j; });
  const rows = [['HARI_TANGGAL', 'WAKTU', ...kelasList.map(k => k.kode_kelas)]];
  HARI.forEach((hari, dIdx) => {
    const tanggal = addDaysIso(APP_STATE.periodeAktif, dIdx);
    [1, 2, 3].forEach(sesi => {
      rows.push([`${hari}, ${fmtDateId(tanggal)}`, jamSesi(hari, sesi, mode), ...kelasList.map(k => {
        const hit = slot[`${tanggal}|${sesi}|${k.kode_kelas}`];
        return !hit ? '' : mode === 'siswa' ? mapelLabel(hit.kode_mapel) : `${mapelLabel(hit.kode_mapel)} (${hit.inisial_pengajar})`;
      })]);
    });
  });
  const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `JADWAL_${mode.toUpperCase()}_${APP_STATE.periodeAktif}.csv`;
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
  const tabel = qs('#matrixTable');
  const baris = qsa('#matrixBody tr').map(tr => [...tr.querySelectorAll('td.slot-cell:not(.empty)')]);
  const jumlahKelas = qsa('#matrixHead th').length - 2;
  if (jumlahKelas < 1) return;
  const lebarSel = (1082 - 28 - 54) / jumlahKelas - 3;
  const ukur = document.createElement('div');
  ukur.className = 'ukur-cetak';
  ukur.style.width = `${lebarSel}px`;
  ukur.innerHTML = baris.map(sel => sel.map(td => `<div>${td.innerHTML}</div>`).join('')).join('');
  document.body.appendChild(ukur);
  const kotak = [...ukur.children];
  let huruf = 11;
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
  tabel.style.setProperty('--huruf-cetak', `${huruf}px`);
  tabel.style.setProperty('--jarak-cetak', `${(2 + longgar / 2).toFixed(2)}px`);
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
  klik('#btnCariInval', searchSubstitutes);
  klik('#btnSaveSlot', () => saveSlotModal(false));
  klik('#btnClearSlot', () => saveSlotModal(true));
  qs('#slotMapel').addEventListener('change', () => isiPilihanGuru(qs('#slotGuru').value));
  klik('#btnOpenAddTeacher', () => openTeacherModal(''));
  qs('#teacherForm').addEventListener('submit', e => { e.preventDefault(); saveTeacher(); });
  qs('#tInisial').addEventListener('input', periksaInisial);
  ['#tKelasSemua', '#tKelasTertentu', '#tKelas', '#tNi'].forEach(id => qs(id).addEventListener('change', aturPilihanKelas));
  klik('#btnSemuaKelas', centangSemuaKelas);
  klik('#btnOpenAddKelas', () => openKelasModal(''));
  qs('#kelasForm').addEventListener('submit', e => { e.preventDefault(); saveKelas(); });
  qs('#kKode').addEventListener('input', periksaKodeKelas);
  qs('#kJam').addEventListener('change', hitungJamKelas);
  qs('#kSesi').addEventListener('input', hitungJamKelas);
  qs('#kJam').addEventListener('click', e => { const t = e.target.closest('.jam-judul'); if (t) ketukJudulJam(t); });
  qs('#kMapel').addEventListener('change', hitungMateriKelas);
  klik('#btnMapelBaru', () => bukaMapelBaru(true));
  klik('#btnBatalMapelBaru', () => bukaMapelBaru(false));
  klik('#btnTambahMapelBaru', tambahMapelBaru);
  qs('#mbNama').addEventListener('input', () => { if (!qs('#mbKode').dataset.disentuh) qs('#mbKode').value = usulKodeMapel(qs('#mbNama').value); });
  qs('#mbKode').addEventListener('input', () => { qs('#mbKode').dataset.disentuh = '1'; });
  qs('#mapelBaruIsian').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); tambahMapelBaru(); } });
  klik('.tutup-dialog', tutupDialog);

  // Isi yang digambar ulang: satu pendengar untuk seluruh halaman
  document.addEventListener('click', e => {
    const cari = sel => e.target.closest(sel);
    let el;
    if ((el = cari('.buka-slot'))) openSlotModal(el.dataset.tgl, Number(el.dataset.sesi), el.dataset.kelas);
    else if ((el = cari('.tab-hari'))) { APP_STATE.hari = Number(el.dataset.hari); gambarUlang(); simpanKePerangkat(); qs(`.tab-hari[data-hari="${APP_STATE.hari}"]`).focus(); }
    else if ((el = cari('[data-gulir]'))) { e.preventDefault(); qs('#' + el.dataset.gulir).scrollIntoView({ block: 'start' }); }
    else if ((el = cari('.pil-hari'))) ketukHari(el);
    else if ((el = cari('.btn-edit-lk'))) openLkModal(cariTugas(el.dataset));
    else if ((el = cari('.btn-del-lk'))) kirimTugas(cariTugas(el.dataset), null);
    else if ((el = cari('.btn-edit-kelas'))) openKelasModal(el.dataset.kelas);
    else if ((el = cari('.btn-apply-inval'))) applySubstitute(el);
    else if ((el = cari('.btn-edit-guru'))) openTeacherModal(el.dataset.inisial);
    else if (e.target.classList.contains('modal-backdrop')) tutupDialog();
  });
  document.addEventListener('change', e => { if (e.target.classList.contains('t-flag')) ubahIzin(e.target); });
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
