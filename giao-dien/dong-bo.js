/* Ung dung Dong bo: giua cac thiet bi (Syncthing) va voi dam may (rclone). Goi nas-helper, khong mo trang web nao khac. */
(function () {
"use strict";
const { $, h, CFG, bytes, when, glyph, toast, ask, routes, page, sideNav, helper, chooser, field, isLocked, ui } = window.NAS;
const { cell, addr, btn, btnAdd, toggle, steps, qrInto } = ui, ME = $("p-dong-bo"), HOST = location.hostname;
const PANES = { "thiet-bi": ["Giữa các thiết bị", "phone", "teal"], "dam-may": ["Đám mây", "cloud", "blue"] };
const CMD = { "thiet-bi": "dongbo", "dam-may": "may" };
const MODE = { hai: "Hai chiều", nhan: "Chỉ nhận về NAS", gui: "Chỉ gửi từ NAS ra" };
const DAY = { "*": "mỗi ngày", Mon: "mỗi thứ Hai", Tue: "mỗi thứ Ba", Wed: "mỗi thứ Tư", Thu: "mỗi thứ Năm", Fri: "mỗi thứ Sáu", Sat: "mỗi thứ Bảy", Sun: "mỗi Chủ nhật" };
let D = {}, pane = "thiet-bi", err = null, last = "", timer = 0, seq = 0;
const base = p => p.split("/").pop(), cap = t => t[0].toUpperCase() + t.slice(1);
const count = (n, t) => `${(n || 0).toLocaleString("vi-VN")} ${t}`;
const lead = t => h("p", { class: "lead" }, t), group = t => h("h3", { class: "group" }, t), rows = (...l) => h("ul", { class: "cells rows" }, l.flat().filter(Boolean));
const later = f => setTimeout(f, 0);                                                   // mo hop thoai tiep theo sau khi hop cu dong

async function load(force) {
  const me = ++seq, k = pane;
  try { const r = await helper([CMD[k]]); if (me !== seq) return; D[k] = r; err = null; } catch (e) { if (me !== seq) return; err = e.message; }
  const now = JSON.stringify([k, D[k], err]);
  if ((force || now !== last) && !$("dlg").open) { last = now; draw(); }
  plan();
}
function plan() {
  clearTimeout(timer); if (ME.hidden) return; const d = D[pane] || {};
  const busy = pane === "dam-may" ? (d.jobs || []).some(j => ["run", "wait"].includes(j.last.state)) : (d.folders || []).some(f => f.need || !["idle", ""].includes(f.state));
  if (pane === "dam-may" ? busy : d.on) timer = setTimeout(() => document.hidden ? plan() : load(), busy ? 3000 : 8000);
}
const act = async (args, msg, input) => { const r = await helper(args, input); if (msg) toast(msg); later(() => load(true)); return r; };
const quick = async (args, msg) => { try { await act(args, msg); } catch (e) { toast(e.message); load(true); } };
const bar = p => h("div", { class: "bar", role: "progressbar", "aria-valuenow": Math.round(p), "aria-valuemin": 0, "aria-valuemax": 100 }, h("i", { style: `width:${Math.max(1, Math.min(100, p))}%` }));
const select = (opts, v) => { const x = h("select", {}, opts.map(o => h("option", { value: o[0] }, o[1]))); if (v !== undefined) x.value = v; return x; };
const lab = (t, el) => h("label", { class: "field" }, h("span", {}, t), el);
const check = (t, on, v) => { const i = h("input", { type: "checkbox", value: v || "1" }); i.checked = !!on; return { i, el: h("label", { class: "check" }, i, h("span", {}, t)) }; };

/* ---------- Giua cac thiet bi ---------- */
const seen = d => d.on ? (d.relay ? "Đang kết nối qua máy chủ trung gian" : "Đang kết nối trong mạng nhà") : d.seen && !d.seen.startsWith("1970") && !d.seen.startsWith("0001") ? `Lần cuối ${when(Date.parse(d.seen))}` : "Chưa kết nối lần nào";
function folderState(f, S) {
  if (f.err) return "Lỗi: " + f.err;
  if (f.need) return `Đang đồng bộ, còn ${bytes(f.need)}`;
  if (f.state === "scanning" || f.state === "scan-waiting") return "Đang quét file";
  if (f.nerr) return `${count(f.nerr, "file")} chưa đồng bộ được, NAS sẽ tự thử lại`;
  return `${count(f.files, "file")}, ${bytes(f.bytes)}`;
}
function devices() {
  const S = D["thiet-bi"], name = i => (S.devices.find(d => d.id === i) || {}).name || i.slice(0, 7);
  const out = [lead("Giữ một thư mục giống nhau giữa NAS và điện thoại, máy tính hoặc một NAS khác, cập nhật ngay khi có thay đổi. Thiết bị kia cần cài ứng dụng Syncthing."),
    rows(cell("sync", "teal", "Bật đồng bộ", S.on ? "Đang chạy trong mạng nhà" : "Đang tắt, không tốn RAM", toggle("Bật đồng bộ", S.on, v => quick(["dongbo-on", v ? "1" : "0"], v ? "Đã bật đồng bộ" : "Đã tắt đồng bộ"))),
      S.on ? cell("globe", "slate", "Đồng bộ cả khi ở ngoài nhà", "Đi qua máy chủ trung gian của Syncthing. File được mã hoá suốt đường đi, router không phải mở cổng.", toggle("Đồng bộ cả khi ở ngoài nhà", S.away, v => quick(["dongbo-away", v ? "1" : "0"], v ? "Đã cho đồng bộ từ xa" : "Chỉ đồng bộ trong mạng nhà"))) : null)];
  if (!S.on) return [...out, group("Cần cài gì"), howto()];
  if (S.err) return [...out, h("p", { class: "lock-note" }, glyph("info"), S.err)];
  if (S.pdev.length || S.pfold.length) out.push(group("Đang chờ bạn đồng ý"), rows(
    S.pdev.map(d => cell("phone", "amber", `“${d.name}” muốn kết nối`, "Mã " + d.id.slice(0, 15) + "… Chỉ đồng ý nếu đây là máy của bạn.", btn("Bỏ qua", () => quick(["dongbo-bo-qua", d.id])), btn("Đồng ý", () => addDevice(d.id, d.name)))),
    S.pfold.map(f => cell("folder", "amber", `“${name(f.dev)}” muốn đồng bộ “${f.label}”`, null, btn("Bỏ qua", () => quick(["dongbo-bo-qua", f.dev, f.id])), btn("Đồng ý", () => folder({ path: f.label.replace(/["*/:<>?\\|]/g, " ").trim(), fid: f.id, devs: [f.dev], mode: "nhan", keep: true, isNew: true }))))));
  out.push(group("Thư mục"), S.folders.length ? rows(S.folders.map(f => { const c = cell("folder", "sky", f.label, `${MODE[f.mode]} với ${f.devs.map(name).join(", ") || "chưa có thiết bị nào"}. ${folderState(f, S)}`,
    btn("Sửa", () => folder({ ...f, isNew: false, fid: "" })), btn("Ngừng", () => ask({ title: `Ngừng đồng bộ “${f.label}”?`, body: "File vẫn còn nguyên trên NAS và trên các thiết bị, chỉ là không cập nhật cho nhau nữa.", ok: "Ngừng đồng bộ", danger: true, action: () => act(["dongbo-fold-del", f.id], "Đã ngừng đồng bộ") })));
    if (f.need && f.bytes) c.querySelector("div").append(bar(100 - f.need / f.bytes * 100)); return c; })) : h("p", { class: "muted" }, S.devices.length ? "Chưa có thư mục nào." : "Hãy thêm một thiết bị trước."));
  if (S.devices.length) out.push(btnAdd("Thêm thư mục", () => chooser({ title: "Chọn thư mục để đồng bộ", note: "Muốn dùng thư mục mới thì tạo trong ứng dụng Tệp trước.", ok: "Tiếp tục", start: "", action: async p => { if (!p) throw new Error("Hãy chọn một thư mục bên trong ổ dữ liệu."); later(() => folder({ path: p, devs: S.devices.map(d => d.id), mode: "hai" })); } })));
  out.push(group("Thiết bị"), S.devices.length ? rows(S.devices.map(d => cell("phone", d.on ? "teal" : "gray", d.name, seen(d), btn("Bỏ", () => ask({ title: `Bỏ thiết bị “${d.name}”?`, body: "Máy này sẽ không đồng bộ với NAS nữa. File ở cả hai bên vẫn còn.", ok: "Bỏ thiết bị", danger: true, action: () => act(["dongbo-dev-del", d.id], "Đã bỏ thiết bị") }))))) : null,
    btnAdd("Thêm thiết bị", () => addDevice()), group("Mã của NAS"), rows(addr("Nhập mã này vào thiết bị kia", S.id), h("li", {}, h("div", { class: "desc" }, "Trên điện thoại, thêm thiết bị rồi quét mã QR"), btn("Mã QR", showId))), group("Cần cài gì"), howto(),
    h("p", { class: "muted foot" }, `File bị xoá hoặc thay ở thiết bị khác được giữ trên NAS 30 ngày, trong thư mục ẩn .stversions. Nếu điện thoại không tự thấy NAS, nhập địa chỉ tcp://${HOST}:${S.port}.${CFG.lock ? " Thư mục ảnh Immich không đồng bộ được, để tránh máy khác xoá nhầm." : ""}`));
  return out;
}
const howto = () => steps(["Android", "Cài Syncthing-Fork, chạy nền được."], ["iPhone, iPad", "Cài Möbius Sync. iOS chỉ cho chạy nền từng lúc, nên thỉnh thoảng cần mở ứng dụng."], ["Mac, Windows", "Tải ở syncthing.net, mục Downloads."], ["NAS khác", "Cài Syncthing, rồi bật thêm “Đồng bộ cả khi ở ngoài nhà” nếu hai NAS ở hai nơi."]);
function showId() { const q = h("div", { class: "qr" }), i = D["thiet-bi"].id; ask({ title: "Mã của NAS", body: "Quét bằng ứng dụng Syncthing trên thiết bị kia. Sau đó NAS sẽ hỏi bạn có đồng ý không.", content: h("div", {}, q, h("code", {}, i)) }); qrInto(q, i, "Mã QR của NAS"); }
function addDevice(id, name) {
  const n = field("Tên để dễ nhận ra", name || "", { maxlength: 40, placeholder: "iPhone của tôi" }), i = id ? null : field("Mã thiết bị (Device ID)", "", { autofocus: false, autocapitalize: "characters", placeholder: "ABCDEFG-HIJKLMN-…" });
  ask({ title: id ? "Đồng ý kết nối?" : "Thêm thiết bị", body: id ? "Đối chiếu mã này với mã trong ứng dụng Syncthing trên máy kia: " + id : "Lấy mã trong ứng dụng Syncthing trên máy kia, mục Show ID. Cách nhanh hơn: cho máy kia quét mã QR của NAS rồi bấm Đồng ý ở đây.", content: h("div", {}, n.el, i ? i.el : null), ok: id ? "Đồng ý" : "Thêm", action: () => act(["dongbo-dev", id || i.i.value, n.i.value], "Đã thêm thiết bị") });
}
function folder(f) {
  const S = D["thiet-bi"]; if (isLocked(f.path)) return toast("Ảnh Immich không đồng bộ được. Hãy dùng Đám mây để chép ra.");
  const p = f.isNew ? field("Thư mục trên NAS", f.path) : null, ds = S.devices.map(d => check(d.name, f.devs.includes(d.id), d.id)), m = select(Object.entries(MODE), f.mode), k = check("Thiết bị kia xoá file thì NAS vẫn giữ", f.keep !== false), info = h("p", { class: "muted" });
  const up = () => { k.el.hidden = m.value !== "nhan"; info.textContent = { hai: "Sửa hoặc xoá ở bên nào thì bên kia cũng đổi theo.", nhan: "Hợp để lưu ảnh điện thoại về NAS. Sửa trên NAS không ảnh hưởng tới thiết bị kia.", gui: "Thiết bị kia nhận bản của NAS. Sửa ở thiết bị kia không ảnh hưởng tới NAS." }[m.value]; };
  m.onchange = up; up();
  ask({ title: f.isNew ? "Nhận thư mục này về NAS?" : `Đồng bộ “${base(f.path)}”`, body: f.isNew ? "Nếu thư mục chưa có, NAS sẽ tạo mới." : f.id ? "" : "NAS sẽ mời các thiết bị bạn chọn. Mỗi máy cần bấm nhận trong ứng dụng Syncthing.", content: h("div", {}, p ? p.el : null, h("div", { class: "field" }, h("span", {}, "Với thiết bị"), ds.map(d => d.el)), lab("Kiểu đồng bộ", m), info, k.el), ok: f.id ? "Lưu" : "Đồng bộ",
    action: () => { const l = ds.filter(d => d.i.checked).map(d => d.i.value); if (!l.length) throw new Error("Hãy chọn ít nhất một thiết bị"); return act(["dongbo-fold", p ? p.i.value.trim() : f.path, m.value, k.i.checked ? "1" : "0", f.isNew ? "1" : "0", f.fid || "", ...l], "Đã lưu thư mục đồng bộ"); } });
}

/* ---------- Dam may ---------- */
function result(j) {
  const l = j.last;
  if (l.state === "wait") return "Đang chờ việc khác xong";
  if (l.state === "run") return l.total ? `Đang chép ${bytes(l.bytes)} trên ${bytes(l.total)}${l.speed ? `, ${bytes(l.speed)}/s` : ""}` : "Đang so sánh file";
  if (!l.state) return "Chưa chạy lần nào";
  const t = when(l.t1 * 1000);
  if (l.state === "cancel") return `Đã dừng ${t}. Lần sau sẽ chép tiếp phần còn thiếu`;
  if (l.state === "fail") return `Lần chạy ${t} chưa xong. ${l.msg || ""}`;
  return `Xong ${t}, ${l.files ? `${count(l.files, "file")} mới, ${bytes(l.bytes)}` : "không có gì mới"}`;
}
function cloud() {
  const S = D["dam-may"], acc = i => S.remotes.find(r => r.id === i) || {}, out = [lead("Chép thư mục của NAS lên đám mây theo giờ hẹn, hoặc chép từ đám mây về. Chỉ chép file mới và file đã đổi, không bao giờ xoá ở bên nhận.")];
  if (S.jobs.length) out.push(group("Việc sao chép"), rows(S.jobs.map(j => {
    const busy = ["run", "wait"].includes(j.last.state), r = acc(j.remote), c = cell(j.way === "out" ? "up" : "down", j.way === "out" ? "blue" : "green", j.way === "out" ? `${isLocked(j.path) ? "Ảnh Immich" : base(j.path)} lên ${r.name}` : `${r.name} về ${base(j.path)}`, `${j.on ? cap(DAY[j.day]) + " lúc " + j.at : "Không hẹn giờ"}. ${result(j)}`,
      busy ? btn("Dừng", () => quick(["viec-dung", j.id], "Đang dừng")) : btn("Chạy ngay", () => quick(["viec-chay", j.id], "Đã bắt đầu")), btn("Xoá", () => ask({ title: "Xoá việc sao chép này?", body: "File đã chép vẫn còn ở cả hai bên.", ok: "Xoá việc", danger: true, action: () => act(["viec-xoa", j.id], "Đã xoá việc") })), toggle("Hẹn giờ", j.on, v => quick(["viec-bat", j.id, v ? "1" : "0"], v ? "Đã bật hẹn giờ" : "Đã tắt hẹn giờ")));
    if (j.last.state === "run" && j.last.total) c.querySelector("div").append(bar(j.last.bytes / j.last.total * 100));
    if (j.errs.length && !busy) c.querySelector("div").append(h("details", {}, h("summary", {}, count(j.last.nerr, "lỗi")), h("ul", { class: "muted" }, j.errs.map(e => h("li", {}, e)))));
    return c; })));
  if (S.remotes.length) out.push(btnAdd("Thêm việc sao chép", () => newJob()), !CFG.lock || S.jobs.some(j => j.path === CFG.lock) ? null : h("button", { type: "button", class: "btn add", onclick: () => jobFor(CFG.lock, "out") }, glyph("photo"), "Sao lưu ảnh Immich"), group("Tài khoản"),
    rows(S.remotes.map(r => cell("cloud", r.type === "drive" ? "green" : r.type === "b2" ? "rose" : "blue", r.name, `${r.kind}${r.bucket ? ", bucket " + r.bucket : ""}. ${r.read ? "Chép lên và chép về được" : "Chỉ thấy file do NAS chép lên"}`, btn("Bỏ", () => ask({ title: `Bỏ tài khoản “${r.name}”?`, body: "NAS sẽ xoá khoá đăng nhập đang giữ. File trên đám mây vẫn còn.", ok: "Bỏ tài khoản", danger: true, action: () => act(["may-xoa", r.id], "Đã bỏ tài khoản") }))))));
  const pick = (t, d, f) => h("button", { type: "button", class: "choice", onclick: f }, glyph("cloud"), h("b", {}, t), h("span", {}, d));
  out.push(group("Kết nối tài khoản"), h("div", { class: "two" }, pick("Google Drive", "Cần tạo mã riêng trên trang của Google, làm một lần", google), pick("OneDrive", "Đăng nhập bằng tài khoản Microsoft", () => login("onedrive")), pick("Backblaze B2", "Dùng khoá ứng dụng của một bucket", b2)),
    h("p", { class: "muted foot" }, "File lên đám mây không được mã hoá riêng, nhà cung cấp có thể đọc được. Khoá đăng nhập chỉ lưu trên NAS và bạn gỡ được bất cứ lúc nào."));
  return out;
}
function google() {
  const id = field("Client ID", "", { placeholder: "….apps.googleusercontent.com" }), se = field("Client secret", "", { type: "password", autofocus: false });
  ask({ title: "Mã riêng cho Google Drive", body: "Google sắp ngừng mã dùng chung của rclone, nên mỗi người cần mã riêng. Không mất phí.", content: h("div", {}, h("ol", { class: "todo" }, [h("li", {}, "Mở ", h("a", { href: "https://console.cloud.google.com/projectcreate", target: "_blank", rel: "noopener" }, "Google Cloud Console"), " và tạo một project."), h("li", {}, "Tìm “Google Drive API” rồi bấm Enable."), h("li", {}, "Vào Google Auth Platform, điền tên và email, chọn External. Ở mục Audience bấm Publish app, nếu không đăng nhập sẽ hết hạn sau 7 ngày."), h("li", {}, "Ở mục Clients, tạo client loại Desktop app rồi chép hai mã xuống đây.")]), id.el, se.el), ok: "Tiếp tục",
    action: async () => { const a = id.i.value.trim(), b = se.i.value.trim(); if (!a.endsWith(".apps.googleusercontent.com") || b.length < 10) throw new Error("Client ID phải có đuôi .apps.googleusercontent.com, và cần cả Client secret"); later(() => login("drive", a + "\n" + b + "\n")); } });
}
function login(kind, input) {
  const g = kind === "drive", n = field("Tên để dễ nhận ra", g ? "Google Drive" : "OneDrive", { maxlength: 40 }), r = g ? check("Cho NAS đọc cả Drive, để chép từ Drive về") : null;
  ask({ title: "Kết nối " + (g ? "Google Drive" : "OneDrive"), body: g ? "Nếu không chọn ô dưới, NAS chỉ thấy những file do chính nó chép lên. Cách này kín hơn." : "NAS sẽ đọc và ghi được file trong OneDrive của tài khoản này.", content: h("div", {}, n.el, r ? r.el : null), ok: "Tiếp tục",
    action: async () => { const x = await helper(["may-dn", kind, n.i.value, r && r.i.checked ? "1" : "0"], input); later(() => finish(x.url, g)); } });
}
function finish(url, g) {
  const u = field("Dán địa chỉ vào đây", "", { autofocus: false, placeholder: "http://localhost:53682/?code=…" });
  ask({ title: "Đăng nhập", content: h("div", {}, h("ol", { class: "todo" }, h("li", {}, h("a", { href: url, target: "_blank", rel: "noopener" }, g ? "Mở trang đăng nhập của Google" : "Mở trang đăng nhập của Microsoft"), g ? ". Google báo ứng dụng chưa xác minh là bình thường, vì đó là mã của chính bạn." : "."), h("li", {}, "Đăng nhập và đồng ý. Trình duyệt sẽ chuyển sang một trang báo không mở được, đúng là như vậy."), h("li", {}, "Chép cả dòng trên thanh địa chỉ của trang đó rồi dán vào ô dưới, trong vòng 15 phút.")), u.el), ok: "Hoàn tất", action: () => act(["may-dn-xong"], "Đã kết nối", u.i.value.trim() + "\n") });
}
function b2() {
  const n = field("Tên để dễ nhận ra", "Backblaze", { maxlength: 40 }), k = field("Tên bucket", "", { autofocus: false }), a = field("keyID", "", { autofocus: false }), s = field("applicationKey", "", { type: "password", autofocus: false });
  ask({ title: "Kết nối Backblaze B2", body: "Trong Backblaze, tạo một bucket để Private, rồi tạo Application Key chỉ cho bucket đó với quyền Read and Write.", content: h("div", {}, n.el, k.el, a.el, s.el), ok: "Kết nối", action: () => act(["may-b2", n.i.value, k.i.value.trim()], "Đã kết nối", a.i.value.trim() + "\n" + s.i.value.trim() + "\n") });
}
function newJob() {
  const w = select([["out", "Từ NAS lên đám mây"], ["in", "Từ đám mây về NAS"]]);
  ask({ title: "Chép theo hướng nào?", content: lab("Hướng", w), ok: "Tiếp tục", action: async () => later(() => chooser({ title: w.value === "out" ? "Chọn thư mục cần chép lên" : "Chọn thư mục nhận file", ok: "Tiếp tục", start: "", action: async p => { if (!p) throw new Error("Hãy chọn một thư mục bên trong ổ dữ liệu."); later(() => jobFor(p, w.value)); } })) });
}
function jobFor(p, way) {
  const im = !!CFG.lock && p === CFG.lock, R = D["dam-may"].remotes.filter(r => way === "out" || r.read); if (!R.length) return toast("Chưa có tài khoản nào được phép đọc. Hãy kết nối lại và chọn cho đọc.");
  const r = select(R.map(x => [x.id, x.name])), t = field(way === "out" ? "Thư mục trên đám mây" : "Chép từ thư mục nào trên đám mây", way === "out" ? (im ? "NAS/Ảnh Immich" : "NAS/" + base(p)) : "", { required: way === "out", placeholder: way === "out" ? "" : "Để trống là tất cả" }), d = select(Object.entries(DAY).map(([k, v]) => [k, cap(v)])), a = field("Lúc", "02:00", { type: "time", autofocus: false }), l = select([["0", "Không giới hạn"], ["1", "1 MB/s"], ["2", "2 MB/s"], ["5", "5 MB/s"], ["10", "10 MB/s"]]);
  ask({ title: im ? "Sao lưu ảnh Immich" : way === "out" ? `Chép “${base(p)}” lên đám mây` : `Chép về “${base(p)}”`, body: im ? "Chép ảnh gốc và bản lưu database. Ảnh thu nhỏ được bỏ qua vì Immich tự tạo lại được. NAS chỉ đọc, không sửa gì trong thư mục của Immich." : way === "in" ? `File trên NAS bị thay sẽ được giữ lại trong thư mục “${D["dam-may"].old}”.` : "Xoá file trên NAS thì bản trên đám mây vẫn còn.", content: h("div", {}, lab("Tài khoản", r), t.el, lab("Lịch", d), a.el, lab("Giới hạn tốc độ, để mạng nhà không chậm", l)), ok: "Hẹn giờ", action: () => act(["viec-them", r.value, way, p, t.i.value.trim(), d.value, a.i.value.slice(0, 5), l.value], "Đã hẹn giờ. Bấm Chạy ngay nếu muốn chép luôn.") });
}

function draw() {
  if (ME.hidden) return;
  sideNav("Đồng bộ", Object.keys(PANES).map(k => ({ href: "#/dong-bo/" + k, t: PANES[k][0], g: PANES[k][1], c: PANES[k][2], on: k === pane })));
  document.title = PANES[pane][0] + " - NAS"; const S = D[pane];
  const empty = (g, t) => [h("div", { class: "empty" }, glyph(g), h("p", {}, t))];
  const body = err ? empty("info", err === "Lệnh không hợp lệ" ? "Phần đồng bộ chưa được cài trên NAS." : err) : !S ? [h("p", { class: "muted" }, "Đang đọc…")] : !S.ready ? empty("sync", "Phần đồng bộ chưa được cài trên NAS.") : pane === "dam-may" ? cloud() : devices();
  ME.replaceChildren(h("h2", { class: "big" }, PANES[pane][0]), ...body.flat().filter(Boolean));
}
routes["dong-bo"] = p => { pane = PANES[p[0]] ? p[0] : "thiet-bi"; err = null; page("p-dong-bo"); draw(); load(true); };
})();
