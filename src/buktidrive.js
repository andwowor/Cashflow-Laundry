"use strict";

// Menu "Kelola Bukti EDC & Kas Bank": unggah bukti EDC (folder tahun › bulan, nama file = tanggal) dan
// bukti kas bank (isi folder diganti tiap hari).
//
// Membaca daftar file memakai akun layanan (Pelihat). MENULIS tidak bisa lewat akun layanan: ia tidak
// punya kuota penyimpanan di My Drive dan tidak boleh membuang file milik Andre. Karena itu penulisan
// lewat Apps Script milik Andre (src/buktidrive.gs) yang hanya bekerja di dua folder ini.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const cfg = require("./config");
const { driveClient } = require("./google");

// Folder yang sama dengan yang dibaca robot Settlement QRIS & Input Kas (src/skills/*.md).
const FOLDER_EDC = "1WDQ3oGhyMVHbz-6sbEwiKKCPOrrvmsvA";
const FOLDER_BANK = "1rHmgRTGfTaxdhPpzNbh6OZCBb3uIyD9h";

const FILE_SAMBUNGAN = path.join(cfg.DATA_DIR, "bukti_drive.json"); // {kunci, url}; rahasia, tidak masuk repo
const KODE = path.join(__dirname, "buktidrive.gs");
const MIME_FOLDER = "application/vnd.google-apps.folder";
const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };
const POLA_URL = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;

const galat = (status, pesan, code) => Object.assign(new Error(pesan), { status, code });
const judul = (s) => s[0] + s.slice(1).toLowerCase();

function simpanSambungan(o) {
  cfg.writeJsonFile(FILE_SAMBUNGAN, o);
  fs.chmodSync(FILE_SAMBUNGAN, 0o600);
}
const sambungan = () => cfg.readJsonFile(FILE_SAMBUNGAN, {});
const terhubung = () => !!sambungan().url;

/** Kode Apps Script siap tempel, dengan kunci rahasia milik dashboard ini. */
function kode() {
  const s = sambungan();
  if (!s.kunci) {
    s.kunci = crypto.randomBytes(24).toString("hex");
    simpanSambungan(s);
  }
  return fs.readFileSync(KODE, "utf8")
    .replace("__KUNCI__", s.kunci).replace("__EDC__", FOLDER_EDC).replace("__BANK__", FOLDER_BANK);
}

async function panggil(isi, url = sambungan().url) {
  if (!url) throw galat(409, "Penghubung Google Drive belum dipasang.", "BELUM_TERHUBUNG");
  let teks;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ ...isi, kunci: sambungan().kunci }),
      signal: AbortSignal.timeout(90000),
    });
    teks = await res.text();
  } catch (err) {
    throw galat(502, "Google Drive tidak menjawab. Muat ulang daftar file dulu sebelum mencoba lagi, karena file mungkin sudah tersimpan.");
  }
  let r;
  try {
    r = JSON.parse(teks);
  } catch {
    throw galat(502, "Penghubung Google Drive menolak. Pastikan izinnya sudah diberikan dan \"Who has access\" diisi \"Anyone\" (Siapa saja).");
  }
  if (!r.ok) throw galat(502, "Google Drive: " + (r.error || "gagal"));
  return r;
}

async function sambungkan(url) {
  const u = String(url || "").trim();
  if (!POLA_URL.test(u)) throw galat(400, "Alamatnya harus berawalan https://script.google.com/macros/s/ dan berakhiran /exec.");
  if (!sambungan().kunci) throw galat(400, "Salin kodenya dulu dari langkah 1.");
  const r = await panggil({ aksi: "cek" }, u);
  simpanSambungan({ ...sambungan(), url: u });
  return { edc: r.edc, bank: r.bank };
}

// ---------- Membaca ----------

async function isiFolder(id) {
  const drive = driveClient();
  const files = [];
  let pageToken;
  do {
    const res = await drive.files.list({
      q: `'${id}' in parents and trashed = false`,
      fields: "nextPageToken, files(id,name,mimeType,createdTime)",
      pageSize: 1000, orderBy: "name", pageToken,
    });
    files.push(...(res.data.files || []));
    pageToken = res.data.nextPageToken;
  } while (pageToken);
  return files;
}

const rapi = (f) => ({
  id: f.id, nama: f.name, gambar: /^image\//.test(f.mimeType || ""),
  diunggah: cfg.formatBusinessDateTime(new Date(f.createdTime)),
  hariIni: cfg.formatBusinessDateTime(new Date(f.createdTime)).slice(0, 10) === cfg.todaySheetDate(),
});

/** Hari dari nama file: "1 Januari 2027.png" maupun gaya lama "1 Jan.PNG" → 1. */
function hariDariNama(nama) {
  const m = String(nama).match(/^\s*0?(\d{1,2})(?=[\s._-])/);
  return m ? Number(m[1]) : null;
}

