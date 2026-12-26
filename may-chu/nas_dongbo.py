"""Dong bo cho trang "Quan ly NAS": Syncthing (giua cac thiet bi) va rclone (sao chep voi dam may).
Mac dinh tat het. Thu muc anh Immich: Syncthing khong bao gio thay; rclone chi duoc doc de chep ra.
Syncthing chi dieu khien qua socket rieng, khong mo trang web cua no. rclone chi dung "copy", khong bao gio xoa."""
import configparser, contextlib, http.client, io, json, os, re, secrets, signal, socket, stat, subprocess, sys, time, urllib.parse, urllib.request
import nas_helper as n
from nas_helper import Fail, out

ST_HOME, ST_SOCK, ST_PORT, ST_UNIT = "/var/lib/nas-dongbo", "/run/nas-dongbo/api.sock", 22000, "nas-dongbo.service"
CL, CL_RUN, META, UNITS = "/var/lib/nas-dammay", "/run/nas-dammay", n.ETC + "/dam-may.json", "/etc/systemd/system"
OLD = "Bản cũ từ đám mây"
MODES = {"hai": "sendreceive", "gui": "sendonly", "nhan": "receiveonly"}
RELAY = "dynamic+https://relays.syncthing.net/endpoint"
KINDS = {"drive": "Google Drive", "onedrive": "OneDrive", "b2": "Backblaze B2"}
AUTH = {"drive": "https://accounts.google.com/", "onedrive": "https://login.microsoftonline.com/"}
if n.TEST:
    ST_HOME, CL, CL_RUN, UNITS = (n.TEST + x for x in ("/st", "/may", "/may-run", "/units"))
    ST_SOCK = os.environ.get("NAS_ST_SOCK") or ""


# ---------- tien ich ----------
def owner():
    return None if n.TEST else __import__("pwd").getpwnam(n.OWNER)


def put(path, text):
    """Ghi file vao thu muc cua OWNER: khong di theo lien ket, doi chu qua fd."""
    if n.TEST:
        os.makedirs(os.path.dirname(path), exist_ok=True)
    t = f"{path}.{secrets.token_hex(4)}"
    fd = os.open(t, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as h:
        h.write(text)
        h.flush()
        if not n.TEST:
            o = owner()
            os.fchown(h.fileno(), o.pw_uid, o.pw_gid)
        os.fsync(h.fileno())
    os.rename(t, path)


def get(path):
    try:
        with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), encoding="utf-8", errors="replace") as h:
            return h.read(4 << 20) if stat.S_ISREG(os.fstat(h.fileno()).st_mode) else ""
    except OSError:
        return ""


def get_json(path):
    with contextlib.suppress(ValueError):
        x = json.loads(get(path) or "{}")
        if isinstance(x, dict):
            return x
    return {}


