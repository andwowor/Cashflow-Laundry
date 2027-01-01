"use strict";

require("dotenv").config();

const express = require("express");
const fs = require("fs");
const multer = require("multer");
const path = require("path");

const cfg = require("./src/config");
const { readRange, resolveCashflowSpreadsheetId, setCashflowOverride, getSheetTitles } = require("./src/sheets");
const { serviceAccountEmail } = require("./src/google");
const { runDailySync, inspectRekapBlocks } = require("./src/sync");
const biaya = require("./src/biaya");
const itembiaya = require("./src/itembiaya");
const kas = require("./src/kas");
const qris = require("./src/qris");
const qrisbank = require("./src/qrisbank");
const monbiaya = require("./src/monbiaya");
const proyeksi = require("./src/proyeksi");
const kassewa = require("./src/kassewa");
const gaji = require("./src/gaji");
const kasbon = require("./src/kasbon");
const gajidepan = require("./src/gajidepan");
const proyeksiupload = require("./src/proyeksiupload");
const moninput = require("./src/moninput");
const riwayat = require("./src/riwayat");
const daftarbiaya = require("./src/daftarbiaya");
const deposit = require("./src/deposit");
const aliran = require("./src/aliran");
const setoran = require("./src/setoran");
const transaksi = require("./src/transaksi");
const tunnel = require("./src/tunnel");
const receipt = require("./src/receipt");
const appupdate = require("./src/appupdate");
const konfirmasi = require("./src/konfirmasi");
const smartlinkakun = require("./src/smartlinkakun");
const robotjobs = require("./src/robotjobs");
const transaksiharian = require("./src/transaksiharian");
const { MODEL } = require("./src/claude");
const auth = require("./src/auth");
const loginlimit = require("./src/loginlimit");
const modecek = require("./src/modecek");
const kasdraf = require("./src/kasdraf");
const agentharian = require("./src/agentharian");
const buktidrive = require("./src/buktidrive");

const app = express();
app.set("trust proxy", 1); // hormati X-Forwarded-Proto di belakang proxy hosting (Render dsb.)
app.use(express.json({ limit: "2mb" }));

// ---------- Autentikasi (sebelum route lain) ----------

app.get("/login", (req, res) => res.sendFile(path.join(__dirname, "public", "login.html")));

app.post("/api/login", (req, res) => {
  const { username, password } = req.body || {};
  if (!auth.isConfigured()) {
    return res.status(503).json({
      ok: false,
      error: "Login belum dikonfigurasi. Set DASHBOARD_PASSWORD di environment/.env lalu restart.",
    });
  }
  const tahan = loginlimit.sisaMenit(req.ip);
  if (tahan) {
    return res.status(429).json({
      ok: false,
      error: `Terlalu banyak percobaan login yang salah. Coba lagi ${tahan} menit lagi.`,
    });
  }
  if (!auth.checkCredentials(username, password)) {
    loginlimit.catatGagal(req.ip);
    return res.status(401).json({ ok: false, error: "Username atau password salah." });
  }
  loginlimit.hapus(req.ip);
  auth.setAuthCookie(req, res);
  res.json({ ok: true });
});

app.post("/api/logout", (req, res) => {
  auth.clearAuthCookie(res);
  res.json({ ok: true });
});

// Logo bisa diakses tanpa login (dipakai di halaman login & dashboard).
// Salin file logo ke public/logo.jpeg. Bila belum ada → 404 (tampilan jatuh ke ikon ◍).
app.get("/logo.jpeg", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "logo.jpeg"), (err) => {
    if (err && !res.headersSent) res.status(404).end();
  });
});

// Aset PWA (installable lewat Chrome) — dapat diakses tanpa login.
const sendPublic = (file, type) => (req, res) => {
  if (type) res.type(type);
  res.sendFile(path.join(__dirname, "public", file), (err) => {
    if (err && !res.headersSent) res.status(404).end();
  });
};
app.get("/manifest.webmanifest", sendPublic("manifest.webmanifest", "application/manifest+json"));
app.get("/sw.js", sendPublic("sw.js", "application/javascript"));
app.get("/icon.svg", sendPublic("icon.svg", "image/svg+xml"));
app.get("/icon-maskable.svg", sendPublic("icon-maskable.svg", "image/svg+xml"));

// Semua route di bawah ini wajib login.
app.use(auth.requireAuth);
// Mode cek saja: tolak semua penulisan (server uji & tab robot saat "Cek saja").
app.use(modecek.penjaga);

