/* Ung dung Tep. Moi thao tac chay qua nas-helper; thu muc anh Immich bi khoa ghi o phia NAS. */
(function () {
"use strict";
const { $, h, s, vn, bytes, when, icon, glyph, toast, ask, st, CFG, routes, page, sideNav, hash, helper, copyText } = window.NAS;
const LOCK = CFG.lock, ME = $("p-tep");
const T = { path: "", items: [], locked: false, sel: new Set(), view: localStorage.getItem("nas:view") || "grid", sort: localStorage.getItem("nas:sort") || "n", mode: "ls", usb: null, drives: [], open: 0, q: "", seq: 0, pick: false };

/* ---------- Loai file ---------- */
const EXT = {
  image: { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", heic: "image/heic", avif: "image/avif" },
  video: { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm" }, audio: { mp3: "audio/mpeg", m4a: "audio/mp4", flac: "audio/flac", wav: "audio/wav", ogg: "audio/ogg" },
  pdf: { pdf: "application/pdf" }, text: {}
};
"txt md csv log json xml yml yaml ini conf sh py js css html srt nfo".split(" ").forEach(x => { EXT.text[x] = "text/plain"; });
const ext = n => (n.match(/\.([^.]+)$/) || ["", ""])[1].toLowerCase();
const kind = i => i.d ? "folder" : Object.keys(EXT).find(k => EXT[k][ext(i.n)]) || "file";
const GL = { folder: "folder", image: "photo", video: "play", audio: "music", pdf: "log", text: "log", file: "file" };
const join = (a, b) => a ? a + "/" + b : b;
const parent = p => p.split("/").slice(0, -1).join("/");
const base = p => p.split("/").pop();
const pathOf = i => join(i.in !== undefined ? i.in : T.path, i.n);
const isLocked = p => !!LOCK && p.split("/")[0].toLowerCase() === LOCK.toLowerCase();

const isOpen = () => T.open * 1000 > Date.now();                 // thu muc anh Immich dang duoc mo khoa
const fixed = p => isLocked(p) && p.split("/").length < 3;         // thu muc goc va cap mot cua Immich: khong bao gio doi
const roItem = i => T.mode === "bin" || T.mode === "usb" || i.lock || fixed(pathOf(i)) || i.n.toLowerCase() === ".immich" && isLocked(pathOf(i)) || isLocked(pathOf(i)) && !isOpen();

/* ---------- Tai xuong qua kenh cua Cockpit ---------- */
function url(opt, name, type, inline) {
  const cd = `${inline ? "inline" : "attachment"}; filename="${name.normalize("NFD").replace(/[^\x20-\x7e]|["\\%]/g, "") || "file"}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, c => "%" + c.charCodeAt(0).toString(16))}`;
  const q = JSON.stringify(Object.assign({ binary: "raw", superuser: "require", external: { "content-disposition": cd, "content-type": type } }, opt)).replace(/[\u0080-\uffff]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
  return new URL(cockpit.transport.uri("channel/" + cockpit.transport.csrf_token)).pathname + "?" + btoa(q);
}
const fileUrl = (p, inline) => url({ payload: "fsread1", path: (T.mode === "usb" ? T.usb.root : CFG.ssd) + "/" + p, max_read_size: 1099511627776 }, base(p), inline ? inline : "application/octet-stream", !!inline);
function download(list) {
  const ps = list.map(pathOf), one = list.length === 1 && !list[0].d;
  const a = h("a", { href: one ? fileUrl(ps[0]) : url({ payload: "stream", spawn: [CFG.helper, "zip", ...ps] }, (list.length === 1 ? list[0].n : base(T.path) || "NAS") + ".zip", "application/zip"), download: "" });
  document.body.append(a); a.click(); a.remove();
  if (!one) toast("Đang nén và tải xuống dạng .zip");
}

/* ---------- Khung ---------- */
const back = h("button", { type: "button", class: "tool", "aria-label": "Lên thư mục trên", onclick: () => { location.hash = T.q ? go(T.path) : go(parent(T.path)); } }, glyph("back"));
const crumbs = h("nav", { class: "crumbs", "aria-label": "Vị trí" });
const search = h("input", { type: "search", placeholder: "Tìm trong thư mục này", "aria-label": "Tìm file", autocomplete: "off" });
const btnView = h("button", { type: "button", class: "tool", onclick: () => { T.view = T.view === "grid" ? "list" : "grid"; localStorage.setItem("nas:view", T.view); draw(); } });
const sortSel = h("select", { "aria-label": "Sắp xếp", onchange: e => { T.sort = e.target.value; localStorage.setItem("nas:sort", T.sort); draw(); } }, [["n", "Tên"], ["m", "Mới nhất"], ["s", "Lớn nhất"], ["k", "Loại"]].map(o => h("option", { value: o[0] }, o[1])));
sortSel.value = T.sort;
const tool = (g, t, f, cls) => h("button", { type: "button", class: "tool " + (cls || ""), title: t, "aria-label": t, onclick: f }, glyph(g));
const btnNew = tool("plus", "Thư mục mới", () => newFolder()), btnUp = h("button", { type: "button", class: "btn primary", onclick: () => input.click() }, glyph("up"), "Tải lên");
const btnSel = h("button", { type: "button", class: "btn", onclick: () => { T.pick = !T.pick; T.sel.clear(); draw(); } }, "Chọn");
const input = h("input", { type: "file", multiple: true, hidden: true, onchange: e => { upload([...e.target.files], T.path); e.target.value = ""; } });
const btnUsb = h("button", { type: "button", class: "btn", hidden: true, onclick: () => eject() }, "Tháo ổ"), btnAll = h("button", { type: "button", class: "btn primary", hidden: true, onclick: () => usbIn([]) }, glyph("down"), "Chép tất cả");
const note = h("p", { class: "lock-note", hidden: true }), body = h("div", { class: "files" }), bar = h("div", { class: "selbar", hidden: true });
ME.append(h("header", { class: "f-head" }, h("div", { class: "f-row" }, back, crumbs, h("div", { class: "f-acts" }, btnNew, btnSel, btnUsb, btnUp, btnAll)), h("div", { class: "f-row" }, h("label", { class: "find" }, glyph("search"), search), h("label", { class: "sort" }, sortSel), btnView)), note, body, bar, input);
const go = p => T.mode === "usb" ? hash("usb", T.usb.id, ...p.split("/").filter(Boolean)) : hash("tep", ...p.split("/").filter(Boolean));
let findTimer;
search.oninput = () => { clearTimeout(findTimer); findTimer = setTimeout(() => { T.q = search.value.trim(); load(); }, 400); };

/* ---------- Nap du lieu ---------- */
async function load(quiet) {
  const seq = ++T.seq;
  if (!quiet) { T.sel.clear(); T.pick = false; body.classList.add("loading"); }
  try {
    if (T.mode === "bin") {
      const r = await helper(["bin"]); if (seq !== T.seq) return;
      Object.assign(T, { items: r.items, locked: false, more: false });
    } else if (T.mode === "usb") {
      if (!T.drives.some(d => d.id === T.usb.id)) await drives();
      const d = T.drives.find(x => x.id === T.usb.id); if (!d) throw new Error("Ổ USB này không còn cắm vào NAS.");
      if (!d.ok) throw new Error(`NAS không đọc được định dạng ${d.fs} của ổ này.`);
      const r = await helper(["usb-ls", d.id, T.path]); if (seq !== T.seq) return;
      Object.assign(T, { usb: d, items: r.items, locked: false, more: r.more, ufree: r.free, usize: r.size });
    } else if (T.q.length >= 2) {
      const r = await helper(["search", T.path, T.q]); if (seq !== T.seq) return;
      Object.assign(T, { items: r.items, locked: isLocked(T.path) && !isOpen(), more: r.more });
    } else {
      const r = await helper(["ls", T.path]); if (seq !== T.seq) return;
      Object.assign(T, { items: r.items, locked: r.locked, open: r.open || 0, more: r.more, free: r.free, size: r.size });
    }
    T.err = null;
  } catch (e) { if (seq !== T.seq) return; T.items = []; T.err = e.message; }
  body.classList.remove("loading"); draw();
}
function sorted() {
  const c = new Intl.Collator("vi", { numeric: true }), k = T.sort;
  return [...T.items].sort((a, b) => (b.d - a.d) || (k === "m" ? (b.m || b.t) - (a.m || a.t) : k === "s" ? b.s - a.s : k === "k" ? c.compare(ext(a.n), ext(b.n)) : 0) || c.compare(a.n, b.n));
}

/* ---------- Ve ---------- */
let watcher;
function thumb(i) {
  const k = kind(i), box = h("span", { class: "th k-" + k }, glyph(GL[k]));
  if (k === "image" && i.s < 12e6 && T.mode !== "bin" && T.view === "grid") {
    const im = h("img", { alt: "", loading: "lazy", decoding: "async" });
    im.onload = () => box.classList.add("has"); im.onerror = () => im.remove();
    im.dataset.src = fileUrl(pathOf(i), EXT.image[ext(i.n)]); box.append(im); if (watcher) watcher.observe(im);
  } else if (k === "file" && ext(i.n) && ext(i.n).length < 6) box.append(h("b", {}, ext(i.n)));
  if (i.lock) box.append(h("span", { class: "badge" }, glyph("lock")));
  return box;
}
function item(i) {
  const id = i.id || pathOf(i), on = T.sel.has(id);
  const sub = T.mode === "bin" ? `Xoá ${when(i.t * 1000)}` : i.in !== undefined ? (i.in || "Ổ dữ liệu") : i.d ? (T.view === "grid" ? "Thư mục" : "–") : bytes(i.s);
  const main = h("button", { type: "button", class: "f-main", "aria-pressed": T.pick ? String(on) : null, onclick: e => { if (T.pick || e.metaKey || e.ctrlKey) toggle(id); else open(i); } },
    thumb(i), h("span", { class: "f-name" }, i.n), h("span", { class: "f-sub" }, sub), T.view === "list" ? h("span", { class: "f-date" }, i.m ? when(i.m * 1000) : "") : null);
  const el = h("div", { class: "f-item" + (on ? " on" : ""), role: "listitem" }, main, T.pick ? h("span", { class: "tick" + (on ? " on" : "") }, on ? glyph("check") : "") : h("button", { type: "button", class: "dots", "aria-label": "Thao tác với " + i.n, "aria-haspopup": "menu", onclick: e => { const r = e.currentTarget.getBoundingClientRect(); menu(i, r.right, r.bottom); } }, glyph("more")));
  el.oncontextmenu = e => { e.preventDefault(); menu(i, e.clientX, e.clientY); };
  return el;
}
function toggle(id) { T.pick = true; if (T.sel.has(id)) T.sel.delete(id); else T.sel.add(id); draw(true); }
function draw(keep) {
  const bin = T.mode === "bin", usb = T.mode === "usb", inImmich = !bin && !usb && isLocked(T.path), ro = T.locked || bin || usb || !!LOCK && T.path.toLowerCase() === LOCK.toLowerCase(), rootName = usb ? T.usb.label || "Ổ USB" : "Ổ dữ liệu", seg = T.path.split("/").filter(Boolean);
  back.hidden = bin || (!T.path && !T.q);
  crumbs.replaceChildren(...(bin ? [h("b", {}, "Thùng rác")] : ["", ...seg].map((x, n, a) => n === a.length - 1 ? h("b", {}, x || rootName) : h("a", { href: go(seg.slice(0, n).join("/")) }, x || rootName))));
  btnUsb.hidden = !usb; btnAll.hidden = !usb || T.pick || !T.items.length; btnAll.lastChild.textContent = T.path ? "Chép thư mục này" : "Chép tất cả";
  btnNew.hidden = btnUp.hidden = ro; btnSel.textContent = T.pick ? "Xong" : "Chọn"; btnSel.hidden = !T.items.length;
  search.parentElement.hidden = bin || usb; btnView.replaceChildren(glyph(T.view === "grid" ? "list" : "home")); btnView.setAttribute("aria-label", T.view === "grid" ? "Xem dạng danh sách" : "Xem dạng lưới"); btnView.title = btnView.getAttribute("aria-label");
  note.hidden = !(inImmich || usb && !T.err || (bin && T.items.length));
  note.replaceChildren(...(inImmich ? (T.locked ? [glyph("lock"), h("span", {}, "Ảnh của Immich đang khoá, chỉ xem và tải xuống."), h("button", { type: "button", class: "link", onclick: unlock }, "Mở khoá để sửa")] : [glyph("unlock"), h("span", {}, `Đang mở khoá đến ${new Date(T.open * 1000).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}. Sửa ở đây thì Immich không tự biết.`), h("button", { type: "button", class: "link", onclick: relock }, "Khoá lại")]) : usb ? [glyph("info"), `Ổ đang mở ở chế độ chỉ đọc, còn trống ${bytes(T.ufree || 0)}. Chọn file rồi bấm Chép vào NAS.`] : bin ? ["File trong Thùng rác vẫn chiếm chỗ trên ổ dữ liệu. ", h("button", { type: "button", class: "link", onclick: () => purge(T.items) }, "Dọn sạch Thùng rác")] : []));
  const top = $("main").scrollTop;
  if (watcher) watcher.disconnect();
  watcher = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.src = e.target.dataset.src; watcher.unobserve(e.target); } }), { root: $("main"), rootMargin: "200px" });
  body.className = "files " + T.view; body.setAttribute("role", "list");
  const list = sorted();
  if (T.err || !list.length) body.replaceChildren(h("div", { class: "empty" }, glyph(T.err ? "info" : bin ? "trash" : T.q ? "search" : "folder"), h("p", {}, T.err || (bin ? "Thùng rác trống" : T.q ? `Không tìm thấy “${T.q}”` : ro ? "Thư mục trống" : "Thư mục trống. Kéo file vào đây hoặc bấm Tải lên."))));
  else {
    let n = 0; const add = () => { const f = document.createDocumentFragment(); list.slice(n, n + 200).forEach(i => f.append(item(i))); n += 200; body.append(f); if (n < list.length) { const m = h("div", { class: "sentinel" }); body.append(m); new IntersectionObserver((e, o) => { if (e[0].isIntersecting) { o.disconnect(); m.remove(); add(); } }, { root: $("main"), rootMargin: "600px" }).observe(m); } };
    body.replaceChildren(); do add(); while (keep && n < list.length && body.scrollHeight < top + 1500);
    if (T.more) body.append(h("p", { class: "muted more" }, T.q ? "Còn kết quả khác. Hãy gõ cụ thể hơn." : "Thư mục có rất nhiều file, chỉ hiện 5.000 mục đầu. Dùng ô tìm kiếm để tìm tiếp."));
  }
  if (keep) $("main").scrollTop = top;
  drawBar(); drawSide();
}
const chosen = () => T.items.filter(i => T.sel.has(i.id || pathOf(i)));
function drawBar() {
  const c = chosen(), b = (g, t, f, cls) => h("button", { type: "button", class: "bar-btn " + (cls || ""), disabled: !c.length, onclick: () => f(chosen()) }, glyph(g), h("span", {}, t));
  bar.hidden = !T.pick; if (!T.pick) return;
  const all = T.sel.size === T.items.length;
  bar.replaceChildren(h("button", { type: "button", class: "link", onclick: () => { T.sel = new Set(all ? [] : T.items.map(i => i.id || pathOf(i))); draw(true); } }, all ? "Bỏ chọn hết" : "Chọn hết"), h("span", { class: "count" }, `${c.length} mục`),
    ...(T.mode === "bin" ? [b("undo", "Khôi phục", restore), b("trash", "Xoá hẳn", purge, "danger")] : T.mode === "usb" ? [b("down", "Chép vào NAS", usbIn)] : [b("down", "Tải xuống", download), b("copy", "Chép vào", x => place(x, "copy")), ...(outDrives().length ? [b("usb", "Ra USB", usbOut)] : []), ...(T.locked || c.some(roItem) ? [] : [b("folder", "Chuyển vào", x => place(x, "move")), b("trash", "Xoá", trash, "danger")])]));
}
function drawSide() {
  const bin = T.mode === "bin" || T.mode === "usb", root = T.path.split("/")[0], d = T.size ? { p: 100 * (T.size - T.free) / T.size } : null;
  const i = h("i"); if (d) i.style.width = d.p.toFixed(1) + "%";
  sideNav("Tệp", [{ href: "#/tep", t: "Ổ dữ liệu", g: "drive", c: "gray", on: !bin && !["Chia-se", LOCK].includes(root) }, { href: "#/tep/Chia-se", t: "Chia sẻ", g: "share", c: "green", on: !bin && root === "Chia-se" },
    LOCK && { href: "#/tep/" + encodeURIComponent(LOCK), t: "Ảnh Immich", g: "photo", c: "rose", lock: !isOpen(), on: !bin && root === LOCK }, { href: "#/tep-rac", t: "Thùng rác", g: "trash", c: "slate", on: T.mode === "bin" }, ...T.drives.map(x => ({ href: hash("usb", x.id), t: x.label, g: "usb", c: "amber", on: T.mode === "usb" && T.usb.id === x.id }))].filter(Boolean),
    d ? h("div", { class: "meter" }, h("div", { class: "bar" + (d.p > 92 ? " crit" : d.p > 82 ? " warn" : "") }, i), h("span", { class: "muted" }, `Trống ${bytes(T.free)} trên ${bytes(T.size)}`)) : null);
}

/* ---------- Menu ---------- */
function menu(i, x, y) {
  const m = $("menu"), bin = T.mode === "bin", ro = roItem(i), share = !ro && !isLocked(pathOf(i)), it = (g, t, f, cls) => h("button", { type: "button", role: "menuitem", class: cls, onclick: () => { m.hidden = true; f(); } }, h("span", {}, t), glyph(g));
  m.replaceChildren(...(bin ? [it("undo", "Khôi phục", () => restore([i])), it("trash", "Xoá hẳn", () => purge([i]), "danger")] : T.mode === "usb" ? [it("search", "Mở", () => open(i)), it("down", "Chép vào NAS…", () => usbIn([i])), ...(i.d ? [] : [it("down", "Tải về máy này", () => download([i]))])] : [
    it(i.d ? "folder" : "search", "Mở", () => open(i)), it("down", i.d ? "Tải xuống (.zip)" : "Tải xuống", () => download([i])),
    ...(!share ? [] : [it("link", "Tạo link tải", () => window.NAS.linkFor(pathOf(i), "t")), ...(i.d ? [it("inbox", "Tạo link nhận file", () => window.NAS.linkFor(pathOf(i), "n")), it("share", "Chia sẻ qua mạng", () => window.NAS.smbFor(pathOf(i)))] : [])]),
    ...(i.lock ? [] : [it("copy", "Chép vào…", () => place([i], "copy"))]), ...(outDrives().length ? [it("usb", "Chép ra ổ USB", () => usbOut([i]))] : []), ...(ro ? [] : [it("folder", "Chuyển vào…", () => place([i], "move")), it("edit", "Đổi tên", () => rename(i))]),
    it("info", "Thông tin", () => info(i)), ...(ro ? [] : [it("trash", "Bỏ vào Thùng rác", () => trash([i]), "danger")])]));
  m.hidden = false; const r = m.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + "px"; m.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + "px";
  m.querySelector("button").focus();
}
document.addEventListener("pointerdown", e => { if (!$("menu").hidden && !$("menu").contains(e.target)) $("menu").hidden = true; });
$("menu").onkeydown = e => { const b = [...$("menu").querySelectorAll("button")], n = b.indexOf(document.activeElement); if (e.key === "Escape") $("menu").hidden = true; else if (e.key === "ArrowDown") b[(n + 1) % b.length].focus(); else if (e.key === "ArrowUp") b[(n - 1 + b.length) % b.length].focus(); else return; e.preventDefault(); e.stopPropagation(); };

/* ---------- Thao tac ---------- */
const field = (label, val, extra) => { const i = h("input", Object.assign({ type: "text", value: val, autofocus: true, required: true, autocomplete: "off", spellcheck: "false" }, extra)); return { i, el: h("label", { class: "field" }, h("span", {}, label), i) }; };
function newFolder() { const f = field("Tên thư mục", ""); ask({ title: "Thư mục mới", content: f.el, ok: "Tạo", action: async () => { await helper(["mkdir", T.path, f.i.value.trim()]); await load(true); } }); }
function rename(i) {
  const f = field("Tên mới", i.n);
  ask({ title: "Đổi tên", body: isLocked(pathOf(i)) ? "Đây là file của Immich. Đổi tên thì Immich sẽ báo thiếu ảnh này." : "", content: f.el, ok: "Đổi tên", action: async () => { if (f.i.value.trim() !== i.n) { await helper(["rename", pathOf(i), f.i.value.trim()]); await load(true); } } });
  const d = i.d ? -1 : i.n.lastIndexOf("."); f.i.setSelectionRange(0, d > 0 ? d : i.n.length);
}
const many = l => l.length === 1 ? `“${l[0].n}”` : `${vn(l.length)} mục`;
function unlock() {
  ask({ title: "Mở khoá thư mục ảnh Immich?", body: "Mở trong 1 giờ rồi tự khoá lại.", warn: "Xoá, chuyển hay đổi tên file ở đây thì Immich sẽ báo thiếu ảnh. File chép thẳng vào đây cũng không tự hiện trong Immich. Muốn thêm hoặc xoá ảnh, tốt nhất vẫn làm trong Immich.", ack: "Tôi hiểu, vẫn mở khoá", ok: "Mở khoá", danger: true, action: async () => { await helper(["immich", "1"]); await load(true); } });
}
async function relock() { try { await helper(["immich", "0"]); toast("Đã khoá lại"); load(true); } catch (e) { toast(e.message); } }
function trash(l) {
  if (!l.some(i => isLocked(pathOf(i)))) return doTrash(l);
  ask({ title: `Bỏ ${many(l)} của Immich vào Thùng rác?`, body: "Immich sẽ báo thiếu ảnh này. Bạn khôi phục được từ Thùng rác, trước khi dọn sạch nó.", ok: "Bỏ vào Thùng rác", danger: true, action: () => doTrash(l) });
}
async function doTrash(l) { try { await helper(["trash", ...l.map(pathOf)]); toast(`Đã bỏ ${many(l)} vào Thùng rác`); load(); } catch (e) { toast(e.message); load(true); } }
async function restore(l) { try { await helper(["restore", ...l.map(i => i.id)]); toast(`Đã khôi phục ${many(l)}`); } catch (e) { toast(e.message); } load(); }
function purge(l) { ask({ title: `Xoá hẳn ${many(l)}?`, body: "Không thể lấy lại sau khi xoá hẳn.", ok: "Xoá hẳn", danger: true, action: async () => { await helper(["purge", ...l.map(i => i.id)]); load(); } }); }
async function info(i) {
  const p = pathOf(i), d = h("dl", { class: "facts" }), row = (a, b) => [h("dt", {}, a), h("dd", {}, b)];
  d.append(...row("Vị trí", "/" + parent(p)), ...row("Kích thước", "Đang tính…"));
  ask({ title: i.n, content: d });
  try { const r = await helper(["info", p]); d.replaceChildren(...row("Vị trí", "/" + parent(p)), ...row("Kích thước", (r.done ? "" : "Hơn ") + bytes(r.size)), ...(r.dir ? row("Số file", (r.done ? "" : "Hơn ") + vn(r.count)) : []), ...row("Sửa lần cuối", new Date(r.m * 1000).toLocaleString("vi-VN")), ...(r.locked ? row("Quyền", "Chỉ xem, do Immich quản lý") : [])); }
  catch (e) { d.replaceChildren(...row("Lỗi", e.message)); }
}

/* Chon thu muc (hoac file) trong hop thoai */
function chooser({ title, ok, files, start, action, note: nt, immich }) {
  let cur = start || "", pick = null; const list = h("div", { class: "pick", role: "group" }), where = h("div", { class: "pick-where" });
  const nav = async p => {
    try {
      const r = await helper(["ls", p]); cur = p; pick = null; const c = new Intl.Collator("vi", { numeric: true });
      where.replaceChildren(h("button", { type: "button", class: "tool", disabled: !cur, "aria-label": "Lên thư mục trên", onclick: () => nav(parent(cur)) }, glyph("back")), h("b", {}, cur ? base(cur) : "Ổ dữ liệu"));
      const rows = r.items.filter(i => (i.d || files) && (!i.lock || immich && r.open)).sort((a, b) => (b.d - a.d) || c.compare(a.n, b.n)).slice(0, 1000);
      list.replaceChildren(...(rows.length ? rows.map(i => { const b = h("button", { type: "button", onclick: () => { if (i.d) return nav(join(cur, i.n)); pick = join(cur, i.n); list.querySelectorAll(".on").forEach(x => x.classList.remove("on")); b.classList.add("on"); } }, glyph(GL[kind(i)]), h("span", {}, i.n), i.d ? glyph("next") : ""); return b; }) : [h("p", { class: "muted" }, "Không có thư mục con")]));
    } catch (e) { list.replaceChildren(h("p", { class: "muted" }, e.message)); }
  };
  ask({ title, body: nt, content: h("div", {}, where, list), ok, action: () => action(pick || cur) }); nav(cur);
}
function place(l, op) {
  const src = l.map(pathOf);
  chooser({ title: `${op === "copy" ? "Chép" : "Chuyển"} ${many(l)} vào`, immich: true, note: op === "move" && src.some(isLocked) ? "Chuyển ảnh ra khỏi thư mục của Immich thì Immich sẽ báo thiếu ảnh đó." : null, ok: op === "copy" ? "Chép vào đây" : "Chuyển vào đây", start: isLocked(T.path) && !isOpen() ? "" : T.path, action: async dst => {
    if (op === "move") { await helper(["move", dst, ...src]); toast(`Đã chuyển ${many(l)}`); return load(); }
    const j = job(`Chép ${many(l)}`), p = cockpit.spawn([CFG.helper, "copy", dst, ...src], { superuser: "require", err: "message" }); let buf = "";
    j.cancel = () => p.close("terminated");
    p.stream(x => { buf += x; const a = buf.split("\n"); buf = a.pop(); a.forEach(y => { try { const o = JSON.parse(y); if (o.total) j.set(o.done / o.total); } catch (e) { /* bo qua */ } }); });
    p.then(() => { j.done("Đã chép xong"); load(true); }, e => j.fail(e.problem === "terminated" ? "Đã huỷ" : e.message || "Không chép được"));
  } });
}

/* ---------- O USB: chi chep khi bam, NAS tu chep ngam nen dong trang van chay ---------- */
const outDrives = () => T.drives.filter(d => d.ok && d.fs !== "hfsplus");
async function drives() { try { T.drives = (await helper(["usb"])).usb; } catch (e) { T.drives = []; } if (window.NAS.drawUsb) window.NAS.drawUsb(T.drives); return T.drives; }
function usbIn(l) {
  const src = l.length ? l.map(pathOf) : [T.path], u = T.usb;
  chooser({ title: l.length ? `Chép ${many(l)} vào` : `Chép ${T.path ? `“${base(T.path)}”` : "cả ổ “" + u.label + "”"} vào`, note: "File đã có sẵn và giống hệt sẽ được bỏ qua, không ghi đè file khác nội dung.", immich: true, ok: "Chép vào đây", start: "", action: async dst => { await helper(["usb-copy", "in", u.id, dst, ...src]); T.pick = false; T.sel.clear(); draw(true); watch(); } });
}
function usbOut(l) {
  const src = l.map(pathOf), ds = outDrives(), sel = h("select", {}, ds.map(d => h("option", { value: d.id }, d.label)));
  ask({ title: `Chép ${many(l)} ra ổ USB`, body: "Chép thẳng vào thư mục gốc của ổ. Không ghi đè hay xoá file đang có trên ổ.", content: h("label", { class: "field" }, h("span", {}, "Ổ nhận"), sel), ok: "Chép ra ổ", action: async () => { await helper(["usb-copy", "out", sel.value, "", ...src]); T.pick = false; T.sel.clear(); draw(true); watch(); } });
}
async function eject() { try { await helper(["usb-eject", T.usb.id]); toast("Đã tháo, có thể rút ổ ra"); location.hash = "#/tep"; } catch (e) { toast(e.message); } }
let watching = false;
async function watch() {
  if (watching) return; watching = true; let j = null, name = "";
  try {
    for (;;) {
      const r = await helper(["job"]); if (!r.state) break;
      if (!j) { name = r.way === "in" ? `Chép từ “${r.label}”` : `Chép ra “${r.label}”`; j = job(name, true); j.cancel = () => { helper(["job-stop"]).catch(e => toast(e.message)); }; }
      if (r.state === "running") { const v = r.total ? r.done / r.total : 0, sp = r.done / Math.max(1, Date.now() / 1000 - r.t0); j.set(v, r.msg || (r.done ? `${Math.round(100 * v)}%, ${bytes(r.done)} trên ${bytes(r.total)}, ${bytes(sp)}/s` : `Đang đếm file: ${vn(r.files)}`)); await new Promise(ok => setTimeout(ok, 2000)); continue; }
      if (r.state === "done" && !r.nbad) j.done(`Xong ${vn(r.files)} file` + (r.skip ? `, bỏ qua ${vn(r.skip)} file đã có` : ""), true);
      else { j.fail(r.state === "done" ? `Xong, nhưng ${vn(r.nbad)} file không đọc được` : r.msg); if (r.nbad) ask({ title: `${vn(r.nbad)} file không đọc được`, body: "Các file này bị lỗi trên ổ nguồn và chưa được chép:", content: h("pre", { class: "bad" }, r.bad.join("\n")) }); }
      await helper(["job-clear"]); if (!ME.hidden && T.mode === "ls") load(true); break;
    }
  } catch (e) { if (j) j.fail(e.message); }
  watching = false;
}

/* ---------- Khay tien do ---------- */
let live = 0;
function job(name, far) {
  const p = h("progress", { max: 1, value: 0 }), t = h("span", { class: "muted" }, "Đang chờ"), x = h("button", { type: "button", class: "tool", "aria-label": "Huỷ " + name }, glyph("x")), el = h("div", { class: "job" }, h("b", {}, name), x, p, t);
  $("tray").append(el); $("tray").hidden = false; if (!far) live++; let over = false;
  const end = (m, ok, stay) => { if (over) return; over = true; if (!far) live--; t.textContent = m; if (ok) p.value = 1; x.onclick = gone; if (ok && !stay) setTimeout(gone, 4000); }, gone = () => { el.remove(); $("tray").hidden = !$("tray").childElementCount; };
  const j = { cancel: null, set: (v, m) => { p.value = v; t.textContent = m || Math.round(v * 100) + "%"; }, done: (m, stay) => { end(m, true, stay); }, fail: m => end(m, false), get over() { return over; } };
  x.onclick = () => { if (j.cancel) j.cancel(); else j.fail("Đã huỷ"); }; return j;
}
addEventListener("beforeunload", e => { if (live) e.preventDefault(); });

/* ---------- Tai len: gui tung khuc, cho NAS bao da ghi ---------- */
const queue = []; let running = 0;
function upload(files, dst) { files.forEach(f => queue.push({ f, dst, j: job(f.name) })); pump(); }
function pump() { while (running < 2 && queue.length) { const q = queue.shift(); if (q.j.over) continue; running++; send(q).finally(() => { running--; pump(); if (!running && T.mode === "ls") load(true); }); } }
function send({ f, dst, j }) {
  return new Promise(fin => {
    const ch = cockpit.channel({ payload: "stream", spawn: [CFG.helper, "put", dst, f.name.normalize("NFC"), String(f.size)], superuser: "require", binary: true, err: "message" });
    const dec = new TextDecoder(); let buf = "", ok = null, sent = 0, ack = 0, wake = null, closed = false, t0 = Date.now();
    j.cancel = () => { ch.close("terminated"); j.fail("Đã huỷ"); };
    ch.addEventListener("message", (e, d) => { buf += typeof d === "string" ? d : dec.decode(d, { stream: true }); const a = buf.split("\n"); buf = a.pop(); a.forEach(x => { if (x[0] === "{") ok = JSON.parse(x); else if (x) ack = +x; }); if (f.size && !ok) j.set(ack / f.size, `${Math.round(100 * ack / f.size)}%, ${bytes(ack / Math.max(.5, (Date.now() - t0) / 1000))}/s`); if (wake) wake(); });
    ch.addEventListener("close", (e, o) => { closed = true; if (wake) wake(); if (ok) j.done("Đã tải lên"); else j.fail(o.message || (o.problem === "access-denied" ? "Cần quyền quản trị" : "Tải lên bị ngắt")); fin(); });
    (async () => {
      try {
        while (sent < f.size && !closed) {
          while (sent - ack > 2097152 && !closed) await new Promise(r => { wake = r; });
          const b = new Uint8Array(await f.slice(sent, sent + 131072).arrayBuffer()); if (closed) return; ch.send(b); sent += b.length;
        }
        if (!closed) ch.control({ command: "done" });
      } catch (e) { ch.close("terminated"); j.fail("Không đọc được file trên máy này"); }
    })();
  });
}
ME.addEventListener("dragover", e => { if (![...e.dataTransfer.types].includes("Files")) return; e.preventDefault(); if (!btnUp.hidden) body.classList.add("drop"); });
ME.addEventListener("dragleave", e => { if (!ME.contains(e.relatedTarget)) body.classList.remove("drop"); });
ME.addEventListener("drop", e => {
  e.preventDefault(); body.classList.remove("drop"); if (btnUp.hidden) return toast("Không tải lên vào đây được");
  const es = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()), dirs = es.filter(x => x && x.isDirectory).length, fs = [...e.dataTransfer.files].filter((f, n) => !(es[n] && es[n].isDirectory));
  if (dirs) toast("Chưa kéo được cả thư mục. Hãy mở thư mục rồi kéo các file bên trong."); if (fs.length) upload(fs, T.path);
});