def as_owner(args, timeout=60, env=None):
    e = {"LC_ALL": "C", "PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "HOME": CL, **(env or {})}
    if not n.TEST:
        args = ["runuser", "-u", n.OWNER, "--", *args]
    try:
        return subprocess.run(args, capture_output=True, text=True, timeout=timeout, env=e, stdin=subprocess.DEVNULL, cwd="/")
    except subprocess.TimeoutExpired:
        raise Fail("Quá lâu không có trả lời. Hãy kiểm tra mạng rồi thử lại.")
    except FileNotFoundError:
        raise Fail("Phần đồng bộ chưa được cài trên NAS")


def active(unit):
    return n.sh(["systemctl", "is-active", unit], check=False).strip() in ("active", "activating", "deactivating", "reloading")


def label_ok(s, what="Tên"):
    s = " ".join(s.split())
    if not s or len(s) > 40 or re.search(r"[^\w .()'&+-]", s):
        raise Fail(what + " chỉ dùng chữ, số, khoảng trắng, tối đa 40 ký tự")
    return s


# ---------- Syncthing ----------
class Unix(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(ST_SOCK)


def api(method, path, body=None, timeout=20):
    if n.TEST and not ST_SOCK:
        return fake(method, path, body)
    k = re.search(r"<apikey>([^<]+)</apikey>", get(ST_HOME + "/config.xml"))
    c = Unix("localhost", timeout=timeout)
    try:
        c.request(method, "/rest/" + path, None if body is None else json.dumps(body), {"X-API-Key": k[1] if k else "", "Content-Type": "application/json"})
        r = c.getresponse()
        d = r.read().decode("utf-8", "replace")
    except OSError:
        raise Fail("Dịch vụ đồng bộ chưa trả lời. Hãy đợi vài giây rồi thử lại.")
    finally:
        c.close()
    if r.status >= 300:
        raise Fail("Đồng bộ báo lỗi: " + (d.strip().splitlines() or [str(r.status)])[0][:160])
    try:
        return json.loads(d) if d.strip() else None
    except ValueError:
        return d


def options(away):
    return {"listenAddresses": [f"tcp://0.0.0.0:{ST_PORT}"] + ([RELAY] if away else []), "globalAnnounceEnabled": away, "relaysEnabled": away, "localAnnounceEnabled": True, "natEnabled": False,
            "urAccepted": -1, "crashReportingEnabled": False, "autoUpgradeIntervalH": 0, "startBrowser": False, "maxFolderConcurrency": 1, "databaseTuning": "small", "maxConcurrentIncomingRequestKiB": 32768}


def tune(away):
    """Dat lua chon an toan truoc khi Syncthing chay lan dau, de khong co luc nao no tu ra internet."""
    import xml.etree.ElementTree as E
    f = ST_HOME + "/config.xml"
    x = E.fromstring(get(f))
    o = x.find("options")
    for k, v in options(away).items():
        tag = "listenAddress" if k == "listenAddresses" else k
        for e in o.findall(tag):
            o.remove(e)
        for i in v if isinstance(v, list) else [v]:
            E.SubElement(o, tag).text = str(i).lower() if isinstance(i, bool) else str(i)
    put(f, E.tostring(x, encoding="unicode"))


def wait_api(s=25):
    t = time.time() + s
    while True:
        try:
            return api("GET", "system/status", timeout=3)["myID"]
        except Fail:
            if time.time() > t:
                raise Fail("Dịch vụ đồng bộ không khởi động được")
            time.sleep(.4)


def st_on():
    if not n.load()["sync"]["on"]:
        raise Fail("Hãy bật đồng bộ thiết bị trước")


def keep_dirs():
    """Ghi lai cac thu muc dang dong bo de ung dung Tep khong cho doi ten hay xoa nham."""
    st = n.load()
    st["sync"]["dirs"] = sorted(n.relp(f["path"]) for f in api("GET", "config/folders"))
    n.save(st)


def c_dongbo_on(on):
    on = on == "1"
    if on and not n.TEST and not os.path.exists("/usr/bin/syncthing"):
        raise Fail("Phần đồng bộ chưa được cài trên NAS")
    with n.locked():
        old = n.load()
        st = {**old, "sync": {**old["sync"], "on": on}}
        try:
            if on:
                if not n.TEST:
                    if not get(ST_HOME + "/config.xml"):
                        gen, home = ["generate", "--home=" + ST_HOME], "--generate=" + ST_HOME
                        for more in ([*gen, "--no-default-folder", "--skip-port-probing"], [*gen, "--no-default-folder"], [*gen, "--no-port-probing"], gen, ["serve", home, "--no-default-folder"]):      # cu phap doi theo tung ban
                            r = as_owner(["/usr/bin/syncthing", *more], env={"HOME": ST_HOME})
                            if not r.returncode:
                                break
                        if r.returncode:
                            raise Fail("Không tạo được cấu hình đồng bộ")
                    if not active(ST_UNIT):
                        tune(st["sync"]["away"])
                n.sh(["systemctl", "enable", "--now", ST_UNIT])
                wait_api()
            else:
                n.sh(["systemctl", "disable", "--now", ST_UNIT])
            n.apply_fw(st)
        except BaseException:
            with contextlib.suppress(Exception):
                if not old["sync"]["on"]:
                    n.sh(["systemctl", "disable", "--now", ST_UNIT], check=False)
                n.apply_fw(old)
            raise
        n.save(st)
    out({"ok": on})


def c_dongbo_away(on):
    st_on()
    with n.locked():
        api("PATCH", "config/options", options(on == "1"))
        st = n.load()
        st["sync"]["away"] = on == "1"
        n.save(st)
    out({"ok": on == "1"})


def dev_id(s):
    s = re.sub(r"[\s-]", "", s).upper()
    if not re.fullmatch(r"[A-Z2-7]{56}", s):
        raise Fail("Mã thiết bị không đúng. Mã có 56 chữ và số, chia thành 8 nhóm.")
    s = "-".join(s[i:i + 7] for i in range(0, 56, 7))
    if "id" not in (api("GET", "svc/deviceid?id=" + s) or {}):
        raise Fail("Mã thiết bị bị sai một vài ký tự. Hãy chép lại.")
    return s


def c_dongbo_dev(i, name):
    st_on()
    i, name = dev_id(i), label_ok(name)
    with n.locked():
        if i == api("GET", "system/status")["myID"]:
            raise Fail("Đây là mã của chính NAS. Hãy nhập mã của thiết bị kia.")
        have = {d["deviceID"] for d in api("GET", "config/devices")}
        if i in have:
            api("PATCH", "config/devices/" + i, {"name": name})
        else:
            api("PUT", "config/devices/" + i, {"deviceID": i, "name": name, "addresses": ["dynamic"], "compression": "metadata", "introducer": False, "autoAcceptFolders": False})
    out({"ok": i})


def c_dongbo_dev_del(i):
    st_on()
    with n.locked():
        i = dev_id(i)
        if i == api("GET", "system/status")["myID"]:
            raise Fail("Không bỏ được chính NAS")
        api("DELETE", "config/devices/" + i)
    out({"ok": i})


def c_dongbo_bo_qua(i, f=""):
    st_on()
    i = dev_id(i)
    api("DELETE", (f"cluster/pending/folders?device={i}&folder={urllib.parse.quote(f)}" if f else f"cluster/pending/devices?device={i}"))
    out({"ok": i})


def local_dir(p):
    if not n.split(p):
        raise Fail("Hãy chọn một thư mục bên trong ổ dữ liệu")
    if n.is_locked(p):
        raise Fail("Ảnh của Immich không đồng bộ được, để tránh thiết bị khác xoá nhầm. Hãy dùng Đám mây để chép ảnh ra ngoài.")
    return "/".join(n.split(p))


def c_dongbo_fold(p, mode, keep, new, fid, *devs):
    """fid rong: thu muc moi hoac cap nhat thu muc co san cung duong dan. fid co san: nhan thu muc thiet bi khac moi."""
    st_on()
    p = local_dir(p)
    if mode not in MODES:
        raise Fail("Kiểu đồng bộ không hợp lệ")
    if fid and not re.fullmatch(r"[\w .:@()+-]{1,128}", fid):
        raise Fail("Mã thư mục không hợp lệ")
    devs = list(dict.fromkeys(dev_id(d) for d in devs))
    if not devs:
        raise Fail("Hãy chọn ít nhất một thiết bị")
    with n.locked():
        me, known = api("GET", "system/status")["myID"], {d["deviceID"] for d in api("GET", "config/devices")}
        if not set(devs) <= known or me in devs:
            raise Fail("Thiết bị này chưa được thêm")
        cur = None
        for f in api("GET", "config/folders"):
            a, b = n.relp(f["path"]).casefold(), p.casefold()
            if a == b and (not fid or fid == f["id"]):
                cur = f
            elif a == b or a.startswith(b + "/") or b.startswith(a + "/"):
                raise Fail(f"Trùng với thư mục đang đồng bộ: {f['label']}")
            elif fid and fid == f["id"]:
                raise Fail("Thư mục này đã được đồng bộ ở chỗ khác")
        d = os.path.join(n.BASE, p)
        if new == "1" and not os.path.lexists(d):
            up = os.path.dirname(p)
            if up:
                n.isdir(up)
            n.name_ok(os.path.basename(p))
            os.mkdir(d)
            n.give(d)
        n.isdir(p)
        n.owner_can(p)
        i = cur["id"] if cur else fid or "-".join(secrets.token_hex(3)[:5] for _ in "12")
        api("PUT", "config/folders/" + urllib.parse.quote(i, safe=""), {
            "id": i, "label": cur["label"] if cur else os.path.basename(p), "path": d, "type": MODES[mode], "devices": [{"deviceID": x} for x in [me, *devs]],
            "rescanIntervalS": 3600, "fsWatcherEnabled": True, "fsWatcherDelayS": 10, "ignorePerms": True, "autoNormalize": True, "modTimeWindowS": 2,
            "minDiskFree": {"value": 5, "unit": "%"}, "versioning": {"type": "trashcan", "params": {"cleanoutDays": "30"}, "cleanupIntervalS": 86400, "fsPath": "", "fsType": "basic"},
            "copiers": 1, "hashers": 1, "pullerMaxPendingKiB": 8192, "maxConflicts": 10, "ignoreDelete": mode == "nhan" and keep == "1"})
        keep_dirs()
    out({"ok": i})


def c_dongbo_fold_del(i):
    st_on()
    with n.locked():
        if i not in {f["id"] for f in api("GET", "config/folders")}:
            raise Fail("Thư mục này không còn được đồng bộ")
        api("DELETE", "config/folders/" + urllib.parse.quote(i, safe=""))
        keep_dirs()
    out({"ok": i})


def c_dongbo():
    st = n.load()["sync"]
    r = {"ready": bool(n.TEST) or os.path.exists("/usr/bin/syncthing"), "on": st["on"], "away": st["away"], "port": ST_PORT, "devices": [], "folders": [], "pdev": [], "pfold": []}
    if st["on"]:
        try:
            r["id"] = me = api("GET", "system/status", timeout=5)["myID"]
            con, seen = api("GET", "system/connections")["connections"], api("GET", "stats/device")
            back = {v: k for k, v in MODES.items()}
            for d in api("GET", "config/devices"):
                i = d["deviceID"]
                if i != me:
                    c = con.get(i) or {}
                    r["devices"].append({"id": i, "name": d["name"] or i[:7], "on": bool(c.get("connected")), "relay": "relay" in (c.get("type") or ""), "seen": (seen.get(i) or {}).get("lastSeen", "")})
            for f in api("GET", "config/folders"):
                s = api("GET", "db/status?folder=" + urllib.parse.quote(f["id"])) or {}
                g, need = s.get("globalBytes", 0), s.get("needBytes", 0)
                r["folders"].append({"id": f["id"], "label": f["label"] or f["id"], "path": n.relp(f["path"]), "mode": back.get(f["type"], "hai"), "keep": bool(f.get("ignoreDelete")), "devs": [x["deviceID"] for x in f["devices"] if x["deviceID"] != me],
                                     "state": s.get("state", ""), "files": s.get("globalFiles", 0), "bytes": g, "need": need, "items": s.get("needTotalItems", 0), "err": s.get("error") or "", "nerr": s.get("pullErrors") or s.get("errors") or 0})
            r["pdev"] = [{"id": k, "name": v.get("name") or k[:7]} for k, v in (api("GET", "cluster/pending/devices") or {}).items()]
            r["pfold"] = [{"id": k, "dev": d, "label": o.get("label") or k} for k, v in (api("GET", "cluster/pending/folders") or {}).items() for d, o in v.get("offeredBy", {}).items()]
        except Fail as e:
            r["err"] = str(e)
    out(r)


def fake(method, path, body):
    """Ban gia lap chi dung khi xem thu tren may khac."""
    f = n.TEST + "/st.json"
    s = json.loads(n.read(f) or '{"devices": [], "folders": [], "pd": {}, "pf": {}}')
    path, _, q = path.partition("?")
    q, (a, *b) = dict(urllib.parse.parse_qsl(q)), path.split("/")
    me = "-".join(["NASNAS7"] * 8)
    if path == "svc/deviceid":
        return {"id": q["id"]}
    if path == "system/status":
        return {"myID": me}
    if path == "system/connections":
        return {"connections": {d["deviceID"]: {"connected": k == 0, "type": "tcp-server"} for k, d in enumerate(s["devices"])}}
    if path == "stats/device":
        return {d["deviceID"]: {"lastSeen": "2026-12-25T20:10:00+07:00"} for d in s["devices"]}
    if path == "db/status":
        return {"globalBytes": 5 * 10**9, "needBytes": 12 * 10**8, "globalFiles": 1204, "state": "syncing"} if q["folder"] == s["folders"][0]["id"] else {"globalBytes": 0, "state": "idle"}
    if a == "cluster":
        k = "pd" if b[1] == "devices" else "pf"
        if method == "DELETE":
            s[k].pop(q["folder"] if k == "pf" else q["device"], None)
        n.write(f, json.dumps(s))
        return s[k]
    if b[0] == "options":
        return None
    key, kid = b[0], "deviceID" if b[0] == "devices" else "id"
    if method == "GET":
        return s[key]
    i = urllib.parse.unquote(b[1])
    cur = [x for x in s[key] if x[kid] == i]
    s[key] = [x for x in s[key] if x[kid] != i or method == "PATCH"]
    if method == "PUT":
        s[key].append(body)
        s["pd" if key == "devices" else "pf"].pop(i, None)
    if method == "PATCH" and cur:
        cur[0].update(body)
    n.write(f, json.dumps(s))


# ---------- dam may ----------
def meta():
    m = json.loads(n.read(META) or "{}")
    return {"remotes": m.get("remotes", {}), "jobs": m.get("jobs", {})}


def save_meta(m):
    n.write(META, json.dumps(m, ensure_ascii=False, indent=1), 0o640, 0 if n.TEST else owner().pw_gid)


def conf():
    c = configparser.RawConfigParser(delimiters=("=",), comment_prefixes=("#", ";"), strict=False)
    c.optionxform = str
    c.read_string(get(CL + "/rclone.conf"))
    return c


def save_conf(c):
    b = io.StringIO()
    c.write(b)
    put(CL + "/rclone.conf", b.getvalue())


def unit(i, j):
    return f"nas-dammay{'-ve' if j['way'] == 'in' else ''}@{i}.service"


def running(m):
    return any(active(unit(i, j)) for i, j in m["jobs"].items()) if not n.TEST else False


def idle(m):
    if running(m):
        raise Fail("Đang có việc sao chép chạy. Hãy đợi xong hoặc dừng nó trước.")


def check(rid, bucket=""):
    if n.TEST and not os.environ.get("NAS_RCLONE"):
        return
    r = as_owner(["/usr/bin/rclone", "--config", CL + "/rclone.conf", "lsf", f"r{rid}:{bucket}", "--max-depth", "1", "--dirs-only", "--contimeout", "10s", "--timeout", "20s", "--retries", "1", "--low-level-retries", "2"], 60)
    if r.returncode:
        l = [x for x in r.stderr.strip().splitlines() if x.strip()] or ["lỗi không rõ"]
        raise Fail("Chưa kết nối được: " + re.sub(r"^\S+ \S+ \w+\s*:\s*", "", l[-1])[:220])


def add_remote(name, kind, sect, extra):
    m = meta()
    idle(m)
    if name.casefold() in {r["name"].casefold() for r in m["remotes"].values()}:
        raise Fail("Tên này đã dùng cho một tài khoản khác")
    rid = secrets.token_hex(4)
    c = conf()
    c["r" + rid] = {"type": kind, **sect}
    save_conf(c)
    try:
        check(rid, extra.get("bucket", ""))
    except BaseException:
        c = conf()
        c.remove_section("r" + rid)
        save_conf(c)
        raise
    m["remotes"][rid] = {"type": kind, "name": name, **extra}
    save_meta(m)
    return rid


def secret_lines(k):
    l = [sys.stdin.readline().strip() for _ in range(k)]
    if any(not re.fullmatch(r"[\x21-\x7e]{4,300}", x) for x in l):
        raise Fail("Thông tin nhập vào thiếu hoặc có ký tự lạ. Hãy chép lại.")
    return l


def c_may_b2(name, bucket):
    if not re.fullmatch(r"[A-Za-z0-9-]{6,63}", bucket):
        raise Fail("Tên bucket không đúng")
    a, k = secret_lines(2)
    with n.locked():
        out({"ok": add_remote(label_ok(name), "b2", {"account": a, "key": k}, {"bucket": bucket, "read": True})})


DN = n.RUN + "/dang-nhap"


def dn_stop():
    n.sh(["systemctl", "stop", "nas-dangnhap.service"], check=False)
    for x in (".json", ".env", ".out", ".err"):
        with contextlib.suppress(FileNotFoundError):
            os.unlink(DN + x)


def local_get(path):
    c = http.client.HTTPConnection("127.0.0.1", 53682, timeout=20)
    try:
        c.request("GET", path)
        r = c.getresponse()
        r.read()
        return r.getheader("Location") or ""
    except (OSError, http.client.HTTPException):
        return ""
    finally:
        c.close()


def c_may_dn(kind, name, read_all):
    """Bat dau dang nhap: rclone cho o 127.0.0.1 cua NAS, nguoi dung dang nhap tren trinh duyet cua minh."""
    if kind not in AUTH:
        raise Fail("Dịch vụ này không có")
    name, ra = label_ok(name), read_all == "1"
    sect, env = {}, {}
    if kind == "drive":
        i, k = secret_lines(2)
        if not re.fullmatch(r"[\w.-]+\.apps\.googleusercontent\.com", i) or not re.fullmatch(r"[\w-]{10,100}", k):
            raise Fail("Client ID phải có đuôi .apps.googleusercontent.com, và Client secret là chuỗi đi kèm")
        sect = {"client_id": i, "client_secret": k, "scope": "drive.readonly,drive.file" if ra else "drive.file"}
        env = {"RCLONE_DRIVE_" + x.upper(): v for x, v in sect.items()}
    else:
        sect = {"access_scopes": "Files.ReadWrite offline_access"}
        env = {"RCLONE_ONEDRIVE_ACCESS_SCOPES": '"' + sect["access_scopes"] + '"'}
    with n.locked():
        if name.casefold() in {r["name"].casefold() for r in meta()["remotes"].values()}:
            raise Fail("Tên này đã dùng cho một tài khoản khác")
        os.makedirs(n.RUN, mode=0o700, exist_ok=True)
        dn_stop()
        n.write(DN + ".json", json.dumps({"type": kind, "name": name, "read": ra or kind == "onedrive", "sect": sect, "t": time.time()}), 0o600)
        if n.TEST:
            return out({"url": AUTH[kind] + "thu"})
        n.write(DN + ".env", "".join(f"{k}={v}\n" for k, v in env.items()), 0o600)
        try:
            n.sh(["systemd-run", "--unit=nas-dangnhap", "--collect", "-q", "-p", "User=" + n.OWNER, "-p", f"EnvironmentFile={DN}.env", "-p", f"StandardOutput=file:{DN}.out", "-p", f"StandardError=file:{DN}.err", "-p", "RuntimeMaxSec=900", "-p", "UMask=0077",
                  "-p", "ProtectSystem=strict", "-p", "ProtectHome=yes", "-p", "PrivateTmp=yes", "-p", "NoNewPrivileges=yes", "-p", "InaccessiblePaths=" + n.BASE, "-p", "MemoryMax=96M", "/usr/bin/rclone", "authorize", kind, "--auth-no-open-browser", "--config", "/tmp/khong-co"])
            for _ in range(50):
                m = re.search(r"http://127\.0\.0\.1:53682(/auth\?state=[\w%=-]+)", get(DN + ".err"))
                if m:
                    break
                time.sleep(.2)
            else:
                raise Fail("Không mở được phần đăng nhập. Hãy thử lại.")
            u = local_get(m[1])
            if not u.startswith(AUTH[kind]):
                raise Fail("Địa chỉ đăng nhập không đúng, đã dừng lại")
        except BaseException:
            dn_stop()
            raise
    out({"url": u})


def c_may_dn_xong():
    q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(sys.stdin.readline().strip()).query))
    with n.locked():
        d = get_json(DN + ".json")
        if not d:
            raise Fail("Lần đăng nhập này đã hết hạn. Hãy bắt đầu lại.")
        if q.get("error"):
            raise Fail("Bạn đã từ chối cấp quyền, hoặc dịch vụ báo lỗi: " + q["error"][:80])
        if not q.get("code") or not q.get("state"):
            raise Fail("Địa chỉ dán vào chưa đúng. Hãy chép cả dòng trên thanh địa chỉ, bắt đầu bằng http://localhost:53682 hoặc http://127.0.0.1:53682")
        if n.TEST:
            tok = '{"access_token":"x"}'
        else:
            local_get("/?" + urllib.parse.urlencode({"code": q["code"], "state": q["state"]}))
            for _ in range(75):
                m = re.search(r"--->\s*(\{.*?\})\s*<---", get(DN + ".out"), re.S)
                if m or not active("nas-dangnhap.service"):
                    m = m or re.search(r"--->\s*(\{.*?\})\s*<---", get(DN + ".out"), re.S)
                    break
                time.sleep(.2)
            if not m:
                dn_stop()
                raise Fail("Dịch vụ không cấp quyền. Mã chỉ dùng được một lần, hãy bắt đầu đăng nhập lại.")
            tok = json.dumps(json.loads(m[1]))
        sect = {**d["sect"], "token": tok}
        if d["type"] == "onedrive" and not n.TEST:
            try:
                rq = urllib.request.Request("https://graph.microsoft.com/v1.0/me/drive", headers={"Authorization": "Bearer " + json.loads(tok)["access_token"]})
                g = json.loads(urllib.request.urlopen(rq, timeout=20).read())
                sect.update(drive_id=g["id"], drive_type=g["driveType"])
            except (OSError, ValueError, KeyError):
                dn_stop()
                raise Fail("Đăng nhập được nhưng không đọc được OneDrive của tài khoản này")
        dn_stop()
        out({"ok": add_remote(d["name"], d["type"], sect, {"read": d["read"]})})


