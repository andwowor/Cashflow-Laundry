# Catatan kerja untuk Claude — Dashboard Cashflow Laundry

## Aturan utama: kerjakan sendiri

Pemilik proyek ini **bukan orang teknis**. Semua yang bisa dikerjakan sendiri oleh
Claude, **kerjakan sendiri** — jangan diserahkan sebagai langkah manual yang harus
dia lakukan.

Yang harus dilakukan sendiri (jangan dijadikan instruksi untuk user):
- Menulis, menguji, memperbaiki, meng-commit, dan mem-push kode.
- Memverifikasi hasil sebelum melapor (jalankan server/uji di container bila perlu;
  `npm install --omit=dev` lalu `node server.js` dengan env sementara sudah cukup
  untuk endpoint yang tidak butuh kredensial).
- Mencari sendiri fakta dari spreadsheet/Drive lewat tool yang tersedia, alih-alih
  menanyakannya ke user.

Hanya minta bantuan user untuk hal yang **benar-benar** di luar jangkauan sesi cloud
ini, dan sebutkan alasannya dalam satu kalimat:
- Tindakan di Mac miliknya yang tidak bisa dijangkau dari cloud.
- Pembelian/akun (VPS, domain), serta pemberian izin Google Drive/Sheets.
- Keputusan bisnis yang memang haknya.

## Pembaruan aplikasi: lewat dashboard, bukan terminal

Dashboard bisa memperbarui dirinya sendiri: tab **Pengaturan → Versi & Pembaruan
Aplikasi** (`src/appupdate.js`, endpoint `/api/app/version` & `/api/app/update`).
Dashboard mengecek pembaruan otomatis saat dibuka dan menampilkan tombol bila ada.

Karena itu **JANGAN lagi menutup jawaban dengan instruksi**
`git pull` + `pm2 restart` + *hard refresh*. Cukup push, lalu beri tahu bahwa
pembaruannya tinggal diklik di tab Pengaturan (atau akan muncul sendiri).
Berkas `app.js`/`styles.css` disajikan dengan penanda versi, jadi hard refresh
tidak diperlukan lagi.

Pengecualian sah: bila updater di Mac **tidak bisa** menerapkan pembaruan (versi
updater-nya sendiri lama/rusak), satu kali `git pull` + `pm2 restart` manual memang
diperlukan — sebutkan alasannya dalam satu kalimat.

Pelajaran updater (jangan diulang): berkas yang **tidak dilacak git** di mesin user
(mis. `public/logo.jpeg`, `data/`, `.env`) tidak boleh pernah menghalangi pembaruan;
`package-lock.json` yang berubah karena `npm install` lokal dipulihkan otomatis; untuk
perubahan lain biarkan `git pull --ff-only` yang menilai (ia menolak dengan aman).
Setiap perubahan pada `src/appupdate.js` wajib diuji terhadap repo git terisolasi
yang meniru kondisi Mac (logo lokal + lock berubah), pakai `APP_REPO_DIR`.

## Konteks proyek

- Bahasa jawaban: **Indonesia**, sederhana dan ringkas.
- Zona waktu bisnis: Asia/Makassar (WITA). Tanggal di sheet: `dd/mm/yyyy`.
  Pemisah argumen formula spreadsheet: `;` (locale Indonesia).
- Cabang kerja: `claude/beautiful-bohr-8l57ky`. Jangan push ke cabang lain.
- Spreadsheet CASHFLOW **berganti tiap bulan**. Jangan pernah menyimpan state
  lokal yang dikunci ke nomor baris/NOMOR tanpa memisahkannya per bulan atau per
  spreadsheet — pola ini sudah dua kali menyebabkan bug (lihat `src/moninput.js`
  dan `src/monbiaya.js`).
- Jangan pernah menulis rahasia (API key, isi service account) ke repo, commit,
  atau jawaban chat.
- **ITEM BIAYA (I) & SUB ITEM BIAYA (J)** di INPUT PENGGUNAAN BIAYA (`src/itembiaya.js`):
  I = dropdown dari `'BANTU DAFTAR ITEM'!A2:A200` (=UNIQUE item dari
  `DAFTAR ITEM BIAYA SMARTLINK` kolom B). J baris N = dropdown bertingkat dari
  `'BANTU SUB ITEM'!A{N}:CB{N}` (=UNIQUE(FILTER(C; B = I{N}))) — hanya sub-item milik
  item di baris itu, maks. 80. Sejak 18 Nov 2026 seluruh J2:J998 (CASHFLOW NOVEMBER 2026)
  sudah bertingkat; sebelumnya baris 121+ memakai daftar datar C2:C1000 — cek lagi bila
  spreadsheet bulan baru dibuat dari templat lama.
  Item tanpa sub-item ada (4 item "Penyesuaian Persediaan …"). Selalu tulis ejaan
  resmi dari dropdown; sub-item yang disaring per item sah untuk kedua jenis baris.
