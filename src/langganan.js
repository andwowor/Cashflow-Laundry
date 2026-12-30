"use strict";

// Mesin AI lewat langganan Claude (keputusan Andre 30 Des 2026: robot di server tanpa biaya API).
// Aktif hanya bila CLAUDE_CODE_OAUTH_TOKEN ada di .env (dibuat dengan `claude setup-token`).
// Claude Code resmi dijalankan apa adanya (`claude -p`) TANPA alat bawaan: tidak ada shell, berkas,
// atau web. Satu-satunya alat adalah tool robot, lewat server MCP kecil di 127.0.0.1 berkunci acak.
// ANTHROPIC_API_KEY tidak pernah diteruskan (Claude Code selalu mendahulukannya, jadi akan ditagih),
// dan bila langganan gagal/habis batas TIDAK ada pengalihan diam-diam ke API key.

const { spawn } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const cfg = require("./config");

const aktif = () => !!String(process.env.CLAUDE_CODE_OAUTH_TOKEN || "").trim();

// Hanya variabel ini yang diteruskan: sandi dashboard, kunci API, dan kredensial Google tidak ikut.
const ENV_DITERUSKAN = [
  "PATH", "HOME", "USER", "LANG", "LC_ALL", "TZ", "TMPDIR", "CLAUDE_CODE_OAUTH_TOKEN",
  "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS",
];

function envClaude() {
  const env = {};
  for (const k of ENV_DITERUSKAN) if (process.env[k]) env[k] = process.env[k];
  if (process.env.LANGGANAN_BASE_URL) env.ANTHROPIC_BASE_URL = process.env.LANGGANAN_BASE_URL; // untuk uji
  return {
    ...env,
    CLAUDE_CONFIG_DIR: path.join(cfg.DATA_DIR, "claude-code"), // terpisah dari Claude Code pribadi
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    DISABLE_AUTOUPDATER: "1",
    ENABLE_TOOL_SEARCH: "false",
    // tanya_andre boleh menunggu 30 menit: jangan dipindah ke latar belakang / dianggap macet.
    CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS: "0",
    CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1",
    CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT: "0",
    MCP_TOOL_TIMEOUT: "2700000",
    MCP_TIMEOUT: "2700000",
    MAX_MCP_OUTPUT_TOKENS: "100000",
  };
}

function pesanGalat(teks, status) {
  const t = String(teks || "").trim();
  if (/hit your|usage limit|session limit|weekly limit|rate.?limit/i.test(t) || status === 429) {
    return "Batas pemakaian langganan Claude sedang habis. Coba lagi setelah batasnya pulih. (" + t.slice(0, 200) + ")";
  }
  if (/not logged in|oauth|authenticat|invalid.*token|expired|log ?in/i.test(t) || status === 401 || status === 403) {
    return "Token langganan Claude tidak diterima atau sudah kedaluwarsa. Buat ulang dengan deploy/vps/langganan.sh. (" + t.slice(0, 200) + ")";
  }
  return "Claude Code gagal: " + (t.slice(0, 300) || "tanpa keterangan");
}

/**
 * Jalankan satu proses `claude -p` dan alirkan pesannya.
 * onEvent(event, kontrol) dipanggil per baris JSON; kontrol = { kirim(content), akhiri(galat?) }.
 */
function jalankan({ model, effort, system, content, args = [], mcp = null, onEvent, onMulai }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "robot-claude-"));
  const berkas = (nama, isi) => {
    const f = path.join(dir, nama);
    fs.writeFileSync(f, isi, { mode: 0o600 });
    return f;
  };
  return new Promise((resolve, reject) => {
    let selesai = false;
    let stderr = "";
    let proc;
    const akhiri = (galat) => {
      if (selesai) return;
      selesai = true;
      if (proc) proc.kill("SIGKILL");
      try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* folder sementara */ }
      if (galat) reject(galat);
      else resolve();
    };
    const kirim = (isi) => {
      if (!selesai) proc.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content: isi } }) + "\n");
    };
    try {
      const argv = [
        "-p", "--verbose", "--input-format", "stream-json", "--output-format", "stream-json",
        "--model", model, "--effort", effort,
        "--system-prompt-file", berkas("system.txt", system),
        "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands",
        "--no-chrome", "--no-session-persistence", "--permission-mode", "dontAsk",
        ...args,
      ];
      if (mcp) argv.push("--mcp-config", berkas("mcp.json", JSON.stringify({ mcpServers: { robot: mcp } })), "--allowedTools", "mcp__robot");
      proc = spawn(process.env.CLAUDE_BIN || "claude", argv, { cwd: dir, env: envClaude(), stdio: ["pipe", "pipe", "pipe"] });
    } catch (e) {
      return akhiri(e);
    }
    proc.on("error", (e) =>
      akhiri(new Error(e.code === "ENOENT" ? "Claude Code belum terpasang di server ini (jalankan ulang deploy/vps/pasang.sh)." : e.message)));
    proc.stdin.on("error", () => {});
    proc.stderr.on("data", (d) => { stderr = (stderr + d).slice(-2000); });
    let sisa = "";
    proc.stdout.setEncoding("utf8");
    proc.stdout.on("data", (d) => {
      const baris = (sisa + d).split("\n");
      sisa = baris.pop();
      for (const b of baris) {
        if (selesai) return;
        let ev;
        try { ev = JSON.parse(b); } catch { continue; }
        try { onEvent(ev, { kirim, akhiri }); } catch (e) { akhiri(e); }
      }
    });
    proc.on("close", (kode) => akhiri(new Error(pesanGalat(stderr || `proses berhenti (kode ${kode})`))));
    if (onMulai) onMulai({ kirim, akhiri });
    kirim(content);
  });
}

