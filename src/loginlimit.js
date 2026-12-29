"use strict";

// Pembatas tebak sandi: dashboard punya alamat internet tetap, jadi satu alamat
// IP yang salah login 10 kali dalam 15 menit ditolak sampai jendelanya lewat.
// Hanya di memori; login yang berhasil menghapus hitungannya.

const MAKS_GAGAL = 10;
const JENDELA_MS = 15 * 60 * 1000;
const MAKS_CATATAN = 5000;
const gagal = new Map(); // ip → { n, mulai }

function ambil(ip, now) {
  const c = gagal.get(ip);
  if (c && now - c.mulai >= JENDELA_MS) {
    gagal.delete(ip);
    return null;
  }
  return c || null;
}

/** Sisa menit bila IP sedang ditahan, atau 0 bila boleh mencoba. */
function sisaMenit(ip, now = Date.now()) {
  const c = ambil(ip, now);
  if (!c || c.n < MAKS_GAGAL) return 0;
  return Math.max(1, Math.ceil((c.mulai + JENDELA_MS - now) / 60000));
}

function catatGagal(ip, now = Date.now()) {
  const c = ambil(ip, now);
  if (c) {
    c.n += 1;
    return;
  }
  if (gagal.size >= MAKS_CATATAN) gagal.delete(gagal.keys().next().value);
  gagal.set(ip, { n: 1, mulai: now });
}

function hapus(ip) {
  gagal.delete(ip);
}

module.exports = { sisaMenit, catatGagal, hapus, MAKS_GAGAL, JENDELA_MS };
