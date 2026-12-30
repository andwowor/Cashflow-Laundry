"use strict";

// Menjalankan robot "Cek saja" dari server itu sendiri, tanpa membuka dashboard, lalu mencetak hasilnya.
// Hanya untuk server uji (MODE_CEK_SAJA=1) dan SELALU cek saja; tidak ada pilihan "Jalankan".
//   node scripts/cek-saja.js [biaya|input_kas|…]
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const auth = require("../src/auth");

const job = process.argv[2] || "biaya";
const alamat = `http://127.0.0.1:${process.env.PORT || 3000}/api/konfirmasi/`;
const headers = { cookie: `${auth.COOKIE_NAME}=${auth.signToken()}`, "content-type": "application/json" };

async function panggil(jalur, body) {
  const r = await fetch(alamat + jalur, body ? { method: "POST", headers, body: JSON.stringify(body) } : { headers });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || "HTTP " + r.status);
  return j;
}

(async () => {
  if (process.env.MODE_CEK_SAJA !== "1") throw new Error("Hanya untuk server dengan MODE_CEK_SAJA=1.");
  const { run } = await panggil("start", { job, dryRun: true });
  let st;
  let tanya = null;
  do {
    await new Promise((r) => setTimeout(r, 2000));
    st = await panggil("status");
    const q = st.run.question;
    if (q && q.id !== tanya) {
      tanya = q.id;
      console.log(`MENUNGGU JAWABAN ANDRE di dashboard: ${q.pertanyaan} [${q.pilihan.join(" / ")}]`);
    }
  } while (st.active && st.run.id === run.id);
  const r = st.run;
  for (const l of r.log) console.log(new Date(l.t).toTimeString().slice(0, 8), l.text);
  console.log(JSON.stringify({ fase: r.phase, galat: r.error, detik: r.elapsedSec, langkah: r.calls, sesi: r.episodes, mesin: r.mesin, biayaUsd: r.costUsd, hitungan: r.counts }));
  if (r.report && r.report.teks) console.log("\n" + r.report.teks);
  process.exit(r.phase === "done" ? 0 : 1);
})().catch((e) => {
  console.error("GAGAL: " + e.message);
  process.exit(1);
});