/** Isi folder EDC untuk tahun+bulan (bawaan: bulan berjalan WITA). */
async function edc(tahun, bulan) {
  const kini = cfg.nowInBusinessTz();
  const th = Number(tahun) || kini.year;
  const bl = Number(bulan) || kini.month;
  if (th < 2020 || th > 2100 || !Number.isInteger(th) || !cfg.MONTH_NAMES_ID[bl - 1]) throw galat(400, "Tahun atau bulan tidak dikenal.");
  const folder = (await isiFolder(FOLDER_EDC)).filter((f) => f.mimeType === MIME_FOLDER);
  const folderTahun = folder.find((f) => f.name.trim() === String(th));
  const bulanAda = folderTahun ? (await isiFolder(folderTahun.id)).filter((f) => f.mimeType === MIME_FOLDER) : [];
  const cari = (i) => bulanAda.find((f) => f.name.trim().toUpperCase() === cfg.MONTH_NAMES_ID[i]);
  const tujuan = cari(bl - 1);
  const files = tujuan ? (await isiFolder(tujuan.id)).filter((f) => f.mimeType !== MIME_FOLDER) : [];
  return {
    terhubung: terhubung(), hariIni: cfg.todayIso(), tahunIni: kini.year, bulanIni: kini.month,
    tahun: th, bulan: bl,
    daftarTahun: [...new Set([...folder.map((f) => f.name.trim()).filter((n) => /^\d{4}$/.test(n)).map(Number), kini.year, th])].sort((a, b) => b - a),
    daftarBulan: cfg.MONTH_NAMES_ID.map((nama, i) => ({ n: i + 1, nama, ada: !!cari(i) })),
    // Nama folder apa adanya, supaya penghubung menemukan folder yang sama dan tidak membuat kembar.
    folder: { tahun: folderTahun ? folderTahun.name : String(th), bulan: tujuan ? tujuan.name : cfg.MONTH_NAMES_ID[bl - 1] },
    files: files.map((f) => ({ ...rapi(f), hari: hariDariNama(f.name) })).sort((a, b) => (b.hari || 0) - (a.hari || 0)),
  };
}

async function bank() {
  const files = (await isiFolder(FOLDER_BANK)).filter((f) => f.mimeType !== MIME_FOLDER);
  return { terhubung: terhubung(), files: files.map(rapi) };
}

// ---------- Menulis (lewat penghubung) ----------

function gambar(file) {
  if (!file || !EXT[file.mimetype]) throw galat(400, "Pilih file gambar (PNG/JPG/WebP/GIF).");
  return { mime: file.mimetype, data: file.buffer.toString("base64") };
}

/** ganti = id file bertanggal sama yang sudah dilihat & disetujui untuk diganti. */
async function unggahEdc(file, { tahun, bulan, tanggal, ganti }) {
  const g = gambar(file);
  const m = String(tanggal || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const t = m && new Date(tanggal + "T00:00:00Z");
  if (!t || Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== tanggal) throw galat(400, "Tanggal bukti belum dipilih.");
  if (tanggal > cfg.todayIso()) throw galat(400, "Tanggal bukti tidak boleh setelah hari ini.");
  const hari = Number(m[3]);
  const isi = await edc(tahun, bulan);
  const sama = isi.files.filter((f) => f.hari === hari);
  const setuju = new Set(ganti || []);
  if (sama.some((f) => !setuju.has(f.id))) {
    throw galat(409, `Folder ${isi.folder.bulan} ${isi.tahun} sudah berisi ${sama.map((f) => f.nama).join(", ")}.`, "SUDAH_ADA");
  }
  const nama = `${hari} ${judul(cfg.MONTH_NAMES_ID[Number(m[2]) - 1])} ${m[1]}.${EXT[g.mime]}`;
  const r = await panggil({ aksi: "edc", tahun: isi.folder.tahun, bulan: isi.folder.bulan, nama, ...g, ganti: sama.map((f) => f.id) });
  return { nama: r.nama, folder: `${isi.folder.tahun} › ${isi.folder.bulan}`, diganti: r.diganti, gagal: r.gagal };
}

async function unggahBank(file) {
  const g = gambar(file);
  // multer membaca nama file sebagai latin1
  const asli = Buffer.from(file.originalname || "", "latin1").toString("utf8").replace(/[\\/\x00-\x1f]/g, "_").slice(0, 120);
  const r = await panggil({ aksi: "bank", nama: asli || `bukti.${EXT[g.mime]}`, ...g });
  return { nama: r.nama };
}

/** Hanya membuang file yang tadi tampil di layar; file yang baru masuk sesudahnya tidak ikut. */
async function kosongkanBank(ids) {
  if (!Array.isArray(ids) || !ids.length) throw galat(400, "Folder sudah kosong.");
  const r = await panggil({ aksi: "kosongkan", ids: ids.map(String) });
  return { dibuang: r.dibuang, gagal: r.gagal };
}

module.exports = { kode, sambungkan, edc, bank, unggahEdc, unggahBank, kosongkanBank, FOLDER_EDC, FOLDER_BANK };
