/* Trang "Quan ly NAS" cho Cockpit: man hinh chinh, so lieu he thong, hop thoai, dieu huong.
   tep.js: quan ly file. chia-se.js: chia se. Hai phan do goi nas-helper tren NAS. */
(function () {
"use strict";

// Thong tin rieng cua tung may nam trong cau-hinh.js, do bo cai ghi
const CFG = Object.assign({ data: "/srv/nas", mountUnit: "", lock: "", owner: "nas", lan: "", immich: null, share: "", portainer: "", adguard: "", firewall: "nas", helper: "/usr/local/lib/nas/nas-helper", step: 2, keep: 150 }, window.NAS_CFG);
const $ = id => document.getElementById(id);
const vn = (n, d = 0) => Number(n).toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });
const bytes = n => {
  if (n == null || isNaN(n)) return "–";
  const u = ["B", "KB", "MB", "GB", "TB"]; let i = 0;
  while (n >= 1000 && i < 4) { n /= 1000; i++; }
  return vn(n, i > 1 && n < 10 ? 1 : 0) + " " + u[i];
};
const rate = n => bytes(n) + "/s";
const clock = (t, s) => new Date(t).toLocaleTimeString("vi-VN", s ? {} : { hour: "2-digit", minute: "2-digit" });
const when = t => {
  const d = new Date(t), today = new Date().toDateString() === d.toDateString();
  return clock(t) + (today ? " hôm nay" : " ngày " + d.toLocaleDateString("vi-VN", { day: "numeric", month: "numeric" }));
};
const duration = s => {
  const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return d ? `${d} ngày ${h} giờ` : h ? `${h} giờ ${m} phút` : `${m} phút`;
};

/* ---------- DOM ---------- */
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const k in props || {}) {
    if (k === "class") e.className = props[k];
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), props[k]);
    else if (props[k] === true) e.setAttribute(k, "");
    else if (props[k] !== false && props[k] != null) e.setAttribute(k, props[k]);
  }
  kids.flat().forEach(c => c != null && c !== false && e.append(c));
  return e;
}
function s(tag, attrs, ...kids) {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  kids.forEach(c => e.append(c));
  return e;
}
const STATE_LABEL = { good: "Tốt", warn: "Cần xem", crit: "Lỗi", unknown: "Chưa rõ" };
function icon(state) {
  const v = name => `var(--${name})`;
  const g = s("svg", { viewBox: "0 0 20 20", role: "img", "aria-label": STATE_LABEL[state] });
  const mark = (d, c) => s("path", { d, fill: "none", stroke: c, "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" });
  if (state === "good") g.append(s("circle", { cx: 10, cy: 10, r: 9, fill: v("good") }), mark("M6 10.4l2.7 2.7L14 7.6", "#fff"));
  else if (state === "warn") g.append(s("path", { d: "M10 1.8L19 18H1z", fill: v("warn"), stroke: v("warn"), "stroke-width": 1.5, "stroke-linejoin": "round" }), mark("M10 7.5v4.6M10 15v.1", "#191919"));
  else if (state === "crit") g.append(s("circle", { cx: 10, cy: 10, r: 9, fill: v("crit") }), mark("M7 7l6 6M13 7l-6 6", "#fff"));
  else g.append(s("circle", { cx: 10, cy: 10, r: 8, fill: "none", stroke: v("ink-2"), "stroke-width": 2 }), mark("M7 10h6", v("ink-2")));
  return g;
}
function table(heads, rows) {
  return h("table", {}, h("thead", {}, h("tr", {}, heads.map(x => h("th", { class: x.num ? "num" : null, scope: "col" }, x.t)))),
    h("tbody", {}, rows));
}
let toastTimer;
function toast(t) { $("toast").textContent = t; $("toast").hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $("toast").hidden = true; }, 5000); }

/* ---------- Bieu tuong net ---------- */
const G = {
  folder: "M3 7.5A2.5 2.5 0 0 1 5.5 5h3.6l2.2 2.4h7.2A2.5 2.5 0 0 1 21 9.900v6.600A2.500 2.500 0 0 1 18.500 19h-13A2.500 2.500 0 0 1 3 16.500z",
  share: "M12 15V3.500M8 7l4-3.500L16 7M7 10.500H6A2 2 0 0 0 4 12.500v6A2 2 0 0 0 6 20.500h12a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-1",
  pulse: "M3 12.500h4l2.500-7 4.500 13 2.500-6H21", shield: "M12 3l7.500 2.800v5.700c0 4.600-3.200 8-7.500 9.500-4.300-1.500-7.500-4.900-7.500-9.500V5.800zM8.800 12l2.300 2.300 4.200-4.500",
  sliders: "M4 7h9M17.500 7H20M4 17h3M11.500 17H20M15.250 4.750a2.250 2.250 0 1 0 0 4.500 2.250 2.250 0 0 0 0-4.500zM9.250 14.750a2.250 2.250 0 1 0 0 4.500 2.250 2.250 0 0 0 0-4.500z",
  swap: "M7 4.500v14M3.500 8L7 4.500 10.500 8M17 19.500v-14M13.500 16l3.500 3.500 3.500-3.500",
  usb: "M9 3.500h6v5H9zM7 8.500h10v8a4 4 0 0 1-4 4h-2a4 4 0 0 1-4-4z",
  log: "M7 3.500h10A1.500 1.500 0 0 1 18.500 5v14a1.500 1.500 0 0 1-1.500 1.500H7A1.500 1.500 0 0 1 5.500 19V5A1.500 1.500 0 0 1 7 3.500zM9 8.500h6M9 12h6M9 15.500h3.500",
  photo: "M5.500 4.500h13a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2zM3.700 16.500l5-5 4.500 4.500 2.500-2.500 4.700 4.500M15.500 8.200v.1", box: "M12 3l8 4.300v9.400L12 21l-8-4.300V7.300zM4.200 7.400L12 11.600l7.800-4.200M12 11.600V21",
  block: "M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17zM6 6l12 12", term: "M5 8l4 4-4 4M12 16.500h7", person: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4.500 20c.6-3.700 3.600-5.500 7.500-5.500s6.900 1.800 7.500 5.500",
  trash: "M4.500 6.500h15M9.500 6.500V4.500h5v2M6.500 6.500l.9 13h9.200l.9-13M10.200 10.500v5.500M13.800 10.500v5.500", lock: "M7 10.500h10A1.500 1.500 0 0 1 18.500 12v7a1.500 1.500 0 0 1-1.500 1.500H7A1.500 1.500 0 0 1 5.500 19v-7A1.500 1.500 0 0 1 7 10.500zM8.500 10.500V7.500a3.500 3.500 0 0 1 7 0v3",
  unlock: "M7 10.500h10A1.500 1.500 0 0 1 18.500 12v7a1.500 1.500 0 0 1-1.500 1.500H7A1.500 1.500 0 0 1 5.500 19v-7A1.500 1.500 0 0 1 7 10.500zM8.500 10.500V7a3.500 3.500 0 0 1 6.800-1.200",
  sync: "M5 10a7.500 7.500 0 0 1 13-3.500l2 2M20 4.500v4h-4M19 14a7.500 7.500 0 0 1-13 3.500l-2-2M4 19.500v-4h4",
  cloud: "M7 18.500a4.500 4.500 0 0 1-.6-8.960 6 6 0 0 1 11.500 1.460A3.800 3.800 0 0 1 17.500 18.500z",
  phone: "M8 3.500h8A1.500 1.500 0 0 1 17.500 5v14a1.500 1.500 0 0 1-1.500 1.500H8A1.500 1.500 0 0 1 6.500 19V5A1.500 1.500 0 0 1 8 3.500zM11 17.800h2",
  drive: "M6 5h12l2.500 8.500v4A1.500 1.500 0 0 1 19 19H5a1.500 1.500 0 0 1-1.500-1.500v-4zM3.700 13.500h16.600M16.500 16.300v.1", home: "M5 5h5.500v5.500H5zM13.500 5H19v5.500h-5.500zM5 13.500h5.500V19H5zM13.500 13.500H19V19h-5.500z", list: "M8.500 6.500H20M8.500 12H20M8.500 17.500H20M4.300 6.500v.1M4.300 12v.1M4.300 17.500v.1",
  search: "M10.500 4.500a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM15 15l5 5", plus: "M12 5v14M5 12h14", up: "M12 16V4.500M7.500 8.500L12 4.500l4.500 4M5 19.500h14", down: "M12 4.500V16M7.500 12l4.500 4 4.500-4M5 19.500h14", more: "M5.500 12v.1M12 12v.1M18.500 12v.1",
  check: "M5 12.500l4.500 4.500L19 7.500", next: "M9.500 5.500L16 12l-6.500 6.500", back: "M14.500 5.500L8 12l6.500 6.500", x: "M6 6l12 12M18 6L6 18", link: "M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700l1-1",
  globe: "M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17zM3.500 12h17M12 3.500c2.500 2.500 3.500 5.300 3.500 8.500s-1 6-3.500 8.500c-2.500-2.500-3.500-5.300-3.500-8.500s1-6 3.500-8.500z", inbox: "M12 3.500V12M8.500 9L12 12.500 15.500 9M4 13.500h4l1.500 2.500h5l1.500-2.500h4v5a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 18.500z",
  file: "M7 3.500h7l4.500 4.500v11a1.500 1.500 0 0 1-1.500 1.500H7A1.500 1.500 0 0 1 5.500 19V5A1.500 1.500 0 0 1 7 3.500zM14 3.500V8h4.500", play: "M8 5.500v13l10.500-6.500z", music: "M9 17.500V6l10-2v11.500M9 17.500a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0zM19 15.500a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0z",
  edit: "M5 19l.8-3.700L16 5.100a1.700 1.700 0 0 1 2.400 0l.5.5a1.700 1.700 0 0 1 0 2.400L8.700 18.200z", copy: "M9 8.500h9A1.500 1.500 0 0 1 19.500 10v9a1.500 1.500 0 0 1-1.500 1.500H9A1.500 1.500 0 0 1 7.500 19v-9A1.500 1.500 0 0 1 9 8.500zM16 8.500V5A1.500 1.500 0 0 0 14.500 3.500H6A1.500 1.500 0 0 0 4.500 5v9A1.500 1.500 0 0 0 6 15.500h1.500", info: "M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17zM12 11v5M12 8v.1", undo: "M8 5L4 9l4 4M4 9h10a5.500 5.500 0 0 1 0 11h-3"
};
const glyph = (n, cls) => s("svg", { viewBox: "0 0 24 24", class: "gl " + (cls || ""), "aria-hidden": "true" }, s("path", { d: G[n] }));

