"use strict";

// Pengaman "cek saja" di sisi server. Berlaku untuk:
//  - seluruh dashboard, bila MODE_CEK_SAJA=1 di .env (server uji: data dibaca, tidak ditulis);
//  - tab dashboard milik robot saat "Cek saja" (cookie bertanda ro), di mesin mana pun.
// Yang diizinkan hanya permintaan baca dan "Analisis" (AI membaca gambar, tanpa menyimpan).

// GET yang ternyata menulis ke spreadsheet saat menunya dibuka (THR otomatis, sinkron pegawai).
const GET_MENULIS = /^\/api\/gaji(-depan)?\/?$/i;
const ANALISIS = /^\/api\/(biaya|kas|qris|qrisbank|transaksi)\/analyze\/?$/i;
// Pengaturan server uji itu sendiri; tidak menyentuh spreadsheet atau data Smartlink.
const PENGATURAN = /^\/api\/(konfirmasi\/[a-z/]+|agent\/(cek|stop)|config\/cashflow|app\/update|tunnel\/start)\/?$/i;

const aktif = () => process.env.MODE_CEK_SAJA === "1";

function boleh(method, path, robot) {
  if (method === "GET" || method === "HEAD") return !GET_MENULIS.test(path);
  return ANALISIS.test(path) || (!robot && PENGATURAN.test(path));
}

function penjaga(req, res, next) {
  const robot = !!(req.auth && req.auth.ro);
  if ((!robot && !aktif()) || boleh(req.method, req.path, robot)) return next();
  res.status(403).json({
    ok: false,
    error: robot
      ? "Mode CEK SAJA: robot tidak boleh menyimpan apa pun."
      : "Server ini masih mode CEK SAJA, jadi tidak ada data yang ditulis.",
  });
}

module.exports = { aktif, boleh, penjaga };