- **Konfirmasi Biaya Smartlink otomatis** (tombol di Monitoring Biaya; `src/konfirmasi.js`,
  `src/smartlinkbrowser.js`, `src/konfirmasiprompt.js`): menjalankan skill
  konfirmasi-biaya-smartlink lewat Claude computer use (`computer_toolset_20260801`) pada Chrome
  tersembunyi di Mac (playwright-core, `channel: "chrome"`, profil `data/smartlink-chrome`; login
  Smartlink sekali lewat tombol "Login Smartlink"). Pencocokan 5 kolom + tanda ✓ VERIFIKASI OWNER
  dikerjakan server (tool `cocokkan_biaya` → sheet BIAYA), bukan lewat DOM dashboard. Baris yang
  sudah ✓ tapi belum disetujui disimpan per KODE TRANSAKSI (`data/konfirmasi_pending.json`), bukan
  per nomor baris. dashboard.smartlink.id tidak terjangkau dari sesi cloud — uji dengan tiruan
  Smartlink kanvas + tiruan API. Bila skill-nya berubah, sesuaikan `src/konfirmasiprompt.js`.
  Login otomatis: akun Smartlink diisi user SEKALI di formulir dashboard → `data/smartlink_akun.json`
  (izin 600, `src/smartlinkakun.js`). Tool `isi_login` mengetik nilainya langsung ke kolom yang aktif;
  email/sandi tidak pernah masuk percakapan AI, log, riwayat, ataupun repo (maks. 2 percobaan/proses).
  Biaya bulan lalu yang terlambat diinput (Andre, 2 Jan 2027): daftar Biaya Outlet Smartlink hanya menampilkan bulan berjalan, jadi
  robot juga memeriksa halaman Notifikasi (Langkah 6). Export Monitoring Biaya menulis ke CASHFLOW bulan TANGGAL biaya
  (`exportRows` → `riwayat.resolveMonthSpreadsheet`), bukan bulan berjalan; file bulan itu tidak ditemukan = tidak ada yang ditulis.
- **Robot skill Smartlink umum** (`src/robotjobs.js`; tombol di Monitoring Biaya, Lapor Smartlink, Input Kas):
  menjalankan skill konfirmasi-setoran-owner, input-setoran-owner, input-biaya, input-kas, dan
  settlement-qris dengan **salinan teks skill asli di `src/skills/*.md`** + prompt adaptor yang memetakan
  alat Claude in Chrome ke alat robot (tab smartlink/dashboard/gambar, `javascript`, `unggah_file`,
  `daftar_drive`, `baca_sheet`, `tulis_sheet` khusus INPUT QRIS baris kosong, `tanya_andre` → kartu
  pertanyaan di panel, `catat_progres`, `laporan_akhir`). Bila Andre mengubah skill di claude.ai, salin
  ulang SKILL.md-nya ke `src/skills/` (di sesi cloud ada di `/root/.claude/skills/synced/…`).
  Tab dashboard robot memakai cookie login buatan server. Skill mencari tombol tab lewat innerText persis
  (mis. 'Input Kas') — jangan menambah teks/elemen ke label tab; tanda robot dibuat lewat CSS `::after`.
- **Upload File** (dulu menu "Upload Pelunasan"): dua sub menu — *Upload Pelunasan* (fitur lama, `#sub-pelunasan`)
  dan *Upload Transaksi Harian* (`src/transaksiharian/`), **tanpa login** (keputusan Andre 20 Nov 2026). Sama persis
  dengan menu di Dashboard Internal (repo privat `andwowor/Internal-Co-Clean-Laundry`): aturan baca nota =
  `kodeinternal.js`, salinan apa adanya dari `Kode.gs` yang DIBUAT oleh `node scripts/sync-transaksi-internal.js
  <clone repo internal>` — jangan diedit manual; jalankan ulang skrip itu bila aturan di sana berubah. `xlsx.js` =
  padanan Node `bacaXlsxSheet_`; `index.js` = padanan `apiUploadTransaksi_`/`apiGetTransaksiInfo_` yang menulis
  langsung ke sheet TRANSAKSI HARIAN (spreadsheet PERFORMA PEGAWAI CO CLEAN LAUNDRY) lewat service account:
  upsert per NO NOTA, kolom koreksi PCS/tanpa judul tak disentuh, USER_ENTERED, KONFIG › TRANSAKSI_LAST_UPLOAD.
  Kesetaraan diuji dengan menjalankan fungsi ASLI Kode.gs di vm (pola harness repo internal) vs salinan.
  Service account harus Editor di spreadsheet itu (bila belum, UI menampilkan petunjuk berbagi).
  **Klarifikasi nota perlu dicek** (`src/transaksiharian/klarifikasi.js`; `/api/transaksi-harian/{perlu-dicek,
  klarifikasi,kamus,kamus/hapus}`): owner menulis arti keterangan di kotak kanan tiap nota. Ditafsirkan jadi aturan
  ALIAS (salah ketik → kata yang dikenal parser, mis. hndk→handuk, pvs→pcs), HITUNG (barang baru, ditambahkan
  sementara ke `SATUAN_BAJU` selama agregasi), ABAIKAN (diganti "satuan"), atau NOTA (teks mis. "10 pcs" ditempel ke
  baris kiloan nota itu saja). Disimpan di sheet **KLARIFIKASI KETERANGAN** (PERFORMA PEGAWAI; RAW; AKTIF=TIDAK untuk
  menghapus) dan diterapkan sebagai lapisan SEBELUM `agregasiTransaksi_` — `kodeinternal.js` tetap salinan murni; tanpa
  aturan hasil upload identik dengan aslinya. KETERANGAN ASLI di sheet tetap teks kasir. Nota perlu dicek upload
  terakhir + baris mentahnya disimpan di `data/transaksi_perlu_dicek.json` (per NO NOTA) agar bisa dihitung ulang dan
  ditulis ulang ke TRANSAKSI HARIAN begitu diklarifikasi. Aturan ini belum dipakai Dashboard Internal (Kode.gs).