// Sajikan index.html dengan penanda versi pada app.js & styles.css. Begitu
// aplikasi diperbarui, alamat berkasnya ikut berubah sehingga browser otomatis
// memuat versi terbaru — tidak perlu lagi "hard refresh" manual.
// Didaftarkan SEBELUM express.static agar tidak keduluan melayani "/".
const INDEX_FILE = path.join(__dirname, "public", "index.html");
app.get(["/", "/index.html"], (req, res) => {
  appupdate
    .assetVersion()
    .then((v) =>
      fs.promises.readFile(INDEX_FILE, "utf8").then((html) => {
        res
          .type("html")
          .set("Cache-Control", "no-store")
          .send(
            html
              .replace('href="styles.css"', `href="styles.css?v=${v}"`)
              .replace('href="mobile.css"', `href="mobile.css?v=${v}"`)
              .replace('src="app.js"', `src="app.js?v=${v}"`)
              .replace('src="mobile.js"', `src="mobile.js?v=${v}"`)
          );
      })
    )
    .catch(() => res.sendFile(INDEX_FILE)); // cadangan: sajikan apa adanya
});

app.use(express.static(path.join(__dirname, "public")));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 30 },
  fileFilter: (req, file, cb) => {
    const ok = ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.mimetype);
    cb(ok ? null : new Error("Format gambar harus PNG/JPEG/WebP/GIF."), ok);
  },
});

// Upload dokumen (xlsx/xls/csv) untuk import data transaksi.
const uploadDoc = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
});

const wrap = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((err) => {
    console.error(err);
    res.status(500).json({ ok: false, error: err.message || String(err) });
  });

// ---------- Status & pengaturan ----------

app.get("/api/status", wrap(async (req, res) => {
  const email = await serviceAccountEmail();
  let cashflow = null;
  let cashflowError = null;
  try {
    const resolved = await resolveCashflowSpreadsheetId();
    const meta = await getSheetTitles(resolved.id);
    cashflow = { ...resolved, title: meta.title };
  } catch (e) {
    cashflowError = e.message;
  }
  res.json({
    ok: true,
    model: MODEL,
    timezone: cfg.TIMEZONE,
    today: cfg.todaySheetDate(),
    monthKey: cfg.currentMonthKey(),
    serviceAccountEmail: email,
    biayaKasSpreadsheetId: cfg.BIAYA_KAS_SPREADSHEET_ID,
    cashflow,
    cashflowError,
    uploads: cfg.getUploads(),
    modeCekSaja: modecek.aktif(),
  });
}));

app.post("/api/config/cashflow", wrap(async (req, res) => {
  const id = cfg.parseSpreadsheetId(req.body && req.body.link);
  if (!id) return res.status(400).json({ ok: false, error: "Link/ID spreadsheet tidak valid." });
  const meta = await getSheetTitles(id); // verifikasi akses sebelum disimpan
  setCashflowOverride(id);
  res.json({ ok: true, id, title: meta.title, monthKey: cfg.currentMonthKey() });
}));

// ---------- Monitoring ----------

app.get("/api/dashboard", wrap(async (req, res) => {
  const kasRows = await readRange(cfg.BIAYA_KAS_SPREADSHEET_ID, `'KAS'!A1:D15`);
  let ilhRows = [];
  let pendapatanRows = [];
  let kontrolRows = [];
  let cashflowError = null;
  try {
    const cashflow = await resolveCashflowSpreadsheetId();
    ilhRows = await readRange(cashflow.id, `'INPUT LAPORAN HARIAN'!A1:C25`);
    pendapatanRows = await readRange(cashflow.id, `'MONITORING PENDAPATAN'!A1:C9`);
    kontrolRows = await readRange(cashflow.id, `'KONTROL KAS'!A1:B33`);
  } catch (e) {
    cashflowError = e.message;
  }
  res.json({
    ok: true,
    kas: kasRows,
    laporanHarian: ilhRows,
    pendapatan: pendapatanRows,
    kontrolKas: kontrolRows,
    cashflowError,
    today: cfg.todaySheetDate(),
    lastSync: cfg.getLastSync(),
  });
}));

// ---------- Tombol update harian ----------

app.post("/api/sync", wrap(async (req, res) => {
  const body = req.body || {};
  const result = await runDailySync({
    depositMaumbi: !!body.depositMaumbi,
    depositPerkamil: !!body.depositPerkamil,
  });
  res.json(result);
}));

// Total sisa saldo deposit per outlet (untuk dialog konfirmasi setor ke bank).
app.get("/api/deposit/outlet-totals", wrap(async (req, res) => {
  res.json({ ok: true, totals: await deposit.outletTotals() });
}));

