"use strict";

const path = require("path");
const cfg = require("./config");
const kas = require("./kas");
const sync = require("./sync");
const { readRange, resolveCashflowSpreadsheetId } = require("./sheets");

// Draf Input Kas: angka hasil "Cek saja" malam hari disimpan bersama TANGGAL KERJA dan
// ID spreadsheet bulan itu, lalu baru ditulis setelah Andre menyetujui. Dengan begitu
// persetujuan besok paginya tetap tercatat di tanggal pengecekan, juga saat ganti bulan.

const FILE = path.join(cfg.DATA_DIR, "kas_draf.json");
const SIMPAN_HARI = 14;
const JENIS = {
  bank: { judul: "Kas Bank (m-banking)", kunci: ["BCA", "BRI", "BNI", "MANDIRI"] },
  "aplikasi-outlet": { judul: "Kas Aplikasi Outlet", kunci: ["MAUMBI", "PERKAMIL"] },
  "bank-aplikasi": { judul: "Kas Bank di Aplikasi", kunci: ["BCA", "BRI", "BNI", "MANDIRI"] },
  "belum-settlement": { judul: "Belum Settlement", kunci: ["TOTAL"] },
};

const calon = new Map(); // "runId|jenis" → hasil Analisis terakhir proses robot itu

function galat(pesan, status = 400) {
  const e = new Error(pesan);
  e.status = status;
  return e;
}

const muat = () => {
  const d = cfg.readJsonFile(FILE, {});
  return d && d.draf && typeof d.draf === "object" ? d.draf : {};
};

function tulis(draf) {
  const batas = cfg.isoGeser(cfg.todayIso(), -SIMPAN_HARI);
  for (const t of Object.keys(draf)) if (t < batas) delete draf[t];
  cfg.writeJsonFile(FILE, { draf });
}

/** Ingat hasil Analisis robot (belum menjadi draf). */
function ingatAnalisis(runId, jenis, items) {
  for (const k of calon.keys()) if (!k.startsWith(runId + "|")) calon.delete(k);
  calon.set(`${runId}|${jenis}`, items);
}

/** Robot menyatakan pratinjau satu bagian cocok → angkanya (dari server) jadi draf. */
function catat({ runId, tanggal, cashflowId }, jenis) {
  const def = JENIS[jenis];
  if (!def) throw galat(`Jenis tidak dikenal: ${jenis}`);
  const items = calon.get(`${runId}|${jenis}`);
  if (!items) throw galat("Belum ada hasil Analisis untuk bagian ini pada proses ini.");
  const kunci = items.map((i) => i.key).sort().join(",");
  if (kunci !== def.kunci.slice().sort().join(",") || items.some((i) => !Number.isFinite(Number(i.nominal)))) {
    throw galat(`Hasil Analisis tidak lengkap (terbaca: ${kunci || "kosong"}; seharusnya: ${def.kunci.join(", ")}). Jangan dijadikan draf.`);
  }
  if (jenis !== "bank" && !cashflowId) throw galat("Spreadsheet CASHFLOW bulan tanggal kerja tidak ditemukan.");
  const draf = muat();
  const d = draf[tanggal] || { bagian: {} };
  if (cashflowId) d.cashflowId = cashflowId;
  d.bagian[jenis] = {
    items: items.map((i) => ({ key: i.key, label: i.label, nominal: Number(i.nominal) })),
    dicek: new Date().toISOString(),
    disimpan: null,
  };
  draf[tanggal] = d;
  tulis(draf);
  return d.bagian[jenis];
}

/**
 * Waktu bagian ini disimpan lewat jalur lain (menu/robot Input Kas) SESUDAH draf dibuat, pada tanggal kerja yang sama.
 * Angka di spreadsheet lebih baru, jadi drafnya tidak boleh menimpa.
 */
function digantikan(tanggal, jenis, b) {
  const u = cfg.getUpload(jenis);
  if (!b || b.disimpan || !u || !(u.iso > b.dicek)) return null;
  return u.tanggalKerja === cfg.isoToSheetDate(tanggal) ? u.iso : null;
}

/** Draf untuk ditampilkan, terbaru dulu. */
function daftar() {
  const waktu = (iso) => (iso ? `${cfg.formatBusinessDateTime(new Date(iso))} ${cfg.tzLabel()}` : null);
  return Object.entries(muat())
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([tanggal, d]) => {
      const bagian = Object.keys(JENIS).map((jenis) => {
        const b = d.bagian[jenis];
        const lain = digantikan(tanggal, jenis, b);
        if (lain) return { jenis, judul: JENIS[jenis].judul, items: null, dicek: null, dicekIso: null, disimpan: waktu(lain), lain: true };
        return { jenis, judul: JENIS[jenis].judul, items: b ? b.items : null, dicek: b ? waktu(b.dicek) : null, dicekIso: b ? b.dicek : null, disimpan: b ? waktu(b.disimpan) : null };
      });
      return {
        tanggal,
        bagian,
        siap: bagian.filter((b) => b.items && !b.disimpan).length,
        lengkap: bagian.every((b) => b.disimpan),
        updateHarian: waktu(d.updateHarian),
      };
    });
}

const SERIAL_NOL = Date.UTC(1899, 11, 30);
/** Tanggal sel (serial atau dd/mm/yyyy) → yyyy-mm-dd; "" bila kosong/tidak terbaca. */
function selKeIso(v) {
  if (typeof v === "number") return new Date(SERIAL_NOL + Math.floor(v + 1e-9) * 86400000).toISOString().slice(0, 10);
  const m = String(v == null ? "" : v).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : "";
}