- **Kas Sewa Gedung** (`src/kassewa.js`, `/api/kassewa`, `/api/kassewa/{simpan,batalkan}`): sheet KAS SEWA GEDUNG di
  CASHFLOW bulan berjalan (tiap bulan membawa seluruh riwayat sejak Okt 2025). Kolom: A MAUMBI / B PERKAMIL = nominal
  bertanda (+ masuk: tabungan/pengembalian, − keluar), C PERIODE (serial tanggal, validasi tanggal), D TOTAL
  `=IFERROR(A+B;"")` sudah terpasang s/d baris 1002, E KETERANGAN, F status bebas ("Sudah dikembalikan"), G `=D` di
  sebagian baris berstatus. Baris 2: A2/B2/D2 `=SUM(x3:x1002)` (diperbaiki 26 Nov 2026 atas permintaan Andre; D2 = saldo;
  G2 masih `=SUM(G3:G100)`). Dashboard menghitung saldo dari SEMUA baris dan memperingatkan bila transaksi melewati
  rentang D2. Input memberi format Rupiah ke A:B baris baru (sel kosong di bawah belum berformat). Kolom A/B tidak konsisten per outlet
  (tabungan PERKAMIL sering dicatat di A) — jangan tampilkan saldo per outlet. Input menulis RAW (nominal bertanda,
  serial tanggal, keterangan) di baris setelah transaksi terakhir (dicari ulang tiap simpan; rumus D disalin bila
  kosong). "Batalkan" hanya mengosongkan A/B/C/E baris yang isinya masih persis sama (kunci hash).
- **Gaji & Kasbon › Gaji Bulan Ini** (`src/gaji.js`, `/api/gaji`, hanya baca; tab `gajikasbon` bersub menu seperti
  Upload File): sheet GAJI BULAN INI (baris 2.. sampai baris kosong pertama; kolom dicari dari judul; GAJI POKOK diketik,
  komponen lain IMPORTRANGE dari GAJI BULAN DEPAN bulan lalu; THP = pendapatan − potongan; JAM LEMBUR = LEMBUR/6250) +
  KONTROL KAS (B2 BCA, B3 BRI, B4 BNI, B5 MANDIRI, B10/B11 kas tunai Maumbi/Perkamil) + KEBUTUHAN AWAL BULAN baris
  "Return Investasi". Tabel status kas: sisa = saldo − 100.000 (bank) − return investasi (khusus BCA) − THP pegawai
  lewat rekening itu (BSI dibayar dari MANDIRI; CASH/TUNAI dari kas tunai). Di sheet, return investasi BCA masih angka
  tetap 1.350.000 di rumus — dashboard mengambilnya dari KEBUTUHAN AWAL BULAN. Nama & nomor rekening pegawai adalah
  data pribadi: hanya ditampilkan di dashboard, JANGAN masuk repo/tes yang di-commit (pakai nama palsu di tiruan).