// ---------- Diagnostik baris blok bulan pada sheet REKAP ----------

app.get("/api/rekap/blocks", wrap(async (req, res) => {
  res.json(await inspectRekapBlocks());
}));

// ---------- Input biaya ----------

app.get("/api/biaya/options", wrap(async (req, res) => {
  res.json({ ok: true, ...(await biaya.getOptions()) });
}));

// Pilihan ITEM BIAYA & SUB ITEM BIAYA (dropdown kolom I/J) + saran per keterangan.
app.get("/api/biaya/item-options", wrap(async (req, res) => {
  res.json(await itembiaya.getItemOptions());
}));

app.get("/api/biaya/history", wrap(async (req, res) => {
  res.json({ ok: true, history: await biaya.getHistory(30) });
}));

app.post("/api/biaya/analyze", upload.array("files", 30), wrap(async (req, res) => {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ ok: false, error: "Upload minimal satu screenshot/bukti transfer." });
  }
  const entries = await biaya.analyze(req.files);
  res.json({ ok: true, entries, fileCount: req.files.length });
}));

app.post("/api/biaya/submit", wrap(async (req, res) => {
  const { rows, aiSuggestions } = req.body || {};
  res.json(await biaya.submit(rows, aiSuggestions));
}));

// ---------- Input kas (bank, aplikasi outlet, bank aplikasi, belum settlement) ----------

app.post("/api/kas/analyze", upload.array("files", 10), wrap(async (req, res) => {
  const jenis = req.body && req.body.jenis;
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ ok: false, error: "Upload minimal satu screenshot." });
  }
  const items = await kas.analyze(jenis, req.files);
  if (req.auth && req.auth.ro && req.auth.run) kasdraf.ingatAnalisis(req.auth.run, jenis, items);
  res.json({ ok: true, jenis, items });
}));

app.post("/api/kas/submit", wrap(async (req, res) => {
  const { jenis, items } = req.body || {};
  res.json(await kas.submit(jenis, items));
}));

// Draf kas dari "Cek saja": ditulis dengan tanggal pengecekannya, bukan tanggal persetujuan.
const drafErr = (res, err) => {
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ ok: false, error: err.message || String(err) });
};

app.get("/api/kas/draf", wrap(async (req, res) => {
  res.json({ ok: true, draf: kasdraf.daftar() });
}));

app.post("/api/kas/draf/simpan", (req, res) =>
  kasdraf.simpan((req.body || {}).tanggal).then((r) => res.json(r), (e) => drafErr(res, e)));

app.post("/api/kas/draf/update-harian", (req, res) => {
  const b = req.body || {};
  return kasdraf.updateHarian(b.tanggal, b).then((r) => res.json(r), (e) => drafErr(res, e));
});

// ---------- Input pendapatan EDC harian (sheet INPUT QRIS) ----------

app.post("/api/qris/analyze", upload.array("files", 10), wrap(async (req, res) => {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ ok: false, error: "Upload minimal satu screenshot." });
  }
  res.json({ ok: true, entries: await qris.analyze(req.files) });
}));

app.post("/api/qris/submit", wrap(async (req, res) => {
  res.json(await qris.submit((req.body || {}).rows));
}));

// ---------- Input transfer masuk dana EDC (sheet DATA QRIS) ----------

app.post("/api/qrisbank/analyze", upload.array("files", 10), wrap(async (req, res) => {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ ok: false, error: "Upload minimal satu screenshot." });
  }
  res.json({ ok: true, ...(await qrisbank.analyze(req.files)) });
}));

app.post("/api/qrisbank/submit", wrap(async (req, res) => {
  res.json(await qrisbank.submit((req.body || {}).entries));
}));

// ---------- Gaji Bulan Ini (sheet GAJI BULAN INI + KONTROL KAS, CASHFLOW bulan berjalan) ----------

app.get("/api/kasbon", async (req, res) => {
  try {
    res.json(await kasbon.load());
  } catch (err) {
    if (!err.status) console.error(err);
    res.status(err.status || 500).json({ ok: false, error: err.message || String(err) });
  }
});

app.post("/api/kasbon/cicilan", async (req, res) => {
  try {
    res.json(await kasbon.aturCicilan(req.body || {}));
  } catch (err) {
    if (!err.status) console.error(err);
    res.status(err.status || 500).json({ ok: false, error: err.message || String(err), data: err.data || null });
  }
});

app.get("/api/gaji-depan", async (req, res) => {
  try {
    res.json(await gajidepan.load());
  } catch (err) {
    if (!err.status) console.error(err);
    res.status(err.status || 500).json({ ok: false, error: err.message || String(err) });
  }
});