/* ---------- Giao dien sang / toi theo Cockpit ---------- */
function theme(style) {
  style = style || localStorage.getItem("shell:style") || "auto";
  const dark = style === "dark" || (style === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}
theme();
addEventListener("storage", e => { if (e.key === "shell:style") theme(); });
addEventListener("cockpit-style", e => theme(e.detail && e.detail.style));
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => theme());

/* ---------- Chay lenh ---------- */
const run = (args, opt) => cockpit.spawn(args, Object.assign({ err: "message", environ: ["LC_ALL=C.UTF-8"] }, opt));
const root = args => run(args, { superuser: "require" });

/* ---------- Trang thai ---------- */
const st = { admin: null, immich: null, units: {}, df: {}, clients: null, backup: null, share: null, ssh: null, authFail: null, updates: null, fast: null };
const hist = [];

/* ---------- So lieu nhanh: mot tien trinh, 2 giay mot lan ---------- */
let stream = null, prev = null;
const FAST = `z=; for d in /sys/class/thermal/thermal_zone*; do [ -r $d/temp ] || continue; [ -n "$z" ] || z=$d/temp; case "$(cat $d/type 2>/dev/null)" in x86_pkg_temp|cpu*|soc*) z=$d/temp; break;; esac; done; i=$(ip -o route show default 2>/dev/null | sed -n 's/.* dev \\([^ ]*\\).*/\\1/p' | head -n 1); while :; do grep -hE "^cpu |^Mem(Total|Available):|^ *\${i:-khong-co}:" /proc/stat /proc/meminfo /proc/net/dev; t=0; [ -z "$z" ] || { read -r t < "$z"; } 2>/dev/null; t=\${t:-0}; read -r u x < /proc/uptime; read -r l y < /proc/loadavg; echo "misc $t $u $l"; set -- /sys/class/block/sd*; echo "usb $*"; sleep ${CFG.step}; done`;
function startFast() {
  if (stream) return;
  let buf = "", cur = {};
  const mine = stream = run(["sh", "-c", FAST], { err: "ignore" });
  prev = null;
  mine.stream(data => {
    buf += data;
    const lines = buf.split("\n"); buf = lines.pop();
    lines.forEach(line => {
      const f = line.trim().split(/[\s:]+/);
      if (f[0] === "cpu") { const v = f.slice(1).map(Number); cur.idle = v[3] + v[4]; cur.total = v.slice(0, 8).reduce((a, b) => a + b, 0); }
      else if (f[0] === "MemTotal") cur.mt = f[1] * 1024;
      else if (f[0] === "MemAvailable") cur.ma = f[1] * 1024;
      else if (f[0] === "usb") blocks(line);
      else if (f[0] === "misc") { cur.temp = f[1] / 1000; cur.up = +f[2]; cur.load = +f[3]; cur.t = Date.now(); sample(cur); cur = {}; }
      else if (f.length > 16) { cur.rx = +f[1]; cur.tx = +f[9]; }
    });
  });
  const ended = () => { if (stream === mine) { stream = null; if (!document.hidden) setTimeout(startFast, 5000); } };
  mine.then(ended, ended);
}
let seen = null;
function blocks(l) { if (l === seen || !st.admin) return; const first = seen === null; seen = l; setTimeout(() => window.NAS.usbChanged(first), first ? 0 : 2500); }
function stopFast() { const x = stream; stream = null; if (x) x.close("terminated"); }
function sample(c) {
  if (prev && c.total > prev.total) {
    const dt = Math.max(.5, (c.t - prev.t) / 1000);
    hist.push({ t: c.t, cpu: 100 * (1 - (c.idle - prev.idle) / (c.total - prev.total)), mem: 100 * (1 - c.ma / c.mt), used: c.mt - c.ma, temp: c.temp,
      rx: Math.max(0, (c.rx - prev.rx) / dt) || 0, tx: Math.max(0, (c.tx - prev.tx) / dt) || 0 });
    if (hist.length > CFG.keep) hist.shift();
  }
  prev = c; st.fast = c;
  drawStrips(); drawDevice(); drawOverall(); if (!$("home").hidden) drawHome();
}