def c_may_dn_huy():
    dn_stop()
    out({"ok": True})


def c_may_xoa(rid):
    with n.locked():
        m = meta()
        if rid not in m["remotes"]:
            raise Fail("Tài khoản này không còn")
        if any(j["remote"] == rid for j in m["jobs"].values()):
            raise Fail("Tài khoản này còn việc sao chép. Hãy xoá các việc đó trước.")
        idle(m)
        c = conf()
        c.remove_section("r" + rid)
        save_conf(c)
        del m["remotes"][rid]
        save_meta(m)
    out({"ok": rid})


def cloud_path(p):
    l = [x for x in p.split("/") if x]
    if any(x in (".", "..") or x != x.strip() or re.search(r'[\x00-\x1f\x7f"*:<>?\\|]', x) for x in l) or len(p) > 300:
        raise Fail("Tên thư mục trên đám mây không hợp lệ")
    return "/".join(l)


def timer(i, j):
    f = f"{UNITS}/nas-dammay-{i}.timer"
    if not j or not j["on"]:
        n.sh(["systemctl", "disable", "--now", os.path.basename(f)], check=False)
        with contextlib.suppress(FileNotFoundError):
            os.unlink(f)
        n.sh(["systemctl", "daemon-reload"])
        return
    os.makedirs(UNITS, exist_ok=True)
    n.write(f, f"# Do trang Quan ly NAS tao.\n[Unit]\nDescription=Hen gio sao chep dam may {i}\n[Timer]\nOnCalendar={'' if j['day'] == '*' else j['day'] + ' '}*-*-* {j['at']}:00\nPersistent=true\nAccuracySec=1min\nUnit={unit(i, j)}\n[Install]\nWantedBy=timers.target\n")
    n.sh(["systemctl", "daemon-reload"])
    n.sh(["systemctl", "enable", "--now", os.path.basename(f)])


