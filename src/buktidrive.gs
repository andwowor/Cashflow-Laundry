// Penghubung Google Drive untuk menu "Kelola Bukti EDC & Kas Bank" di Dashboard Kas Laundry.
// Hanya bekerja di dua folder di bawah ini, dan hanya bila kuncinya cocok. Jangan bagikan kode ini.
const KUNCI = "__KUNCI__";
const FOLDER_EDC = "__EDC__";
const FOLDER_BANK = "__BANK__";

// Jalankan fungsi ini sekali (tombol "Jalankan") untuk memberi izin Google Drive.
function beriIzin() {
  Logger.log("Siap: " + DriveApp.getFolderById(FOLDER_EDC).getName() + " dan " + DriveApp.getFolderById(FOLDER_BANK).getName());
}

function doPost(e) {
  let hasil;
  try {
    const b = JSON.parse(e.postData.contents);
    if (b.kunci !== KUNCI) throw new Error("Kunci tidak cocok. Salin ulang kode dari dashboard.");
    hasil = kerjakan(b);
    hasil.ok = true;
  } catch (err) {
    hasil = { ok: false, error: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(hasil)).setMimeType(ContentService.MimeType.JSON);
}

function kerjakan(b) {
  const edc = DriveApp.getFolderById(FOLDER_EDC);
  const bank = DriveApp.getFolderById(FOLDER_BANK);
  if (b.aksi === "cek") return { edc: edc.getName(), bank: bank.getName() };
  if (b.aksi === "kosongkan") return buang(bank, b.ids);
  if (b.aksi !== "edc" && b.aksi !== "bank") throw new Error("Perintah tidak dikenal.");

  const kunciProses = LockService.getScriptLock();
  kunciProses.waitLock(30000);
  try {
    const tujuan = b.aksi === "bank" ? bank : sub(sub(edc, b.tahun), b.bulan);
    const file = tujuan.createFile(Utilities.newBlob(Utilities.base64Decode(b.data), b.mime, b.nama));
    // File lama baru dibuang setelah penggantinya tersimpan.
    const lama = b.ganti && b.ganti.length ? buang(tujuan, b.ganti) : { dibuang: 0, gagal: [] };
    return { id: file.getId(), nama: file.getName(), diganti: lama.dibuang, gagal: lama.gagal };
  } finally {
    kunciProses.releaseLock();
  }
}

function sub(induk, nama) {
  const ada = induk.getFoldersByName(String(nama));
  return ada.hasNext() ? ada.next() : induk.createFolder(String(nama));
}

// Ke Sampah Google Drive (masih bisa dipulihkan 30 hari), hanya file yang memang ada di folder itu.
function buang(folder, ids) {
  let dibuang = 0;
  const gagal = [];
  const isi = folder.getFiles();
  while (isi.hasNext()) {
    const f = isi.next();
    if (ids.indexOf(f.getId()) < 0) continue;
    try {
      f.setTrashed(true);
      dibuang++;
    } catch (err) {
      gagal.push(f.getName());
    }
  }
  return { dibuang: dibuang, gagal: gagal };
}