app.post("/api/gaji-depan/ubah", async (req, res) => {
  try {
    res.json(await gajidepan.ubah(req.body || {}));
  } catch (err) {
    if (!err.status) console.error(err);
    res.status(err.status || 500).json({ ok: false, error: err.message || String(err) });
  }
});

for (const [rute, fn] of [["/api/gaji-depan/pegawai", "tambahPegawai"], ["/api/gaji-depan/status", "ubahStatus"]]) {
  app.post(rute, async (req, res) => {
    try {
      res.json(await gajidepan[fn](req.body || {}));
    } catch (err) {
      if (!err.status) console.error(err);
      res.status(err.status || 500).json({ ok: false, error: err.message || String(err) });
    }
  });
}

app.post("/api/gaji-depan/thr", async (req, res) => {
  try {
    res.json(await gajidepan.aturNominalThr(req.body || {}));
  } catch (err) {
    if (!err.status) console.error(err);
    res.status(err.status || 500).json({ ok: false, error: err.message || String(err) });
  }
});

// THR otomatis di GAJI BULAN DEPAN: dicek 2 menit setelah server hidup lalu tiap 6 jam (hanya mengisi sel kosong);
// sekaligus gaji pokok 0 untuk pegawai berhenti dan sinkron pegawai baru bulan lalu ke GAJI BULAN INI.
function jalankanThrOtomatis() {
  gajidepan
    .isiThrOtomatis()
    .then((r) => {
      if (r.diisi.length || r.diperbarui.length) {
        console.log(`[THR otomatis] gajian ${r.gajian}: diisi ${r.diisi.join(", ") || "-"}; diperbarui ${r.diperbarui.join(", ") || "-"}`);
      }
      (r.dinolkan || []).forEach((t) => console.log(`[Gaji bulan depan] ${t}`));
    })
    .catch((e) => console.error("[THR otomatis] gagal:", e.message));
  // Pegawai baru bulan lalu → GAJI BULAN INI (juga dicek saat menu Gaji Bulan Ini dibuka).
  require("./src/sheets")
    .resolveCashflowSpreadsheetId()
    .then(({ id }) => require("./src/pegawaibaru").sinkronGajiBulanIni(id, { paksa: true }))
    .then((s) => { if (s.ditambah.length) console.log(`[Gaji bulan ini] pegawai baru ditambahkan: ${s.ditambah.join(", ")}`); })
    .catch((e) => console.error("[Gaji bulan ini] sinkron gagal:", e.message));
}
if (!process.env.MATIKAN_JADWAL_THR && !modecek.aktif()) {
  setTimeout(jalankanThrOtomatis, 2 * 60 * 1000).unref();
  setInterval(jalankanThrOtomatis, 6 * 60 * 60 * 1000).unref();
}

app.get("/api/gaji", async (req, res) => {
  try {
    res.json(await gaji.load());
  } catch (err) {
    if (!err.status) console.error(err);
    res.status(err.status || 500).json({ ok: false, error: err.message || String(err) });
  }
});

// ---------- Kas Sewa Gedung (sheet KAS SEWA GEDUNG, CASHFLOW bulan berjalan) ----------

const ksErr = (res, err) => {
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ ok: false, error: err.message || String(err), data: err.data || null });
};

app.get("/api/kassewa", async (req, res) => {
  try {
    res.json(await kassewa.load());
  } catch (err) {
    ksErr(res, err);
  }
});

app.post("/api/kassewa/simpan", async (req, res) => {
  try {
    res.json(await kassewa.simpan(req.body || {}));
  } catch (err) {
    ksErr(res, err);
  }
});

app.post("/api/kassewa/batalkan", async (req, res) => {
  try {
    res.json(await kassewa.batalkan(req.body || {}));
  } catch (err) {
    ksErr(res, err);
  }
});

// ---------- Proyeksi Biaya (sheet PROYEKSI BIAYA, CASHFLOW bulan berjalan) ----------

app.get("/api/proyeksi", wrap(async (req, res) => {
  res.json({ ok: true, ...(await proyeksi.load()) });
}));

app.post("/api/proyeksi/simpan", async (req, res) => {
  try {
    res.json(await proyeksi.save(req.body || {}));
  } catch (err) {
    if (!err.status) console.error(err);
    res.status(err.status || 500).json({ ok: false, error: err.message || String(err), data: err.data || null });
  }
});

// ---------- Monitoring biaya (sheet BIAYA) ----------