/** Tanggal yang sekarang tertera di sel tujuan satu bagian. */
async function tanggalTujuan(jenis, cashflowId) {
  const t = kas.TARGETS[jenis];
  const baris = Object.values(t.rows);
  const id = t.spreadsheet === "biaya-kas" ? cfg.BIAYA_KAS_SPREADSHEET_ID : cashflowId;
  const rows = await readRange(id, `'${t.sheet}'!C${Math.min(...baris)}:C${Math.max(...baris)}`, "UNFORMATTED_VALUE");
  return rows.map((r) => selKeIso(r && r[0]));
}

let sibuk = false;
async function sendiri(fn) {
  if (sibuk) throw galat("Draf kas sedang disimpan. Tunggu sebentar.", 409);
  sibuk = true;
  try {
    return await fn();
  } finally {
    sibuk = false;
  }
}

function ambil(tanggal) {
  const d = muat()[String(tanggal || "")];
  if (!d) throw galat("Draf kas untuk tanggal itu tidak ada.", 404);
  return d;
}

/** Tulis semua bagian draf yang belum disimpan, memakai tanggal kerjanya. */
function simpan(tanggal) {
  return sendiri(async () => {
    const d = ambil(tanggal);
    const hasil = [];
    for (const jenis of Object.keys(JENIS)) {
      const b = d.bagian[jenis];
      if (!b || b.disimpan || digantikan(tanggal, jenis, b)) continue;
      const judul = JENIS[jenis].judul;
      try {
        const lebihBaru = (await tanggalTujuan(jenis, d.cashflowId)).filter((t) => t > tanggal).sort().pop();
        if (lebihBaru) {
          hasil.push({ jenis, judul, ok: false, pesan: `Dilewati: di spreadsheet sudah ada data tanggal ${cfg.isoToSheetDate(lebihBaru)}.` });
          continue;
        }
        const r = await kas.submit(jenis, b.items, { tanggal, cashflowId: d.cashflowId });
        const draf = muat();
        draf[tanggal].bagian[jenis].disimpan = new Date().toISOString();
        tulis(draf);
        hasil.push({ jenis, judul, ok: true, written: r.written });
      } catch (e) {
        hasil.push({ jenis, judul, ok: false, pesan: e.message });
      }
    }
    if (!hasil.length) throw galat("Semua bagian draf ini sudah disimpan.", 409);
    return { ok: true, tanggal: cfg.isoToSheetDate(tanggal), hasil };
  });
}

/** Judul bagian kas yang belum tersimpan untuk tanggal itu, lewat jalur mana pun (menu, robot, atau draf). */
function belumTersimpan(tanggal) {
  const d = muat()[tanggal] || { bagian: {} };
  return Object.keys(JENIS)
    .filter((j) => {
      const b = d.bagian[j];
      if (b) return !(b.disimpan || digantikan(tanggal, j, b));
      const u = cfg.getUpload(j);
      return !(u && u.tanggalKerja === cfg.isoToSheetDate(tanggal));
    })
    .map((j) => JENIS[j].judul);
}

/** Spreadsheet CASHFLOW milik tanggal itu: dari draf, atau bulan berjalan bila bulannya sama. */
async function cashflowTanggal(tanggal) {
  const d = muat()[tanggal];
  if (d && d.cashflowId) return d.cashflowId;
  if (tanggal.slice(0, 7) !== cfg.todayIso().slice(0, 7)) throw galat("Spreadsheet CASHFLOW bulan tanggal itu tidak diketahui. Update Harian dibatalkan.", 409);
  return (await resolveCashflowSpreadsheetId()).id;
}

/** "Update Harian" untuk satu tanggal kerja: kolom REKAP dan tanggal sel mengikuti tanggal itu, bukan hari ini. */
function updateHarian(tanggal, opsi) {
  return sendiri(async () => {
    const belum = belumTersimpan(tanggal);
    if (belum.length) throw galat(`Input Kas tanggal ${cfg.isoToSheetDate(tanggal)} belum tersimpan lengkap (${belum.join(", ")}). Lengkapi dulu di menu Input Kas, lalu ulangi Update Harian.`, 409);
    const cashflowId = await cashflowTanggal(tanggal);
    // Sel hanya memuat angka terakhir: bila sudah diganti tanggal lain, jangan disalin ke kolom tanggal ini.
    for (const jenis of Object.keys(JENIS)) {
      if ((await tanggalTujuan(jenis, cashflowId)).some((t) => t !== tanggal)) {
        throw galat(`${JENIS[jenis].judul} di spreadsheet bukan lagi data tanggal ${cfg.isoToSheetDate(tanggal)}. Update Harian dibatalkan.`, 409);
      }
    }
    const r = await sync.runDailySync({
      depositMaumbi: !!opsi.depositMaumbi,
      depositPerkamil: !!opsi.depositPerkamil,
      tanggal,
      cashflowId,
    });
    const draf = muat();
    if (draf[tanggal]) {
      draf[tanggal].updateHarian = new Date().toISOString();
      tulis(draf);
    }
    return r;
  });
}

module.exports = { JENIS, ingatAnalisis, catat, daftar, simpan, updateHarian, belumTersimpan };