- **Gaji & Kasbon › Kasbon** (`src/kasbon.js`, `/api/kasbon`, `/api/kasbon/cicilan`): sheet KASBON — A SUBJEK ("Kasbon
  Gaji <nama>" = keterangan DAFTAR BIAYA), B kasbon baru (SUMIF INPUT PENGGUNAAN BIAYA), C RENCANA POTONG BULAN DEPAN = B+H,
  D sisa bulan lalu & E RENCANA POTONG BULAN INI (judul diganti 26 Nov 2026; dulu "RENCANA POTONG") = IMPORTRANGE KASBON
  H/C bulan lalu, F DIBAYAR & G TANGGAL BAYAR diketik, H SISA = E−F, I TOTAL = B+H. Potongan gaji = GAJI BULAN DEPAN kolom
  POTONGAN KASBON `=KASBON!C{n}` (urutan baris berbeda; pemetaan dibaca dari rumus itu). **Cicilan** tidak pernah mengubah
  KASBON (C harus tetap penuh agar E bulan depan penuh dan H = E−F menyimpan sisa): dashboard hanya menulis rumus
  POTONGAN KASBON `=MIN(KASBON!C{n};cicilan)` (penuh = `=KASBON!C{n}`; cek nilai, bila galat coba pemisah "," lalu kembalikan
  rumus lama). Rumus manual owner `=KASBON!C3-1000000` dikenali sebagai "ditunda". Dashboard memperingatkan SUBJEK yang
  tidak ada di DAFTAR BIAYA (mis. salah ketik "Kasbin") dan rentang IMPORTRANGE D/E yang lebih pendek dari jumlah pegawai.
- **Gaji & Kasbon › Gaji Bulan Depan** (`src/gajidepan.js`, `/api/gaji-depan{,/ubah,/thr,/pegawai,/status}`): sheet GAJI
  BULAN DEPAN (= gaji dibayar tgl 2 bulan berikutnya). Tabel status kas sama dengan Gaji Bulan Ini, return investasi dari
  KEBUTUHAN AWAL BULAN DEPAN. Edit manual: GAJI POKOK, TUNJANGAN LAIN, POTONGAN KETIDAKHADIRAN, POTONGAN LAIN-LAIN (cek nilai
  lama → 409). POTONGAN KASBON terhubung ke cicilan (`/api/kasbon/cicilan`). Dashboard Internal ikut menulis LEMBUR,
  POTONGAN LEMBUR, POTONGAN KETIDAKHADIRAN (absensi bulan lalu) & POTONGAN KERUGIAN ke sheet ini.
  **THR otomatis** (keputusan Andre 26 Nov 2026): Rp500.000/pegawai (bisa diubah di menu → config `thrNominal`), hanya
  STATUS AKTIF di sheet PEGAWAI (PERFORMA; dibaca HANYA kolom NAMA/OUTLET/TANGGAL KONTRAK AKTIF/STATUS/TANGGAL BERHENTI/AGAMA —
  sheet itu berisi KTP & password); gajian 2 Des → Kristen Protestan/Katolik, gajian tgl 2 bulan Idul Fitri (tabel
  `BULAN_IDUL_FITRI` s/d 2035, perbarui bila perlu) → Islam; keputusan Andre 5 Des 2026: gajian tgl 2 bulan Nyepi → Hindu,
  bulan Waisak → Buddha, bulan Imlek → Konghucu (`BULAN_NYEPI`/`BULAN_WAISAK`/`BULAN_IMLEK` s/d 2035; semua aturan di `JENIS_THR`). Hanya sel kosong/0 yang diisi; dijalankan saat menu dibuka + tiap
  6 jam (server.js; `MATIKAN_JADWAL_THR=1` untuk uji).
  **Tambah pegawai** (form: nama, panggilan, tanggal masuk, agama, outlet MAUMBI/PERKAMIL/Lainnya, bank, rekening, gaji pokok): sisip
  baris setelah pegawai terakhir, salin rumus THP/JAM LEMBUR, perpanjang `x2:x<akhir>` di tabel TOTAL TRANSFER. Tanggal masuk
  (keputusan Andre 28 Nov 2026): hari kerja bulan spreadsheet SEBELUM tanggal masuk (Minggu tidak dihitung; masuk 11 Nov = 8
  hari) × Rp50.000 → POTONGAN KETIDAKHADIRAN baris baru (maks. sebesar gaji pokok); masuk sebelum bulan ini → 0; setelah akhir
  bulan → ditolak. Tanggal masuk disimpan di config `pegawaiMasuk` (per nama) dan dipakai sebagai mulai kerja untuk aturan
  masa kerja 1 tahun bila TANGGAL KONTRAK AKTIF di sheet PEGAWAI kosong. Agama (permintaan Andre 29 Nov 2026; Islam/Kristen
  Protestan/Katolik/Hindu/Buddha/Konghucu) disimpan di config `pegawaiAgama` (per nama) dan dipakai THR otomatis
  (`dataThrPegawai`) selama sheet PEGAWAI belum memuat pegawai itu/agamanya — status AKTIF kecuali dinonaktifkan dari dashboard;
  hasil tambah melaporkan kapan THR-nya (`gajianThrBerikutnya`; langsung diisi bila gajian bulan depan bulan THR agamanya). Gaji bank (permintaan Andre 29 Nov 2026): bawaan BCA/BRI/BNI/Mandiri/BSI
  (dibayar dari Mandiri)/CASH; "➕ Bank lain…" mendaftarkan bank baru + kas sumber pembayarannya (BRI/BNI/BCA/Mandiri/Kas
  Tunai) di config `bankGaji` ({KUNCI: {nama, sumber}}) → dipakai `gaji.sumberBank` (tabel status kas Gaji Bulan Ini & Depan)
  dan jadi pilihan berikutnya; nama bank ditulis apa adanya di GBD; `pegawaibaru.tambahBankKeTabel` menambah
  `+SUMIF(<rentang bank>;"<bank>";<rentang THP>)` ke KEBUTUHAN baris sumbernya di tabel TOTAL TRANSFER PER REKENING GAJI BULAN
  DEPAN & GAJI BULAN INI (pola BSI di baris MANDIRI; Kas Tunai = baris CASH; galat → dikembalikan). Dompet digital (DANA,
  OVO, …) didaftarkan lewat opsi yang sama; nomor akun boleh nomor HP (`normalRekening`: karakter format tak terlihat \p{Cf}
  — mis. U+202C dari salinan WhatsApp — spasi/titik/"-"/kurung dibuang, "+62…" → "0…"; tetap 5–20 digit, ditulis RAW sebagai
  teks). Lalu tindak lanjut
  (`src/pegawaibaru.js`, tiap langkah berdiri sendiri & dilaporkan): (1) KASBON: baris "Kasbon Gaji <panggilan>" setelah baris
  terakhir (rumus B/C/H/I disalin), IMPORTRANGE D2/E2 diperpanjang, GBD POTONGAN KASBON = `=KASBON!C{k}`; (2) PROYEKSI BIAYA
  kolom START <bulan depan> outletnya (E MAUMBI / K PERKAMIL = sumber KEBUTUHAN AWAL BULAN DEPAN) menjumlah sel pegawai satu
  per satu → tiap rantai `'GAJI BULAN DEPAN'!X2+…!X3` (≥2 sel, kolom sama) diberi suku baris baru; rentang (E22 `F2:F4`) tidak
  disentuh; hasil galat dikembalikan; (3) DAFTAR BIAYA di BIAYA & KAS LAUNDRY (`daftarbiaya.tambahKeteranganPegawai`): Gaji /
  Kasbon Gaji / Lembur / THR / Bonus Kinerja + panggilan (mis. panggilan "Budi" → "Gaji Budi"…); POS/POS APLIKASI/ITEM
  = isian terbanyak keterangan serupa, KODE TRANSAKSI ikut baris contohnya (THR/Bonus kosong). CASHFLOW DAFTAR BIAYA =
  IMPORTRANGE dari sana. (4) GAJI BULAN INI bulan ini (`pegawaibaru.tambahKeGajiBulanIni`, permintaan Andre 26 Nov 2026):
  pegawai baru dicantumkan sejajar posisinya dengan GBD dengan GAJI POKOK 0 — gajinya baru dibayar bulan depan, total THP
  bulan ini tidak boleh berubah (dicek sebelum/sesudah); E..O dibiarkan kosong, rentang IMPORTRANGE TIDAK diperpanjang.
  **Sinkron GAJI BULAN INI** (`pegawaibaru.sinkronGajiBulanIni`, saat menu Gaji Bulan Ini dibuka + tiap 6 jam): spreadsheet
  bulan baru = salinan bulan lalu, tetapi GAJI BULAN INI mengambil E..O dengan IMPORTRANGE(LINK!A2; "GAJI BULAN DEPAN!E2:G10")
  per POSISI baris → pegawai yang ada di GBD bulan lalu tapi belum di GAJI BULAN INI ditambahkan di akhir (nama/bank/
  rekening/gaji pokok; THP & JAM LEMBUR disalin; SISA KASBON = KASBON!H{k} dari rumus POTONGAN KASBON bulan lalu), rentang
  IMPORTRANGE & SUMIF diperpanjang, nama beda di baris sama diperingatkan. GAJI POKOK GAJI BULAN INI = GAJI POKOK GBD bulan
  lalu (owner menyamakannya manual tiap bulan, mis. Nov 2026): sel yang masih SALINAN APA ADANYA (= GAJI BULAN INI bulan lalu)
  tetapi beda dengan GBD bulan lalu (pegawai baru bergaji 0, pegawai berhenti) disamakan sekali per spreadsheet per nama
  (config `gajiPokokSinkron`); isian yang sudah diubah owner tidak disentuh.
  **Sumber bank tambahan** (Andre, 2 Jan 2027: gaji lewat Dana dibayar dari BCA, sebelumnya Mandiri): `gaji.bankKustomSheet` membaca
  baris tempat `SUMIF(…;"<bank>";…)` berada di tabel TOTAL TRANSFER PER REKENING tiap sheet; itu mengalahkan config `bankGaji`, dan
  membuka Gaji Bulan Depan menyamakan config-nya. Mengganti sumber = pindahkan suku SUMIF ke baris rekening lain di KEDUA sheet gaji.
  **Nonaktif**: hari kerja 1..tanggal berhenti tanpa Minggu × Rp50.000; selisih dengan gaji pokok DITAMBAHKAN ke POTONGAN
  KETIDAKHADIRAN. Aturan Andre 26 Nov 2026: masa kerja BELUM 1 tahun (TANGGAL KONTRAK AKTIF s/d tanggal berhenti; bila kosong
  user memilih di form) atau berhenti sebelum bulan spreadsheet → GAJI POKOK langsung 0, tanpa selisih. PEGAWAI
  STATUS=NONAKTIF + TANGGAL BERHENTI; catatan per nama di config `pegawaiNonaktif` (bulan + ID spreadsheet + mode) → di
  spreadsheet bulan berikutnya GAJI POKOK otomatis 0. Pegawai yang dinonaktifkan di Dashboard Internal: berhenti sebelum bulan
  spreadsheet → GAJI POKOK otomatis 0 sekali per spreadsheet (config `gajiNolOtomatis`); berhenti di bulan ini → tombol
  "Terapkan aturan berhenti" di kartunya. "Aktifkan" membatalkan perubahan dashboard bila angkanya belum diubah orang lain.
  Uji: tiap spreadsheet punya bulannya sendiri — jangan ganti judul tiruan tanpa mengganti ID-nya.
- Repo ini **publik**. Jangan menambah ID file/folder Drive baru, data pribadi, atau rahasia ke repo.
- **Proyeksi Biaya** (`src/proyeksi.js`, `/api/proyeksi`, `/api/proyeksi/simpan`): menampilkan seluruh sheet
  PROYEKSI BIAYA (CASHFLOW bulan berjalan) lengkap dengan sel gabungan, KECUALI kolom berjudul LOKASI & KET
  (disembunyikan atas permintaan Andre; dicari dari judulnya, `hiddenCols`). Yang boleh diedit HANYA sel angka/kosong di
  kolom berjudul nama bulan spreadsheet (NOVEMBER = kolom C MAUMBI & I PERKAMIL) yang bukan formula dan bukan luapan
  rumus array (B/H = IMPORTRANGE). Kolom dicari ulang tiap muat dari baris judul (jangan dikunci ke huruf kolom).
  Setiap simpan memvalidasi ulang di server: ID spreadsheet, SUBJEK baris, bukan formula, dan nilai lama belum berubah
  (bila berubah → 409 + tabel terbaru, tidak menimpa). Ditulis per sel (USER_ENTERED), lalu tabel dibaca ulang agar
  TOTAL ikut terbarui.
  **Isi dari spreadsheet proyeksi** (`src/proyeksiupload.js`, GET `/api/proyeksi/berkas/drive`, POST `/api/proyeksi/berkas{/pratinjau,/terapkan}`):
  sejak 1 Jan 2027 (permintaan Andre) TIDAK ada unggah Excel lagi; isi terbaru dibaca langsung dari Drive, file `PROYEKSI KEUANGAN CO CLEAN
  LAUNDRY` (.xlsx di Drive atau Google Sheets, dicari dari namanya karena repo publik; kembar → yang terakhir diubah; harus dibagikan ke
  akun layanan sebagai Pelihat; nama lain lewat env `PROYEKSI_DRIVE_JUDUL`). Dashboard hanya membaca file itu. Isinya: workbook
  → nominal komponen dari sheet "5. Proyeksi MAUMBI"/"6. Proyeksi PERKAMIL"
  (cari sheet `Proyeksi <OUTLET>` sesuai kelompok kolom), blok "SKENARIO …" (default REALISTIS, bisa dipilih), kolom
  bulan = bulan spreadsheet CASHFLOW aktif ("Nov 26"; di blok REALISTIS ada juga realisasi "Nov-25" → pilih yang di
  bawah judul PROYEKSI). Cocok per nama SUBJEK, dibulatkan ke rupiah, sel formula dilewati, pratinjau dulu lalu satu
  batchWrite (sel yang berubah sejak pratinjau dilewati). Sel di berkas itu FORMULA TANPA NILAI TERSIMPAN → seluruh
  workbook dihitung ulang dengan **HyperFormula** (`hyperformula` 3.5.0, lisensi gpl-v3). Uji kesetaraan: hasilnya
  sama dengan LibreOffice (`soffice --headless --convert-to csv…`, tersedia di container) untuk semua sel sheet 5 & 6;
  sheet analisa lain memakai FORECAST/INTERCEPT/FIXED yang belum didukung — sel galat tidak pernah ditulis.
  **Undo** (`/api/proyeksi/berkas/undo` GET status / POST {id}): tiap simpan dari berkas mencatat angka lama per sel di
  `data/proyeksi_undo.json` (maks. 20, per ID spreadsheet, outlet + SUBJEK + a1). Undo bersifat tumpukan (yang terbaru
  dulu), mencari baris lewat SUBJEK, dan hanya mengembalikan sel yang nilainya MASIH sama dengan hasil upload.
- **Tampilan HP** (`public/mobile.css` + `public/mobile.js`, permintaan Andre 29 Des 2026): aplikasi yang sama, hanya aktif di
  layar ≤ 760px — tampilan komputer tidak boleh berubah. Bilah menu bawah (Beranda/Cek Biaya/Catat/Kas/Menu); "Menu" membuka
  `.tabs` asli sebagai lembar bawah. Nama menu bawah & judul halaman ditulis sebagai atribut (tampil lewat CSS), bukan teks, agar
  robot/skill yang mencari tombol tab lewat innerText tidak menemukan tombol kembar. Tabel lebar (daftar `KARTU` di mobile.js)
  jadi kartu per baris; label diambil dari judul kolom, jadi tabel lebar baru cukup ditambahkan ke daftar itu. Di Monitoring
  Biaya & Lapor Smartlink kotak robot turun ke bawah daftar, kecuali robot sedang berjalan/bertanya. Isian harus ≥ 16px
  (Safari iPhone memperbesar halaman bila lebih kecil).
- **Alamat internet tetap** (29 Des 2026): Cloudflare named tunnel, proses pm2 `tunnel-kas`, config `~/.cloudflared/kas-laundry.yml` di Mac
  (http2 karena VPN). `src/tunnel.js` membaca alamatnya dari berkas itu; tanpa proses/berkas itu jatuh ke quick tunnel lama (`tunnel`).
  Karena alamatnya publik, `src/loginlimit.js` menahan satu IP 15 menit setelah 10 kali salah login.
- **Siap jalan di server**: sejak 30 Des 2026 21.41 WITA dashboard berjalan di server (alamat kas), dashboard Mac dikunci dengan
  `MODE_CEK_SAJA=1`. Mac dan server tidak boleh sama-sama bisa menulis. Server memakai spreadsheet yang sama dengan Mac; fungsi
  spreadsheet jangan pernah diubah (Andre, 30 Des 2026). Agent harian: lihat butir di bawah. `MODE_CEK_SAJA=1` di `.env` = server uji: `src/modecek.js` menolak (403) semua permintaan yang menulis, termasuk
  GET `/api/gaji` & `/api/gaji-depan` (keduanya menulis saat dibuka) dan jadwal THR; `src/google.js` juga hanya meminta izin baca Sheets. Endpoint baru yang hanya membaca tetapi
  memakai POST harus didaftarkan di sana. Aturan yang sama dipakai tab dashboard robot saat "Cek saja" (tanda `ro` di cookie),
  jadi "Cek saja" ditahan server, bukan hanya prompt. Sisi Smartlink tetap hanya dijaga prompt + pemblokiran Enter/Escape.
  **Draf kas** (`src/kasdraf.js`, `data/kas_draf.json`, `/api/kas/draf{,/simpan,/update-harian}`): "Cek saja" input_kas menyimpan
  angka hasil analisis per TANGGAL KERJA + ID spreadsheet CASHFLOW saat itu; disetujui besok pagi → tetap ditulis bertanggal
  kerja di spreadsheet bulan itu. Bagian yang di sheet sudah bertanggal lebih baru dilewati. `kas.submit`/`runDailySync`
  menerima `{tanggal, cashflowId}`; tanpa itu = hari ini. Tanggal kerja robot dikunci saat proses mulai (lewat tengah malam aman).
  **Tanggal file m-banking** (permintaan Andre 30 Des 2026; `src/drivetanggal.js`, `fileHariIni` di job input_kas): file Drive yang
  isinya bukan diunggah pada tanggal kerja (WITA) ditolak server, di `daftar_drive` (`terkini`) dan `unggah_file`. Tanggal unggah =
  createdTime atau revisi terbaru (file yang ditimpa memakai createdTime lama); modifiedTime file tidak dipakai karena berubah saat
  file diganti nama. Revisi tidak terbaca → createdTime, jadi file yang ditimpa dianggap lama.
  **Login Smartlink tanpa layar** (Linux tanpa DISPLAY): gambar layar + klik/ketik lewat `/api/konfirmasi/login/aksi`; teks yang
  diketik tidak dicatat di mana pun.
  **Pemasang** `deploy/vps/pasang.sh` (Ubuntu 22.04/24.04 x86_64, aman diulang) + `deploy/vps/ecosystem.config.js`; firewall hanya
  SSH, akun `laundry`, mulai dalam MODE_CEK_SAJA. Bila `.env` dari Mac disalin menimpa, jalankan ulang pemasang: baris
  MODE_CEK_SAJA ditambahkan lagi. Pasangan Mac/server hanya boleh satu yang menulis.
  **Mesin AI lewat langganan Claude** (keputusan Andre 30 Des 2026: tanpa biaya API; `src/langganan.js`): aktif bila
  `CLAUDE_CODE_OAUTH_TOKEN` ada di `.env` (diisi `deploy/vps/langganan.sh` dari `claude setup-token`; Mac tanpa token tetap memakai API).
  Robot (`agentLangganan` di `konfirmasi.js`) dan analisis gambar (`claude.askJson`) lalu berjalan lewat `claude -p` resmi, tanpa alat
  bawaan; alat robot diberikan lewat server MCP di 127.0.0.1 dan tetap melalui `executeTools`, jadi semua penjagaan sama. API key tidak
  pernah diteruskan (di mode `-p` ia selalu didahulukan → tertagih) dan tidak ada pengalihan otomatis ke API saat batas langganan
  habis. Setelah satu aksi gagal, AI wajib screenshot dulu. Versi Claude Code dikunci di `pasang.sh`; menaikkannya = uji ulang dengan
  tiruan API streaming (`LANGGANAN_BASE_URL`).
  **Agent harian** (disetujui Andre 30 Des 2026 22.53; `src/agentharian.js`, `/api/agent/{status,cek,setujui,stop}`, kartu di Beranda):
  "Cek semua" menjalankan keenam robot berurutan sebagai cek saja; bila hari itu belum ada cek DAN keempat bagian Input Kas
  belum tersimpan hari itu (pilihan Andre 1 Jan 2027), server memulainya sendiri 23.30 WITA
  (`MATIKAN_AGENT=1` untuk uji). Tidak ada yang ditulis sebelum Andre menekan "Setujui dan tulis". Urutan (Andre, 1 Jan 2027; cek, tulis, dan
  tampilan): konfirmasi biaya → konfirmasi setoran → input biaya → input setoran → settlement → kas → Update Harian. Saat cek, kas didahulukan
  mulai 23.40 agar saldonya terbaca sebelum tengah malam. Robot konfirmasi/input biaya & setoran dilewati bila daftarnya di dashboard kosong
  (`daftarKosong`, Andre 1 Jan 2027; gagal dibaca = tetap dijalankan). Robot menerima `rencana` = butir berstatus SIAP dari cek; item di
  luar itu dilewati (konfirmasi biaya: ditahan server per KODE TRANSAKSI; robot lain: lewat prompt) dan `tanya_andre` dijawab otomatis.
  Kas ditulis dari draf bertanggal kerja: dibaca ulang setelah biaya/setoran masuk bila masih hari yang sama (saldo m-banking harus tetap sama
  dengan yang disetujui), lewat tengah malam memakai angka hasil cek. Cek sebelum 15.00 = susulan hari kemarin; kas tidak dibaca ulang.
  Ringkasan > 1 hari tidak bisa disetujui. Langkah penutup selalu Update Harian (permintaan Andre 1 Jan 2027; `update_harian`): deposit kedua outlet ditambahkan sesuai letak dananya (pilihan Andre 2 Jan 2027; sebelumnya "Belum"), memakai tanggal kerja + CASHFLOW bulan itu, hanya bila keempat bagian kas tanggal itu tersimpan; laporan kas outlet 0 tetap ditulis tetapi diperingatkan, dan bisa diulang (`/api/agent/ulangi-update`). State: `data/agent_harian.json`; proses yang terputus restart
  ditandai gagal, tidak diteruskan. Pembaruan aplikasi ditolak selama robot bekerja. Draf kas yang lebih lama dari simpanan Input Kas
  pada tanggal yang sama tidak pernah ditulis (`digantikan` di `src/kasdraf.js`).
- **Kelola Bukti EDC & Kas Bank** (permintaan Andre 1 Jan 2027; `src/buktidrive.js`, `/api/bukti/{edc,bank,bank/kosongkan,kode,sambung}`):
  *Upload Bukti EDC* → folder tahun › bulan (bawaan bulan berjalan WITA; folder yang belum ada dibuat saat upload), nama file otomatis
  `1 Januari 2027.<ext>`; satu tanggal satu file (hari dibaca dari angka di depan nama, jadi `1 Jan.PNG` gaya lama ikut terdeteksi; diganti
  setelah disetujui). *Upload Bukti Kas Bank* → satu folder, tombol kosongkan. Folder sama dengan yang dibaca robot settlement & input kas.
  Membaca = akun layanan (Pelihat). Menulis = Apps Script milik Andre (`src/buktidrive.gs`, web app "Execute as me"), karena akun layanan
  tidak punya kuota My Drive dan tidak bisa membuang file milik Andre. URL + kunci di `data/bukti_drive.json` (rahasia, bukan repo). Mengubah
  `buktidrive.gs` berarti Andre harus menempel & deploy ulang, jadi hindari. Buang = Sampah Drive, hanya ID yang tampil di layar; robot
  tidak boleh menulis ke sini dan pengosongan ditolak selama robot bekerja.
- **Deposit Pelanggan per kas** (permintaan Andre 2 Jan 2027; `src/deposit.js`): sama dengan menu di Dashboard Internal (Kode.gs
  `apiAddDeposit_`, `posisiDanaDeposit_`) dan menulis ke sheet DEPOSIT yang sama. PENAMBAHAN wajib memilih kas (`KAS_DEPOSIT`) → kolom E
  DIBAYAR LEWAT; PEMAKAIAN mengosongkan E dan dipotong dari penambahan paling lama. Nama pelanggan disimpan huruf besar. `DEPOSIT!G1:H8` =
  formula milik Dashboard Internal dengan hitungan yang sama: jangan ditimpa, ubah ketiganya bersamaan. Dana ini sudah termasuk saldo kas.
  **Update Harian** (Andre, 2 Jan 2027; `KAS_APLIKASI` di `src/sync.js`): bila outlet dijawab "Sudah disetor", depositnya ditambahkan ke kas
  APLIKASI tempat dananya berada: kas tunai → INPUT LAPORAN HARIAN B4/B5, bank → B11:B14 (B10 = SUM). Kas belum dicatat → tidak ditambahkan,
  diperingatkan. `data/kas_aplikasi_deposit_state.json` menyimpan nilai terakhir yang ditulis per kas agar tidak terhitung dua kali, juga lintas
  hari. Agent harian selalu menambahkannya (pilihan Andre 2 Jan 2027).
