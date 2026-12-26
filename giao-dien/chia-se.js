/* Ung dung Chia se: thu muc mang (SMB), WebDAV, link tai/nhan file, tai khoan. */
(function () {
"use strict";
const { $, h, s, vn, when, glyph, toast, ask, CFG, routes, page, sideNav, helper, copyText, chooser, field, isLocked } = window.NAS;
const ME = $("p-chia-se"), HOST = location.hostname;
let S = null, pane = "smb", err = null;
const PANES = { smb: ["Thư mục mạng", "share", "green"], webdav: ["WebDAV", "globe", "blue"], ftp: ["FTP và SFTP", "swap", "cyan"], nfs: ["NFS", "drive", "gray"], link: ["Link tải và nhận", "link", "amber"], "tai-khoan": ["Tài khoản", "person", "slate"] };
const base = p => p.split("/").pop();
const webUrl = p => `https://${HOST}:${S.port}${p}`;
const linkUrl = l => webUrl(`/${l.kind}/${l.k}/` + (l.kind === "t" ? encodeURIComponent(base(l.path)) + (l.dir ? "/" : "") : ""));

async function load() {
  try { S = await helper(["state"]); err = null; } catch (e) { err = e.message; }
  draw();
}
const act = async (args, msg, input) => { const r = await helper(args, input); if (msg) toast(msg); await load(); return r; };
const quick = async (args, msg) => { try { await act(args, msg); } catch (e) { toast(e.message); load(); } };

/* ---------- Manh giao dien ---------- */
const btn = (t, f, cls) => h("button", { type: "button", class: "btn small " + (cls || ""), onclick: f }, t);
const cell = (g, c, title, sub, ...acts) => h("li", {}, h("span", { class: "mini " + c }, glyph(g)), h("div", {}, h("div", { class: "title" }, title), sub ? h("div", { class: "desc" }, sub) : null), h("div", { class: "acts" }, acts));
const addr = (label, v) => h("li", { class: "addr" }, h("div", {}, h("div", { class: "desc" }, label), h("code", {}, v)), btn("Chép", () => copyText(v)));
function toggle(label, on, f) { const b = h("button", { type: "button", class: "switch", role: "switch", "aria-checked": String(on), "aria-label": label, onclick: async () => { b.disabled = true; b.setAttribute("aria-checked", String(!on)); await f(!on); } }); return b; }
const steps = (...l) => h("dl", { class: "card how" }, l.flatMap(([a, b]) => [h("dt", {}, a), h("dd", {}, b)]));
const needAcct = () => S.accounts.length ? null : h("p", { class: "lock-note" }, glyph("person"), "Chưa có tài khoản chia sẻ nào nên chưa ai đăng nhập được. ", h("a", { href: "#/chia-se/tai-khoan" }, "Tạo tài khoản"));

const VIEW = {
  smb: () => [h("p", { class: "lead" }, "Mở thư mục của NAS ngay trong Finder, Tệp trên iPad, File Explorer hoặc trình quản lý file Android."), needAcct(),
    h("ul", { class: "cells rows" }, CFG.share && cell("photo", "rose", CFG.share, "Ảnh của Immich, chỉ dành cho máy Immich. Không đổi được ở đây.", glyph("lock", "tiny")),
      S.smb.map(x => cell("folder", "sky", x.name, `/${x.path}, ${x.ro ? "chỉ xem" : "xem và sửa"}`, btn(x.ro ? "Cho sửa" : "Chỉ xem", () => quick(["smb-set", x.name, x.path, x.ro ? "0" : "1"], "Đã đổi quyền")), btn("Ngừng", () => ask({ title: `Ngừng chia sẻ “${x.name}”?`, body: "File vẫn còn nguyên trên NAS. Máy đang mở thư mục này sẽ bị ngắt.", ok: "Ngừng chia sẻ", danger: true, action: () => act(["smb-del", x.name], "Đã ngừng chia sẻ") }))))),
    btnAdd("Chia sẻ thêm thư mục", () => chooser({ title: "Chọn thư mục để chia sẻ", ok: "Tiếp tục", start: S.davdir, action: p => new Promise((ok, no) => { if (!p) return no(new Error("Hãy chọn một thư mục bên trong ổ dữ liệu.")); ok(); setTimeout(() => smbFor(p), 0); }) })),
    h("h3", { class: "group" }, "Địa chỉ"), h("ul", { class: "cells rows" }, addr("iPad, iPhone, Mac, Android", "smb://" + HOST), addr("Windows", "\\\\" + HOST)),
    h("h3", { class: "group" }, "Cách kết nối"), steps(["iPad, iPhone", "Mở Tệp, bấm dấu ba chấm, chọn Kết nối máy chủ, dán địa chỉ rồi nhập tài khoản chia sẻ."], ["Mac", "Trong Finder, bấm Command K rồi dán địa chỉ."], ["Windows", "Mở File Explorer, dán địa chỉ vào thanh trên cùng."])],
  webdav: () => [h("p", { class: "lead" }, `Dùng cho ứng dụng không hỗ trợ SMB. Chỉ mở thư mục “${S.davdir}”, có mã hoá HTTPS và cần đăng nhập.`), S.dav ? needAcct() : null,
    h("ul", { class: "cells rows" }, cell("globe", "blue", "Bật WebDAV", S.dav ? `Đang mở cổng ${S.port} cho mạng nhà` : "Đang tắt", toggle("Bật WebDAV", S.dav, v => quick(["dav", v ? "1" : "0"], v ? "Đã bật WebDAV" : "Đã tắt WebDAV")))),
    ...(S.dav ? [h("h3", { class: "group" }, "Địa chỉ"), h("ul", { class: "cells rows" }, addr("Dán vào ứng dụng", webUrl("/dav/"))), certNote()] : [])],
  ftp: () => { if (S.ftp_ready === false) return [h("div", { class: "empty" }, glyph("swap"), h("p", {}, `Máy này chưa có ProFTPD nên chưa dùng được FTP và SFTP. Cài gói proftpd${CFG.pm === "pacman" ? " từ AUR" : ""} rồi mở lại trang này.`))];
    const F = S.ftp, on = F.ftps || F.sftp || F.ftp, row = (k, g, t, d) => cell(g, k === "ftp" ? "gray" : "cyan", t, d, toggle("Bật " + t, F[k], v => setProto(k, v, t)));
    return [h("p", { class: "lead" }, `Dùng cho phần mềm như FileZilla, camera hay máy quét. Chỉ mở thư mục “${S.davdir}” và cần tài khoản chia sẻ. Cả ba dùng chung một dịch vụ nhẹ, tắt hết thì không tốn RAM.`), on ? needAcct() : null,
      h("ul", { class: "cells rows" }, row("sftp", "lock", "SFTP", "Có mã hoá, chạy qua một cổng duy nhất. Nên chọn cách này."), row("ftps", "lock", "FTPS", "FTP có mã hoá, cho phần mềm không hỗ trợ SFTP."), row("ftp", "swap", "FTP thường", "Không mã hoá. Chỉ bật cho thiết bị cũ không dùng được hai cách trên.")),
      on ? h("h3", { class: "group" }, "Địa chỉ") : null,
      on ? h("ul", { class: "cells rows" }, F.sftp ? addr("SFTP", `sftp://${HOST}:${S.sftp_port}`) : null, F.ftps ? addr("FTPS, chọn kiểu “explicit TLS”, cổng 21", `ftpes://${HOST}`) : null, F.ftp ? addr("FTP thường", `ftp://${HOST}`) : null) : null,
      F.sftp && S.sftp_key ? h("p", { class: "muted foot" }, "Mã kiểm tra máy chủ SFTP: ", h("code", {}, S.sftp_key)) : null]; },
  nfs: () => { const N = S.nfs; if (!N.ready) return [h("div", { class: "empty" }, glyph("drive"), h("p", {}, "NFS chưa được cài trên NAS này. Máy Linux và TV hãy dùng Thư mục mạng (SMB)."))];
    return [h("p", { class: "lead" }, `Dành cho máy Linux và một số đầu phát, TV. NFS không hỏi mật khẩu và không mã hoá, nên chỉ những máy trong danh sách dưới đây mới mở được thư mục “${S.davdir}”.`),
      h("ul", { class: "cells rows" }, cell("drive", "gray", "Bật NFS", N.on ? "Đang mở cho các máy bên dưới" : N.ips.length ? "Đang tắt" : "Thêm ít nhất một máy trước", N.ips.length ? toggle("Bật NFS", N.on, v => quick(["nfs", v ? "1" : "0", ...N.ips], v ? "Đã bật NFS" : "Đã tắt NFS")) : "")),
      h("h3", { class: "group" }, "Máy được phép"), N.ips.length ? h("ul", { class: "cells rows" }, N.ips.map(ip => cell("term", "slate", ip, null, btn("Bỏ", () => { const l = N.ips.filter(x => x !== ip); quick(["nfs", N.on && l.length ? "1" : "0", ...l], "Đã bỏ " + ip); })))) : null, btnAdd("Thêm máy", addIp),
      N.on ? h("h3", { class: "group" }, "Lệnh trên máy Linux") : null, N.on ? h("ul", { class: "cells rows" }, addr("Chạy bằng sudo", `mount -t nfs4 ${HOST}:/ /mnt`)) : null]; },
  link: () => [h("p", { class: "lead" }, "Gửi link hoặc mã QR cho người dùng chung Wi-Fi. Họ không cần tài khoản. Link tự hết hạn."),
    h("div", { class: "two" }, h("button", { type: "button", class: "choice", onclick: () => pickLink("t") }, glyph("down"), h("b", {}, "Link tải"), h("span", {}, "Cho người khác tải file hoặc thư mục")), h("button", { type: "button", class: "choice", onclick: () => pickLink("n") }, glyph("inbox"), h("b", {}, "Link nhận file"), h("span", {}, "Người khác gửi ảnh, file vào NAS"))),
    S.links.length ? h("h3", { class: "group" }, "Link đang mở") : null,
    S.links.length ? h("ul", { class: "cells rows" }, S.links.map(l => cell(l.kind === "t" ? "down" : "inbox", l.kind === "t" ? "sky" : "amber", base(l.path), l.gone ? "File gốc không còn, link này không dùng được" : `${l.kind === "t" ? "Tải xuống" : "Nhận file vào thư mục này"}, hết hạn ${when(l.exp * 1000)}`, btn("Mã QR", () => showLink(l)), btn("Thu hồi", () => quick(["link-del", l.k], "Đã thu hồi link"))))) : null,
    S.links.length ? certNote() : null],
  "tai-khoan": () => [h("p", { class: "lead" }, "Tài khoản này chỉ dùng để mở thư mục mạng và WebDAV, FTP và SFTP. Không đăng nhập được vào Cockpit hay SSH."),
    S.accounts.length ? h("ul", { class: "cells rows" }, S.accounts.map(a => cell("person", "slate", a, null, btn("Đổi mật khẩu", () => acct(a)), btn("Xoá", () => ask({ title: `Xoá tài khoản “${a}”?`, body: "Máy đang dùng tài khoản này sẽ bị ngắt. File không bị xoá.", ok: "Xoá tài khoản", danger: true, action: () => act(["acct-del", a], "Đã xoá tài khoản") }))))) : h("div", { class: "empty" }, glyph("person"), h("p", {}, "Chưa có tài khoản nào")),
    btnAdd("Thêm tài khoản", () => acct())]
};
const btnAdd = (t, f) => h("button", { type: "button", class: "btn primary add", onclick: f }, glyph("plus"), t);
const certNote = () => h("p", { class: "muted foot" }, "Lần đầu mở, trình duyệt sẽ cảnh báo vì NAS dùng chứng chỉ tự ký. Bấm tiếp tục là vào được.", S.fp ? h("details", {}, h("summary", {}, "Mã kiểm tra chứng chỉ"), h("code", {}, S.fp)) : "");

function draw() {
  if (ME.hidden) return;
  sideNav("Chia sẻ", Object.keys(PANES).map(k => ({ href: "#/chia-se/" + k, t: PANES[k][0], g: PANES[k][1], c: PANES[k][2], on: k === pane })));
  document.title = PANES[pane][0] + " - NAS";
  const body = err ? [h("div", { class: "empty" }, glyph("info"), h("p", {}, err))] : S ? VIEW[pane]() : [h("p", { class: "muted" }, "Đang đọc cấu hình chia sẻ…")];
  ME.replaceChildren(h("h2", { class: "big" }, PANES[pane][0]), ...body.flat().filter(Boolean));
}

/* ---------- Hop thoai ---------- */
async function setProto(k, on, t) {
  if (k !== "ftp" || !on) return quick(["proto", k, on ? "1" : "0"], `Đã ${on ? "bật" : "tắt"} ${t}`);
  draw(); ask({ title: "Bật FTP không mã hoá?", body: "Tên, mật khẩu và file sẽ đi qua mạng nhà ở dạng đọc được. Nên tạo một tài khoản chia sẻ riêng cho thiết bị này.", ok: "Vẫn bật", danger: true, action: () => act(["proto", "ftp", "1"], "Đã bật FTP thường") });
}
function addIp() { const f = field("Địa chỉ IP của máy", CFG.lan.replace(/\d+\/\d+$/, ""), { inputmode: "decimal" }); ask({ title: "Cho một máy dùng NFS", body: "Nên đặt IP cố định cho máy đó trong router. Nếu IP đổi, máy khác nhận IP này sẽ mở được thư mục.", content: f.el, ok: "Thêm", action: () => act(["nfs", S.nfs.on ? "1" : "0", ...S.nfs.ips, f.i.value.trim()], "Đã thêm máy") }); f.i.setSelectionRange(99, 99); }
function smbFor(p) {
  if (isLocked(p)) return toast("Ảnh của Immich không chia sẻ được từ đây");
  const f = field("Tên hiện trên các máy", base(p).replace(/[^\p{L}\p{N}_ -]/gu, "").trim().slice(0, 40)), ro = h("input", { type: "checkbox" });
  ask({ title: `Chia sẻ “${base(p)}”`, content: h("div", {}, f.el, h("label", { class: "check" }, ro, h("span", {}, "Chỉ cho xem, không cho sửa"))), ok: "Chia sẻ", action: async () => { await act(["smb-set", f.i.value.trim(), p, ro.checked ? "1" : "0"], "Đã chia sẻ"); location.hash = "#/chia-se/smb"; } });
}
function pickLink(kind) { chooser({ title: kind === "t" ? "Chọn file hoặc thư mục" : "Chọn thư mục để nhận file", note: kind === "t" ? "Mở thư mục rồi bấm Tiếp tục để gửi cả thư mục đó." : null, ok: "Tiếp tục", files: kind === "t", start: S.davdir, action: p => new Promise((ok, no) => { if (!p) return no(new Error("Hãy chọn một mục bên trong ổ dữ liệu.")); ok(); setTimeout(() => linkFor(p, kind), 0); }) }); }
function linkFor(p, kind) {
  if (isLocked(p)) return toast("Ảnh của Immich không chia sẻ được từ đây");
  const sel = h("select", { autofocus: true }, [["1", "1 giờ"], ["24", "1 ngày"], ["168", "7 ngày"], ["720", "30 ngày"]].map(o => h("option", { value: o[0] }, o[1]))); sel.value = "24";
  ask({ title: kind === "t" ? `Link tải “${base(p)}”` : `Link nhận file vào “${base(p)}”`, body: kind === "t" ? "Ai có link và ở trong mạng nhà đều tải được, không cần mật khẩu." : "Ai có link và ở trong mạng nhà đều gửi file vào được, nhưng không xem được file trong đó.", content: h("label", { class: "field" }, h("span", {}, "Hết hạn sau"), sel), ok: "Tạo link",
    action: async () => { const r = await helper(["link-add", kind, p, sel.value]); await load(); if (!S || err) S = await helper(["state"]); const l = S.links.find(x => x.k === r.ok); setTimeout(() => l && showLink(l), 0); } });
}
async function showLink(l) {
  const u = linkUrl(l), qr = h("div", { class: "qr" });
  ask({ title: l.kind === "t" ? "Quét để tải" : "Quét để gửi file", body: `${base(l.path)}, hết hạn ${when(l.exp * 1000)}`, content: h("div", {}, qr, h("ul", { class: "cells rows" }, addr("Link", u))) });
  qrInto(qr, u, "Mã QR của link");
}
async function qrInto(qr, u, label) {
  try {
    const { rows } = await helper(["qr", u]), n = rows.length; let d = "";
    rows.forEach((r, y) => { for (let x = 0; x < r.length; x++) if (r[x] === "1") d += `M${x} ${y}h1v1h-1z`; });
    qr.append(s("svg", { viewBox: `-3 -3 ${n + 6} ${n + 6}`, role: "img", "aria-label": label, "shape-rendering": "crispEdges" }, s("rect", { x: -3, y: -3, width: n + 6, height: n + 6, fill: "#fff" }), s("path", { d, fill: "#000" })));
  } catch (e) { qr.append(h("p", { class: "muted" }, e.message)); }
}
function acct(name) {
  const f = name ? null : field("Tên tài khoản", "", { pattern: "[a-z][a-z0-9_\\-]{2,24}", title: "Chữ thường không dấu, số, gạch nối; từ 3 ký tự", autocapitalize: "none" });
  const p1 = field("Mật khẩu mới, từ 10 ký tự", "", { type: "password", minlength: 10, maxlength: 120, autocomplete: "new-password", autofocus: !!name }), p2 = field("Nhập lại mật khẩu", "", { type: "password", autocomplete: "new-password", autofocus: false });
  ask({ title: name ? `Đổi mật khẩu “${name}”` : "Thêm tài khoản chia sẻ", body: "Đừng dùng lại mật khẩu đăng nhập của NAS.", content: h("div", {}, f ? f.el : null, p1.el, p2.el), ok: name ? "Đổi mật khẩu" : "Tạo tài khoản", action: async () => {
    if (p1.i.value !== p2.i.value) throw new Error("Hai mật khẩu chưa giống nhau");
    await act(name ? ["acct-pass", name] : ["acct-add", f.i.value.trim()], name ? "Đã đổi mật khẩu" : "Đã tạo tài khoản", p1.i.value + "\n");
  } });
}
routes["chia-se"] = p => { pane = PANES[p[0]] ? p[0] : "smb"; page("p-chia-se"); draw(); load(); };
Object.assign(window.NAS, { linkFor, smbFor, ui: { cell, addr, btn, btnAdd, toggle, steps, qrInto } });
})();
