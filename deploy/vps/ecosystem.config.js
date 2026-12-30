// PM2 untuk server (dipasang oleh deploy/vps/pasang.sh). Mac tidak memakai berkas ini.
// Batas memori lebih longgar daripada ../../ecosystem.config.js: restart di tengah robot
// berarti item Smartlink yang sedang dikerjakan terputus.
module.exports = {
  apps: [
    {
      name: "laundry",
      script: "server.js",
      cwd: require("path").join(__dirname, "..", ".."),
      env: { PORT: 3000 },
      max_memory_restart: "1200M",
      time: true,
    },
  ],
};
