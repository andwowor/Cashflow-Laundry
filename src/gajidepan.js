"use strict";

// Gaji & Kasbon › Gaji Bulan Depan — sheet GAJI BULAN DEPAN (spreadsheet CASHFLOW bulan X = gaji yang dibayar
// tanggal 2 bulan X+1).
//
// Sheet GAJI BULAN DEPAN (CASHFLOW NOVEMBER 2026), baris 2.. per pegawai (berhenti di baris kosong pertama):
//   PEGAWAI | GAJI BANK | AKUN BANK | GAJI POKOK (diketik) | LEMBUR (=8*6250+…; ditulis Dashboard Internal dari
//   lembur yang disetujui) | UANG MAKAN (mis. =15000*26) | THR | BONUS | BONUS REFERAL | TUNJANGAN LAIN |
//   POTONGAN LEMBUR & POTONGAN KETIDAKHADIRAN (ditulis Dashboard Internal dari absensi bulan lalu; isian manual
//   dipertahankan bila hasil hitung aplikasi 0) | POTONGAN KASBON (=KASBON!C{n}, atau =MIN(KASBON!C{n};cicilan) dari
//   menu Kasbon) | POTONGAN KERUGIAN (ditulis Dashboard Internal) | POTONGAN LAIN-LAIN | THP = pendapatan − potongan |
//   JAM LEMBUR (=LEMBUR/6250). Bulan berikutnya GAJI BULAN INI mengambil kolom-kolom ini lewat IMPORTRANGE.
//   Di bawahnya tabel "TOTAL TRANSFER PER REKENING": KEBUTUHAN = SUMIF($B$2:$B$<akhir>; bank; $P$2:$P$<akhir>) (BSI
//   dipisah, dikurangkan dari MANDIRI), saldo dari INPUT LAPORAN HARIAN, selisih = saldo − kebutuhan − 100.000
//   (BCA − 1.350.000 return investasi, angka tetap). Dashboard memakai aturan Gaji Bulan Ini; return investasi =
//   KEBUTUHAN AWAL BULAN DEPAN.
//
// THR otomatis (keputusan Andre 26 Nov 2026): nominal tetap per pegawai (bawaan Rp500.000, bisa diubah di menu),
// hanya pegawai berstatus AKTIF di sheet PEGAWAI (spreadsheet PERFORMA PEGAWAI, Dashboard Internal):
//   gajian 2 Desember → pegawai Kristen Protestan/Katolik; gajian tanggal 2 bulan Idul Fitri → pegawai Islam;
//   gajian tanggal 2 bulan Nyepi → Hindu, bulan Waisak → Buddha, bulan Imlek → Konghucu (keputusan Andre 5 Des 2026).
// Hanya sel THR yang KOSONG/0 yang diisi (isian manual tidak ditimpa). Dijalankan saat menu dibuka dan berkala oleh
// server. Nilai yang diisi otomatis dicatat per ID spreadsheet + nama (data/config.json › thrOtomatis).
//
// Pegawai baru: baris disisipkan setelah pegawai terakhir, rumus THP & JAM LEMBUR disalin dari baris atasnya, dan
// rentang `x2:x<akhir>` di bawah tabel (SUMIF TOTAL TRANSFER) diperpanjang satu baris.
// Non-aktif (permintaan Andre 26 Nov 2026): hari kerja bulan berjalan s/d tanggal berhenti (Minggu tidak dihitung)
// × Rp50.000 = gaji yang dibayar; selisih dengan gaji pokok DITAMBAHKAN ke POTONGAN KETIDAKHADIRAN (kolom itu bisa
// sudah berisi potongan absensi dari Dashboard Internal); STATUS & TANGGAL BERHENTI di sheet PEGAWAI diubah; di
// spreadsheet bulan-bulan berikutnya GAJI POKOK pegawai itu otomatis dibuat 0. Catatan per nama di
// data/config.json › pegawaiNonaktif (berisi ID spreadsheet & bulan) supaya "Aktifkan" bisa membatalkannya.
// Tambahan aturan Andre (26 Nov 2026): masa kerja BELUM 1 tahun (TANGGAL KONTRAK AKTIF di sheet PEGAWAI s/d tanggal
// berhenti) → aturan selisih tidak berlaku, GAJI POKOK langsung 0. Berhenti sebelum bulan spreadsheet → juga langsung 0.
// Pegawai yang dinonaktifkan di luar dashboard (STATUS NONAKTIF di sheet PEGAWAI): berhenti sebelum bulan spreadsheet →
// GAJI POKOK otomatis 0 sekali per spreadsheet (config gajiNolOtomatis); berhenti di bulan ini → tombol "Terapkan
// aturan berhenti" di kartunya. Pegawai baru: lihat juga src/pegawaibaru.js (KASBON, PROYEKSI BIAYA) dan
// src/daftarbiaya.js (5 keterangan biaya di BIAYA & KAS LAUNDRY).

const cfg = require("./config");
const { resolveCashflowSpreadsheetId, readRange, getSheetTitles, getSheetId, batchWrite, batchUpdateRequests } = require("./sheets");
const { sheetsClient } = require("./google");
const gaji = require("./gaji");
const kasbon = require("./kasbon");
const pegawaibaru = require("./pegawaibaru");
const daftarbiaya = require("./daftarbiaya");