app.get("/api/monbiaya/list", wrap(async (req, res) => {
  // ?refresh=1 -> paksa baca ulang daftar foto receipt dari Drive (lewati cache).
  if (req.query.refresh) await receipt.loadIndex(true);
  res.json({ ok: true, ...(await monbiaya.list()) });
}));

// Gambar receipt (foto bukti) dari Drive. HANYA file yang terdaftar di indeks
// receipt yang boleh dibuka — supaya endpoint ini tidak bisa dipakai mengambil
// file Drive sembarangan milik service account.
app.get("/api/receipt/:fileId", wrap(async (req, res) => {
  const meta = await receipt.getById(req.params.fileId);
  if (!meta) return res.status(404).json({ ok: false, error: "Receipt tidak ditemukan." });
  const stream = await receipt.openStream(meta.id);
  res.setHeader("Content-Type", meta.mimeType || "image/jpeg");
  res.setHeader("Cache-Control", "private, max-age=300");
  stream.on("error", () => {
    if (res.headersSent) res.end();
    else res.status(502).json({ ok: false, error: "Gagal mengambil foto dari Drive." });
  });
  stream.pipe(res);
}));

app.post("/api/monbiaya/status", wrap(async (req, res) => {
  const { row, field, value } = req.body || {};
  res.json(await monbiaya.setStatus(Number(row), field, value));
}));

app.post("/api/monbiaya/export", wrap(async (req, res) => {
  res.json(await monbiaya.exportRows((req.body || {}).rows || []));
}));

app.post("/api/monbiaya/unhide", wrap(async (req, res) => {
  res.json(monbiaya.restore((req.body || {}).nomors || []));
}));

app.post("/api/monbiaya/hide", wrap(async (req, res) => {
  res.json(monbiaya.hide((req.body || {}).nomors || []));
}));

// ---------- Monitoring biaya BELUM INPUT (sheet INPUT PENGGUNAAN BIAYA, CASHFLOW) ----------

app.get("/api/moninput/list", wrap(async (req, res) => {
  res.json({ ok: true, ...(await moninput.list()) });
}));

app.post("/api/moninput/status", wrap(async (req, res) => {
  const { row, value } = req.body || {};
  res.json(await moninput.setStatus(Number(row), value));
}));

app.post("/api/moninput/edit", wrap(async (req, res) => {
  const { row, keterangan, nominal, tanggalIso, sumberDana } = req.body || {};
  res.json(await moninput.saveEdit(Number(row), { keterangan, nominal, tanggalIso, sumberDana }));
}));

app.post("/api/moninput/hide", wrap(async (req, res) => {
  res.json(await moninput.hide((req.body || {}).rows || []));
}));

app.post("/api/moninput/unhide", wrap(async (req, res) => {
  res.json(await moninput.restore((req.body || {}).rows || []));
}));

// ---------- Riwayat biaya per bulan (sheet INPUT PENGGUNAAN BIAYA) ----------

app.get("/api/riwayat-biaya", wrap(async (req, res) => {
  const year = Number(req.query.year);
  const month = Number(req.query.month);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return res.status(400).json({ ok: false, error: "Bulan/tahun tidak valid." });
  }
  res.json({ ok: true, ...(await riwayat.list(year, month)) });
}));

// ---------- Input subjek biaya baru (sheet DAFTAR BIAYA, BIAYA & KAS) ----------

app.get("/api/daftarbiaya/options", wrap(async (req, res) => {
  res.json({ ok: true, ...(await daftarbiaya.options()) });
}));

app.post("/api/daftarbiaya/submit", wrap(async (req, res) => {
  res.json(await daftarbiaya.submit(req.body || {}));
}));

// ---------- Aliran kas per outlet (sheet REKAP KAS DAN TRANSAKSI) ----------

app.get("/api/aliran", wrap(async (req, res) => {
  const outlet = String(req.query.outlet || "");
  const year = Number(req.query.year);
  const month = Number(req.query.month);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return res.status(400).json({ ok: false, error: "Bulan/tahun tidak valid." });
  }
  res.json(await aliran.list(outlet, year, month));
}));

app.post("/api/aliran/note", wrap(async (req, res) => {
  const { outlet, year, month, day, text } = req.body || {};
  res.json(aliran.setNote(String(outlet || ""), Number(year), Number(month), Number(day), text));
}));

// ---------- Deposit pelanggan (sheet DEPOSIT, BIAYA & KAS) ----------

app.get("/api/deposit/summary", wrap(async (req, res) => {
  res.json({ ok: true, ...(await deposit.summary()) });
}));

