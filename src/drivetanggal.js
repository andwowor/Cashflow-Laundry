"use strict";

// Kapan ISI sebuah file Drive terakhir diunggah (permintaan Andre 30 Des 2026: file lama di folder
// m-banking tidak boleh dipakai Input Kas).
//
// - createdTime  = file pertama kali masuk Drive.
// - File yang ditimpa ("Kelola versi") tetap memakai createdTime lama; unggahan barunya hanya terlihat
//   di revisi terakhir.
// - modifiedTime file TIDAK dipakai: ia ikut berubah saat file sekadar diganti namanya, sehingga
//   file lama bisa tampak baru.

const WITA = 8 * 3600 * 1000;

/** ISO UTC → "2026-12-30" menurut WITA. */
function tanggalWita(iso) {
  const t = Date.parse(iso || "");
  return Number.isFinite(t) ? new Date(t + WITA).toISOString().slice(0, 10) : null;
}

/** Waktu unggahan terakhir (ISO). Revisi yang tidak bisa dibaca → createdTime (paling hati-hati). */
async function waktuUnggah(drive, file, tanggalKerja) {
  const dibuat = file.createdTime || null;
  if (tanggalWita(dibuat) === tanggalKerja) return dibuat;
  let akhir = dibuat;
  try {
    let pageToken;
    do {
      const res = await drive.revisions.list({
        fileId: file.id, pageSize: 1000, pageToken, fields: "nextPageToken, revisions(modifiedTime)",
      });
      for (const r of res.data.revisions || []) {
        if (Date.parse(r.modifiedTime) > (Date.parse(akhir) || 0)) akhir = r.modifiedTime;
      }
      pageToken = res.data.nextPageToken;
    } while (pageToken);
  } catch {
    /* tanpa akses revisi: pakai createdTime */
  }
  return akhir;
}

/** {terkini, diunggah (ISO), tanggal} untuk satu file terhadap tanggal kerja "YYYY-MM-DD". */
async function periksa(drive, file, tanggalKerja) {
  const diunggah = await waktuUnggah(drive, file, tanggalKerja);
  const tanggal = tanggalWita(diunggah);
  return { terkini: !!tanggal && tanggal === tanggalKerja, diunggah, tanggal };
}

module.exports = { periksa, tanggalWita };