const SHEET = "GAJI BULAN DEPAN";
const NOMINAL_THR_BAWAAN = 500000;
const TARIF_HARIAN_BERHENTI = 50000;
const AGAMA_NATAL = new Set(["KRISTEN PROTESTAN", "KRISTEN", "PROTESTAN", "KATOLIK", "KATHOLIK", "KRISTEN KATOLIK"]);
const AGAMA_ISLAM = new Set(["ISLAM"]);
// Bulan Idul Fitri (1 Syawal) di Indonesia per tahun Masehi — perkiraan kalender hijriah, perbarui bila
// pemerintah menetapkan lain. 2026: 20 Mar, 2027: ±9 Mar, 2028: ±26 Feb, 2029: ±14 Feb, 2030: ±4 Feb,
// 2031: ±24 Jan, 2032: ±14 Jan, 2033: ±2 Jan & ±23 Des, 2034: ±12 Des, 2035: ±1 Des.
const BULAN_IDUL_FITRI = { 2026: [3], 2027: [3], 2028: [2], 2029: [2], 2030: [2], 2031: [1], 2032: [1], 2033: [1, 12], 2034: [12], 2035: [12] };
// Hari raya Hindu, Buddha, Konghucu (keputusan Andre 5 Des 2026: THR di gajian tanggal 2 bulan hari raya masing-masing,
// sama polanya dengan agama lain). Bulan dari kalender libur nasional (SKB 2027: Imlek 6 Feb, Nyepi 8 Mar, Waisak 20 Mei);
// tahun lain perkiraan kalender — perbarui bila SKB menetapkan lain.
// Nyepi: 2026 19 Mar, 2027 8 Mar, 2028 26 Mar, 2029 15 Mar, 2030 5 Mar, 2031 24 Mar, 2032 11 Mar, 2033 31 Mar, 2034 20 Mar, 2035 11 Mar.
const BULAN_NYEPI = { 2026: [3], 2027: [3], 2028: [3], 2029: [3], 2030: [3], 2031: [3], 2032: [3], 2033: [3], 2034: [3], 2035: [3] };
// Waisak: 2026 31 Mei, 2027 20 Mei, 2028 9 Mei, 2029 28 Mei, 2030 17 Mei, 2031 7 Mei, 2032 25 Mei, 2033 14 Mei, 2034 2 Jun, 2035 22 Mei.
const BULAN_WAISAK = { 2026: [5], 2027: [5], 2028: [5], 2029: [5], 2030: [5], 2031: [5], 2032: [5], 2033: [5], 2034: [6], 2035: [5] };
// Imlek: 2026 17 Feb, 2027 6 Feb, 2028 26 Jan, 2029 13 Feb, 2030 3 Feb, 2031 23 Jan, 2032 11 Feb, 2033 31 Jan, 2034 19 Feb, 2035 8 Feb.
const BULAN_IMLEK = { 2026: [2], 2027: [2], 2028: [1], 2029: [2], 2030: [2], 2031: [1], 2032: [2], 2033: [1], 2034: [2], 2035: [2] };
const AGAMA_HINDU = new Set(["HINDU"]);
const AGAMA_BUDDHA = new Set(["BUDDHA", "BUDHA", "BUDDHIS", "BUDDHISME"]);
const AGAMA_KONGHUCU = new Set(["KONGHUCU", "KONG HU CU", "KHONGHUCU", "KONGHUCHU", "KHONG HU CU", "KONFUSIUS", "KONFUSIANISME"]);
const NATAL_TIAP_TAHUN = new Proxy({}, { get: (_, k) => (/^\d{4}$/.test(String(k)) ? [12] : undefined) });
/** Aturan THR per hari raya: agama penerima + bulan gajian (tanggal 2) per tahun. */
const JENIS_THR = [
  { kunci: "natal", jenis: "Natal", kelompok: "Kristen/Katolik", agama: AGAMA_NATAL, tabel: NATAL_TIAP_TAHUN, keterangan: "gajian 2 Desember" },
  { kunci: "idulFitri", jenis: "Idul Fitri", kelompok: "Islam", agama: AGAMA_ISLAM, tabel: BULAN_IDUL_FITRI, keterangan: "gajian tanggal 2 bulan Idul Fitri" },
  { kunci: "nyepi", jenis: "Nyepi", kelompok: "Hindu", agama: AGAMA_HINDU, tabel: BULAN_NYEPI, keterangan: "gajian tanggal 2 bulan Nyepi" },
  { kunci: "waisak", jenis: "Waisak", kelompok: "Buddha", agama: AGAMA_BUDDHA, tabel: BULAN_WAISAK, keterangan: "gajian tanggal 2 bulan Waisak" },
  { kunci: "imlek", jenis: "Imlek", kelompok: "Konghucu", agama: AGAMA_KONGHUCU, tabel: BULAN_IMLEK, keterangan: "gajian tanggal 2 bulan Imlek" },
];
const jenisThrAgama = (agama) => JENIS_THR.find((j) => j.agama.has(norm(agama))) || null;
const BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
// Kolom yang boleh diedit manual dari dashboard (judul di sheet; boleh beberapa ejaan).
const EDITABLE = {
  gajiPokok: ["GAJI POKOK"],
  tunjanganLain: ["TUNJANGAN LAIN", "TUNJANGAN LAIN LAIN", "TUNJANGAN LAIN-LAIN"],
  potKetidakhadiran: ["POTONGAN KETIDAKHADIRAN", "POTONGAN ABSEN"],
  potLain: ["POTONGAN LAIN-LAIN", "POTONGAN LAIN LAIN", "POTONGAN LAIN"],
};
const LABEL = { gajiPokok: "Gaji pokok", tunjanganLain: "Tunjangan lain", potKetidakhadiran: "Potongan ketidakhadiran", potLain: "Potongan lain-lain" };
const BANK_BOLEH = ["BCA", "BRI", "BNI", "MANDIRI", "BSI", "CASH"];
const SUMBER_BOLEH = ["BRI", "BNI", "BCA", "MANDIRI", "TUNAI"];
/** Pilihan gaji bank di formulir: bank bawaan + bank tambahan (config bankGaji) beserta sumber pembayarannya. */
function pilihanBank() {
  const bawaan = BANK_BOLEH.map((b) => ({
    nilai: b, nama: b === "MANDIRI" ? "Mandiri" : b, sumber: gaji.SUMBER_BANK[b],
    label: b === "BSI" ? "BSI (dibayar dari Mandiri)" : b === "CASH" ? "CASH (kas tunai)" : b === "MANDIRI" ? "Mandiri" : b,
  }));
  const kustom = Object.entries(gaji.bankKustom()).map(([k, v]) => ({
    nilai: k, nama: v.nama, sumber: v.sumber, tambahan: true, label: `${v.nama} (dibayar dari ${gaji.SUMBER_LABEL[v.sumber] || v.sumber})`,
  }));
  return bawaan.concat(kustom.sort((a, b) => a.nama.localeCompare(b.nama, "id")));
}
const OUTLET_BOLEH = ["MAUMBI", "PERKAMIL", "LAINNYA"];
const AGAMA_PILIHAN = ["Islam", "Kristen Protestan", "Katolik", "Hindu", "Buddha", "Konghucu"];
const MAX_NOMINAL = 1e10;

const { httpError, angka, norm } = gaji;
const teks = (v) => String(v == null ? "" : v).trim();
// Karakter format tak terlihat (mis. U+202C yang ikut tersalin dari WhatsApp/kontak HP) dibuang dari isian formulir.
const tanpaTakTerlihat = (v) => String(v == null ? "" : v).replace(/\p{Cf}/gu, "");
/**
 * Nomor akun gaji: nomor rekening bank ATAU nomor HP dompet digital (DANA, OVO, …). Spasi, titik, "-", kurung dan karakter
 * tak terlihat dibuang; awalan +62 nomor HP ditulis 0 (mis. "+62 812-3456-7890" → "081234567890").
 */