/** Padanan claude.askJson: satu permintaan, jawaban JSON menurut skema. */
async function askJson({ model, effort, system, content, schema }) {
  let hasil;
  const waktu = {};
  try {
    await jalankan({
      model, effort, system, content,
      args: ["--json-schema", JSON.stringify(schema)],
      onMulai: ({ akhiri }) => {
        waktu.t = setTimeout(() => akhiri(new Error("Claude tidak menjawab dalam 5 menit. Coba ulangi.")), 5 * 60000);
      },
      onEvent: (ev, { akhiri }) => {
        if (ev.type !== "result") return;
        if (ev.stop_reason === "refusal") return akhiri(new Error("Claude menolak memproses bukti ini. Coba ulangi, atau gunakan screenshot lain."));
        if (ev.is_error) return akhiri(new Error(pesanGalat(ev.result || (ev.errors || []).join("; "), ev.api_error_status)));
        if (!ev.structured_output) return akhiri(new Error("Jawaban Claude tidak sesuai bentuk yang diminta. Coba ulangi."));
        hasil = ev.structured_output;
        akhiri();
      },
    });
  } finally {
    clearTimeout(waktu.t);
  }
  return hasil;
}

/**
 * Server MCP (streamable HTTP, jawaban JSON) untuk satu sesi robot, hanya di 127.0.0.1.
 * panggil(name, input) → { content, isError }; dijalankan satu per satu.
 */
async function serverMcp({ tools, panggil }) {
  const kunci = "Bearer " + crypto.randomBytes(32).toString("hex");
  let antre = Promise.resolve();
  const tangani = async (m) => {
    if (m.method === "initialize") {
      return { protocolVersion: (m.params && m.params.protocolVersion) || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "robot", version: "1" } };
    }
    if (m.method === "tools/list") return { tools };
    if (m.method === "ping") return {};
    if (m.method === "tools/call") {
      const { name, arguments: input } = m.params || {};
      const p = antre.then(() => panggil(name, input || {}));
      antre = p.catch(() => {});
      return p;
    }
    throw Object.assign(new Error("Method not found"), { kode: -32601 });
  };
  const server = http.createServer((req, res) => {
    if (req.headers.authorization !== kunci) return res.writeHead(401).end();
    if (req.method !== "POST") return res.writeHead(405).end();
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (d) => { body += d; });
    req.on("end", async () => {
      let m;
      try { m = JSON.parse(body); } catch { return res.writeHead(400).end(); }
      if (m.id === undefined) return res.writeHead(202).end(); // notifikasi
      const out = { jsonrpc: "2.0", id: m.id };
      try { out.result = await tangani(m); } catch (e) { out.error = { code: e.kode || -32603, message: String(e.message || e) }; }
      if (!res.destroyed) res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(out));
    });
  });
  server.requestTimeout = 0;
  await new Promise((ok, gagal) => server.once("error", gagal).listen(0, "127.0.0.1", ok));
  return {
    config: { type: "http", url: `http://127.0.0.1:${server.address().port}/mcp`, headers: { Authorization: kunci }, timeout: 2700000 },
    tutup: () => { server.close(); server.closeAllConnections(); },
  };
}

// ---------------- Tool komputer (pengganti computer_toolset milik API) ----------------

const titik = (d) => ({ type: "array", items: { type: "integer" }, minItems: 2, maxItems: 2, description: d });
const TITIK = titik("[x, y] dalam piksel screenshot.");
const TAHAN = { type: "string", description: "Tombol yang ditahan saat aksi, mis. 'shift' (opsional)." };
const kt = (name, description, properties = {}, required = []) => ({
  name, description, inputSchema: { type: "object", properties, required, additionalProperties: false },
});
const klik = (name, d) => kt(name, d + " Screenshot sesudahnya ikut dikembalikan.", { coordinate: TITIK, text: TAHAN }, ["coordinate"]);
const KOMPUTER = [
  kt("screenshot", "Ambil screenshot tab yang aktif."),
  kt("zoom", "Perbesar satu bagian layar untuk membaca teks/angka kecil.", {
    region: { type: "array", items: { type: "integer" }, minItems: 4, maxItems: 4, description: "[x0, y0, x1, y1] dalam piksel screenshot." },
  }, ["region"]),
  klik("left_click", "Klik kiri."),
  klik("right_click", "Klik kanan."),
  klik("double_click", "Klik ganda."),
  klik("triple_click", "Klik tiga kali (memilih seluruh isi kolom)."),
  kt("left_click_drag", "Seret dari satu titik ke titik lain.", { start_coordinate: TITIK, coordinate: TITIK }, ["start_coordinate", "coordinate"]),
  kt("mouse_move", "Pindahkan kursor.", { coordinate: TITIK }, ["coordinate"]),
  kt("scroll", "Gulir layar.", {
    coordinate: TITIK,
    scroll_direction: { type: "string", enum: ["up", "down", "left", "right"] },
    scroll_amount: { type: "integer", description: "Banyaknya langkah gulir (1–30)." },
  }, ["coordinate", "scroll_direction", "scroll_amount"]),
  kt("type", "Ketik teks ke kolom yang sedang aktif.", { text: { type: "string" } }, ["text"]),
  kt("key", "Tekan tombol atau kombinasi, mis. 'ctrl+a', 'Tab'.", { text: { type: "string" }, repeat: { type: "integer" } }, ["text"]),
  kt("wait", "Tunggu beberapa detik (maks. 20).", { duration: { type: "number" } }, ["duration"]),
];
const NAMA_KOMPUTER = new Set(KOMPUTER.map((t) => t.name));

module.exports = { aktif, askJson, jalankan, serverMcp, pesanGalat, KOMPUTER, NAMA_KOMPUTER };