def c_viec_them(rid, way, p, dest, day, at, lim):
    if way not in ("out", "in") or day not in ("*", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun") or not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", at) or lim not in ("0", "1", "2", "5", "10"):
        raise Fail("Lịch hoặc giới hạn tốc độ không hợp lệ")
    dest = cloud_path(dest)
    if not n.split(p):
        raise Fail("Hãy chọn một thư mục bên trong ổ dữ liệu")
    p = "/".join(n.split(p))
    n.isdir(p)
    with n.locked():
        m = meta()
        r = m["remotes"].get(rid)
        if not r:
            raise Fail("Hãy kết nối tài khoản đám mây trước")
        if way == "out" and not dest:
            raise Fail("Hãy đặt tên thư mục trên đám mây")
        if way == "in":
            if n.is_locked(p):
                raise Fail("Ảnh của Immich chỉ chép ra được, không cho đám mây ghi vào")
            if p.split("/")[0].casefold() == OLD.casefold():
                raise Fail("Thư mục này dành để giữ bản cũ")
            n.owner_can(p)
            if not r.get("read"):
                raise Fail("Tài khoản này chỉ được cấp quyền tải lên. Hãy kết nối lại và cho phép đọc.")
            n.ensure(OLD)          # rclone chay bang tai khoan thuong, khong tu tao duoc trong o cua root
        i = secrets.token_hex(4)
        m["jobs"][i] = j = {"remote": rid, "way": way, "path": p, "dest": dest, "day": day, "at": at, "lim": int(lim), "on": True}
        save_meta(m)
        try:
            timer(i, j)
        except BaseException:
            del m["jobs"][i]
            save_meta(m)
            with contextlib.suppress(Exception):
                timer(i, None)
            raise
    out({"ok": i})


