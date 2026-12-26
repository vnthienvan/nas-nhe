"use strict";
const ds = document.getElementById("ds"), hang = [];
let dang = false;
const goc = location.pathname.replace(/[^/]*$/, "");
function sach(n) { return n.normalize("NFC").replace(/[\x00-\x1f\x7f"*/:<>?\\|]/g, "_").replace(/^[. ]+|[. ]+$/g, "") || "file"; }
function ten(n) {
  const i = n.lastIndexOf("."), ma = Array.from(crypto.getRandomValues(new Uint8Array(3)), b => b.toString(16).padStart(2, "0")).join("");
  return i > 0 ? `${n.slice(0, i).slice(0, 180)}-${ma}${n.slice(i)}` : `${n.slice(0, 180)}-${ma}`;
}
function them(files) {
  for (const f of files) {
    const li = document.createElement("li"), a = document.createElement("b"), s = document.createElement("span"), p = document.createElement("progress");
    a.textContent = f.name; s.textContent = "Đang chờ"; p.max = 1; p.value = 0; li.append(a, s, p); ds.append(li); hang.push({ f, s, p });
  }
  chay();
}
function chay() {
  if (dang || !hang.length) return;
  dang = true;
  const { f, s, p } = hang.shift(), x = new XMLHttpRequest();
  x.open("PUT", goc + encodeURIComponent(ten(sach(f.name))));
  x.setRequestHeader("Content-Type", "application/octet-stream");
  x.upload.onprogress = e => { if (e.lengthComputable) { p.value = e.loaded / e.total; s.textContent = Math.round(100 * e.loaded / e.total) + "%"; } };
  const xong = t => { s.textContent = t; dang = false; chay(); };
  x.onload = () => { if (x.status >= 200 && x.status < 300) { p.value = 1; xong("Đã gửi"); } else xong(x.status === 413 ? "File quá lớn" : x.status === 507 ? "NAS hết chỗ trống" : "Không gửi được. Link có thể đã hết hạn."); };
  x.onerror = () => xong("Mất kết nối. Hãy thử lại.");
  x.send(f);
}
document.getElementById("chon").onchange = e => { them(e.target.files); e.target.value = ""; };
const v = document.getElementById("vung");
v.ondragover = e => { e.preventDefault(); v.classList.add("keo"); };
v.ondragleave = () => v.classList.remove("keo");
v.ondrop = e => { e.preventDefault(); v.classList.remove("keo"); them(e.dataTransfer.files); };
addEventListener("beforeunload", e => { if (dang) e.preventDefault(); });
