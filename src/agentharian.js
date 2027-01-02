"use strict";

const path = require("path");
const cfg = require("./config");
const modecek = require("./modecek");
const konfirmasi = require("./konfirmasi");
const kasdraf = require("./kasdraf");
const monbiaya = require("./monbiaya");
const moninput = require("./moninput");

// Agent harian (pilihan Andre, 30 Des 2026): satu tombol mengecek keenam robot tanpa mengubah data; tanpa kabar
// dari Andre, cek itu berjalan sendiri pukul 23.30 WITA. Data baru ditulis setelah Andre menyetujui ringkasannya.

const FILE = path.join(cfg.DATA_DIR, "agent_harian.json");
const JAM_CADANGAN = "23:30";
const JAM_GANTI_HARI = "15:00"; // cek sebelum jam ini = menyusulkan hari kemarin
const JUDUL = {
  input_kas: "Input Kas",
  biaya: "Konfirmasi Biaya",
  input_biaya: "Input Biaya",
  settlement: "Settlement QRIS",
  setoran: "Konfirmasi Setoran Owner",
  input_setoran: "Input Setoran Owner",
  update_harian: "Update Harian",
};
// Penutup wajib (Andre, 1 Jan 2027): tombol UPDATE di Beranda, deposit kedua outlet selalu
// ditambahkan ke kas aplikasi tempat dananya berada (Andre, 2 Jan 2027; sebelumnya dijawab "Belum").
const AKHIR = "update_harian";
const DEPOSIT_SUDAH = { depositMaumbi: true, depositPerkamil: true };
// Urutan Andre (1 Jan 2027) untuk cek, tulis, dan tampilan; sesudahnya selalu Update Harian.
const URUTAN = ["biaya", "setoran", "input_biaya", "input_setoran", "settlement", "input_kas"];
// Saldo hanya sah dibaca pada tanggal kerjanya: mulai jam ini kas didahulukan supaya tidak terlewat tengah malam.
const JAM_KAS_DULU = "23:40";