app.post("/api/deposit/submit", wrap(async (req, res) => {
  res.json(await deposit.submit(req.body || {}));
}));

// ---------- Input setoran kas (sheet REKAP, baris SETORAN KAS) ----------

app.post("/api/setoran/submit", wrap(async (req, res) => {
  res.json(await setoran.submit(req.body || {}));
}));

// ---------- Upload data transaksi (sheet DAFTAR PELUNASAN bulan berjalan) ----------

app.post("/api/transaksi/analyze", uploadDoc.single("file"), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ ok: false, error: "Upload file ekspor transaksi (.xlsx)." });
  res.json({ ok: true, ...(await transaksi.analyze(req.file.buffer)) });
}));

app.post("/api/transaksi/submit", uploadDoc.single("file"), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ ok: false, error: "Upload file ekspor transaksi (.xlsx)." });
  res.json(await transaksi.submit(req.file.buffer, (req.body || {}).sheet || ""));
}));

app.post("/api/monbiaya/koreksi", wrap(async (req, res) => {
  const { row, text } = req.body || {};
  res.json(await monbiaya.setKoreksi(Number(row), text));
}));

// Pratinjau export Setoran Owner: baris + pilihan dropdown KATEGORI BIAYA + saran.
app.post("/api/monbiaya/setoran-preview", wrap(async (req, res) => {
  res.json(await monbiaya.setoranPreview((req.body || {}).rows || []));
}));

app.post("/api/monbiaya/export-setoran", wrap(async (req, res) => {
  const body = req.body || {};
  res.json(await monbiaya.exportSetoranOwner(body.rows || [], body.kategori || {}));
}));

// ---------- Upload File › Upload Transaksi Harian ----------
// Sama dengan menu Upload Transaksi Harian di Dashboard Internal (aturan baca
// nota disalin apa adanya), tanpa login: menulis langsung ke sheet TRANSAKSI
// HARIAN memakai service account dashboard ini.

const uploadXlsx = multer({ storage: multer.memoryStorage(), limits: { fileSize: 30 * 1024 * 1024 } });

const thErr = (res, err) =>
  res.status(err.code === "NO_ACCESS" ? 403 : 500).json({
    ok: false,
    error: err.message,
    code: err.code || null,
    serviceAccount: err.serviceAccount || null,
    spreadsheetUrl: err.spreadsheetUrl || null,
  });

app.get("/api/transaksi-harian/info", async (req, res) => {
  try {
    res.json({ ok: true, ...(await transaksiharian.info()) });
  } catch (err) {
    thErr(res, err);
  }
});

app.post("/api/transaksi-harian/upload", uploadXlsx.single("file"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ ok: false, error: "Pilih file .xlsx dahulu." });
    res.json({ ok: true, ...(await transaksiharian.upload(req.file.buffer)) });
  } catch (err) {
    thErr(res, err);
  }
});

// Klarifikasi keterangan nota "perlu dicek" (kamus di sheet KLARIFIKASI KETERANGAN).
const thErr2 = (res, err) => {
  if (err.status && err.status < 500 && err.code !== "NO_ACCESS") return res.status(err.status).json({ ok: false, error: err.message });
  if (!err.code) console.error(err);
  thErr(res, err);
};

app.get("/api/transaksi-harian/perlu-dicek", (req, res) => {
  try {
    res.json(transaksiharian.perluDicek());
  } catch (err) {
    thErr2(res, err);
  }
});

app.post("/api/transaksi-harian/klarifikasi", async (req, res) => {
  try {
    res.json(await transaksiharian.klarifikasi(req.body || {}));
  } catch (err) {
    thErr2(res, err);
  }
});

app.get("/api/transaksi-harian/kamus", async (req, res) => {
  try {
    res.json(await transaksiharian.kamus());
  } catch (err) {
    thErr2(res, err);
  }
});

app.post("/api/transaksi-harian/kamus/hapus", async (req, res) => {
  try {
    res.json(await transaksiharian.hapusAturan((req.body || {}).baris));
  } catch (err) {
    thErr2(res, err);
  }
});

// ---------- Proyeksi Biaya › isi dari spreadsheet proyeksi di Google Drive ----------

const pbErr = (res, err) => {
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ ok: false, error: err.message || String(err), data: err.data || null });
};

app.get("/api/proyeksi/berkas/drive", async (req, res) => {
  try {
    res.json(await proyeksiupload.dariDrive(req.query.skenario));
  } catch (err) {
    pbErr(res, err);
  }
});

app.post("/api/proyeksi/berkas/pratinjau", async (req, res) => {
  try {
    const b = req.body || {};
    res.json(await proyeksiupload.pratinjau(b.id, b.skenario));
  } catch (err) {
    pbErr(res, err);
  }
});