def job(m, i):
    if i not in m["jobs"]:
        raise Fail("Việc này không còn")
    return m["jobs"][i]


def c_viec_bat(i, on):
    with n.locked():
        m = meta()
        job(m, i)["on"] = on == "1"
        timer(i, m["jobs"][i])
        save_meta(m)
    out({"ok": on == "1"})


def c_viec_xoa(i):
    with n.locked():
        m = meta()
        j = job(m, i)
        timer(i, None)
        n.sh(["systemctl", "stop", unit(i, j)], check=False)
        del m["jobs"][i]
        save_meta(m)
        with contextlib.suppress(FileNotFoundError):
            os.unlink(f"{CL}/kq/{i}.json")
    out({"ok": i})


def c_viec_chay(i):
    j = job(meta(), i)
    if n.TEST:
        os.makedirs(CL + "/kq", exist_ok=True)
        n.write(f"{CL}/kq/{i}.json", json.dumps({"state": "done", "files": 12, "bytes": 48000000, "t0": time.time() - 60, "t1": time.time(), "errs": []}))
    n.sh(["systemctl", "start", "--no-block", unit(i, j)])
    out({"ok": i})


def c_viec_dung(i):
    n.sh(["systemctl", "stop", "--no-block", unit(i, job(meta(), i))], check=False)
    out({"ok": i})


def c_may():
    m = meta()
    js = []
    for i, j in m["jobs"].items():
        live = active(unit(i, j))
        s = get_json(f"{CL_RUN}/{i}.json") if live else get_json(f"{CL}/kq/{i}.json")
        if live and s.get("state") not in ("run", "wait"):
            s = {"state": "run"}
        js.append({"id": i, **j, "last": {k: s.get(k) for k in ("state", "files", "bytes", "total", "speed", "eta", "t0", "t1", "nerr", "msg")}, "errs": [str(x)[:300] for x in s.get("errs", [])[:10]]})
    out({"ready": bool(n.TEST) or os.path.exists("/usr/bin/rclone"), "remotes": [{"id": i, **r, "kind": KINDS[r["type"]]} for i, r in m["remotes"].items()], "jobs": js, "old": OLD})


CMDS = {k[2:].replace("_", "-"): f for k, f in list(globals().items()) if k.startswith("c_")}
NEED_SSD = {"dongbo-on", "dongbo-fold", "viec-them", "viec-chay"}