function normalRekening(v) {
  let s = tanpaTakTerlihat(v).replace(/[\s.\-()]/g, "");
  if (/^\+62\d/.test(s)) s = "0" + s.slice(3);
  return s;
}
function colLetter(i) {
  let n = i + 1, s = "";
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

function bulanSpreadsheet(title) {
  const t = norm(title);
  const i = cfg.MONTH_NAMES_ID.findIndex((m) => new RegExp(`(^|\\W)${m}(\\W|$)`).test(t));
  const y = (t.match(/\b(20\d{2})\b/) || [])[1];
  if (i < 0 || !y) {
    const [mn, yy] = cfg.currentMonthKey().split(" ");
    return { m: cfg.MONTH_NAMES_ID.indexOf(mn) + 1, y: Number(yy) };
  }
  return { m: i + 1, y: Number(y) };
}
const kunciBulan = ({ m, y }) => `${y}-${String(m).padStart(2, "0")}`;

/** Gajian GAJI BULAN DEPAN = tanggal 2 bulan setelah bulan spreadsheet; aturan THR yang berlaku. */
function infoGajian(title) {
  const { m, y } = bulanSpreadsheet(title);
  const bm = m === 12 ? 1 : m + 1;
  const by = m === 12 ? y + 1 : y;
  const info = { bulan: bm, tahun: by, label: `2 ${BULAN[bm - 1]} ${by}`, berlaku: [], tabelKurang: [] };
  for (const j of JENIS_THR) {
    const tabel = j.tabel[by];
    info[j.kunci] = !!(tabel && tabel.includes(bm));
    if (info[j.kunci]) info.berlaku.push(j);
    if (!tabel) info.tabelKurang.push(j.jenis);
  }
  info.tabelIdulFitriAda = !info.tabelKurang.includes("Idul Fitri");
  return info;
}

/** Hari kerja (Senin–Sabtu) dari tanggal 1 s/d SEBELUM tanggal iso (hari yang belum dijalani pegawai baru). */
function hariKerjaSebelum(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return 0;
  let n = 0;
  for (let d = 1; d < +m[3]; d++) if (new Date(Date.UTC(+m[1], +m[2] - 1, d)).getUTCDay() !== 0) n++;
  return n;
}

/** Hari kerja (Senin–Sabtu) dari tanggal 1 s/d tanggal iso (termasuk). */
function hariKerjaSampai(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return 0;
  let n = 0;
  for (let d = 1; d <= +m[3]; d++) if (new Date(Date.UTC(+m[1], +m[2] - 1, d)).getUTCDay() !== 0) n++;
  return n;
}
function hariIniIso() {
  const { year, month, day } = cfg.nowInBusinessTz();
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
function isoKeTeks(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${+m[3]} ${BULAN[+m[2] - 1]} ${m[1]}` : "";
}
/** "09/11/2025", "19/09/2026 12:00:00" atau "2026-09-19" → "yyyy-mm-dd" ("" bila tidak terbaca). */
function tglKeIso(v) {
  const s = teks(v);
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : "";
}
/** true bila berhenti sebelum genap 1 tahun sejak mulai kontrak; null bila tanggal mulai tidak diketahui. */
function kurangSetahun(mulaiIso, berhentiIso) {
  if (!mulaiIso || !berhentiIso) return null;
  const [y, m, d] = mulaiIso.split("-").map(Number);
  return berhentiIso < new Date(Date.UTC(y + 1, m - 1, d)).toISOString().slice(0, 10);
}
function akhirBulanIso(kunci) {
  const [y, m] = kunci.split("-").map(Number);
  return `${kunci}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
}
function catatanNolOtomatis() {
  const c = cfg.getStoredConfig();
  return c.gajiNolOtomatis && typeof c.gajiNolOtomatis === "object" ? c.gajiNolOtomatis : {};
}
function simpanNolOtomatis(obj) {
  const c = cfg.getStoredConfig();
  const kunci = Object.keys(obj);
  if (kunci.length > 6) kunci.slice(0, kunci.length - 6).forEach((k) => delete obj[k]);
  c.gajiNolOtomatis = obj;
  cfg.saveStoredConfig(c);
}

function nominalThr() {
  const n = Number(cfg.getStoredConfig().thrNominal);
  return Number.isFinite(n) && n > 0 ? n : NOMINAL_THR_BAWAAN;
}
function catatanNonaktif() {
  const c = cfg.getStoredConfig();
  return c.pegawaiNonaktif && typeof c.pegawaiNonaktif === "object" ? c.pegawaiNonaktif : {};
}
/** Tanggal masuk pegawai yang ditambahkan lewat dashboard (dipakai sebagai mulai kerja bila sheet PEGAWAI kosong). */
/** Agama pegawai yang ditambahkan lewat dashboard (dipakai THR otomatis selama sheet PEGAWAI belum berisi agamanya). */
function catatanAgama() {
  const c = cfg.getStoredConfig();
  return c.pegawaiAgama && typeof c.pegawaiAgama === "object" ? c.pegawaiAgama : {};
}
/**
 * Data THR seorang pegawai: sheet PEGAWAI bila terdaftar (agama kosong → agama dari dashboard); bila belum terdaftar,
 * agama dari dashboard dengan status AKTIF kecuali sudah dinonaktifkan dari dashboard.
 */
function dataThrPegawai(peg, k) {
  const agamaDb = catatanAgama()[k];
  const pi = peg && !(peg instanceof Error) ? peg.get(k) : null;
  if (pi) return pi.agama || !agamaDb ? pi : { ...pi, agama: norm(agamaDb), agamaDari: "dashboard" };
  if (!agamaDb) return null;
  return { status: catatanNonaktif()[k] ? "NONAKTIF" : "AKTIF", agama: norm(agamaDb), agamaDari: "dashboard" };
}
/** Gajian THR berikutnya untuk satu agama, mulai dari gajian {bulan, tahun}; null bila agama itu tidak mendapat THR otomatis. */
function gajianThrBerikutnya(agama, dari) {
  const j = jenisThrAgama(agama);
  if (!j) return null;
  for (let th = dari.tahun; th <= dari.tahun + 12; th++) {
    const daftar = j.tabel[th];
    if (!daftar) continue;
    for (const b of daftar.slice().sort((x, y) => x - y)) {
      if (th > dari.tahun || b >= dari.bulan) return { bulan: b, tahun: th, label: `2 ${BULAN[b - 1]} ${th}`, jenis: j.jenis };
    }
  }
  return { bulan: null, tahun: null, label: null, jenis: j.jenis };
}
function catatanMasuk() {
  const c = cfg.getStoredConfig();
  return c.pegawaiMasuk && typeof c.pegawaiMasuk === "object" ? c.pegawaiMasuk : {};
}
function simpanCatatanNonaktif(obj) {
  const c = cfg.getStoredConfig();
  c.pegawaiNonaktif = obj;
  cfg.saveStoredConfig(c);
}

// ---------- sheet PEGAWAI (Dashboard Internal) — hanya NAMA, OUTLET, TANGGAL KONTRAK AKTIF, STATUS,
// TANGGAL BERHENTI, AGAMA (sheet itu juga berisi KTP & password: kolom lain TIDAK dibaca) ----------

const performaId = () => require("./transaksiharian").spreadsheetId();

async function bacaPegawaiInternal() {
  const id = performaId();
  const judul = ((await readRange(id, "'PEGAWAI'!A1:Z1", "FORMATTED_VALUE"))[0] || []).map(norm);
  const ix = {
    nama: judul.indexOf("NAMA"), status: judul.indexOf("STATUS"), agama: judul.indexOf("AGAMA"), berhenti: judul.indexOf("TANGGAL BERHENTI"),
    outlet: judul.indexOf("OUTLET"), mulai: judul.indexOf("TANGGAL KONTRAK AKTIF"),
  };
  if (ix.nama < 0 || ix.status < 0 || ix.agama < 0) throw new Error("Kolom NAMA/STATUS/AGAMA tidak ditemukan di sheet PEGAWAI.");
  const kol = async (i) => (i < 0 ? [] : (await readRange(id, `'PEGAWAI'!${colLetter(i)}2:${colLetter(i)}300`, "FORMATTED_VALUE")).map((r) => teks((r || [])[0])));
  const [nama, status, agama, berhenti, outlet, mulai] = await Promise.all([kol(ix.nama), kol(ix.status), kol(ix.agama), kol(ix.berhenti), kol(ix.outlet), kol(ix.mulai)]);
  const peta = new Map();
  const ganda = new Set();
  nama.forEach((n, i) => {
    if (!n) return;
    const k = norm(n);
    if (peta.has(k)) ganda.add(k);
    peta.set(k, {
      nama: n, baris: i + 2, status: norm(status[i]), agama: norm(agama[i]), berhenti: berhenti[i] || "", berhentiIso: tglKeIso(berhenti[i]),
      outlet: norm(outlet[i]), mulai: tglKeIso(mulai[i]),
    });
  });
  for (const k of ganda) peta.get(k).ganda = true;
  peta.kolom = { status: colLetter(ix.status), berhenti: ix.berhenti >= 0 ? colLetter(ix.berhenti) : null };
  return peta;
}

async function bacaGbd(id) {
  const [nilai, tampil, rumus] = await Promise.all([
    readRange(id, `'${SHEET}'!A1:R60`, "UNFORMATTED_VALUE"),
    readRange(id, `'${SHEET}'!A1:R60`, "FORMATTED_VALUE"),
    readRange(id, `'${SHEET}'!A1:R60`, "FORMULA"),
  ]);
  return { nilai, tampil, rumus };
}

function kolomIndex(judulBaris, daftar) {
  const j = (judulBaris || []).map(norm);
  for (const h of daftar) { const i = j.indexOf(h); if (i >= 0) return i; }
  return -1;
}

/** Baris pegawai terakhir (1-based) di GAJI BULAN DEPAN. */
function barisAkhirPegawai(gbd) {
  const iNama = kolomIndex(gbd.nilai[0], ["PEGAWAI"]);
  let akhir = 1;
  for (let i = 1; i < gbd.nilai.length; i++) {
    if (!teks((gbd.nilai[i] || [])[iNama])) break;
    akhir = i + 1;
  }
  return akhir;
}

/** Hitung (dan bila tulis=true, isi) THR otomatis. peg = peta PEGAWAI atau Error. */
async function prosesThr(id, title, gbd, tulis, peg) {
  const g = infoGajian(title);
  const nominal = nominalThr();
  const hasil = {
    gajian: g.label, natal: g.natal, idulFitri: g.idulFitri, nyepi: g.nyepi, waisak: g.waisak, imlek: g.imlek, nominal,
    berlaku: g.berlaku.map((j) => ({ jenis: j.jenis, kelompok: j.kelompok })),
    aturan: JENIS_THR.map((j) => ({ jenis: j.jenis, kelompok: j.kelompok, keterangan: j.keterangan })),
    agamaInfo: Object.fromEntries(AGAMA_PILIHAN.map((a) => {
      const j = jenisThrAgama(a);
      return [norm(a), j ? { jenis: j.jenis, keterangan: j.keterangan, sekarang: !!g[j.kunci] } : null];
    })),
    penerima: [], diisi: [], diperbarui: [], catatan: [],
  };
  if (g.tabelKurang.length) hasil.catatan.push(`Bulan ${g.tabelKurang.join(", ")} tahun ${g.tahun} belum ada di daftar dashboard — THR ${g.tabelKurang.join("/")} tidak bisa diisi otomatis.`);
  const judul = gbd.nilai[0] || [];
  const iNama = kolomIndex(judul, ["PEGAWAI"]);
  const iThr = kolomIndex(judul, ["THR"]);
  if (iNama < 0 || iThr < 0) { hasil.catatan.push("Kolom PEGAWAI/THR tidak ditemukan di sheet GAJI BULAN DEPAN."); return hasil; }
  if (peg instanceof Error || !peg) {
    hasil.catatan.push(`Data agama/status pegawai (sheet PEGAWAI, Dashboard Internal) tidak bisa dibaca: ${peg ? peg.message : "-"}`);
    return hasil;
  }
  const stored = cfg.getStoredConfig();
  const catat = (stored.thrOtomatis && stored.thrOtomatis[id]) || {};
  const tulisan = [];
  for (let i = 1; i < gbd.nilai.length; i++) {
    const r = gbd.nilai[i] || [];
    const nama = teks(r[iNama]);
    if (!nama) break;
    const p = dataThrPegawai(peg, norm(nama));
    const thr = angka(r[iThr]);
    const rumus = teks((gbd.rumus[i] || [])[iThr]);
    const jp = p ? jenisThrAgama(p.agama) : null;
    const agamaOk = !!(jp && g[jp.kunci]);
    const berhak = !!(agamaOk && p.status === "AKTIF");
    if (berhak) hasil.penerima.push(nama);
    const sel = `'${SHEET}'!${colLetter(iThr)}${i + 1}`;
    if (berhak && !thr && !/^=/.test(rumus)) {
      tulisan.push({ range: sel, values: [[nominal]] });
      hasil.diisi.push(nama);
      catat[nama] = nominal;
    } else if (berhak && thr !== nominal && catat[nama] != null && thr === catat[nama] && !/^=/.test(rumus)) {
      tulisan.push({ range: sel, values: [[nominal]] }); // masih nilai otomatis lama → ikut nominal baru
      hasil.diperbarui.push(nama);
      catat[nama] = nominal;
    } else if (berhak && thr && thr !== nominal) {
      hasil.catatan.push(`${nama}: THR ${thr.toLocaleString("id-ID")} diisi manual (bukan ${nominal.toLocaleString("id-ID")}) — dibiarkan.`);
    } else if (!berhak && thr) {
      const alasan = !g.berlaku.length ? `gajian ${g.label} bukan bulan THR`
        : !p ? "nama tidak ada di sheet PEGAWAI"
        : p.status !== "AKTIF" ? `status ${p.status || "kosong"} di sheet PEGAWAI`
        : `agama ${p.agama || "kosong"} tidak mendapat THR bulan ini`;
      hasil.catatan.push(`${nama}: THR ${thr.toLocaleString("id-ID")} terisi padahal ${alasan} — periksa.`);
    }
  }
  if (tulis && tulisan.length) {
    await batchWrite(id, tulisan);
    const c2 = cfg.getStoredConfig();
    c2.thrOtomatis = c2.thrOtomatis || {};
    c2.thrOtomatis[id] = catat;
    const kunci = Object.keys(c2.thrOtomatis);
    if (kunci.length > 6) kunci.slice(0, kunci.length - 6).forEach((k) => delete c2.thrOtomatis[k]);
    cfg.saveStoredConfig(c2);
  }
  return hasil;
}

/**
 * GAJI POKOK dibuat 0 (sekali per spreadsheet per nama) untuk pegawai yang:
 *  - dinonaktifkan dari dashboard di bulan sebelumnya (config pegawaiNonaktif), atau
 *  - berstatus NONAKTIF di sheet PEGAWAI dengan TANGGAL BERHENTI sebelum bulan spreadsheet ini.
 */
async function nolkanGajiPokok(id, title, gbd, peg) {
  const bulanIni = kunciBulan(bulanSpreadsheet(title));
  const awal = `${bulanIni}-01`;
  const rec = catatanNonaktif();
  const otom = catatanNolOtomatis();
  const otomIni = otom[id] || {};
  let otomBerubah = false;
  const judul = gbd.nilai[0] || [];
  const iNama = kolomIndex(judul, ["PEGAWAI"]);
  const iGaji = kolomIndex(judul, EDITABLE.gajiPokok);
  const hasil = [];
  if (iNama < 0 || iGaji < 0) return hasil;
  const tulisan = [];
  for (let i = 1; i < gbd.nilai.length; i++) {
    const nama = teks((gbd.nilai[i] || [])[iNama]);
    if (!nama) break;
    const k = norm(nama);
    const gp = angka((gbd.nilai[i] || [])[iGaji]);
    const sel = `'${SHEET}'!${colLetter(iGaji)}${i + 1}`;
    const r = rec[k];
    if (r) {
      if (!(r.bulan < bulanIni)) continue;
      r.dinolkan = r.dinolkan || {};
      if (r.dinolkan[id] != null) continue; // sudah pernah dinolkan di spreadsheet ini
      r.dinolkan[id] = gp;
      if (gp) {
        tulisan.push({ range: sel, values: [[0]] });
        hasil.push(`${nama}: gaji pokok ${gp.toLocaleString("id-ID")} dibuat 0 (nonaktif sejak ${isoKeTeks(r.tanggal)}).`);
      }
      continue;
    }
    const pi = peg && !(peg instanceof Error) ? peg.get(k) : null;
    if (!pi || pi.ganda || pi.status !== "NONAKTIF" || !pi.berhentiIso || pi.berhentiIso >= awal) continue;
    if (otomIni[k] != null) continue; // sudah diperiksa di spreadsheet ini (isian manual sesudahnya dibiarkan)
    otomIni[k] = gp;
    otomBerubah = true;
    if (gp) {
      tulisan.push({ range: sel, values: [[0]] });
      hasil.push(`${nama}: gaji pokok ${gp.toLocaleString("id-ID")} dibuat 0 — di sheet PEGAWAI tercatat berhenti ${isoKeTeks(pi.berhentiIso)}.`);
    }
  }
  if (Object.values(rec).some((r) => r.dinolkan)) simpanCatatanNonaktif(rec);
  if (otomBerubah) { otom[id] = otomIni; simpanNolOtomatis(otom); }
  if (tulisan.length) await batchWrite(id, tulisan);
  return hasil;
}

async function sumber() {
  const { id } = await resolveCashflowSpreadsheetId();
  const meta = await getSheetTitles(id);
  for (const s of [SHEET, "KONTROL KAS"]) {
    if (!meta.sheets.includes(s)) throw httpError(404, `Sheet "${s}" tidak ditemukan di spreadsheet ${meta.title}.`);
  }
  return { id, meta };
}

/** Pekerjaan otomatis (jadwal berkala server): THR & gaji pokok 0 untuk pegawai nonaktif bulan lalu. */
async function isiThrOtomatis() {
  const { id, meta } = await sumber();
  let gbd = await bacaGbd(id);
  let peg;
  try { peg = await bacaPegawaiInternal(); } catch (e) { peg = e; }
  const dinol = await nolkanGajiPokok(id, meta.title, gbd, peg);
  if (dinol.length) gbd = await bacaGbd(id);
  const hasil = await prosesThr(id, meta.title, gbd, true, peg);
  hasil.dinolkan = dinol;
  return hasil;
}

async function load() {
  const { id, meta } = await sumber();
  let gbd = await bacaGbd(id);
  let peg;
  try { peg = await bacaPegawaiInternal(); } catch (e) { peg = e; }
  const dinol = await nolkanGajiPokok(id, meta.title, gbd, peg);
  if (dinol.length) gbd = await bacaGbd(id);
  const thr = await prosesThr(id, meta.title, gbd, true, peg);
  if (thr.diisi.length || thr.diperbarui.length) gbd = await bacaGbd(id);

  const adaKeb = meta.sheets.includes("KEBUTUHAN AWAL BULAN DEPAN");
  const [kontrol, keb] = await Promise.all([
    readRange(id, "'KONTROL KAS'!A1:B30", "UNFORMATTED_VALUE"),
    adaKeb ? readRange(id, "'KEBUTUHAN AWAL BULAN DEPAN'!A1:C60", "UNFORMATTED_VALUE") : Promise.resolve([]),
  ]);
  const pegawai = gaji.susunPegawai(gbd.nilai, gbd.tampil, gaji.bankKustomSheet(gbd.rumus, true));
  const judul = gbd.nilai[0] || [];
  const ixEdit = {};
  for (const k of Object.keys(EDITABLE)) ixEdit[k] = kolomIndex(judul, EDITABLE[k]);
  const iThr = kolomIndex(judul, ["THR"]);
  const catatan = dinol.slice();

  let kb = null;
  try {
    kb = await kasbon.load();
  } catch (e) {
    catatan.push(`Data KASBON tidak bisa dibaca: ${e.message}`);
  }
  const kasbonPer = {};
  if (kb) for (const b of kb.baris) if (b.gbd) kasbonPer[b.gbd.barisGbd] = b;
  const rec = catatanNonaktif();
  const bulanIni = kunciBulan(bulanSpreadsheet(meta.title));
  const awalBulan = `${bulanIni}-01`;
  const akhirBulan = akhirBulanIso(bulanIni);
  const nolOtom = catatanNolOtomatis()[id] || {};
  const masukDashboard = catatanMasuk();
  const agamaDashboard = catatanAgama();

  for (const p of pegawai) {
    const i = p.baris - 1;
    p.edit = {};
    for (const k of Object.keys(EDITABLE)) {
      if (ixEdit[k] < 0) continue;
      const f = teks((gbd.rumus[i] || [])[ixEdit[k]]);
      p.edit[k] = { kolom: colLetter(ixEdit[k]), rumus: /^=/.test(f) ? f : null };
    }
    if (iThr >= 0) {
      const f = teks((gbd.rumus[i] || [])[iThr]);
      p.thrRumus = /^=/.test(f) ? f : null;
      p.thrOtomatis = thr.penerima.includes(p.nama);
    }
    const b = kasbonPer[p.baris];
    if (b) {
      p.kasbon = {
        baris: b.baris, subjek: b.subjek, nama: b.nama, mode: b.gbd.mode, cicilan: b.gbd.cicilan || null, ditunda: b.gbd.ditunda || null,
        rumus: b.gbd.rumus, rencanaDepan: b.rencanaDepan, sisaSetelahDepan: b.sisaSetelahDepan,
      };
    }
    // Status pegawai: sheet PEGAWAI (Dashboard Internal) bila terdaftar, selain itu catatan dashboard ini.
    const pi = peg instanceof Error ? null : peg.get(norm(p.nama));
    const r = rec[norm(p.nama)];
    const nonaktifLuar = !!(pi && !pi.ganda && pi.status === "NONAKTIF" && !r);
    p.status = {
      terdaftar: !!pi,
      aktif: pi ? pi.status === "AKTIF" : !r,
      teks: pi ? pi.status || "?" : r ? "NONAKTIF" : "belum terdaftar",
      berhenti: pi ? (pi.berhentiIso ? isoKeTeks(pi.berhentiIso) : pi.berhenti) : r ? isoKeTeks(r.tanggal) : "",
      berhentiIso: pi ? pi.berhentiIso : r ? r.tanggal : "",
      mulai: (pi && pi.mulai) || masukDashboard[norm(p.nama)] || null,
      mulaiDari: pi && pi.mulai ? "PEGAWAI" : masukDashboard[norm(p.nama)] ? "dashboard" : null,
      agama: (pi && pi.agama) || agamaDashboard[norm(p.nama)] || null,
      agamaDari: pi && pi.agama ? "PEGAWAI" : agamaDashboard[norm(p.nama)] ? "dashboard" : null,
      outlet: pi ? pi.outlet : "",
      olehDashboard: r ? { tanggal: r.tanggal, mode: r.mode || "selisih", hariKerja: r.hariKerja, selisih: r.selisih, gajiLama: r.gajiLama || null, bulanIni: r.bulan === bulanIni } : null,
      nolOtomatis: nolOtom[norm(p.nama)] || null,
      // Dinonaktifkan di luar dashboard (sheet PEGAWAI) pada bulan ini tetapi gaji pokoknya masih ada.
      terapkan: nonaktifLuar && p.gajiPokok > 0 && (!pi.berhentiIso || (pi.berhentiIso >= awalBulan && pi.berhentiIso <= akhirBulan))
        ? { tanggal: pi.berhentiIso || null }
        : null,
    };
  }
  for (const k of Object.keys(EDITABLE)) if (ixEdit[k] < 0) catatan.push(`Kolom ${EDITABLE[k][0]} tidak ditemukan di sheet GAJI BULAN DEPAN — tidak bisa diedit.`);

  const ret = gaji.bacaReturnInvestasi(keb);
  if (!ret.ada) catatan.push('Baris "Return Investasi" di sheet KEBUTUHAN AWAL BULAN DEPAN tidak ditemukan — return investasi dianggap 0.');
  const st = gaji.hitungStatusKas(pegawai, kontrol, ret.nilai);
  const ringkas = gaji.ringkasPegawai(pegawai);
  ringkas.totalThr = pegawai.reduce((a, p) => a + (p.thr || 0), 0);
  const sync = cfg.getLastSync ? cfg.getLastSync() : null;
  return {
    ok: true,
    spreadsheet: { id, title: meta.title, url: `https://docs.google.com/spreadsheets/d/${id}/edit` },
    gajian: thr.gajian,
    bulanBerjalan: kunciBulan(bulanSpreadsheet(meta.title)),
    hariIni: hariIniIso(),
    tarifHarianBerhenti: TARIF_HARIAN_BERHENTI,
    bankPilihan: pilihanBank(),
    sumberPilihan: SUMBER_BOLEH.map((k) => ({ kode: k, label: gaji.SUMBER_LABEL[k] })),
    outletPilihan: OUTLET_BOLEH,
    agamaPilihan: AGAMA_PILIHAN,
    pegawai,
    ringkas,
    status: st.status,
    total: st.total,
    returnInvestasi: ret.nilai,
    saldoMinimum: gaji.SALDO_MINIMUM,
    thr,
    catatan: catatan.concat(st.catatan),
    updateHarian: sync ? sync.display : null,
    dimuat: cfg.formatBusinessDateTime(new Date()),
  };
}

function parseNominal(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  const s = String(v).replace(/rp/gi, "").replace(/\s+/g, "");
  if (s === "") return null;
  if (!/^\d{1,3}(\.\d{3})*$|^\d+$/.test(s)) return NaN;
  return Number(s.replace(/\./g, ""));
}

let antrean = Promise.resolve();
function eksklusif(fn) {
  const run = antrean.then(fn);
  antrean = run.catch(() => {});
  return run;
}

async function tulisRaw(id, data) {
  await sheetsClient().spreadsheets.values.batchUpdate({ spreadsheetId: id, requestBody: { valueInputOption: "RAW", data } });
}

/** Ubah Gaji pokok / Tunjangan lain / Potongan ketidakhadiran / Potongan lain-lain. body: { baris, kolom, nilai, lama, nama, token }. */
function ubah(body) {
  return eksklusif(async () => {
    const b = body || {};
    const key = teks(b.kolom);
    if (!EDITABLE[key]) throw httpError(400, "Kolom itu tidak bisa diedit dari dashboard.");
    const baris = Number(b.baris);
    if (!Number.isInteger(baris) || baris < 2) throw httpError(400, "Baris tidak valid.");
    const nilai = parseNominal(b.nilai);
    if (Number.isNaN(nilai) || (nilai != null && nilai < 0)) throw httpError(400, "Nominal harus angka 0 atau lebih, mis. 50.000 (kosongkan untuk menghapus).");
    if (nilai != null && nilai >= MAX_NOMINAL) throw httpError(400, "Nominal terlalu besar.");
    const { id } = await sumber();
    if (b.token && b.token !== id) throw httpError(409, "Spreadsheet CASHFLOW bulan ini sudah berganti. Data dimuat ulang — silakan ulangi.");
    const gbd = await bacaGbd(id);
    const judul = gbd.nilai[0] || [];
    const iNama = kolomIndex(judul, ["PEGAWAI"]);
    const iKol = kolomIndex(judul, EDITABLE[key]);
    if (iKol < 0) throw httpError(400, `Kolom ${EDITABLE[key][0]} tidak ditemukan di sheet ${SHEET}.`);
    const r = gbd.nilai[baris - 1] || [];
    const nama = teks(r[iNama]);
    if (!nama || baris > barisAkhirPegawai(gbd) || (b.nama != null && teks(b.nama) !== nama)) {
      throw httpError(409, "Susunan baris GAJI BULAN DEPAN berubah. Data dimuat ulang — silakan ulangi.");
    }
    const sekarang = teks(r[iKol]) === "" ? null : angka(r[iKol]);
    if (b.lama !== undefined) {
      const lama = b.lama === null || b.lama === "" ? null : Number(b.lama);
      const sama = (sekarang == null && lama == null) || (sekarang != null && lama != null && Math.abs(sekarang - lama) < 0.5);
      if (!sama) throw httpError(409, `${LABEL[key]} ${nama} di spreadsheet sudah berubah menjadi ${sekarang == null ? "kosong" : sekarang.toLocaleString("id-ID")}. Data dimuat ulang — silakan cek lalu ulangi.`);
    }
    const sel = `'${SHEET}'!${colLetter(iKol)}${baris}`;
    const rumusLama = teks((gbd.rumus[baris - 1] || [])[iKol]);
    await batchWrite(id, [{ range: sel, values: [[nilai == null ? "" : nilai]] }]);
    const data = await load();
    const p = data.pegawai.find((x) => x.baris === baris);
    return {
      ok: true,
      disimpan: { nama, kolom: key, label: LABEL[key], sel: `${SHEET}!${colLetter(iKol)}${baris}`, lama: sekarang, baru: nilai, rumusLama: /^=/.test(rumusLama) ? rumusLama : null, thp: p ? p.thp : null },
      data,
    };
  });
}

/** Ubah nominal THR per pegawai lalu jalankan pengisian otomatis lagi. */
function aturNominalThr(body) {
  return eksklusif(async () => {
    const n = parseNominal((body || {}).nominal);
    if (n == null || Number.isNaN(n) || n <= 0) throw httpError(400, "Nominal THR harus angka lebih dari 0, mis. 500.000");
    if (n >= MAX_NOMINAL) throw httpError(400, "Nominal terlalu besar.");
    const c = cfg.getStoredConfig();
    c.thrNominal = n;
    cfg.saveStoredConfig(c);
    return { ok: true, nominal: n, data: await load() };
  });
}

/**
 * Tambah pegawai baru: sisipkan baris setelah pegawai terakhir, lalu tindak lanjutnya (baris KASBON + POTONGAN
 * KASBON, baris GAJI BULAN INI bergaji 0, rumus PROYEKSI BIAYA outletnya, 5 keterangan biaya di DAFTAR BIAYA).
 * body: { nama, panggilan, outlet, bank, rekening, gajiPokok, token }.
 */
function tambahPegawai(body) {
  return eksklusif(async () => {
    const b = body || {};
    const nama = teks(tanpaTakTerlihat(b.nama)).replace(/\s+/g, " ");
    const panggilan = teks(tanpaTakTerlihat(b.panggilan)).replace(/\s+/g, " ") || nama;
    const outlet = norm(b.outlet);
    let bank = norm(b.bank);
    const rekening = normalRekening(b.rekening);
    const gp = parseNominal(b.gajiPokok);
    const tanggalMasuk = teks(b.tanggalMasuk);
    const agama = AGAMA_PILIHAN.find((x) => norm(x) === norm(b.agama)) || "";
    if (!nama || nama.length > 80) throw httpError(400, "Nama pegawai wajib diisi (maks. 80 huruf).");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggalMasuk)) throw httpError(400, "Isi tanggal masuk pegawai.");
    if (!agama) throw httpError(400, `Pilih agama pegawai: ${AGAMA_PILIHAN.join(", ")}.`);
    if (panggilan.length > 60) throw httpError(400, "Nama panggilan maks. 60 huruf.");
    if (!OUTLET_BOLEH.includes(outlet)) throw httpError(400, "Pilih outlet pegawai: MAUMBI, PERKAMIL, atau Lainnya.");
    // Gaji bank: bawaan, bank tambahan yang sudah terdaftar, atau bank baru + rekening/kas sumber pembayarannya.
    const kustom = gaji.bankKustom();
    let bankTulis;
    let bankBaru = null;
    if (bank === "__BARU" || teks(tanpaTakTerlihat(b.bankBaru))) {
      const namaBank = teks(tanpaTakTerlihat(b.bankBaru)).replace(/\s+/g, " ");
      if (!/^[A-Za-z0-9][A-Za-z0-9 .&'-]{1,29}$/.test(namaBank)) throw httpError(400, "Nama bank / dompet digital baru 2–30 huruf/angka, mis. BTN, DANA, atau OVO.");
      const kb = norm(namaBank);
      if (BANK_BOLEH.includes(kb) || gaji.SUMBER_BANK[kb] || kustom[kb]) throw httpError(409, `Bank "${namaBank}" sudah ada di pilihan — pilih dari daftar.`);
      const sumberBank = norm(b.sumberBank);
      if (!SUMBER_BOLEH.includes(sumberBank)) throw httpError(400, "Pilih dari kas mana gaji bank baru ini dibayar: BRI, BNI, BCA, Mandiri, atau Kas Tunai.");
      bankBaru = { kunci: kb, nama: namaBank, sumber: sumberBank };
      bank = kb;
      bankTulis = namaBank;
    } else if (BANK_BOLEH.includes(bank)) {
      bankTulis = bank === "MANDIRI" ? "Mandiri" : bank;
    } else if (kustom[bank]) {
      bankTulis = kustom[bank].nama;
    } else {
      throw httpError(400, `Pilih gaji bank dari daftar, atau "Bank / dompet digital lain" untuk menambah yang baru.`);
    }
    if (bank !== "CASH" && !/^\d{5,20}$/.test(rekening)) {
      throw httpError(400, "Nomor akun harus angka 5–20 digit: nomor rekening bank, atau nomor HP untuk dompet digital (mis. 081234567890).");
    }
    if (gp == null || Number.isNaN(gp) || gp < 0) throw httpError(400, "Gaji pokok harus angka 0 atau lebih, mis. 1.500.000");
    if (gp >= MAX_NOMINAL) throw httpError(400, "Gaji pokok terlalu besar.");

    const { id, meta } = await sumber();
    if (b.token && b.token !== id) throw httpError(409, "Spreadsheet CASHFLOW bulan ini sudah berganti. Data dimuat ulang — silakan ulangi.");
    // Tanggal masuk (permintaan Andre 28 Nov 2026): hari kerja bulan ini SEBELUM tanggal masuk (Minggu tidak dihitung)
    // × Rp50.000 masuk POTONGAN KETIDAKHADIRAN gaji bulan depan (paling banyak sebesar gaji pokok).
    const bulanIni = kunciBulan(bulanSpreadsheet(meta.title));
    const namaBulan = `${BULAN[+bulanIni.slice(5) - 1]} ${bulanIni.slice(0, 4)}`;
    if (tanggalMasuk > akhirBulanIso(bulanIni)) {
      throw httpError(400, `Tanggal masuk setelah ${namaBulan} — pegawai ini belum bekerja bulan ini; tambahkan di spreadsheet CASHFLOW bulan ia mulai bekerja.`);
    }
    const hariTidakKerja = tanggalMasuk >= `${bulanIni}-01` ? hariKerjaSebelum(tanggalMasuk) : 0;
    const potonganPenuh = hariTidakKerja * TARIF_HARIAN_BERHENTI;
    const potonganMasuk = Math.min(potonganPenuh, gp);
    const gbd = await bacaGbd(id);
    const judul = gbd.nilai[0] || [];
    const ix = {
      nama: kolomIndex(judul, ["PEGAWAI"]), bank: kolomIndex(judul, ["GAJI BANK", "BANK"]), rek: kolomIndex(judul, ["AKUN BANK", "NOMOR REKENING"]),
      gaji: kolomIndex(judul, EDITABLE.gajiPokok), thp: kolomIndex(judul, ["THP"]), jam: kolomIndex(judul, ["JAM LEMBUR"]),
      pot: kolomIndex(judul, EDITABLE.potKetidakhadiran),
    };
    if (potonganMasuk > 0 && ix.pot < 0) throw httpError(500, "Kolom POTONGAN KETIDAKHADIRAN tidak ditemukan di sheet GAJI BULAN DEPAN.");
    if (ix.nama < 0 || ix.bank < 0 || ix.rek < 0 || ix.gaji < 0) throw httpError(500, "Kolom PEGAWAI/GAJI BANK/AKUN BANK/GAJI POKOK tidak ditemukan di sheet GAJI BULAN DEPAN.");
    const akhir = barisAkhirPegawai(gbd);
    for (let i = 1; i < akhir; i++) {
      if (norm((gbd.nilai[i] || [])[ix.nama]) === norm(nama)) throw httpError(409, `Pegawai "${nama}" sudah ada di GAJI BULAN DEPAN (baris ${i + 1}).`);
    }
    const sheetId = await getSheetId(id, SHEET);
    if (sheetId == null) throw httpError(404, `Sheet "${SHEET}" tidak ditemukan.`);
    const baru = akhir + 1; // nomor baris pegawai baru
    const req = [{ insertDimension: { range: { sheetId, dimension: "ROWS", startIndex: akhir, endIndex: akhir + 1 }, inheritFromBefore: true } }];
    for (const c of [ix.thp, ix.jam]) {
      if (c < 0) continue;
      req.push({
        copyPaste: {
          source: { sheetId, startRowIndex: akhir - 1, endRowIndex: akhir, startColumnIndex: c, endColumnIndex: c + 1 },
          destination: { sheetId, startRowIndex: akhir, endRowIndex: akhir + 1, startColumnIndex: c, endColumnIndex: c + 1 },
          pasteType: "PASTE_FORMULA",
        },
      });
    }
    await batchUpdateRequests(id, req);
    await tulisRaw(id, [
      { range: `'${SHEET}'!${colLetter(ix.nama)}${baru}`, values: [[nama]] },
      { range: `'${SHEET}'!${colLetter(ix.bank)}${baru}`, values: [[bankTulis]] },
      { range: `'${SHEET}'!${colLetter(ix.rek)}${baru}`, values: [[rekening]] },
      { range: `'${SHEET}'!${colLetter(ix.gaji)}${baru}`, values: [[gp]] },
    ].concat(potonganMasuk > 0 ? [{ range: `'${SHEET}'!${colLetter(ix.pot)}${baru}`, values: [[potonganMasuk]] }] : []));
    const cm = cfg.getStoredConfig();
    cm.pegawaiMasuk = Object.assign(cm.pegawaiMasuk && typeof cm.pegawaiMasuk === "object" ? cm.pegawaiMasuk : {}, { [norm(nama)]: tanggalMasuk });
    if (bankBaru) {
      cm.bankGaji = Object.assign(cm.bankGaji && typeof cm.bankGaji === "object" ? cm.bankGaji : {}, { [bankBaru.kunci]: { nama: bankBaru.nama, sumber: bankBaru.sumber } });
    }
    cm.pegawaiAgama = Object.assign(cm.pegawaiAgama && typeof cm.pegawaiAgama === "object" ? cm.pegawaiAgama : {}, { [norm(nama)]: agama });
    cfg.saveStoredConfig(cm);

    // Perpanjang rentang "x2:x<akhir>" pada rumus di bawah tabel pegawai (SUMIF TOTAL TRANSFER PER REKENING).
    const bawah = await readRange(id, `'${SHEET}'!A${baru + 1}:Z${baru + 40}`, "FORMULA");
    const ubahRumus = [];
    const pola = new RegExp(`(\\$?[A-Z]{1,2}\\$?)2:(\\$?[A-Z]{1,2}\\$?)${akhir}(?!\\d)`, "g");
    bawah.forEach((row, ri) => (row || []).forEach((f, ci) => {
      const s = teks(f);
      if (!/^=/.test(s)) return;
      const baruF = s.replace(pola, (m0, a, z) => `${a}2:${z}${baru}`);
      if (baruF !== s) ubahRumus.push({ range: `'${SHEET}'!${colLetter(ci)}${baru + 1 + ri}`, values: [[baruF]] });
    }));
    if (ubahRumus.length) await batchWrite(id, ubahRumus);

    // Tindak lanjut — masing-masing berdiri sendiri: kegagalan satu langkah tidak membatalkan yang lain.
    const langkah = [];
    const catatan = [];
    const coba = async (judulLangkah, fn) => {
      try { langkah.push({ ok: true, teks: await fn() }); } catch (e) { langkah.push({ ok: false, teks: `${judulLangkah}: gagal — ${e.message}` }); }
    };
    const subjekKasbon = `Kasbon Gaji ${panggilan}`;
    await coba("Sheet KASBON", async () => {
      const k = await pegawaibaru.tambahBarisKasbon(id, subjekKasbon, baru);
      return `Sheet KASBON: ${k.baru ? `baris ${k.baris} "${subjekKasbon}" ditambahkan` : `baris ${k.baris} "${subjekKasbon}" sudah ada, dipakai`}` +
        (k.rentang.length ? `; rentang IMPORTRANGE ${k.rentang.join(" & ")} diperpanjang` : "") +
        (k.potongan ? `; POTONGAN KASBON (${k.potongan}) = KASBON!C${k.baris}.` : ".");
    });
    await coba("GAJI BULAN INI", async () => {
      const g = await pegawaibaru.tambahKeGajiBulanIni(id, nama);
      pegawaibaru.lupakanCache(id);
      g.catatan.forEach((c) => catatan.push(c));
      if (g.sudahAda) return `GAJI BULAN INI: ${nama} sudah ada — tidak ditambah lagi.`;
      const tetap = Math.abs(g.totalSesudah - g.totalSebelum) < 0.5;
      return `GAJI BULAN INI: ${g.ditambah.join(", ")} dicantumkan di baris ${g.baris.join(", ")} dengan gaji pokok 0 (gajinya mulai dibayar bulan depan)` +
        (tetap ? ` — total gaji bulan ini tetap ${g.totalSebelum.toLocaleString("id-ID")}.` : ".");
    });
    const infoBank = bankBaru || (kustom[bank] ? { nama: kustom[bank].nama, sumber: kustom[bank].sumber } : null);
    if (infoBank) {
      await coba("TOTAL TRANSFER PER REKENING", async () => {
        const hasilTabel = [];
        for (const sh of [SHEET, "GAJI BULAN INI"]) {
          const t = await pegawaibaru.tambahBankKeTabel(id, sh, infoBank.nama, infoBank.sumber);
          if (t.dilewati) catatan.push(t.dilewati);
          else hasilTabel.push(`${sh}!${t.sel}${t.sudahAda ? " (sudah ada)" : ""}`);
        }
        return `${bankBaru ? `Bank baru "${infoBank.nama}" ditambahkan ke pilihan` : `Bank "${infoBank.nama}"`} — gajinya dibayar dari ` +
          `${gaji.SUMBER_LABEL[infoBank.sumber]}; ikut dijumlah di baris ${gaji.SUMBER_LABEL[infoBank.sumber]} tabel TOTAL TRANSFER PER REKENING` +
          `${hasilTabel.length ? ` (${hasilTabel.join(", ")})` : ""}.`;
      });
    }
    if (outlet === "LAINNYA") {
      catatan.push("Outlet \"Lainnya\": gaji pegawai ini tidak dimasukkan ke rumus PROYEKSI BIAYA / KEBUTUHAN AWAL BULAN DEPAN.");
    } else {
      await coba("PROYEKSI BIAYA", async () => {
        const p = await pegawaibaru.tambahKeProyeksi(id, outlet, baru, akhir);
        p.catatan.forEach((c) => catatan.push(c));
        if (!p.sel.length) throw new Error(`tidak ada rumus per pegawai di kolom ${outlet} yang bisa ditambah.`);
        return `PROYEKSI BIAYA ${outlet}: ${p.subjek.join(", ")} (${p.sel.join(", ")}) kini ikut menghitung pegawai ini — KEBUTUHAN AWAL BULAN DEPAN ikut terbarui.`;
      });
    }
    await coba("DAFTAR BIAYA", async () => {
      const d = await daftarbiaya.tambahKeteranganPegawai(panggilan);
      if (d.sudahAda.length) catatan.push(`Keterangan biaya ${d.sudahAda.join(", ")} sudah ada di DAFTAR BIAYA — tidak ditambah lagi. Bila itu milik orang lain, ganti nama panggilannya.`);
      return d.ditambah.length ? `DAFTAR BIAYA (BIAYA & KAS LAUNDRY): ${d.ditambah.join(", ")} ditambahkan.` : "DAFTAR BIAYA: semua keterangan biaya pegawai ini sudah ada.";
    });
    catatan.push("Daftarkan juga pegawai ini di Dashboard Internal (sheet PEGAWAI). Sampai saat itu agama & tanggal masuk dari formulir ini yang dipakai.");

    const data = await load();
    // Kapan THR pegawai ini: langsung terisi bila gajian bulan depan memang bulan THR agamanya.
    const gajian = infoGajian(meta.title);
    const thrNext = gajianThrBerikutnya(agama, { bulan: gajian.bulan, tahun: gajian.tahun });
    const pBaru = data.pegawai.find((x) => x.baris === baru);
    const thr = !thrNext
      ? { ada: false, teks: `Agama ${agama} belum punya aturan THR otomatis.` }
      : !thrNext.label
        ? { ada: true, teks: `THR ${thrNext.jenis}: bulan ${thrNext.jenis} berikutnya belum ada di tabel dashboard.` }
        : data.thr.diisi.includes(nama) || (pBaru && pBaru.thr && thrNext.bulan === gajian.bulan && thrNext.tahun === gajian.tahun)
          ? { ada: true, sekarang: true, gajian: thrNext.label, teks: `THR ${thrNext.jenis} ${(pBaru && pBaru.thr ? pBaru.thr : nominalThr()).toLocaleString("id-ID")} langsung diisi — dibayar bersama gaji ${thrNext.label}.` }
          : { ada: true, sekarang: false, gajian: thrNext.label, teks: `THR ${thrNext.jenis} akan diisi otomatis untuk gajian ${thrNext.label}.` };
    return {
      ok: true,
      ditambah: {
        nama, panggilan, outlet, bank: bankTulis, bankBaru, rekening, gajiPokok: gp, baris: baru, rumusDiperpanjang: ubahRumus.length,
        tanggalMasuk, tanggalMasukTeks: isoKeTeks(tanggalMasuk), sebelumBulan: tanggalMasuk < `${bulanIni}-01`,
        hariTidakKerja, tarif: TARIF_HARIAN_BERHENTI, potongan: potonganMasuk, potonganDibatasi: potonganMasuk < potonganPenuh,
        agama, thr,
      },
      langkah,
      catatan,
      data,
    };
  });
}

/**
 * Aktif / nonaktifkan pegawai. body: { baris, nama, aktif (bool), tanggal "yyyy-mm-dd" (nonaktif),
 *   masaKerja "kurang"|"lebih" (hanya bila TANGGAL KONTRAK AKTIF di sheet PEGAWAI kosong),
 *   terapkan (bool: pegawai sudah NONAKTIF di sheet PEGAWAI, tinggal terapkan aturan gajinya), token }.
 * Aturan nonaktif:
 *   - berhenti sebelum bulan spreadsheet, atau masa kerja belum 1 tahun → GAJI POKOK langsung 0 ("nol");
 *   - selain itu hari kerja s/d tanggal berhenti × Rp50.000 dibayar; selisihnya DITAMBAHKAN ke POTONGAN
 *     KETIDAKHADIRAN ("selisih").
 */
function ubahStatus(body) {
  return eksklusif(async () => {
    const b = body || {};
    const baris = Number(b.baris);
    if (!Number.isInteger(baris) || baris < 2) throw httpError(400, "Baris tidak valid.");
    const aktif = b.aktif === true || b.aktif === "true";
    const terapkan = !aktif && (b.terapkan === true || b.terapkan === "true");
    const { id, meta } = await sumber();
    if (b.token && b.token !== id) throw httpError(409, "Spreadsheet CASHFLOW bulan ini sudah berganti. Data dimuat ulang — silakan ulangi.");
    const gbd = await bacaGbd(id);
    const judul = gbd.nilai[0] || [];
    const iNama = kolomIndex(judul, ["PEGAWAI"]);
    const iGaji = kolomIndex(judul, EDITABLE.gajiPokok);
    const iPot = kolomIndex(judul, EDITABLE.potKetidakhadiran);
    if (iGaji < 0 || iPot < 0) throw httpError(500, "Kolom GAJI POKOK / POTONGAN KETIDAKHADIRAN tidak ditemukan.");
    const row = gbd.nilai[baris - 1] || [];
    const nama = teks(row[iNama]);
    if (!nama || baris > barisAkhirPegawai(gbd) || (b.nama != null && teks(b.nama) !== nama)) {
      throw httpError(409, "Susunan baris GAJI BULAN DEPAN berubah. Data dimuat ulang — silakan ulangi.");
    }
    let peg = null;
    let pegCatatan = null;
    try { peg = await bacaPegawaiInternal(); } catch (e) { pegCatatan = `Sheet PEGAWAI (Dashboard Internal) tidak bisa dibaca/diubah: ${e.message}`; }
    const pi = peg ? peg.get(norm(nama)) : null;
    if (pi && pi.ganda) throw httpError(409, `Nama "${nama}" ada lebih dari sekali di sheet PEGAWAI — ubah statusnya di Dashboard Internal.`);
    const rec = catatanNonaktif();
    const k = norm(nama);
    const bulanIni = kunciBulan(bulanSpreadsheet(meta.title));
    const awalBulan = `${bulanIni}-01`;
    const potSekarang = teks(row[iPot]) === "" ? null : angka(row[iPot]);
    const gajiSekarang = angka(row[iGaji]);
    const selGaji = `'${SHEET}'!${colLetter(iGaji)}${baris}`;
    const selPot = `'${SHEET}'!${colLetter(iPot)}${baris}`;
    const tulisPegawai = async (status, tanggalIso) => {
      if (!pi) return false;
      const data = [{ range: `'PEGAWAI'!${peg.kolom.status}${pi.baris}`, values: [[status]] }];
      if (peg.kolom.berhenti) {
        const t = tanggalIso ? tanggalIso.split("-").reverse().join("/") : "";
        data.push({ range: `'PEGAWAI'!${peg.kolom.berhenti}${pi.baris}`, values: [[t]] });
      }
      await batchWrite(performaId(), data);
      return true;
    };

    let hasil;
    if (!aktif) {
      if (rec[k] && rec[k].spreadsheetId === id) throw httpError(409, `${nama} sudah dinonaktifkan dari dashboard pada ${isoKeTeks(rec[k].tanggal)}.`);
      if (terapkan) {
        if (!pi || pi.status !== "NONAKTIF") throw httpError(409, `${nama} tidak berstatus NONAKTIF di sheet PEGAWAI.`);
        if (rec[k]) throw httpError(409, `${nama} sudah dinonaktifkan dari dashboard pada ${isoKeTeks(rec[k].tanggal)}.`);
      } else if (pi && pi.status !== "AKTIF") {
        throw httpError(409, `${nama} sudah berstatus ${pi.status} di sheet PEGAWAI.`);
      }
      const tanggalPegawai = terapkan ? pi.berhentiIso : "";
      const tanggal = tanggalPegawai || teks(b.tanggal) || hariIniIso();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) throw httpError(400, "Tanggal berhenti tidak valid.");
      if (tanggal > hariIniIso()) throw httpError(400, "Tanggal berhenti tidak boleh setelah hari ini.");
      if (tanggal > akhirBulanIso(bulanIni)) throw httpError(400, `Tanggal berhenti paling lambat akhir ${BULAN[+bulanIni.slice(5) - 1]} ${bulanIni.slice(0, 4)}.`);
      const sebelumBulan = tanggal < awalBulan;
      const mulai = (pi && pi.mulai) || catatanMasuk()[k] || "";
      let kurang = kurangSetahun(mulai, tanggal);
      if (kurang == null && b.masaKerja === "kurang") kurang = true;
      if (kurang == null && b.masaKerja === "lebih") kurang = false;
      if (!sebelumBulan && kurang == null) {
        throw httpError(400, `Masa kerja ${nama} belum diketahui (TANGGAL KONTRAK AKTIF di sheet PEGAWAI kosong) — pilih apakah sudah bekerja 1 tahun atau belum.`);
      }
      const mode = sebelumBulan || kurang ? "nol" : "selisih";
      const hariKerja = sebelumBulan ? 0 : hariKerjaSampai(tanggal);
      let dibayar = 0;
      let selisih = 0;
      let potBaru = potSekarang;
      if (mode === "selisih") {
        dibayar = hariKerja * TARIF_HARIAN_BERHENTI;
        selisih = Math.max(0, gajiSekarang - dibayar);
        potBaru = (potSekarang || 0) + selisih;
        if (selisih) await batchWrite(id, [{ range: selPot, values: [[potBaru]] }]);
      } else if (gajiSekarang) {
        await batchWrite(id, [{ range: selGaji, values: [[0]] }]);
      }
      // Sheet PEGAWAI: NONAKTIF + tanggal berhenti (pada "terapkan" hanya bila tanggalnya masih kosong).
      const diubahPegawai = terapkan && tanggalPegawai ? false : await tulisPegawai("NONAKTIF", tanggal);
      rec[k] = {
        nama, tanggal, bulan: bulanIni, spreadsheetId: id, baris, mode, hariKerja, tarif: TARIF_HARIAN_BERHENTI, gajiPokok: gajiSekarang,
        gajiLama: mode === "nol" ? gajiSekarang : null, potLama: potSekarang, potBaru: selisih ? potBaru : potSekarang, selisih,
        kurangSetahun: kurang, sebelumBulan, mulai: mulai || null, pegawaiDiubah: diubahPegawai, dariPegawai: terapkan,
      };
      simpanCatatanNonaktif(rec);
      hasil = {
        nama, aktif: false, tanggal, tanggalTeks: isoKeTeks(tanggal), mode, hariKerja, dibayar, gajiPokok: gajiSekarang, selisih,
        potLama: potSekarang, potBaru: rec[k].potBaru, kurangSetahun: kurang, sebelumBulan, mulai: mulai || null, mulaiTeks: mulai ? isoKeTeks(mulai) : "",
        pegawaiDiubah: diubahPegawai, terapkan,
      };
    } else {
      const r = rec[k];
      const otom = catatanNolOtomatis();
      const nolOtom = otom[id] && otom[id][k] != null ? otom[id][k] : null;
      if (!pi && !r) throw httpError(409, `${nama} belum terdaftar di sheet PEGAWAI dan tidak pernah dinonaktifkan dari dashboard.`);
      if (pi && pi.status === "AKTIF" && !r) throw httpError(409, `${nama} sudah AKTIF.`);
      const dipulihkan = [];
      const tulis = [];
      const sama = r && r.spreadsheetId === id;
      if (sama && r.selisih && potSekarang === r.potBaru) {
        tulis.push({ range: selPot, values: [[r.potLama == null ? "" : r.potLama]] });
        dipulihkan.push(`potongan ketidakhadiran kembali ${r.potLama == null ? "kosong" : r.potLama.toLocaleString("id-ID")}`);
      } else if (sama && r.selisih) {
        dipulihkan.push(`potongan ketidakhadiran TIDAK dikembalikan (sudah diubah menjadi ${potSekarang == null ? "kosong" : potSekarang.toLocaleString("id-ID")})`);
      }
      const gajiKembali = (sama && r.mode === "nol" && r.gajiLama) || (r && r.dinolkan && r.dinolkan[id]) || nolOtom || 0;
      if (gajiKembali && gajiSekarang === 0) {
        tulis.push({ range: selGaji, values: [[gajiKembali]] });
        dipulihkan.push(`gaji pokok kembali ${gajiKembali.toLocaleString("id-ID")}`);
      } else if (gajiKembali) {
        dipulihkan.push(`gaji pokok TIDAK dikembalikan (sudah diubah menjadi ${gajiSekarang.toLocaleString("id-ID")})`);
      }
      if (tulis.length) await batchWrite(id, tulis);
      const diubahPegawai = await tulisPegawai("AKTIF", "");
      if (r) { delete rec[k]; simpanCatatanNonaktif(rec); }
      if (nolOtom != null) { delete otom[id][k]; simpanNolOtomatis(otom); }
      hasil = { nama, aktif: true, dipulihkan, pegawaiDiubah: diubahPegawai };
    }
    const data = await load();
    return { ok: true, hasil, catatan: pegCatatan ? [pegCatatan] : pi ? [] : [`${nama} belum terdaftar di sheet PEGAWAI (Dashboard Internal) — status hanya dicatat di dashboard ini.`], data };
  });
}

module.exports = {
  load, ubah, aturNominalThr, tambahPegawai, ubahStatus, isiThrOtomatis, infoGajian, prosesThr, hariKerjaSampai, hariKerjaSebelum, kurangSetahun, tglKeIso,
  gajianThrBerikutnya, AGAMA_PILIHAN, normalRekening,
  BULAN_IDUL_FITRI, BULAN_NYEPI, BULAN_WAISAK, BULAN_IMLEK, JENIS_THR, jenisThrAgama, NOMINAL_THR_BAWAAN, TARIF_HARIAN_BERHENTI,
};