function galat(pesan, status = 409) {
  return Object.assign(new Error(pesan), { status });
}
const tidur = (ms) => new Promise((r) => setTimeout(r, ms));
const jamWita = () =>
  new Intl.DateTimeFormat("en-GB", { timeZone: cfg.TIMEZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
const waktu = () => `${cfg.formatBusinessDateTime(new Date())} ${cfg.tzLabel()}`;

const muat = () => {
  const d = cfg.readJsonFile(FILE, null);
  return d && d.id && d.langkah ? d : null;
};
const simpan = (s) => cfg.writeJsonFile(FILE, s);

let berjalan = null; // state yang sedang dikerjakan proses ini
let batal = ""; // alasan berhenti; kosong = lanjut
let robotAktif = null; // id robot yang dimulai agent (bukan yang dijalankan Andre sendiri)

/** Server dimulai ulang di tengah jalan: jangan diteruskan diam-diam, tandai apa adanya. */
function pulihkan() {
  const s = muat();
  if (!s || berjalan || (s.fase !== "cek" && s.fase !== "tulis")) return;
  for (const l of Object.values(s.langkah)) {
    if (l.status === "berjalan" || l.status === "antre") {
      l.pesan = l.status === "berjalan" ? "Terputus karena dashboard dimulai ulang. Periksa dulu hasilnya." : "Belum dikerjakan: dashboard dimulai ulang.";
      l.status = "gagal";
    }
  }
  s.fase = s.fase === "cek" ? "siap" : "selesai";
  s.selesai = waktu();
  simpan(s);
}

const drafKas = (tanggal) => kasdraf.daftar().find((d) => d.tanggal === tanggal) || null;
const angkaKas = (d) =>
  (d ? d.bagian : []).filter((b) => b.items).map((b) => ({ judul: b.judul, dicek: b.dicekIso, isi: b.items.map((i) => ({ label: i.label, nominal: i.nominal })) }));

/** Jalankan satu robot sampai selesai; robot yang dijalankan Andre sendiri ditunggu dulu. */
async function robot(s, job, opsi) {
  let id = null;
  while (!id) {
    while (konfirmasi.sibuk() && !batal) await tidur(2000);
    if (batal) return null;
    if (job === "input_kas" && cfg.todayIso() !== s.tanggal) return { lewatMalam: true };
    try {
      id = konfirmasi.start({ job, ...opsi }).id;
    } catch (e) {
      if (e.code !== "BUSY") throw e;
    }
  }
  robotAktif = id;
  while (konfirmasi.sibuk()) await tidur(1000);
  robotAktif = null;
  const run = konfirmasi.historyRun(id);
  if (!run) throw new Error("Hasil robot tidak ditemukan di riwayat.");
  if (run.phase === "cancelled") batal = "dihentikan";
  if (run.phase === "need_login") batal = "perlu login Smartlink dulu"; // robot berikutnya juga tidak bisa masuk
  return run;
}

function rincian(run) {
  const r = run.report || {};
  if (run.job !== "biaya") return (r.butir || []).map((b) => ({ status: b.status, judul: b.bagian, ket: b.keterangan }));
  const baris = (i) => `Rp${Number(i.nominal || 0).toLocaleString("id-ID")} · ${/^\d{4}-\d{2}-\d{2}$/.test(i.tanggal || "") ? cfg.isoToSheetDate(i.tanggal) : "tanggal ?"} · ${i.outlet || "?"}`;
  return [
    ...(r.cocok || []).map((i) => ({ status: "SIAP", judul: i.keterangan || "(tanpa keterangan)", ket: baris(i), kode: String(i.kode) })),
    ...(r.disetujui || []).map((i) => ({ status: "BERHASIL", judul: i.keterangan, ket: baris(i) })),
    ...(r.dilewati || []).map((i) => ({ status: "DILEWATI", judul: i.keterangan || "(tanpa keterangan)", ket: `${baris(i)} — ${i.alasanLabel || i.alasan || ""}` })),
    ...(r.perluCek || []).map((i) => ({ status: "GAGAL", judul: i.keterangan, ket: `${baris(i)} — sudah ✓ di dashboard, belum pasti disetujui di Smartlink` })),
  ];
}

const GAGAL = { cancelled: "Dihentikan.", need_login: "Perlu login Smartlink. Buka menu Monitoring Biaya › Login Smartlink." };
function isiHasil(l, run) {
  l.runId = run.id;
  l.waktu = waktu();
  l.ringkasan = (run.report && run.report.ringkasanId) || "";
  l.rincian = rincian(run);
  l.pesan = run.phase === "done" ? "" : GAGAL[run.phase] || run.error || "Robot berhenti sebelum selesai.";
}

const kunci = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const KOSONG = {
  biaya: "Dilewati: tidak ada biaya yang menunggu verifikasi di Monitoring Biaya.",
  setoran: "Dilewati: tidak ada setoran owner yang menunggu verifikasi di Monitoring Biaya.",
  input_biaya: "Dilewati: tidak ada biaya yang belum diinput di Lapor Smartlink.",
  input_setoran: "Dilewati: tidak ada setoran owner yang belum diinput di Lapor Smartlink.",
};

/**
 * Daftar robot ini di dashboard kosong → robotnya tidak perlu dibuka (Andre, 1 Jan 2027). Saringannya sama dengan
 * skill masing-masing. Daftar yang gagal dibaca TIDAK dianggap kosong: robotnya tetap dijalankan.
 */
async function daftarKosong(job) {
  if (!KOSONG[job]) return false;
  try {
    if (job === "biaya" || job === "setoran") {
      const { rows } = await monbiaya.list({ receipts: false });
      const tertunda = konfirmasi.pendingKode();
      return !rows.some((r) => {
        const setoran = kunci(r.cells[1]) === "setoranowner";
        if (job === "setoran") return setoran && !r.verifikasi;
        return !setoran && /^KAS TUNAI/i.test(r.cells[6].trim()) && (!r.verifikasi || tertunda.includes(r.kode));
      });
    }
    const { rows } = await moninput.list();
    return !rows.some((r) => {
      if (r.status === "SUDAH INPUT") return false;
      const subjek = kunci(r.cells[0]) === "setoranowner";
      return job === "input_setoran" ? subjek : !subjek && kunci(r.cells[1]) !== "setoranowner";
    });
  } catch (e) {
    console.error(`[Agent harian] daftar ${job} gagal dibaca, robot tetap dijalankan:`, e.message);
    return false;
  }
}

async function cek(s) {
  const sisa = URUTAN.filter((j) => s.langkah[j].status === "antre");
  while (sisa.length) {
    const mendesak = sisa.includes("input_kas") && (jamWita() >= JAM_KAS_DULU || cfg.todayIso() !== s.tanggal);
    const job = mendesak ? "input_kas" : sisa[0];
    sisa.splice(sisa.indexOf(job), 1);
    const l = s.langkah[job];
    if (batal) {
      Object.assign(l, { status: "gagal", pesan: `Belum dicek: ${batal}.` });
      continue;
    }
    l.status = "berjalan";
    simpan(s);
    try {
      if (await daftarKosong(job)) {
        Object.assign(l, { status: "kosong", dilewati: true, pesan: KOSONG[job], waktu: waktu() });
        simpan(s);
        continue;
      }
      const run = await robot(s, job, { dryRun: true });
      if (!run) Object.assign(l, { status: "gagal", pesan: `Belum dicek: ${batal}.` });
      else if (run.lewatMalam) Object.assign(l, { status: "gagal", pesan: "Tidak dicek: sudah lewat tengah malam, angkanya bukan lagi angka tanggal kerja." });
      else {
        isiHasil(l, run);
        if (job === "input_kas") {
          l.kas = angkaKas(drafKas(s.tanggal));
          const d = drafKas(s.tanggal);
          l.status = run.phase !== "done" ? "gagal" : d && d.siap ? "siap" : "kosong";
        } else {
          l.status = run.phase !== "done" ? "gagal" : l.rincian.some((b) => b.status === "SIAP") ? "siap" : "kosong";
        }
      }
    } catch (e) {
      Object.assign(l, { status: "gagal", pesan: e.message });
    }
    simpan(s);
  }
  siapkanAkhir(s);
}

const BANK = kasdraf.JENIS.bank.judul;
/** Saldo yang berubah antara dua bacaan; beda Rp1 (pembulatan sen di m-banking) dianggap sama, seperti aturan robot kas. */
function saldoBeda(a, b, judul) {
  const isi = (kas) => new Map((((kas || []).find((x) => x.judul === judul) || {}).isi || []).map((i) => [i.label, i.nominal]));
  const lama = isi(a);
  const baru = isi(b);
  const tampil = (n) => (n === undefined ? "tidak terbaca" : rp(n));
  return [...new Set([...lama.keys(), ...baru.keys()])]
    .filter((k) => !(Math.abs(lama.get(k) - baru.get(k)) <= 1))
    .map((k) => `${k} ${tampil(lama.get(k))} menjadi ${tampil(baru.get(k))}`);
}

async function tulisKas(s, l, dibaca) {
  // Biaya, setoran & settlement yang baru masuk mengubah kas aplikasi, jadi angkanya dibaca ulang selama masih hari kerjanya.
  if (dibaca) {
    const run = await robot(s, "input_kas", { dryRun: true });
    if (!run) return Object.assign(l, { status: "gagal", pesan: `Kas belum disimpan: ${batal}.` });
    if (!run.lewatMalam) {
      const sebelum = l.kas;
      l.kas = angkaKas(drafKas(s.tanggal));
      if (run.phase !== "done") {
        return Object.assign(l, { status: "gagal", pesan: `Kas gagal dibaca ulang setelah biaya dan setoran masuk, jadi belum disimpan. ${GAGAL[run.phase] || run.error || ""}`.trim() });
      }
      const beda = saldoBeda(sebelum, l.kas, BANK);
      if (beda.length) {
        return Object.assign(l, { status: "gagal", pesan: `Saldo m-banking berbeda dari yang kamu setujui (${beda.join("; ")}), jadi kas belum disimpan. Periksa di menu Input Kas.` });
      }
      const basi = l.kas.filter((b) => b.judul !== BANK && (sebelum || []).some((x) => x.judul === b.judul && x.dicek === b.dicek));
      if (basi.length) {
        return Object.assign(l, { status: "gagal", pesan: `${basi.map((b) => b.judul).join(", ")} gagal dibaca ulang setelah biaya dan setoran masuk, jadi kas belum disimpan. Periksa di menu Input Kas.` });
      }
      l.catatan = "Kas aplikasi dibaca ulang setelah biaya dan setoran masuk.";
    } else l.catatan = "Sudah lewat tengah malam: angka kas memakai hasil cek, yaitu sebelum biaya dan setoran ini masuk.";
  }
  const r = await kasdraf.simpan(s.tanggal);
  const gagal = r.hasil.filter((h) => !h.ok);
  l.rincian = r.hasil.map((h) => ({ status: h.ok ? "BERHASIL" : "GAGAL", judul: h.judul, ket: h.ok ? `tersimpan tanggal ${r.tanggal}` : h.pesan }));
  l.waktu = waktu();
  Object.assign(l, gagal.length ? { status: "gagal", pesan: `${gagal.length} bagian kas belum tersimpan.` } : { status: "selesai", pesan: "" });
}

function rencana(l) {
  const siap = l.rincian.filter((b) => b.status === "SIAP");
  return {
    waktu: l.waktu,
    teks: siap.map((b, i) => `${i + 1}. ${b.judul} — ${b.ket}`).join("\n"),
    kode: siap.map((b) => b.kode).filter(Boolean),
  };
}

async function tulis(s) {
  let kasBerubah = false;
  for (const job of URUTAN) {
    const l = s.langkah[job];
    if (!l || l.status !== "antre") continue;
    if (batal) {
      Object.assign(l, { status: "gagal", pesan: `Belum dikerjakan: ${batal}.` });
      continue;
    }
    l.status = "berjalan";
    simpan(s);
    try {
      if (job === "input_kas") await tulisKas(s, l, kasBerubah);
      else {
        kasBerubah = true;
        const run = await robot(s, job, { dryRun: false, rencana: rencana(l) });
        if (!run) Object.assign(l, { status: "gagal", pesan: `Belum dikerjakan: ${batal}.` });
        else {
          isiHasil(l, run);
          const adaGagal = l.rincian.some((b) => b.status === "GAGAL");
          l.status = run.phase !== "done" || adaGagal ? "gagal" : "selesai";
          if (run.phase === "done" && adaGagal) l.pesan = "Ada item yang gagal. Lihat rinciannya.";
        }
      }
    } catch (e) {
      Object.assign(l, { status: "gagal", pesan: e.message });
    }
    simpan(s);
  }
  await updateHarian(s);
}

/** Setelah cek: Update Harian ikut ditawarkan bila kas tanggal itu sudah atau akan tersimpan. */
function siapkanAkhir(s) {
  const kas = s.langkah.input_kas;
  const belum = kas.status === "siap" ? [] : kasdraf.belumTersimpan(s.tanggal);
  s.langkah[AKHIR] = belum.length
    ? { status: "gagal", pesan: `Belum bisa dijalankan: Input Kas belum tersimpan lengkap (${belum.join(", ")}).`, ringkasan: "", rincian: [] }
    : { status: "siap", pesan: "Selalu dijalankan paling akhir. Deposit Maumbi dan Perkamil ditambahkan ke kas aplikasi sesuai letak dananya.", ringkasan: "", rincian: [] };
}

const rp = (n) => `Rp${Number(n || 0).toLocaleString("id-ID")}`;
async function updateHarian(s) {
  const l = s.langkah[AKHIR];
  if (!l || l.status !== "antre") return;
  if (batal) return Object.assign(l, { status: "gagal", pesan: `Belum dijalankan: ${batal}.` });
  Object.assign(l, { status: "berjalan", pesan: "", ringkasan: "", rincian: [] });
  simpan(s);
  try {
    const r = await kasdraf.updateHarian(s.tanggal, DEPOSIT_SUDAH);
    l.waktu = waktu();
    l.ringkasan = r.steps.join("\n");
    const nol = [["Maumbi", r.maumbi, r.kasAplikasiPlusDeposit.MAUMBI], ["Perkamil", r.perkamil, r.kasAplikasiPlusDeposit.PERKAMIL]];
    l.rincian = nol.map(([outlet, lapor, aplikasi]) =>
      // Laporan outlet yang belum diisi terbaca 0, sama seperti bila tombolnya ditekan sendiri.
      lapor === 0 && aplikasi
        ? { status: "GAGAL", judul: `Kas tunai ${outlet} tercatat Rp0`, ket: `Laporan kas outlet tanggal ${r.tanggal} kosong atau 0, padahal kas di aplikasi ${rp(aplikasi)}. Isi laporannya, lalu tekan “Ulangi Update Harian”.` }
        : { status: "BERHASIL", judul: `Kas tunai ${outlet}`, ket: `${rp(lapor)}, tercatat tanggal ${r.tanggal}` });
    for (const x of r.steps) if (x.startsWith("⚠")) l.rincian.push({ status: "GAGAL", judul: "Sebagian tidak tertulis", ket: x.slice(1).trim() });
    const dep = Object.entries(r.depositDitambahkan).filter(([, n]) => n).map(([k, n]) => `Kas Aplikasi ${k} ${rp(n)}`);
    l.rincian.push({ status: "INFO", judul: "Deposit ditambahkan", ket: dep.join(", ") || "Tidak ada" });
    const masalah = l.rincian.some((b) => b.status === "GAGAL");
    Object.assign(l, { status: masalah ? "gagal" : "selesai", pesan: masalah ? "Update Harian sudah jalan, tetapi ada yang perlu dilihat." : "" });
  } catch (e) {
    Object.assign(l, { status: "gagal", pesan: `Update Harian belum jalan: ${e.message}` });
  }
}

function jalankan(s, kerja, faseAkhir) {
  berjalan = s;
  batal = "";
  simpan(s);
  kerja(s)
    .catch((e) => (s.galat = e.message))
    .finally(() => {
      s.fase = faseAkhir;
      s.selesai = waktu();
      simpan(s);
      berjalan = null;
    });
  return status();
}

function mulaiCek(oleh = "tombol") {
  if (berjalan) throw galat("Agent sedang bekerja. Tunggu sampai selesai atau hentikan dulu.");
  const hariIni = cfg.todayIso();
  const susulan = jamWita() < JAM_GANTI_HARI;
  const tanggal = susulan ? cfg.isoGeser(hariIni, -1) : hariIni;
  const lama = muat();
  const langkah = {};
  for (const job of [...URUTAN, AKHIR]) langkah[job] = { status: "antre", pesan: "", ringkasan: "", rincian: [] };
  if (susulan) {
    // Saldo pagi bukan saldo tadi malam: pakai draf semalam bila ada, jangan membaca ulang.
    const d = drafKas(tanggal);
    const kasLama = lama && lama.tanggal === tanggal && lama.langkah.input_kas;
    langkah.input_kas = d && d.siap
      ? { status: "siap", pesan: "", ringkasan: "Memakai angka yang dibaca tadi malam.", rincian: [], kas: angkaKas(d), waktu: (kasLama && kasLama.waktu) || "" }
      : { status: "kosong", pesan: "", ringkasan: d && d.lengkap ? "Kas tanggal ini sudah tersimpan." : "Tidak ada angka kas dari tadi malam. Saldo pagi tidak dipakai karena sudah berbeda.", rincian: [] };
  }
  const s = { id: Date.now().toString(36), tanggal, oleh, fase: "cek", mulai: waktu(), selesai: null, langkah };
  return jalankan(s, cek, "siap");
}

function setujui({ id, pilih } = {}) {
  if (berjalan) throw galat("Agent sedang bekerja.");
  if (modecek.aktif()) throw galat("Server ini masih mode CEK SAJA, jadi tidak ada data yang ditulis.", 403);
  const s = muat();
  if (!s || s.id !== id || s.fase !== "siap") throw galat("Ringkasan ini sudah tidak berlaku. Muat ulang halaman.");
  if (s.tanggal < cfg.isoGeser(cfg.todayIso(), -1)) throw galat("Ringkasan ini sudah lebih dari satu hari. Tekan “Cek semua” lagi supaya datanya terbaru.");
  const dipilih = URUTAN.filter((j) => Array.isArray(pilih) && pilih.includes(j) && s.langkah[j] && s.langkah[j].status === "siap");
  const akhirSiap = !!s.langkah[AKHIR] && s.langkah[AKHIR].status === "siap";
  if (!dipilih.length && !akhirSiap) throw galat("Belum ada bagian yang dipilih.", 400);
  for (const [job, l] of Object.entries(s.langkah)) {
    if (dipilih.includes(job)) l.status = "antre";
    else if (l.status === "siap") Object.assign(l, { status: "tidak_dipilih", pesan: "Tidak kamu pilih, jadi tidak dikerjakan." });
  }
  s.langkah[AKHIR] = { status: "antre", pesan: "", ringkasan: "", rincian: [] };
  s.fase = "tulis";
  s.disetujui = waktu();
  s.selesai = null;
  return jalankan(s, tulis, "selesai");
}

/** Mengulang hanya langkah penutup, mis. setelah laporan kas outlet diisi. */
function ulangiUpdate({ id } = {}) {
  if (berjalan) throw galat("Agent sedang bekerja.");
  if (modecek.aktif()) throw galat("Server ini masih mode CEK SAJA, jadi tidak ada data yang ditulis.", 403);
  const s = muat();
  const l = s && s.langkah[AKHIR];
  if (!s || s.id !== id || s.fase !== "selesai" || !l || l.status !== "gagal") throw galat("Hasil ini sudah tidak berlaku. Muat ulang halaman.");
  l.status = "antre";
  s.fase = "tulis";
  return jalankan(s, updateHarian, "selesai");
}

function stop() {
  if (!berjalan) return { ok: true, running: false };
  batal = "dihentikan";
  if (robotAktif) konfirmasi.stop();
  return { ok: true, running: true };
}

function status() {
  const s = berjalan || muat();
  return {
    ok: true,
    aktif: !!berjalan,
    menghentikan: !!berjalan && !!batal,
    jamCadangan: JAM_CADANGAN.replace(":", "."),
    cekSaja: modecek.aktif(),
    data: s && {
      ...s,
      tanggalLabel: cfg.isoToSheetDate(s.tanggal),
      kedaluwarsa: s.fase === "siap" && s.tanggal < cfg.isoGeser(cfg.todayIso(), -1),
      langkah: [...URUTAN, AKHIR].filter((job) => s.langkah[job]).map((job) => ({ job, judul: JUDUL[job], ...s.langkah[job] })),
    },
  };
}

/** Keempat bagian Input Kas sudah disimpan hari ini (lewat menu, robot, maupun draf). */
function kasTersimpan() {
  const u = cfg.getUploads();
  return Object.keys(kasdraf.JENIS).every((j) => u[j] && u[j].tanggalKerja === cfg.todaySheetDate());
}

/** Cadangan 23.30: hanya bila hari ini belum ada cek dari agent dan Input Kas belum tersimpan (Andre, 1 Jan 2027). */
function periksaJadwal() {
  if (berjalan || jamWita() < JAM_CADANGAN) return;
  const s = muat();
  if (s && s.tanggal === cfg.todayIso()) return;
  if (kasTersimpan()) return;
  mulaiCek("jadwal");
}

function pasangJadwal() {
  pulihkan();
  if (process.env.MATIKAN_AGENT || modecek.aktif()) return;
  setInterval(() => {
    try {
      periksaJadwal();
    } catch (e) {
      console.error("[Agent harian] gagal memulai:", e.message);
    }
  }, 30 * 1000).unref();
}

module.exports = { mulaiCek, setujui, ulangiUpdate, stop, status, pasangJadwal, sibuk: () => !!berjalan, _internals: { periksaJadwal, pulihkan } };