/* ---------- So lieu cham: 15 giay mot lan ---------- */
const DISK = CFG.mountUnit, SMBU = (CFG.smb || "smbd") + ".service", SSHU = (CFG.ssh || "ssh") + ".service", FWD = CFG.firewall === "firewalld";      // moi dong Linux dat ten dich vu mot kieu
const UNITS = [SMBU, SSHU, SSHU.replace("service", "socket"), "firewalld.service", "nas-tu-va.timer", "cockpit.socket", "nas-firewall.service", "nas-web.service", "nas-ftp.service", "nas-dongbo.service", ...(DISK ? [DISK] : [])];
// RAM that su cua tung dich vu: khong tinh bo nho dem file, vi may tu lay lai duoc khi can
const MEM = "cd /sys/fs/cgroup/system.slice || exit 0; for u; do [ -r \"$u/memory.stat\" ] && awk -v u=\"$u\" '/^(anon|shmem) /{s+=$2}END{print u, s+0}' \"$u/memory.stat\"; done; true";
async function loadUnits() {
  const mem = {}; await run(["sh", "-c", MEM, "ram", ...UNITS]).then(o => o.split("\n").forEach(l => { const [u, v] = l.split(" "); if (v) mem[u] = +v; }), () => {}); st.mem = mem;
  const out = await run(["systemctl", "show", "--timestamp=unix", "-p", "Id,LoadState,ActiveState,UnitFileState,ActiveEnterTimestamp", ...UNITS]);
  out.split(/\n\n+/).forEach(b => {
    const o = {}; b.split("\n").forEach(l => { const i = l.indexOf("="); if (i > 0) o[l.slice(0, i)] = l.slice(i + 1); });
    if (o.Id) st.units[o.Id] = o;
  });
  const a = st.units[SSHU], b = st.units[SSHU.replace("service", "socket")]; if (a && b && a.ActiveState !== "active" && b.ActiveState === "active") st.units[SSHU] = b;     // Ubuntu mo SSH qua socket
}
function httpGet(path) {
  const c = cockpit.http({ address: CFG.immich.host, port: CFG.immich.port });
  const timeout = new Promise((_, no) => setTimeout(() => no(new Error("timeout")), 6000));
  return Promise.race([c.get(path), timeout]).finally(() => c.close());
}
async function loadImmich() {
  if (!CFG.immich) return;
  try {
    const t = performance.now(); const r = JSON.parse(await httpGet("/api/server/ping"));
    const ms = performance.now() - t;
    const old = st.immich || {};
    st.immich = { ok: r.res === "pong", ms, ver: old.ver };
    if (!old.ver) httpGet("/api/server/version").then(x => { const v = JSON.parse(x); st.immich.ver = `${v.major}.${v.minor}.${v.patch}`; drawPath(); }).catch(() => {});
  } catch (e) { st.immich = { ok: false, ver: (st.immich || {}).ver }; }
}
async function loadDf() {
  const one = async (path, opt) => {
    const out = await run(["df", "-B1", "--output=size,used,avail,target", path], opt);
    const f = out.trim().split("\n").pop().trim().split(/\s+/);
    return { size: +f[0], used: +f[1], avail: +f[2], target: f[3] };
  };
  st.df.root = await one("/").catch(() => null);
  st.df.ssd = st.admin ? await one(CFG.data, { superuser: "require" }).catch(() => null) : null;
}
async function loadClients() {
  if (!st.admin) { st.clients = null; return; }
  try {
    const j = JSON.parse(await run(["smbstatus", "-j"], { superuser: "require", err: "ignore" }));
    const tcons = Object.values(j.tcons || {});
    st.clients = Object.values(j.sessions || {}).map(x => {
      const mine = tcons.filter(t => String(t.session_id) === String(x.session_id) && t.service !== "IPC$");
      const ip = String(x.hostname || "").match(/(\d+\.){3}\d+/);
      return { ip: ip ? ip[0] : (x.remote_machine || "?"), user: x.username || "?", shares: [...new Set(mine.map(t => t.service))],
        proto: x.session_dialect || "", since: mine.map(t => Date.parse(String(t.connected_at).replace(/([+-]\d\d)(\d\d)$/, "$1:$2"))).filter(Boolean).sort()[0] };
    });
  } catch (e) { st.clients = undefined; }
}
async function loadBackup() {
  if (!st.admin || !CFG.immich || !CFG.lock) { st.backup = null; return; }
  try {
    const out = await root(["find", `${CFG.data}/${CFG.lock}/backups`, "-maxdepth", "1", "-name", "immich-db-backup-*.sql.gz", "-printf", "%T@ %s\\n"]);
    const l = out.trim().split("\n").filter(Boolean).map(x => x.split(" ").map(Number)).sort((a, b) => a[0] - b[0]);
    st.backup = l.length ? { t: l[l.length - 1][0] * 1000, size: l[l.length - 1][1], count: l.length } : { count: 0 };
  } catch (e) { st.backup = undefined; }
}
async function loadShare() {
  try {
    const out = await run(["testparm", "-s"], { err: "ignore" });
    const secs = out.split(/^\[/m).slice(1).map(x => ({ name: x.split("]")[0], body: x }));
    const shares = secs.filter(x => x.name !== "global");
    st.share = { names: shares.map(x => x.name), guest: shares.filter(x => /guest ok\s*=\s*yes/i.test(x.body)).map(x => x.name),
      open: shares.filter(x => !/valid users\s*=/i.test(x.body)).map(x => x.name) };
  } catch (e) { st.share = undefined; }
}
async function loadSecurity() {
  if (PM !== "apt") {
    const o = await run(["sh", "-c", "systemctl is-active nas-tu-va.timer dnf-automatic.timer dnf-automatic-install.timer dnf5-automatic.timer; true"], { err: "ignore" }).catch(() => ""), on = /^active$/m.test(o);
    st.auto = { on, none: !on && CFG.va === "khong-co" };
  } else try {
    const out = await run(["apt-config", "dump"]);
    const v = k => (out.match(new RegExp(`^APT::Periodic::${k} "(.*)";`, "m")) || [])[1];
    const on = x => x !== undefined && x !== "" && x !== "0";
    st.auto = { on: v("Enable") !== "0" && on(v("Update-Package-Lists")) && on(v("Unattended-Upgrade")) };
  } catch (e) { st.auto = undefined; }
  try {
    const out = st.admin ? await root(["sh", "-c", "mkdir -p /run/sshd; /usr/sbin/sshd -T"]) : await run(["sh", "-c", "cat /etc/ssh/sshd_config.d/*.conf /etc/ssh/sshd_config 2>/dev/null; true"]);
    const m = out.match(/^\s*PasswordAuthentication\s+(\S+)/im);
    st.ssh = { password: !m || m[1].toLowerCase() !== "no" };
  } catch (e) { st.ssh = undefined; }
  try {
    const out = await run(["journalctl", "--since", "-24h", "--no-pager", "-q", "-o", "cat", "-t", "sshd", "-t", "cockpit-session"]);
    st.authFail = (out.match(/authentication failure;|Failed (password|publickey)|Invalid user|authenticating user .*\[preauth\]/g) || []).length;
  } catch (e) { st.authFail = undefined; }
}
const PM = CFG.pm || "apt";
const NEVRA = /^(.+)-[^-]+-[^-]+\.[a-z0-9_]+$/;
// Moi trinh goi in danh sach mot kieu. sec: undefined la khong biet goi nao la ban va bao mat
const UPD = {
  dnf: async () => {
    const all = await run(["sh", "-c", "dnf -q check-update; [ $? = 100 ] || [ $? = 0 ]"], { err: "ignore" }), adv = await run(["dnf", "-q", "updateinfo", "list", "--security"], { err: "ignore" }).catch(() => "");
    const sec = new Set(adv.split(/\s+/).map(x => (x.match(NEVRA) || [])[1]).filter(Boolean));
    return all.split(/^Obsoleting/m)[0].split("\n").map(l => l.match(/^(\S+)\.(\w+)\s+(\S+)\s+\S+\s*$/)).filter(Boolean).map(m => ({ name: m[1], sec: sec.has(m[1]), ver: m[3] }));
  },
  zypper: async () => (await run(["zypper", "-q", "--no-refresh", "list-updates"], { err: "ignore" })).split("\n").map(l => l.split("|").map(x => x.trim())).filter(c => c.length > 4 && c[0] === "v").map(c => ({ name: c[2], ver: c[4] })),
  pacman: async () => (await run(["sh", "-c", "pacman -Qu; true"], { err: "ignore" })).split("\n").map(l => l.match(/^(\S+) \S+ -> (\S+)/)).filter(Boolean).map(m => ({ name: m[1], ver: m[2] }))
};
async function loadUpdates() {
  try {
    if (UPD[PM]) { st.updates = await UPD[PM](); return; }
    const out = await run(["apt", "list", "--upgradable"], { err: "ignore" });
    st.updates = out.split("\n").map(l => l.match(/^([^/]+)\/(\S+) (\S+)/)).filter(Boolean).map(m => ({ name: m[1], sec: /-security/.test(m[2]), ver: m[3] }));
  } catch (e) { st.updates = undefined; }
}
let busy = false, again = false;
async function slow() {
  if (busy) { again = true; return; } busy = true;
  try {
    await Promise.all([loadUnits().catch(() => {}), loadImmich(), loadDf(), loadClients(), loadShare()]);
    drawAll();
  } finally { busy = false; if (again) { again = false; slow(); } }
}
async function rare() { await Promise.all([loadBackup(), loadSecurity()]); drawAll(); }

/* ---------- Danh gia ---------- */
const active = u => (st.units[u] || {}).ActiveState;
function nodes() {
  const im = st.immich, c = st.clients, ssdOn = DISK ? active(DISK) : "active", smb = active(SMBU), d = st.df.ssd, b = st.backup;
  const IM = CFG.immich, linked = c && IM ? c.filter(x => x.ip === IM.host && x.shares.includes(CFG.share)) : [];
  const pct = d ? d.used / d.size : 0, age = b && b.t ? (Date.now() - b.t) / 3.6e6 : null;
  return [
    IM && { name: "Immich", state: !im ? "unknown" : im.ok ? "good" : "crit", text: !im ? "Đang kiểm tra" : im.ok ? "Đang chạy" : "Không trả lời",
      more: im && im.ok ? `${im.ver ? "Bản " + im.ver + ", t" : "T"}rả lời sau ${vn(im.ms)} ms` : `${IM.host}:${IM.port}` },
    !CFG.share && { name: "Chia sẻ file", state: !smb ? "unknown" : smb === "active" ? "good" : "crit", text: !smb ? "Đang kiểm tra" : smb === "active" ? "Samba đang chạy" : "Samba đang tắt", more: c ? (c.length ? `${vn(c.length)} máy đang kết nối` : "Chưa có máy nào kết nối") : "Windows, macOS, iPad, TV" },
    IM && CFG.share && { name: "Share " + CFG.share, state: !smb ? "unknown" : smb !== "active" ? "crit" : c ? (linked.length ? "good" : "warn") : "good",
      text: !smb ? "Đang kiểm tra" : smb !== "active" ? "Samba đang tắt" : c ? (linked.length ? "Immich đang kết nối" : "Immich chưa kết nối") : "Samba đang chạy",
      more: linked.length ? `Tài khoản ${linked[0].user}` : c ? `Chờ ${IM.host}` : "Cần quyền quản trị để xem kết nối" },
    { name: "Ổ dữ liệu", state: !ssdOn ? "unknown" : ssdOn !== "active" ? "crit" : pct > .92 ? "crit" : pct > .82 ? "warn" : "good",
      text: !ssdOn ? "Đang kiểm tra" : ssdOn !== "active" ? "Chưa được gắn vào NAS" : d ? `Còn trống ${bytes(d.avail)}` : "Đã gắn",
      more: CFG.data },
    IM && CFG.lock && { name: "Bản lưu database", state: b == null ? "unknown" : !b.count ? "crit" : age > 50 ? "warn" : "good",
      text: b === null ? "Cần quyền quản trị" : b === undefined ? "Không đọc được" : !b.count ? "Chưa có bản nào" : when(b.t),
      more: b && b.count ? `${bytes(b.size)}, đang giữ ${b.count} bản` : "Immich tự tạo mỗi ngày" }
  ].filter(Boolean);
}
const noFw = () => (st.units["nas-firewall.service"] || {}).LoadState === "not-found";
function checks() {
  const fw = FWD ? active("firewalld.service") : noFw() ? "none" : active("nas-firewall.service"), sh = st.share, up = st.auto, f = st.authFail;
  return [
    { state: !fw ? "unknown" : fw === "none" ? (CFG.firewall === "khac" ? "unknown" : "warn") : fw === "active" ? "good" : "crit", title: "Tường lửa", short: fw === "none" ? "chưa có tường lửa của NAS" : "tường lửa đang tắt",
      desc: fw === "none" ? (CFG.firewall === "khac" ? "Máy này dùng tường lửa riêng (ufw hoặc firewalld), trang này không quản lý. Khi bật cách chia sẻ mới, bạn tự mở cổng ở đó." : "Chưa cài. Chạy lại bộ cài với --firewall để chỉ mở các cổng cần dùng cho mạng nhà.") : fw === "active" && FWD ? "Đang bật, dùng firewalld của máy. NAS tự mở và đóng cổng chia sẻ cho mạng nhà, các luật khác của bạn giữ nguyên." : fw === "active" ? `Đang bật. Chỉ mạng nhà vào được SSH (22), chia sẻ file (445), Cockpit (9090)${active("nas-web.service") === "active" ? ", web chia sẻ (8443)" : ""}${active("nas-ftp.service") === "active" ? ", FTP hoặc SFTP" : ""}.` : "Đang tắt. Mọi cổng của NAS đều mở với mạng nhà." },
    { state: !st.ssh ? "unknown" : st.ssh.password ? "warn" : "good", title: "Đăng nhập SSH", short: "SSH đang cho dùng mật khẩu",
      desc: !st.ssh ? "Chưa đọc được cấu hình SSH." : st.ssh.password ? "Đang cho đăng nhập bằng mật khẩu, dễ bị dò." : "Chỉ nhận key, đã tắt mật khẩu." },
    { state: !sh ? "unknown" : sh.guest.length ? "crit" : sh.open.length ? "warn" : "good", title: "Quyền vào share", short: "có share chưa giới hạn người dùng",
      desc: !sh ? "Chưa đọc được cấu hình Samba." : sh.guest.length ? `Khách không cần mật khẩu vẫn vào được: ${sh.guest.join(", ")}.` : sh.open.length ? `Mọi tài khoản Samba đều vào được: ${sh.open.join(", ")}.` : `Khách bị chặn. Chỉ tài khoản được phép mới vào được: ${sh.names.join(", ")}.` },
    { state: !up || up.none ? "unknown" : up.on ? "good" : "warn", title: "Tự cài bản vá", short: "tự cài bản vá đang tắt",
      desc: !up ? "Chưa đọc được cấu hình cập nhật." : up.none ? "Dòng Linux này không có kênh bản vá riêng. Bạn tự cập nhật cả máy, nên làm mỗi tuần một lần." : up.on ? "Đang bật. NAS tự tải và cài bản vá mỗi ngày." : "Đang tắt, nên bản vá bảo mật không tự được cài." },
    { state: f == null ? "unknown" : f > 20 ? "warn" : "good", title: "Đăng nhập sai vào SSH và Cockpit trong 24 giờ", short: "có nhiều lần đăng nhập sai",
      desc: f == null ? "Chưa đọc được nhật ký đăng nhập." : f === 0 ? "Không có lần nào." : `${vn(f)} lần.${f > 20 ? " Nhiều bất thường, xem mục Nhật ký." : ""}` }
  ];
}
function issues() {
  const n = nodes().filter(x => x.state === "crit" || x.state === "warn").map(x => ({ state: x.state, text: `${x.name}: ${x.text.toLowerCase()}` }));
  const c = checks().filter(x => x.state === "crit" || x.state === "warn").map(x => ({ state: x.state, text: x.short }));
  const last = hist[hist.length - 1], extra = [];
  if (last && last.temp >= 80) extra.push({ state: "warn", text: `CPU nóng ${vn(last.temp)} °C` });
  if (st.df.root && st.df.root.used / (st.df.root.used + st.df.root.avail) > .88) extra.push({ state: "warn", text: "bộ nhớ hệ thống sắp đầy" });
  return [...n, ...c, ...extra];
}

/* ---------- Ve ---------- */
let lastOverall = "";
function drawOverall() {
  if (CFG.immich && !st.immich || !st.units[SMBU]) return;
  const l = issues(), state = l.some(x => x.state === "crit") ? "crit" : l.length ? "warn" : "good";
  const title = !l.length ? "NAS đang hoạt động tốt" : l.length === 1 ? "Có 1 mục cần xem" : `Có ${l.length} mục cần xem`;
  const txt = l.map(x => x.text).join("; ");
  const sub = l.length ? txt.charAt(0).toUpperCase() + txt.slice(1) + "." : st.fast ? `Đã chạy liên tục ${duration(st.fast.up)}.${st.admin === false ? " Một số mục cần quyền quản trị mới kiểm tra được." : ""}` : "";
  if (state + title !== lastOverall) { lastOverall = state + title; $("overall-icon").replaceChildren(icon(state)); $("overall").textContent = title; }
  if ($("overall-sub").textContent !== sub) $("overall-sub").textContent = sub;
}
function drawPath() {
  $("path").replaceChildren(...nodes().map(n => h("li", { "data-state": n.state }, h("span", { class: "dot" }, icon(n.state)),
    h("div", { class: "name" }, n.name), h("div", { class: "state" }, n.text), h("div", { class: "more" }, n.more))));
}
function meter(name, d, note) {
  if (!d) return h("div", { class: "meter" }, h("div", { class: "row" }, h("b", {}, name)), h("p", { class: "muted" }, note));
  const p = 100 * d.used / (d.used + d.avail), cls = p > 92 ? "crit" : p > 82 ? "warn" : "";
  const i = h("i"); i.style.width = p.toFixed(1) + "%";
  return h("div", { class: "meter" }, h("div", { class: "row" }, h("b", {}, name), h("span", {}, vn(p) + "%")),
    h("div", { class: "bar " + cls, role: "meter", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.round(p), "aria-label": name }, i),
    h("p", { class: "muted" }, `Đã dùng ${bytes(d.used)} trên ${bytes(d.size)}, trống ${bytes(d.avail)}`));
}
function drawStorage() {
  $("storage").replaceChildren(
    meter("Ổ dữ liệu", st.df.ssd, st.admin ? "Không đọc được dung lượng ổ dữ liệu." : "Cần quyền quản trị để xem dung lượng."),
    meter("Bộ nhớ hệ thống", st.df.root, "Không đọc được."));
}
const device = { name: "", os: "", kernel: "", cores: "–" };
function drawDevice() {
  const f = st.fast; if (!f) return;
  const rows = [["Tên máy", device.name], ["Địa chỉ", location.hostname], ["Hệ điều hành", device.os], ["Nhân Linux", device.kernel], ["Đã chạy", duration(f.up)], ["Tải trung bình", `${vn(f.load, 2)} trên ${device.cores} nhân`]];
  $("device").replaceChildren(...rows.filter(r => r[1]).flatMap(r => [h("dt", {}, r[0]), h("dd", {}, r[1])]));
}
function drawClients() {
  const c = st.clients, box = $("clients");
  if (c === null) return box.replaceChildren(h("p", { class: "muted" }, "Cần quyền quản trị để xem máy đang kết nối."));
  if (c === undefined) return box.replaceChildren(h("p", { class: "muted" }, "Không đọc được danh sách kết nối từ Samba."));
  if (!c.length) return box.replaceChildren(h("p", { class: "muted" }, "Chưa có máy nào kết nối."));
  box.replaceChildren(table([{ t: "Máy" }, { t: "Tài khoản" }, { t: "Share" }, { t: "Giao thức" }, { t: "Kết nối từ", num: true }],
    c.map(x => h("tr", {}, h("td", { class: "num" }, x.ip + (CFG.immich && x.ip === CFG.immich.host ? " (Immich)" : "")), h("td", {}, x.user), h("td", {}, x.shares.join(", ") || "–"), h("td", {}, x.proto.replace("SMB3_11", "SMB 3.1.1") || "–"), h("td", { class: "num" }, x.since ? when(x.since) : "–")))));
}
/* Cong tac cua trang Dich vu: goi dung lenh ma ung dung Chia se va Dong bo dung, nen hai noi luon khop nhau */
async function webSwitch(on) {
  if (on) { await helper(["dav", "1"]); return "Đã bật WebDAV"; }
  const S = await helper(["state"]), off = async () => { await helper(["dav", "0"]); for (const l of S.links) await helper(["link-del", l.k]); return "Đã tắt web chia sẻ"; };
  if (!S.links.length) return off();
  return new Promise(ok => ask({ title: "Tắt web chia sẻ?", body: `${vn(S.links.length)} link đang mở sẽ bị thu hồi. Người đang giữ link không dùng được nữa.`, ok: "Tắt và thu hồi", danger: true, action: async () => { ok(await off()); }, closed: () => ok("") }));
}
async function ftpSwitch(on) {
  if (on) { await helper(["proto", "sftp", "1"]); return "Đã bật SFTP"; }
  const F = (await helper(["state"])).ftp; for (const k of Object.keys(F)) if (F[k]) await helper(["proto", k, "0"]); return "Đã tắt FTP và SFTP";
}
async function syncSwitch(on) { await helper(["dongbo-on", on ? "1" : "0"]); return on ? "Đã bật đồng bộ thiết bị" : "Đã tắt đồng bộ thiết bị"; }
const turning = {};
async function flip(x, on) {
  if (turning[x.u] !== undefined) return; turning[x.u] = on; drawServices();
  try { const m = await x.sw(on); if (m) toast(m); } catch (e) { toast(e.message); }
  await loadUnits().catch(() => {}); delete turning[x.u]; drawServices(); slow();
}
const SERVICES = [
  { u: SMBU, t: "Chia sẻ file (Samba)", d: CFG.immich && CFG.share ? "Immich đọc và ghi ảnh qua dịch vụ này." : "Cho Windows, macOS, iPad, Android và TV mở thư mục của NAS.", acts: ["restart"], warn: true },
  { u: "nas-firewall.service", t: "Tường lửa", d: "Chỉ mở SSH, chia sẻ file và Cockpit cho mạng nhà.", acts: ["toggle"] },
  { u: "nas-web.service", t: "Web chia sẻ", d: "Phục vụ WebDAV và các link tải, nhận file.", optional: true, sw: webSwitch, go: "#/chia-se/webdav" },
  { u: "nas-ftp.service", t: "FTP và SFTP", d: "Cho phần mềm FTP, camera, máy quét. Công tắc này bật SFTP, là kiểu có mã hoá.", optional: true, sw: ftpSwitch, go: "#/chia-se/ftp" },
  { u: "nas-dongbo.service", t: "Đồng bộ thiết bị", d: "Giữ thư mục giống nhau giữa NAS và điện thoại, máy tính.", optional: true, sw: syncSwitch, go: "#/dong-bo/thiet-bi" },
  { u: SSHU, t: "SSH", d: "Đăng nhập dòng lệnh bằng key. Luôn bật để còn đường vào NAS khi web hỏng." },
  { u: "cockpit.socket", t: "Cockpit", d: "Trang quản trị bạn đang dùng. Tắt thì không mở lại được từ đây." }
];
function drawServices() {
  $("services").replaceChildren(...SERVICES.filter(x => x.u !== "nas-firewall.service" || !noFw()).map(x => {
    const u = st.units[x.u] || {}, on = u.ActiveState === "active", mem = (st.mem || {})[x.u] || 0, wait = turning[x.u];
    const state = !u.ActiveState ? "unknown" : on ? "good" : x.optional && u.ActiveState !== "failed" ? "unknown" : "crit", since = +(u.ActiveEnterTimestamp || "").replace("@", "") * 1000;
    const info = wait !== undefined ? (wait ? "Đang bật…" : "Đang tắt…") : !u.ActiveState ? "Đang kiểm tra" : on ? `Chạy từ ${when(since)}${mem > 5e5 ? ", dùng " + bytes(mem) + " RAM" : ""}` : u.ActiveState === "failed" ? "Bị lỗi" : "Đang tắt";
    const b = (t, verb) => h("button", { class: "btn small", type: "button", disabled: !st.admin, title: st.admin ? null : "Cần quyền quản trị", "aria-label": `${t} ${x.t}`, onclick: () => serviceDialog(x, verb, t) }, t);
    const acts = (u.ActiveState ? x.acts || [] : []).map(a => a === "restart" ? (on ? b("Khởi động lại", "restart") : b("Bật", "start")) : on ? b("Dừng", "stop") : b("Bật", "start"));
    if (x.sw && u.ActiveState) acts.push(h("a", { class: "btn small", href: x.go, "aria-label": "Cài đặt " + x.t }, "Cài đặt"), h("button", { type: "button", class: "switch", role: "switch", "aria-checked": String(wait !== undefined ? wait : on), "aria-label": "Bật " + x.t, disabled: !st.admin || wait !== undefined, title: st.admin ? null : "Cần quyền quản trị", onclick: () => flip(x, !on) }));
    return h("li", {}, icon(state), h("div", {}, h("div", { class: "title" }, x.t, h("span", { class: "muted" }, info)), h("div", { class: "desc" }, x.d)), h("div", { class: "acts" }, acts));
  }));
}
function drawChecks() {
  $("checks").replaceChildren(...checks().map(c => h("li", {}, icon(c.state), h("div", {}, h("div", { class: "title" }, c.title), h("div", { class: "desc" }, c.desc)), h("div", { class: "acts" }))));
}
function drawUpdates() {
  const u = st.updates, box = $("updates");
  if (u === null) return box.replaceChildren(h("p", { class: "muted" }, "Đang đọc danh sách gói…"));
  if (u === undefined) return box.replaceChildren(h("p", { class: "muted" }, "Không đọc được danh sách gói."));
  $("upd-title").textContent = u.length ? `${vn(u.length)} gói chờ cập nhật` : "Gói chờ cập nhật";
  if (!u.length) return box.replaceChildren(h("p", { class: "muted" }, "Mọi gói đều mới nhất."));
  const known = PM === "apt" || PM === "dnf", sec = u.filter(x => x.sec), list = l => h("ul", { class: "pkgs" }, l.map(x => h("li", {}, x.name, " ", h("span", { class: "muted" }, x.ver))));
  box.replaceChildren(h("p", {}, `${known ? vn(sec.length) + " gói là bản vá bảo mật. " : ""}Trước khi cập nhật toàn bộ, hãy sao lưu ảnh và dừng Immich, vì có thể phải khởi động lại NAS.`),
    sec.length ? h("details", {}, h("summary", {}, `Bản vá bảo mật (${sec.length})`), list(sec)) : "",
    h("details", {}, h("summary", {}, `${known ? "Gói khác" : "Danh sách"} (${u.length - sec.length})`), list(u.filter(x => !x.sec))));
}
function drawAll() { drawHome(); drawOverall(); drawPath(); drawStorage(); drawClients(); drawServices(); drawChecks(); drawUpdates(); }

/* ---------- Bieu do dai, chung truc thoi gian ---------- */
const deg = t => t > 0 ? vn(t) + " °C" : "–";                      // may ao va mot so may khong co cam bien
const STRIPS = [
  { id: "cpu", label: "CPU", keys: ["cpu"], max: () => 100, tick: "100%", val: p => vn(p.cpu) + "%", sub: () => device.cores + " nhân" },
  { id: "mem", label: "RAM", keys: ["mem"], max: () => 100, tick: "100%", val: p => vn(p.mem) + "%", sub: p => bytes(p.used) },
  { id: "temp", label: "Nhiệt độ", keys: ["temp"], max: () => 100, tick: "100 °C", val: p => deg(p.temp), sub: () => "chip xử lý" },
  { id: "net", label: "Mạng", keys: ["rx", "tx"], max: null }
];
const parts = {}; let hover = -1;
function buildStrips() {
  STRIPS.forEach(d => {
    const svg = s("svg", { "aria-hidden": "true" }), read = h("div");
    parts[d.id] = { svg, read };
    $("strips").append(h("div", { class: "strip" }, h("div", {}, h("div", { class: "label" }, d.label), read), svg));
  });
  $("strips").append(h("div", { class: "axis num" }, h("span", { id: "ax0" }), h("span", { id: "ax1" })));
  new ResizeObserver(drawStrips).observe($("strips"));
}
const niceMax = v => { const p = Math.pow(10, Math.floor(Math.log10(Math.max(v, 1e4)))); return [1, 2, 5, 10].map(k => k * p).find(x => x >= v) || v; };
const PAD = 52, H = 86, SPAN = CFG.keep * CFG.step * 1000;
function geom() { const w = parts.cpu.svg.clientWidth, t1 = hist.length ? hist[hist.length - 1].t : Date.now(); return { w: Math.max(40, w - PAD), t1, t0: t1 - SPAN }; }
function drawStrips() {
  if (!hist.length || $("p-hoat-dong").hidden || $("win").hidden) return;
  const g = geom(), x = t => g.w * (t - g.t0) / SPAN, last = hist[hist.length - 1], at = hover >= 0 && hist[hover] ? hist[hover] : null;
  STRIPS.forEach(d => {
    const { svg, read } = parts[d.id];
    const mx = d.max ? d.max() : niceMax(Math.max(...hist.map(p => Math.max(p.rx, p.tx)))), y = v => H - 3 - (H - 9) * Math.min(1, v / mx);
    svg.setAttribute("viewBox", `0 0 ${g.w + PAD} ${H}`);
    const kids = [0, mx].map(v => s("line", { class: "g-line", x1: 0, x2: g.w, y1: y(v), y2: y(v) }));
    kids.push(s("text", { class: "g-text", x: g.w + 8, y: y(mx) + 4 }, d.tick || rate(mx).replace("/s", "")), s("text", { class: "g-text", x: g.w + 8, y: y(0) + 1 }, "0"));
    const seg = []; let run1 = [];
    hist.forEach((p, i) => { if (i && p.t - hist[i - 1].t > CFG.step * 4000) { seg.push(run1); run1 = []; } if (p.t >= g.t0) run1.push(p); }); seg.push(run1);
    d.keys.forEach((k, i) => seg.filter(r => r.length).forEach(r => {
      const line = r.map((p, j) => `${j ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p[k]).toFixed(1)}`).join("");
      if (d.keys.length === 1) kids.push(s("path", { class: "a" + (i + 1), d: `${line}L${x(r[r.length - 1].t).toFixed(1)} ${y(0)}L${x(r[0].t).toFixed(1)} ${y(0)}Z` }));
      kids.push(s("path", { class: "l" + (i + 1), d: line }));
    }));
    if (at) kids.push(s("line", { class: "cross", x1: x(at.t), x2: x(at.t), y1: 0, y2: H }));
    d.keys.forEach((k, i) => kids.push(s("circle", { class: "d" + (i + 1), cx: x((at || last).t), cy: y((at || last)[k]), r: 4 })));
    svg.replaceChildren(...kids);
    if (d.id === "net") read.replaceChildren(h("div", { class: "pair" }, h("div", {}, h("span", { class: "key" }), "Nhận ", h("b", {}, rate(last.rx))), h("div", {}, h("span", { class: "key k2" }), "Gửi ", h("b", {}, rate(last.tx)))));
    else read.replaceChildren(h("div", { class: "value" }, d.val(last)), h("div", { class: "sub" }, d.sub(last)));
  });
  $("ax0").textContent = clock(g.t0); $("ax1").textContent = clock(g.t1);
  if (!$("strip-table").hidden) drawTable();
}
function drawTable() {
  const n = t => ({ t, num: true });
  $("strip-table").replaceChildren(table([n("Lúc"), n("CPU"), n("RAM"), n("Nhiệt độ"), n("Nhận"), n("Gửi")],
    hist.slice(-60).reverse().map(p => h("tr", {}, [clock(p.t, true), vn(p.cpu) + "%", vn(p.mem) + "%", deg(p.temp), rate(p.rx), rate(p.tx)].map(v => h("td", { class: "num" }, v))))));
}
function showTip(px, py) {
  const p = hist[hover], tip = $("tip"); if (!p) { tip.hidden = true; return; }
  const r = (k, v, key) => h("div", { class: "r" }, h("span", {}, key ? h("i", { class: "key " + key }) : "", k), h("b", {}, v));
  tip.replaceChildren(h("div", { class: "t num" }, clock(p.t, true)), r("CPU", vn(p.cpu) + "%"), r("RAM", vn(p.mem) + "%"), r("Nhiệt độ", deg(p.temp)), r("Nhận", rate(p.rx), "k1"), r("Gửi", rate(p.tx), "k2"));
  tip.hidden = false;
  tip.style.left = Math.max(8, px + 16 + tip.offsetWidth > innerWidth ? px - tip.offsetWidth - 16 : px + 16) + "px";
  tip.style.top = Math.max(8, Math.min(innerHeight - tip.offsetHeight - 8, py - 40)) + "px";
}
function bindStrips() {
  const box = $("strips"), clear = () => { hover = -1; $("tip").hidden = true; drawStrips(); };
  const xy = i => { const r = parts.cpu.svg.getBoundingClientRect(), g = geom(); return [r.left + g.w * (hist[i].t - g.t0) / SPAN, r.top + 40]; };
  box.addEventListener("pointermove", e => {
    if (!hist.length) return;
    const r = parts.cpu.svg.getBoundingClientRect(), g = geom(); if (e.clientX < r.left - 8) return clear();
    const t = g.t0 + SPAN * (e.clientX - r.left) / g.w; let best = 0;
    hist.forEach((p, i) => { if (Math.abs(p.t - t) < Math.abs(hist[best].t - t)) best = i; });
    hover = best; drawStrips(); showTip(e.clientX, e.clientY);
  });
  box.addEventListener("pointerleave", clear); box.addEventListener("blur", clear);
  box.addEventListener("keydown", e => {
    if (!hist.length || !["ArrowLeft", "ArrowRight", "Escape"].includes(e.key)) return;
    e.preventDefault(); if (e.key === "Escape") return clear();
    hover = Math.max(0, Math.min(hist.length - 1, (hover < 0 ? hist.length - 1 : hover) + (e.key === "ArrowLeft" ? -1 : hover < 0 ? 0 : 1)));
    drawStrips(); showTip(...xy(hover));
  });
  $("toggle-table").addEventListener("click", e => {
    const on = $("strip-table").hidden; $("strip-table").hidden = !on; box.hidden = on;
    e.target.setAttribute("aria-expanded", on); e.target.textContent = on ? "Xem dạng biểu đồ" : "Xem dạng bảng";
    if (on) drawTable(); else drawStrips();
  });
}

/* ---------- Nhat ky ---------- */
let prio = 4, logSeq = 0;
async function loadLogs() {
  const seq = ++logSeq, box = $("logs");
  if (!box.childElementCount) box.replaceChildren(h("p", { class: "muted" }, "Đang đọc nhật ký…"));
  try {
    const out = await run(["journalctl", "-p", String(prio), "-n", "80", "-r", "--since", "-7d", "--no-pager", "-q", "-o", "json", "--output-fields=MESSAGE,SYSLOG_IDENTIFIER,PRIORITY"]);
    if (seq !== logSeq) return;
    const rows = out.split("\n").filter(Boolean).map(l => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
    const text = r => Array.isArray(r.MESSAGE) ? new TextDecoder().decode(new Uint8Array(r.MESSAGE)) : String(r.MESSAGE || "");
    for (let i = rows.length - 1; i >= 0; i--) if (!/[\p{L}\d]/u.test(text(rows[i]))) rows.splice(i, 1);
    if (!rows.length) return box.replaceChildren(h("p", { class: "muted" }, "Không có mục nào trong 7 ngày gần nhất."));
    box.replaceChildren(table([{ t: "Lúc", num: true }, { t: "Mức" }, { t: "Nguồn" }, { t: "Nội dung" }], rows.map(r => {
      const p = +r.PRIORITY, lv = p <= 3 ? ["crit", "Lỗi"] : p === 4 ? ["warn", "Cảnh báo"] : [null, "Thông tin"];
      return h("tr", {}, h("td", { class: "num" }, when(r.__REALTIME_TIMESTAMP / 1000)), h("td", { class: "lvl" }, lv[0] ? icon(lv[0]) : "", lv[1]), h("td", {}, r.SYSLOG_IDENTIFIER || "–"), h("td", { class: "msg" }, text(r)));
    })));
  } catch (e) { if (seq === logSeq) box.replaceChildren(h("p", { class: "muted" }, "Không đọc được nhật ký: " + (e.message || e.problem || "lỗi không rõ"))); }
}

/* ---------- Hop thoai ---------- */
let dlgBusy = false;
function ask({ title, body, content, ok, warn, ack, action, danger, cancel, closed }) {
  const d = $("dlg"), b = $("dlg-ok");
  $("dlg-title").textContent = title; $("dlg-body").textContent = body || ""; $("dlg-body").hidden = !body;
  $("dlg-content").replaceChildren(...(content ? [content] : []));
  b.textContent = ok || "Xong"; b.hidden = !action; b.className = "btn primary" + (danger ? " danger" : "");
  $("dlg-cancel").textContent = cancel || (action ? "Huỷ" : "Xong");
  $("dlg-error").hidden = true; $("dlg-warn").hidden = !warn; $("dlg-ack").checked = false;
  $("dlg-warn-text").textContent = warn || ""; $("dlg-ack-text").textContent = ack || "";
  b.disabled = !!warn; $("dlg-cancel").disabled = false; dlgBusy = false;
  $("dlg-ack").onchange = () => { b.disabled = !$("dlg-ack").checked; };
  $("dlg-cancel").onclick = () => { if (!dlgBusy) shut(); };
  d.oncancel = e => { e.preventDefault(); if (!dlgBusy) shut(); };
  const shut = () => { d.close(); $("dlg-content").replaceChildren(); if (closed) closed(); };             // xoa ngay, vi su kien close co the toi sau khi hop tiep theo da mo
  d.onclose = () => { if (!d.open) $("dlg-content").replaceChildren(); };
  $("dlg-form").onsubmit = async e => {
    e.preventDefault(); if (dlgBusy || b.disabled || !action) return;
    dlgBusy = b.disabled = $("dlg-cancel").disabled = true; $("dlg-error").hidden = true;
    try { await action(); dlgBusy = false; shut(); }
    catch (x) { $("dlg-error").textContent = x.message || x.problem || "Có lỗi không rõ"; $("dlg-error").hidden = false; }
    dlgBusy = b.disabled = $("dlg-cancel").disabled = false;
  };
  if (!d.open) d.showModal();
  const f = $("dlg-content").querySelector("[autofocus]"); if (f) { f.focus(); if (f.select) f.select(); }
}
const immichUp = () => !!(st.immich && st.immich.ok);
function serviceDialog(x, verb, label) {
  const warn = x.warn && verb === "restart" && immichUp() ? "Immich đang chạy và sẽ mất kết nối tới ảnh trong vài giây. Ảnh đang tải lên có thể bị lỗi." : verb === "stop" && x.u === "nas-firewall.service" ? "Khi tắt tường lửa, mọi cổng của NAS sẽ mở với mạng nhà cho đến khi bạn bật lại hoặc khởi động lại NAS." : null;
  ask({ title: `${label} ${x.t}?`, ok: label, warn, ack: "Tôi hiểu và vẫn muốn tiếp tục",
    body: "Thay đổi có hiệu lực ngay.",
    action: async () => {
      await root(["systemctl", verb, x.u]); await loadUnits(); drawAll(); toast(`${x.t}: đã ${label.toLowerCase()}`);
    } });
}
function powerDialog(off) {
  ask({ title: off ? "Tắt NAS?" : "Khởi động lại NAS?", ok: off ? "Tắt máy" : "Khởi động lại",
    body: off ? "Mọi máy sẽ mất kết nối cho đến khi bạn bật lại NAS bằng tay." : "NAS sẽ ngừng khoảng 1 phút rồi tự lên lại.",
    warn: immichUp() ? "Immich đang chạy. Nên dừng container immich_server trước, rồi bật lại khi NAS đã lên." : null,
    ack: "Tiếp tục dù Immich đang chạy", action: async () => { await root(["systemctl", off ? "poweroff" : "reboot"]); toast(off ? "NAS đang tắt" : "NAS đang khởi động lại"); } });
}

/* ---------- Man hinh chinh ---------- */
const APPS = [
  { t: "Tệp", g: "folder", c: "sky", go: "#/tep", dock: true }, { t: "Chia sẻ", g: "share", c: "green", go: "#/chia-se/smb", dock: true }, { t: "Đồng bộ", g: "sync", c: "teal", go: "#/dong-bo/thiet-bi", dock: true },
  { t: "Hoạt động", g: "pulse", c: "ink", go: "#/he-thong/hoat-dong" }, { t: "Dịch vụ", g: "sliders", c: "gray", go: "#/he-thong/dich-vu" },
  { t: "Bảo mật", g: "shield", c: "blue", go: "#/he-thong/bao-mat" }, { t: "Nhật ký", g: "log", c: "amber", go: "#/he-thong/nhat-ky" },
  CFG.immich && { t: "Immich", g: "photo", c: "rose", url: `http://${CFG.immich.host}:${CFG.immich.port}`, dock: true }, CFG.portainer && { t: "Portainer", g: "box", c: "cyan", url: CFG.portainer },
  CFG.adguard && { t: "AdGuard", g: "block", c: "ink", url: CFG.adguard }, { t: "Terminal", g: "term", c: "black", jump: "/system/terminal", dock: true }, { t: "Tài khoản", g: "person", c: "slate", jump: "/users" }
].filter(Boolean);
function appIcon(a) {
  const inner = [h("span", { class: "tile " + a.c }, glyph(a.g)), h("span", { class: "app-name" }, a.t)];
  return h("li", {}, a.url ? h("a", { href: a.url, target: "_blank", rel: "noopener", "aria-label": a.t + ", mở tab mới" }, inner) : a.go ? h("a", { href: a.go }, inner) : h("button", { type: "button", onclick: () => cockpit.jump(a.jump) }, inner));
}
function drawHome() {
  const d = st.df.ssd, last = hist[hist.length - 1];
  const p = d ? d.used / (d.used + d.avail) : 0, C = 2 * Math.PI * 34, col = p > .92 ? "crit" : p > .82 ? "warn" : "s1";
  const ring = s("svg", { viewBox: "0 0 80 80", class: "ring", "aria-hidden": "true" }, s("circle", { cx: 40, cy: 40, r: 34, class: "ring-bg" }));
  if (d) ring.append(s("circle", { cx: 40, cy: 40, r: 34, class: "ring-fg", stroke: `var(--${col})`, "stroke-dasharray": `${(C * p).toFixed(1)} ${C.toFixed(1)}` }));
  $("w-ssd").replaceChildren(h("span", { class: "w-head" }, "Ổ dữ liệu"), ring, h("span", { class: "w-title" }, d ? `Trống ${bytes(d.avail)}` : "–"), h("span", { class: "muted" }, d ? `Đã dùng ${vn(100 * p)}%` : "Cần quyền quản trị"));
  if (!last) return;
  const n = hist.slice(-60), sp = s("svg", { viewBox: "0 0 120 36", preserveAspectRatio: "none", class: "spark", "aria-hidden": "true" });
  if (n.length > 1) sp.append(s("path", { d: n.map((q, i) => `${i ? "L" : "M"}${(120 * (i + 60 - n.length) / 59).toFixed(1)} ${(34 - 32 * Math.min(1, q.cpu / 100)).toFixed(1)}`).join("") }));
  const row = (k, v) => h("span", { class: "w-row" }, h("span", {}, k), h("b", {}, v));
  $("w-live").replaceChildren(h("span", { class: "w-head" }, "CPU"), h("span", { class: "w-title" }, vn(last.cpu) + "%"), sp, row("RAM", vn(last.mem) + "%"), row("Nhiệt độ", deg(last.temp)));
  $("sb-info").textContent = `↓ ${rate(last.rx)}   ↑ ${rate(last.tx)}`;
}
const tickClock = () => { $("sb-time").textContent = ((d, f) => `${f({ hour: "2-digit", minute: "2-digit" })}   ${f({ weekday: "long" })}, ${d.getDate()} tháng ${d.getMonth() + 1}`)(new Date(), o => new Date().toLocaleString("vi-VN", o)); };

/* ---------- Dieu huong ---------- */
const SYS = { "hoat-dong": ["Hoạt động", "pulse", "ink"], "dich-vu": ["Dịch vụ", "sliders", "gray"], "bao-mat": ["Bảo mật", "shield", "blue"], "nhat-ky": ["Nhật ký", "log", "amber"] };
const routes = {};
let shown = "";
const parts2hash = (...p) => "#/" + p.map(encodeURIComponent).join("/");
function sideNav(title, items, foot) {
  $("side-title").textContent = title;
  $("side-nav").replaceChildren(...items.map(i => i.head ? h("h2", {}, i.head) : h("a", { href: i.href, "aria-current": i.on ? "page" : null }, h("span", { class: "mini " + i.c }, glyph(i.g)), h("span", {}, i.t), i.lock ? glyph("lock", "tiny") : null)));
  $("side-foot").replaceChildren(...(foot ? [foot] : []));
  const cur = $("side-nav").querySelector("[aria-current]"); if (cur && innerWidth <= 760) $("side-nav").scrollLeft = cur.offsetLeft - $("side-nav").offsetLeft - 30;
}
function page(id) { document.querySelectorAll("#main > section").forEach(x => { x.hidden = x.id !== id; }); }
function route() {
  let p; try { p = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent); } catch (e) { p = []; }
  const app = p[0] || "";
  $("menu").hidden = true;
  const known = app === "he-thong" || routes[app];
  $("home").hidden = !!known; $("win").hidden = !known;
  if (!known) { shown = ""; document.title = "Quản lý NAS"; drawHome(); return; }
  if (shown !== location.hash) $("main").scrollTop = 0;
  shown = location.hash;
  if (app !== "he-thong") return routes[app](p.slice(1));
  const k = SYS[p[1]] ? p[1] : "hoat-dong";
  sideNav("Hệ thống", Object.keys(SYS).map(x => ({ href: "#/he-thong/" + x, t: SYS[x][0], g: SYS[x][1], c: SYS[x][2], on: x === k })));
  page("p-" + k); document.title = SYS[k][0] + " - NAS";
  if (k === "hoat-dong") drawStrips();
  if (k === "nhat-ky") loadLogs();
  if (k === "bao-mat" && !st.updates) loadUpdates().then(drawUpdates);
}

/* ---------- Khoi dong ---------- */
function setAdmin(a) {
  st.admin = a; $("limited").hidden = a !== false;
  $("btn-reboot").disabled = $("btn-poweroff").disabled = !a;
}
function init() {
  if (!CFG.immich) $("path").previousElementSibling.textContent = "Lưu trữ"; $("path").style.setProperty("--n", nodes().length);
  buildStrips(); bindStrips(); drawAll(); tickClock(); setInterval(tickClock, 5000);
  $("apps").replaceChildren(...APPS.filter(a => !a.dock).map(appIcon)); $("dock").replaceChildren(...APPS.filter(a => a.dock).map(appIcon));
  $("go-home").append(glyph("home"), h("span", {}, "Màn hình chính")); $("go-home").onclick = () => { location.hash = "#/"; };
  $("btn-reboot").onclick = () => powerDialog(false); $("btn-poweroff").onclick = () => powerDialog(true);
  addEventListener("hashchange", route);
  document.querySelectorAll("[data-prio]").forEach(b => { b.onclick = () => { prio = +b.dataset.prio; document.querySelectorAll("[data-prio]").forEach(o => o.setAttribute("aria-pressed", o === b)); loadLogs(); }; });
  route();
  run(["sh", "-c", ". /etc/os-release; echo \"$PRETTY_NAME\"; uname -r; cat /etc/hostname; nproc"]).then(o => { [device.os, device.kernel, device.name, device.cores] = o.trim().split("\n"); device.cores = device.cores || "–"; drawDevice(); }).catch(() => {});
  const perm = cockpit.permission({ admin: true });
  const apply = () => { setAdmin(perm.allowed === null ? null : !!perm.allowed); slow(); rare(); };
  perm.addEventListener("changed", apply); apply();
  startFast();
  setInterval(() => { if (!document.hidden) slow(); }, 15000);
  setInterval(() => { if (!document.hidden) rare(); }, 300000);
  document.addEventListener("visibilitychange", () => { if (document.hidden) stopFast(); else { startFast(); slow(); } });
}

/* ---------- Dung chung cho tep.js va chia-se.js ---------- */
function helper(args, input) {
  const p = cockpit.spawn([CFG.helper, ...args], { superuser: "require", err: "message" });
  if (input !== undefined) p.input(input);
  // Promise cua Cockpit khong chuyen tiep loi nem ra trong then(), nen boc bang Promise chuan
  const wrap = new Promise((ok, no) => p.then(ok, no)).then(o => { const l = o.trim().split("\n"); return l[l.length - 1] ? JSON.parse(l[l.length - 1]) : {}; }, e => {
    if (e.problem === "not-found") throw new Error("Phần quản lý file và chia sẻ chưa được cài trên NAS.");
    if (e.problem === "access-denied" || e.problem === "authentication-failed") throw new Error("Cần quyền quản trị. Bấm Limited access ở góc trên của Cockpit.");
    throw new Error(e.message || e.problem || "Có lỗi không rõ");
  });
  wrap.proc = p; return wrap;
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); } catch (e) { const x = h("textarea", {}); x.value = t; ($("dlg").open ? $("dlg") : document.body).append(x); x.select(); document.execCommand("copy"); x.remove(); }
  toast("Đã chép");
}
function drawUsb(l) { $("usb").replaceChildren(...l.map(d => h("a", { class: "usb-row", href: parts2hash("usb", d.id) }, h("span", { class: "mini amber" }, glyph("usb")), h("span", {}, h("b", {}, d.label), h("span", { class: "muted" }, ` ${bytes(d.size)}, đang cắm vào NAS`)), h("span", { class: "go" }, "Mở để chép", glyph("next"))))); $("usb").hidden = !l.length; }
window.NAS = { drawUsb, $, h, s, vn, bytes, when, clock, duration, icon, glyph, toast, ask, table, st, CFG, routes, route, page, sideNav, hash: parts2hash, helper, copyText };
document.addEventListener("DOMContentLoaded", () => cockpit.transport.wait(init));
})();