/* ---------- Xem nhanh ---------- */
function open(i) {
  if (T.mode === "bin") return toast("Khôi phục file trước rồi mới mở được");
  if (i.d) { location.hash = go(pathOf(i)); return; }
  look(i);
}
let lookSeq = 0;
function look(i) {
  const L = $("look"), k = kind(i), p = pathOf(i), seq = ++lookSeq, all = sorted().filter(x => !x.d), n = all.indexOf(i), last = document.activeElement;
  const close = () => { L.hidden = true; L.replaceChildren(); lookSeq++; if (last && last.isConnected) last.focus(); }, step = d => { const x = all[n + d]; if (x) look(x); };
  const stage = h("div", { class: "stage" }), none = m => stage.replaceChildren(h("div", { class: "empty" }, glyph(GL[k]), h("p", {}, m), h("button", { type: "button", class: "btn", onclick: () => download([i]) }, "Tải xuống")));
  if (k === "image") { const im = h("img", { alt: i.n, src: fileUrl(p, EXT.image[ext(i.n)]) }); im.onerror = () => none("Trình duyệt này không mở được ảnh này."); stage.append(im); }
  else if (k === "video" || k === "audio") { const v = h(k, { controls: true, src: fileUrl(p, EXT[k][ext(i.n)]) }); v.onerror = () => none("Trình duyệt này không phát được file này."); stage.append(v); }
  else if (k === "text" && T.mode === "usb") none("Chép vào NAS trước rồi mới xem được file văn bản.");
  else if (k === "text") helper(["text", p]).then(r => { if (seq === lookSeq) stage.append(h("pre", { tabindex: "0" }, r.text + (r.cut ? "\n\n(File dài, chỉ hiện phần đầu)" : ""))); }, e => { if (seq === lookSeq) none(e.message); });
  else if (k === "pdf") stage.append(h("div", { class: "empty" }, glyph("log"), h("a", { class: "btn primary", target: "_blank", rel: "noopener", href: fileUrl(p, "application/pdf") }, "Mở PDF trong tab mới")));
  else none("Không xem trước được loại file này.");
  const bx = h("button", { type: "button", class: "btn", onclick: close }, "Xong");
  L.replaceChildren(h("header", {}, bx, h("div", {}, h("b", {}, i.n), h("span", { class: "muted" }, bytes(i.s))), h("button", { type: "button", class: "tool", "aria-label": "Tải xuống", onclick: () => download([i]) }, glyph("down"))), stage,
    n > 0 ? h("button", { type: "button", class: "tool nav prev", "aria-label": "File trước", onclick: () => step(-1) }, glyph("back")) : "", n < all.length - 1 && n >= 0 ? h("button", { type: "button", class: "tool nav nxt", "aria-label": "File sau", onclick: () => step(1) }, glyph("next")) : "");
  L.hidden = false; bx.focus();
  L.onkeydown = e => { if (e.key === "Escape") close(); else if (e.key === "ArrowLeft" && !/VIDEO|AUDIO/.test(e.target.tagName)) step(-1); else if (e.key === "ArrowRight" && !/VIDEO|AUDIO/.test(e.target.tagName)) step(1); };
}
document.addEventListener("keydown", e => { if (ME.hidden || !$("look").hidden || $("dlg").open || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return; if (e.key === "Escape" && T.pick) { T.pick = false; T.sel.clear(); draw(true); } });

/* ---------- Duong dan trang ---------- */
function enter(mode, p) { page("p-tep"); $("look").hidden = true; $("look").replaceChildren(); T.mode = mode; T.path = p; T.q = ""; search.value = ""; document.title = (mode === "bin" ? "Thùng rác" : base(p) || "Tệp") + " - NAS"; drawSide(); load(); }
routes.tep = p => enter("ls", p.join("/"));
routes.usb = p => { T.usb = T.drives.find(d => d.id === p[0]) || { id: p[0] || "", label: "Ổ USB", root: "" }; enter("usb", p.slice(1).join("/")); };
routes["tep-rac"] = () => enter("bin", "");
Object.assign(window.NAS, { usbChanged: async first => { const old = T.drives.map(d => d.id), now = await drives(); if (!ME.hidden) drawSide(); if (first) watch(); else now.filter(d => !old.includes(d.id)).forEach(d => toast(`Đã nhận ổ “${d.label}”`)); }, chooser, field, isLocked, reloadFiles: () => { if (!ME.hidden) load(true); } });
})();