app.post("/api/proyeksi/berkas/terapkan", async (req, res) => {
  try {
    const b = req.body || {};
    res.json(await proyeksiupload.terapkan(b.id, b.skenario, b.dilihat));
  } catch (err) {
    pbErr(res, err);
  }
});

app.get("/api/proyeksi/berkas/undo", async (req, res) => {
  try {
    res.json(await proyeksiupload.statusUndo());
  } catch (err) {
    pbErr(res, err);
  }
});

app.post("/api/proyeksi/berkas/undo", async (req, res) => {
  try {
    res.json(await proyeksiupload.batalkan((req.body || {}).id));
  } catch (err) {
    pbErr(res, err);
  }
});

// ---------- Konfirmasi Biaya Smartlink otomatis (skill konfirmasi-biaya-smartlink) ----------

app.get("/api/konfirmasi/status", wrap(async (req, res) => {
  res.json({ ok: true, ...konfirmasi.status() });
}));

app.post("/api/konfirmasi/start", wrap(async (req, res) => {
  const b = req.body || {};
  res.json({
    ok: true,
    run: konfirmasi.start({
      job: b.job || "biaya",
      dryRun: !!b.dryRun,
      showBrowser: !!b.showBrowser,
      param: b.tanggal ? { tanggal: String(b.tanggal) } : {},
    }),
  });
}));

// Jawaban Andre atas pertanyaan robot (pengganti AskUserQuestion di skill).
app.post("/api/konfirmasi/jawab", wrap(async (req, res) => {
  const b = req.body || {};
  res.json(konfirmasi.answer({ id: b.id, jawaban: b.jawaban }));
}));

// ---------- Agent harian: cek semua robot → ringkasan → disetujui Andre → ditulis ----------

app.use("/api/agent", (req, res, next) => {
  if (req.method === "GET" || !(req.auth && req.auth.run)) return next();
  res.status(403).json({ ok: false, error: "Robot tidak boleh menjalankan agent harian." });
});
const agentErr = (fn) => (req, res) => {
  try {
    res.json(fn(req.body || {}));
  } catch (err) {
    if (!err.status) console.error(err);
    res.status(err.status || 500).json({ ok: false, error: err.message || String(err) });
  }
};
app.get("/api/agent/status", agentErr(() => agentharian.status()));
app.post("/api/agent/cek", agentErr(() => agentharian.mulaiCek("tombol")));
app.post("/api/agent/setujui", agentErr((b) => agentharian.setujui({ id: b.id, pilih: b.pilih })));
app.post("/api/agent/ulangi-update", agentErr((b) => agentharian.ulangiUpdate({ id: b.id })));
app.post("/api/agent/stop", agentErr(() => agentharian.stop()));

// Gambar Drive untuk tab "penampil gambar" robot (hanya file gambar).
app.get("/api/robot/drive/:id", wrap(async (req, res) => {
  const { meta, buffer } = await robotjobs.driveBytes(req.params.id);
  res.set("Content-Type", meta.mimeType).set("Cache-Control", "no-store").send(buffer);
}));

app.post("/api/konfirmasi/stop", wrap(async (req, res) => {
  res.json(konfirmasi.stop());
}));

// Screenshot terakhir layar Smartlink yang dilihat robot (tampilan "sedang berjalan").
app.get("/api/konfirmasi/screen", (req, res) => {
  const shot = konfirmasi.screen();
  if (!shot) return res.status(404).end();
  res.set("Content-Type", "image/jpeg").set("Cache-Control", "no-store").send(shot.buf);
});

app.get("/api/konfirmasi/history/:id", wrap(async (req, res) => {
  const run = konfirmasi.historyRun(req.params.id);
  if (!run) return res.status(404).json({ ok: false, error: "Riwayat tidak ditemukan." });
  res.json({ ok: true, run });
}));

// Jendela Chrome terlihat untuk login Smartlink (sekali; sesi tersimpan di profil robot).
app.post("/api/konfirmasi/login", wrap(async (req, res) => {
  res.json(await konfirmasi.openLogin());
}));

// Klik/ketik pada layar login dari dashboard (server tanpa monitor). Isi ketikan tidak dicatat.
app.post("/api/konfirmasi/login/aksi", wrap(async (req, res) => {
  res.json(await konfirmasi.loginAksi(req.body || {}));
}));

app.post("/api/konfirmasi/login/close", wrap(async (req, res) => {
  res.json(await konfirmasi.closeLogin());
}));

