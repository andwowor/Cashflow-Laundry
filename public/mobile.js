// Tampilan HP (layar ≤ 760px) — pasangan mobile.css.
// Catatan: robot Smartlink & skill mencari tombol tab/tabel lewat teksnya, jadi nama menu
// di sini ditulis sebagai atribut (tampil lewat CSS), bukan sebagai teks/tombol kembar.
(() => {
  "use strict";
  const mq = window.matchMedia("(max-width: 760px)");
  const q = (s, el = document) => el.querySelector(s);
  const qa = (s, el = document) => Array.from(el.querySelectorAll(s));
  const body = document.body;

  // ---------- Menu bawah ----------
  const NAV = [
    ["monitor", "Beranda", '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>'],
    ["monbiaya", "Cek Biaya", '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>'],
    ["biaya", "Catat", '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>'],
    ["kas", "Kas", '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M15.5 14.5h2"/>'],
    ["", "Menu", '<path d="M4 7h16M4 12h16M4 17h16"/>'],
  ];
  const nav = document.createElement("nav");
  nav.className = "hp-nav";
  nav.setAttribute("aria-label", "Menu bawah");
  nav.innerHTML = NAV.map(
    ([tab, nama, ikon]) =>
      `<button type="button" data-ke="${tab}" data-nama="${nama}" aria-label="${nama}"><svg viewBox="0 0 24 24" aria-hidden="true">${ikon}</svg><i></i></button>`
  ).join("");
  const tirai = document.createElement("div");
  tirai.className = "hp-tirai";
  q(".topbar").appendChild(tirai);
  body.appendChild(nav);

  const tombolMenu = q('button[data-ke=""]', nav);
  const bukaMenu = (buka) => {
    body.classList.toggle("hp-menu", buka);
    tombolMenu.setAttribute("aria-expanded", String(buka));
    segarkan();
  };
  nav.addEventListener("click", (ev) => {
    const b = ev.target.closest("button");
    if (!b) return;
    if (!b.dataset.ke) return bukaMenu(!body.classList.contains("hp-menu"));
    q(`.tab[data-tab="${b.dataset.ke}"]`).click();
  });
  tirai.addEventListener("click", () => bukaMenu(false));
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") bukaMenu(false); });

  // Didaftarkan setelah app.js, jadi panel sudah berpindah saat ini berjalan.
  qa(".tab[data-tab]").forEach((t) =>
    t.addEventListener("click", () => {
      bukaMenu(false);
      if (mq.matches) window.scrollTo(0, 0);
    })
  );

  // Judul halaman, menu aktif, dan tanda jumlah mengikuti tab aslinya.
  const namaTab = (t) => (t.firstChild ? t.firstChild.textContent.trim() : "");
  function segarkan() {
    const aktif = q(".tab.active");
    if (!aktif) return;
    q(".brand h1").dataset.judul = aktif.dataset.tab === "monitor" ? "Kas Laundry" : namaTab(aktif);
    const utama = NAV.some(([t]) => t === aktif.dataset.tab);
    const menu = body.classList.contains("hp-menu");
    qa("button", nav).forEach((b) => {
      const ke = b.dataset.ke;
      b.classList.toggle("aktif", ke ? !menu && ke === aktif.dataset.tab : menu || !utama);
      const tanda = q(`.tab[data-tab="${ke || "smartlink"}"] .tab-badge`);
      q("i", b).textContent = tanda ? tanda.textContent : "";
    });
  }
  new MutationObserver(segarkan).observe(q(".tabs"), { childList: true, subtree: true, characterData: true });

  // ---------- Tabel lebar → kartu ----------
  const KARTU = "#monbiaya-grid, #sl-grid, #rb-grid, #ks-grid, #biaya-table, #qris-table, #qbank-table, .kas-preview table, #kat-list table";
  const ISIAN = "#biaya-table, #qris-table, #qbank-table, .kas-preview table, #kat-list table";
  const label = (th) => {
    const s = th.cloneNode(true);
    qa("small, br", s).forEach((x) => x.remove());
    return s.textContent.trim();
  };
  function kartukan() {
    if (!mq.matches) return;
    qa(KARTU).forEach((t) => {
      const heads = qa("thead tr:last-child th", t).map(label);
      if (!heads.length) return;
      t.classList.add("hp-kartu");
      t.classList.toggle("hp-isian", t.matches(ISIAN));
      t.classList.toggle("hp-centang", t.matches("#monbiaya-grid, #sl-grid"));
      qa("tbody tr", t).forEach((tr) =>
        Array.from(tr.cells).forEach((td, i) => {
          if (td.dataset.label != null || td.colSpan > 1) return;
          td.dataset.label = heads[i] || "";
          if (/^keterangan( biaya)?$/i.test(heads[i])) td.classList.add("hp-judul");
          if (/^nominal/i.test(heads[i])) td.classList.add("hp-nominal");
        })
      );
    });
  }

  // ---------- Penjelasan panjang ----------
  function ringkaskan() {
    if (!mq.matches) return;
    qa("main .card > p, main .kf-box > p.hint, main .pb-upload > p.hint, main .section-intro").forEach((p) => {
      if (p.classList.contains("hp-potong") || p.textContent.trim().length < 130) return;
      p.classList.add("hp-potong");
      const b = document.createElement("button");
      b.type = "button";
      b.className = "hp-lagi";
      b.textContent = "Selengkapnya";
      b.addEventListener("click", () => {
        b.textContent = p.classList.toggle("hp-buka") ? "Ringkas" : "Selengkapnya";
      });
      p.after(b);
    });
  }

  let antre = false;
  const jadwal = () => {
    if (antre) return;
    antre = true;
    requestAnimationFrame(() => { antre = false; kartukan(); });
  };
  const amati = new MutationObserver(jadwal);
  [q("main"), q("#kat-list")].forEach((el) => el && amati.observe(el, { childList: true, subtree: true }));

  // ---------- Papan ketik & kembali ke aplikasi ----------
  const mengetik = (el) =>
    !!el && el.matches("textarea, input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=date])");
  document.addEventListener("focusin", (ev) => body.classList.toggle("hp-ketik", mengetik(ev.target)));
  document.addEventListener("focusout", () => body.classList.remove("hp-ketik"));

  // Aplikasi di layar utama HP tidak punya tombol muat ulang: segarkan angka Beranda
  // bila dibuka lagi setelah ≥ 5 menit (hanya baca, tidak menyentuh isian).
  let ditinggal = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) ditinggal = Date.now();
    else if (mq.matches && ditinggal && Date.now() - ditinggal > 5 * 60 * 1000) loadDashboard();
  });

  const terapkan = () => { segarkan(); kartukan(); ringkaskan(); };
  mq.addEventListener("change", () => { bukaMenu(false); terapkan(); });
  terapkan();
})();