// Akun Smartlink untuk login otomatis robot — disimpan hanya di data/ komputer ini.
// Kata sandi tidak pernah dikirim balik ke browser.
app.get("/api/konfirmasi/akun", wrap(async (req, res) => {
  res.json({ ok: true, akun: smartlinkakun.info() });
}));

app.post("/api/konfirmasi/akun", wrap(async (req, res) => {
  const b = req.body || {};
  res.json({ ok: true, akun: smartlinkakun.save({ email: b.email, password: b.password }) });
}));

app.delete("/api/konfirmasi/akun", wrap(async (req, res) => {
  res.json({ ok: true, akun: smartlinkakun.clear() });
}));

// ---------- Link online (Cloudflare Tunnel) ----------

// Baca URL tunnel yang sedang aktif dari log pm2 (tanpa efek samping).
app.get("/api/tunnel", wrap(async (req, res) => {
  res.json({ ok: true, ...(await tunnel.readStatus()) });
}));

// Pastikan tunnel menyala lalu kembalikan URL-nya (menyalakan bila perlu).
// Selalu ok:true agar frontend bisa membaca url/code walau gagal menyalakan.
app.post("/api/tunnel/start", wrap(async (req, res) => {
  try {
    res.json({ ok: true, ...(await tunnel.ensureTunnel()) });
  } catch (err) {
    res.json({ ok: true, url: null, running: false, error: err.message, code: err.code || null });
  }
}));

// ---------- Versi aplikasi & pembaruan mandiri ----------

// ---------- Kelola Bukti EDC & Kas Bank (unggah ke Google Drive) ----------

app.use("/api/bukti", (req, res, next) => {
  if (req.method === "GET" || !(req.auth && req.auth.run)) return next();
  res.status(403).json({ ok: false, error: "Robot tidak boleh mengubah folder bukti." });
});
const bukti = (fn) => async (req, res) => {
  try {
    res.json({ ok: true, ...(await fn(req)) });
  } catch (err) {
    if (!err.status) console.error(err);
    res.status(err.status || 500).json({ ok: false, error: err.message || String(err), code: err.code });
  }
};
app.get("/api/bukti/edc", bukti((req) => buktidrive.edc(req.query.tahun, req.query.bulan)));
app.get("/api/bukti/bank", bukti(() => buktidrive.bank()));
app.post("/api/bukti/kode", bukti(() => ({ kode: buktidrive.kode() })));
app.post("/api/bukti/sambung", bukti((req) => buktidrive.sambungkan((req.body || {}).url)));
app.post("/api/bukti/edc", upload.single("file"), bukti((req) =>
  buktidrive.unggahEdc(req.file, { ...req.body, ganti: String(req.body.ganti || "").split(",").filter(Boolean) })));
app.post("/api/bukti/bank", upload.single("file"), bukti((req) => buktidrive.unggahBank(req.file)));
app.post("/api/bukti/bank/kosongkan", bukti((req) => {
  if (konfirmasi.sibuk() || agentharian.sibuk()) {
    throw Object.assign(new Error("Robot sedang bekerja dan mungkin sedang membaca folder ini. Tunggu sampai selesai."), { status: 409 });
  }
  return buktidrive.kosongkanBank((req.body || {}).ids);
}));

// ?check=1 juga menanyakan ke GitHub apakah ada versi lebih baru (butuh jaringan).
app.get("/api/app/version", wrap(async (req, res) => {
  res.json({ ok: true, ...(await appupdate.version({ check: !!req.query.check })) });
}));

// Tarik kode terbaru lalu jalankan ulang aplikasi. Selalu ok:true agar frontend
// bisa membaca langkah/pesan errornya dan menampilkannya apa adanya.
app.post("/api/app/update", wrap(async (req, res) => {
  if (konfirmasi.sibuk() || agentharian.sibuk()) {
    return res.json({ ok: true, steps: [], error: "Robot sedang bekerja. Tunggu sampai selesai, lalu tekan Perbarui lagi." });
  }
  try {
    res.json({ ok: true, ...(await appupdate.update()) });
  } catch (err) {
    res.json({ ok: true, steps: [], error: err.message || String(err) });
  }
}));

// ---------- Start ----------

const PORT = process.env.PORT || 3000;
agentharian.pasangJadwal();
app.listen(PORT, () => {
  console.log(`Dashboard Cashflow Laundry berjalan di http://localhost:${PORT}`);
  console.log(`Zona waktu bisnis: ${cfg.TIMEZONE} | Hari ini: ${cfg.todaySheetDate()} | Model AI: ${MODEL}`);
});
