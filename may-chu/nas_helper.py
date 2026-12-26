"""Phan chay tren NAS cho trang "Quan ly NAS": quan ly file va chia se.
Chay bang root qua Cockpit. Moi rang buoc an toan nam o day, khong dua vao giao dien.
Thu muc anh Immich (neu co): mac dinh chi doc; nguoi dung co the mo khoa 1 gio de sua. Khong bao gio chia se,
khong bao gio dung toi chinh thu muc do, cac thu muc cap mot va file .immich."""
import contextlib, errno, fcntl, json, os, re, secrets, shutil, signal, stat, sys, time, unicodedata


def cfg():
    """Cau hinh rieng cua tung may, do bo cai ghi. Chi root sua duoc."""
    with contextlib.suppress(FileNotFoundError):
        with open("/etc/nas/cau-hinh.json", encoding="utf-8") as h:
            return json.load(h)
    return {}


CFG = cfg()
BASE = CFG.get("data", "/srv/nas")          # thu muc du lieu
MOUNT = CFG.get("mount", "")                # o phai duoc gan truoc khi ghi ("" neu du lieu nam cung o he thong)
LOCK = CFG.get("lock", "")                  # thu muc anh Immich nam trong BASE, "" neu khong dung
LAN = CFG.get("lan", [])
TRASH, TMP = ".nas-thung-rac", ".nas-tam"
ETC, WWW = "/etc/nas", "/var/lib/nas-www"
SMB_MAIN, SMB_CONF = "/etc/samba/smb.conf", "/etc/samba/nas-them.conf"
FW = "/etc/nas-firewall-them.nft"
GROUP, OWNER, PORT = "nas-chiase", CFG.get("owner", "nas"), 8443
DAV_DIR = "Chia-se"
PROTO = ("ftps", "sftp", "ftp")
SFTP_PORT = 2222
PASV = range(50000, 50020)
NFS_PORT = 2049
UNLOCK = 3600
RUN = "/run/nas"
USB = "/run/nas-usb"
USB_FS = {"vfat": "vfat", "exfat": "exfat", "ntfs": "ntfs3", "ext2": "ext4", "ext3": "ext4", "ext4": "ext4", "btrfs": "btrfs", "hfsplus": "hfsplus"}
MAX_LS, CHUNK = 5000, 1 << 18
JUNK = {".ds_store", "system volume information", "$recycle.bin", ".trashes", ".spotlight-v100", ".fseventsd", ".temporaryitems", TRASH, TMP}
TEST = None
if os.geteuid() != 0 and os.environ.get("NAS_HELPER_TEST"):      # chi de thu tren may khac, root khong bao gio vao nhanh nay
    TEST = os.path.realpath(os.environ["NAS_HELPER_TEST"])
    BASE, ETC, WWW = TEST + "/ssd", TEST + "/etc", TEST + "/www"
    SMB_CONF, FW = ETC + "/nas-them.conf", ETC + "/fw.nft"
    RUN, USB = TEST + "/run", TEST + "/usb"
    LOCK, LAN = os.environ.get("NAS_TEST_LOCK", "immich_data"), ["10.0.0.0/24"]


class Fail(Exception):
    pass


def out(o):
    sys.stdout.write(json.dumps(o, ensure_ascii=False) + "\n")
    sys.stdout.flush()


# ---------- duong dan ----------
def need_ssd():
    if not TEST and (MOUNT and not os.path.ismount(MOUNT) or not os.path.isdir(BASE)):
        raise Fail("Ổ dữ liệu chưa được gắn vào NAS")


def split(p):
    if any(ord(c) < 32 or ord(c) == 127 for c in p):
        raise Fail("Đường dẫn không hợp lệ")
    parts = [x for x in p.split("/") if x not in ("", ".")]
    for x in parts:
        if x == ".." or x != x.rstrip(". "):
            raise Fail("Đường dẫn không hợp lệ")
    if parts and parts[0].casefold() in (TRASH, TMP):
        raise Fail("Đây là thư mục riêng của hệ thống")
    return parts


def full(p, exist=True):
    f = os.path.join(BASE, *split(p))
    if os.path.realpath(f) != os.path.normpath(os.path.join(os.path.realpath(BASE), os.path.relpath(f, BASE))):
        raise Fail("Đường dẫn không hợp lệ")
    if exist and not os.path.lexists(f):
        raise Fail("Không còn tồn tại: " + os.path.basename(f))
    return f


def is_locked(p):
    """True neu p nam trong thu muc anh Immich (exFAT khong phan biet hoa thuong nen so ca ten lan chinh thu muc)."""
    parts = split(p)
    if not parts or not LOCK:
        return False
    if parts[0].casefold() == LOCK.casefold():
        return True
    try:
        fd = os.open(os.path.join(BASE, LOCK), os.O_RDONLY | os.O_DIRECTORY)
    except FileNotFoundError:
        return False
    try:
        return os.path.samestat(os.stat(os.path.join(BASE, parts[0])), os.fstat(fd))
    except FileNotFoundError:
        return False
    finally:
        os.close(fd)


def immich_open():
    """Thoi diem het han mo khoa (0 neu dang khoa). Nam trong /run nen khoi dong lai la khoa."""
    try:
        t = int(read(RUN + "/immich-mo") or 0)
    except ValueError:
        return 0
    return t if time.time() < t <= time.time() + UNLOCK else 0


def writable(p, root_ok=False):
    if not split(p):
        if root_ok:
            return
        raise Fail("Không được thay đổi thư mục gốc của ổ dữ liệu")
    if is_locked(p):
        if not immich_open():
            raise Fail("Thư mục ảnh của Immich đang khoá. Hãy mở khoá trong ứng dụng Tệp trước.")
        parts = split(p)
        if not root_ok and len(parts) < 3:
            raise Fail("Đây là thư mục gốc của Immich. Đổi hoặc xoá nó thì Immich ngừng chạy.")
        if not root_ok and parts[-1].casefold() == ".immich":
            raise Fail("Immich cần file .immich này để khởi động, không đổi hay xoá được")


def name_ok(n):
    n = unicodedata.normalize("NFC", n)
    if not n or n in (".", "..") or len(n.encode("utf-16-le")) > 510 or n != n.strip() or n.endswith("."):
        raise Fail("Tên không hợp lệ")
    if re.search(r'[\x00-\x1f\x7f"*/:<>?\\|]', n):
        raise Fail('Tên không được chứa các ký tự " * / : < > ? \\ |')
    if n.casefold() in (TRASH, TMP):
        raise Fail("Tên này dành cho hệ thống")
    return n


def unique(d, n):
    stem, ext = os.path.splitext(n)
    c, i = n, 2
    while os.path.lexists(os.path.join(d, c)):
        c = f"{stem} ({i}){ext}"
        i += 1
    return os.path.join(d, c)


def isdir(p):
    f = full(p)
    if not os.path.isdir(f):
        raise Fail("Đây không phải thư mục")
    return f


def own_of(d):
    """Muc moi thuoc ve chu cua thu muc chua no; thu muc cua root thi giao cho tai khoan NAS, de SMB, FTP, dong bo cung sua duoc."""
    s = os.stat(d)
    if s.st_uid or TEST:
        return s.st_uid, s.st_gid
    if is_locked(relp(d)):
        return 0, s.st_gid
    o = __import__("pwd").getpwnam(OWNER)
    return o.pw_uid, o.pw_gid


def give(f, d=None):
    """Doi chu cho muc vua tao. exFAT, FAT, NTFS khong co chu so huu nen bo qua loi."""
    if TEST:
        return
    u, g = own_of(d or os.path.dirname(f))
    with contextlib.suppress(OSError):
        os.lchown(f, u, g)
    if os.path.isdir(f) and not os.path.islink(f):
        for a, dirs, files in os.walk(f):
            for x in dirs + files:
                with contextlib.suppress(OSError):
                    os.lchown(os.path.join(a, x), u, g)


def ensure(name):
    """Thu muc rieng cua NAS nam ngay trong BASE."""
    d = os.path.join(BASE, name)
    if not os.path.lexists(d):
        os.mkdir(d)
        if not TEST:
            o = __import__("pwd").getpwnam(OWNER)
            with contextlib.suppress(OSError):
                os.lchown(d, o.pw_uid, o.pw_gid)
    if os.path.islink(d) or not os.path.isdir(d):
        raise Fail(f"“{name}” phải là một thư mục thật")
    return d


def owner_can(p):
    """Tai khoan NAS phai ghi duoc thi SMB, link nhan file, dong bo moi chay duoc."""
    if TEST:
        return
    import subprocess
    if subprocess.run(["runuser", "-u", OWNER, "--", "test", "-w", full(p), "-a", "-x", full(p)], stdin=subprocess.DEVNULL).returncode:
        raise Fail(f"Tài khoản “{OWNER}” của NAS chưa có quyền ghi vào thư mục này. Hãy đổi chủ thư mục trước, xem mục “Quyền file” trong hướng dẫn.")


def relp(f):
    r = os.path.relpath(f, BASE)
    return "" if r == "." else r


def used_by_share(p):
    f = "/".join(split(p)).casefold()
    st = load()
    for x in [s["path"] for s in st["smb"]] + [l["path"] for l in st["links"].values()] + ([DAV_DIR] if st["dav"] or st["nfs"]["on"] or any(st["ftp"].values()) else []):
        x = x.casefold()
        if x == f or x.startswith(f + "/"):
            raise Fail("Mục này đang được chia sẻ. Hãy tắt chia sẻ trong ứng dụng Chia sẻ trước.")
    for x in st["sync"]["dirs"]:
        x = x.casefold()
        if x == f or x.startswith(f + "/"):
            raise Fail("Mục này đang được đồng bộ. Hãy ngừng đồng bộ trong ứng dụng Đồng bộ trước.")


def tmpdir():
    d = ensure(TMP)
    for e in os.scandir(d):                      # do dang tu lan truoc, qua 2 ngay
        with contextlib.suppress(OSError):
            if time.time() - e.stat().st_mtime > 172800:
                shutil.rmtree(e.path) if e.is_dir(follow_symlinks=False) else os.unlink(e.path)
    return os.path.join(d, secrets.token_hex(8))


def free():
    v = os.statvfs(BASE)
    return v.f_bavail * v.f_frsize


def need_space(n):
    if free() < n + 200_000_000:
        raise Fail("Ổ dữ liệu không đủ chỗ trống")


def walk_size(f, limit=20):
    if not os.path.isdir(f):
        return os.path.getsize(f), 1, True
    t, total, n = time.time(), 0, 0
    for d, _, files in os.walk(f):
        for x in files:
            with contextlib.suppress(OSError):
                total += os.lstat(os.path.join(d, x)).st_size
                n += 1
        if time.time() - t > limit:
            return total, n, False
    return total, n, True


# ---------- file ----------
def scan(d, lock=False):
    items, more = [], False
    with os.scandir(d) as it:
        for e in it:
            if e.name.casefold() in JUNK or e.name.startswith("._"):
                continue
            if len(items) >= MAX_LS:
                more = True
                break
            with contextlib.suppress(OSError):
                s = e.stat(follow_symlinks=False)
                if stat.S_ISDIR(s.st_mode) or stat.S_ISREG(s.st_mode):
                    items.append({"n": e.name, "d": stat.S_ISDIR(s.st_mode), "s": s.st_size, "m": int(s.st_mtime), **({"lock": True} if lock and LOCK and e.name.casefold() == LOCK.casefold() else {})})
    v = os.statvfs(d)
    return {"items": items, "more": more, "free": v.f_bavail * v.f_frsize, "size": v.f_blocks * v.f_frsize}


def c_ls(p=""):
    d = isdir(p)
    out({"path": relp(d), "locked": is_locked(p) and not immich_open(), "open": immich_open(), **scan(d, not split(p))})


def c_immich(on):
    if not LOCK:
        raise Fail("NAS này không có thư mục ảnh Immich")
    os.makedirs(RUN, mode=0o700, exist_ok=True)
    t = int(time.time()) + UNLOCK if on == "1" else 0
    write(RUN + "/immich-mo", str(t), 0o600)
    out({"open": t})


def plain(x):
    x = unicodedata.normalize("NFD", x.casefold().replace("đ", "d"))
    return "".join(c for c in x if not unicodedata.combining(c))


def c_search(p, q):
    q, t, r = plain(q.strip()), time.time(), []
    if len(q) < 2:
        raise Fail("Nhập ít nhất 2 ký tự")
    cut = False
    for d, dirs, files in os.walk(isdir(p)):
        dirs[:] = [x for x in dirs if x.casefold() not in JUNK]
        for x in dirs + files:
            if q in plain(x) and x.casefold() not in JUNK and not x.startswith("._"):
                with contextlib.suppress(OSError):
                    s = os.lstat(os.path.join(d, x))
                    r.append({"n": x, "in": relp(d), "d": stat.S_ISDIR(s.st_mode), "s": s.st_size, "m": int(s.st_mtime)})
        if len(r) >= 300 or time.time() - t > 12:
            cut = True
            break
    out({"items": r[:300], "more": cut})


def c_info(p):
    f = full(p)
    size, n, done = walk_size(f)
    out({"size": size, "count": n, "done": done, "m": int(os.stat(f).st_mtime), "dir": os.path.isdir(f), "locked": is_locked(p) and not immich_open()})


def c_text(p):
    f = full(p)
    with open(f, "rb") as h:
        b = h.read(400_001)
    if b"\0" in b[:8000]:
        raise Fail("File này không phải văn bản")
    out({"text": b[:400_000].decode("utf-8", "replace"), "cut": len(b) > 400_000})


def c_mkdir(p, n):
    writable(p, True)
    f = os.path.join(isdir(p), name_ok(n))
    if os.path.lexists(f):
        raise Fail("Đã có mục trùng tên")
    os.mkdir(f)
    give(f)
    out({"ok": relp(f)})


def c_rename(p, n):
    writable(p)
    used_by_share(p)
    f, n = full(p), name_ok(n)
    g = os.path.join(os.path.dirname(f), n)
    if os.path.lexists(g) and not os.path.samestat(os.lstat(f), os.lstat(g)):
        raise Fail("Đã có mục trùng tên")
    os.rename(f, g)
    out({"ok": relp(g)})


def targets(dst, srcs):
    writable(dst, True)
    d = isdir(dst)
    if not srcs:
        raise Fail("Chưa chọn mục nào")
    fs = [full(s) for s in srcs]
    for s, f in zip(srcs, fs):
        if not split(s):
            raise Fail("Không được thay đổi thư mục gốc của ổ dữ liệu")
        if d == f or d.startswith(f + "/"):
            raise Fail("Không thể đưa một thư mục vào chính nó")
    return d, fs


def c_move(dst, *srcs):
    for s in srcs:
        writable(s)
        used_by_share(s)
    d, fs = targets(dst, srcs)
    for f in fs:
        if os.path.dirname(f) != d:
            os.rename(f, unique(d, os.path.basename(f)))
    out({"ok": len(fs)})


def plain_file(f):
    """Bo qua lien ket tat, ong va thiet bi: lien ket co the tro ra ngoai o du lieu."""
    with contextlib.suppress(OSError):
        return stat.S_ISREG(os.lstat(f).st_mode)
    return False


def c_copy(dst, *srcs):
    d, fs = targets(dst, srcs)
    total = sum(walk_size(f, 60)[0] for f in fs)
    need_space(total)
    done, last = 0, 0.0

    def one(a, b):
        nonlocal done, last
        with os.fdopen(os.open(a, os.O_RDONLY | os.O_NOFOLLOW), "rb") as r, open(b, "xb") as w:
            while True:
                x = r.read(1 << 20)
                if not x:
                    break
                w.write(x)
                done += len(x)
                if time.time() - last > .4:
                    last = time.time()
                    out({"done": done, "total": total})
        s = os.stat(a)
        os.utime(b, ns=(s.st_atime_ns, s.st_mtime_ns))

    for f in fs:
        t = tmpdir()
        try:
            if os.path.isdir(f):
                for a, dirs, files in os.walk(f):
                    b = os.path.normpath(os.path.join(t, os.path.relpath(a, f)))
                    os.mkdir(b)
                    for x in files:
                        if plain_file(os.path.join(a, x)):
                            one(os.path.join(a, x), os.path.join(b, x))
            else:
                one(f, t)
            give(t, d)
            os.rename(t, unique(d, os.path.basename(f)))
        except BaseException:
            shutil.rmtree(t, True) if os.path.isdir(t) else (os.path.lexists(t) and os.unlink(t))
            raise
    os.sync()
    out({"ok": len(fs)})


def c_put(dst, n, size):
    """Nhan file tu stdin, bao so byte da ghi de trinh duyet khong gui qua nhanh."""
    writable(dst, True)
    d, n, size = isdir(dst), name_ok(n), int(size)
    need_space(size)
    t, got, acked = tmpdir(), 0, 0
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
    signal.signal(signal.SIGHUP, lambda *_: sys.exit(1))
    try:
        with open(t, "xb") as w:
            while got < size:
                x = sys.stdin.buffer.read1(CHUNK)
                if not x:
                    break
                w.write(x)
                got += len(x)
                if got - acked >= CHUNK or got >= size:
                    acked = got
                    sys.stdout.write(f"{got}\n")
                    sys.stdout.flush()
            w.flush()
            os.fsync(w.fileno())
        if got != size:
            raise Fail("Tải lên bị ngắt giữa chừng")
        g = unique(d, n)
        give(t, d)
        os.rename(t, g)
        t = None
    finally:
        if t and os.path.lexists(t):
            os.unlink(t)
    out({"ok": relp(g)})


def c_zip(*ps):
    import zipfile
    fs = [full(p) for p in ps]
    with zipfile.ZipFile(sys.stdout.buffer, "w", zipfile.ZIP_STORED, strict_timestamps=False) as z:
        for f in fs:
            root = os.path.dirname(f)
            if not os.path.isdir(f):
                z.write(f, os.path.basename(f))
                continue
            for d, dirs, files in os.walk(f):
                dirs[:] = [x for x in dirs if x.casefold() not in JUNK]
                if not files and not dirs:
                    z.write(d, os.path.relpath(d, root) + "/")
                for x in files:
                    if x.casefold() not in JUNK and not x.startswith("._") and plain_file(os.path.join(d, x)):
                        z.write(os.path.join(d, x), os.path.relpath(os.path.join(d, x), root))


# ---------- thung rac ----------
def bin_items():
    d, r = os.path.join(BASE, TRASH), []
    if os.path.isdir(d):
        for x in os.listdir(d):
            if re.fullmatch(r"[0-9a-f]{16}\.json", x):
                with contextlib.suppress(OSError, ValueError, KeyError):
                    with open(os.path.join(d, x), encoding="utf-8") as h:
                        m = json.load(h)
                    f = os.path.join(d, x[:-5])
                    s = os.lstat(f)
                    r.append({"id": x[:-5], "n": str(m["name"]), "from": str(m["from"]), "t": int(m["t"]), "d": os.path.isdir(f), "s": s.st_size})
    return sorted(r, key=lambda a: -a["t"])


def c_trash(*ps):
    for p in ps:
        writable(p)
        used_by_share(p)
    d = ensure(TRASH)
    with contextlib.suppress(OSError):
        os.chmod(d, 0o700)
    for p in ps:
        f, i = full(p), secrets.token_hex(8)
        with open(os.path.join(d, i + ".json"), "x", encoding="utf-8") as h:
            json.dump({"name": os.path.basename(f), "from": relp(os.path.dirname(f)), "t": int(time.time())}, h, ensure_ascii=False)
        os.rename(f, os.path.join(d, i))
    out({"ok": len(ps)})


def c_bin():
    out({"items": bin_items()})


def c_restore(*ids):
    have = {x["id"]: x for x in bin_items()}
    for i in ids:
        if i not in have:
            raise Fail("Mục này không còn trong Thùng rác")
        x = have[i]
        if is_locked(x["from"]) and not immich_open():
            raise Fail("File này thuộc thư mục Immich. Hãy mở khoá thư mục đó rồi khôi phục.")
        try:
            writable(x["from"], True)
            d = isdir(x["from"])
        except Fail:
            d = BASE
        os.rename(os.path.join(BASE, TRASH, i), unique(d, name_ok(x["n"])))
        os.unlink(os.path.join(BASE, TRASH, i + ".json"))
    out({"ok": len(ids)})


def c_purge(*ids):
    """Xoa han, chi trong Thung rac."""
    have = {x["id"] for x in bin_items()}
    for i in ids:
        if i not in have:
            raise Fail("Mục này không còn trong Thùng rác")
        f = os.path.join(BASE, TRASH, i)
        shutil.rmtree(f) if os.path.isdir(f) else os.unlink(f)
        os.unlink(f + ".json")
    out({"ok": len(ids)})


# ---------- chia se ----------
def sh(args, inp=None, check=True):
    if TEST:
        return ""
    import subprocess
    r = subprocess.run(args, input=inp, capture_output=True, text=True, env={"LC_ALL": "C", "PATH": "/usr/sbin:/usr/bin:/sbin:/bin"})
    if check and r.returncode:
        raise Fail(f"{os.path.basename(args[0])}: {(r.stderr or r.stdout).strip().splitlines()[-1:] or ['lỗi ' + str(r.returncode)]}")
    return r.stdout


def write(path, text, mode=0o644, gid=0, uid=0):
    t = path + ".moi"
    with contextlib.suppress(FileNotFoundError):
        os.unlink(t)
    fd = os.open(t, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as h:
        h.write(text)
        h.flush()
        os.fsync(h.fileno())
    if not TEST:
        os.chown(t, uid, gid)
    os.chmod(t, mode)
    os.rename(t, path)


def read(path):
    try:
        with open(path, encoding="utf-8") as h:
            return h.read()
    except FileNotFoundError:
        return ""


def load():
    s = read(ETC + "/chia-se.json")
    st = json.loads(s) if s else {}
    return {"smb": st.get("smb", []), "dav": bool(st.get("dav")), "ftp": {k: bool(st.get("ftp", {}).get(k)) for k in PROTO}, "nfs": st.get("nfs") or {"on": False, "ips": []}, "links": st.get("links", {}),
            "sync": {"on": False, "away": False, "dirs": [], **st.get("sync", {})}}


def save(st):
    write(ETC + "/chia-se.json", json.dumps(st, ensure_ascii=False, indent=1), 0o600)


@contextlib.contextmanager
def locked():
    os.makedirs(ETC, exist_ok=True)
    with open(ETC + "/.khoa", "w") as h:
        fcntl.flock(h, fcntl.LOCK_EX)
        yield


def accounts():
    if TEST:
        return json.loads(read(ETC + "/tk.json") or "[]")
    import grp
    try:
        return sorted(grp.getgrnam(GROUP).gr_mem)
    except KeyError:
        return []


def password():
    p = sys.stdin.readline().rstrip("\n")
    if len(p) < 10 or len(p) > 120:
        raise Fail("Mật khẩu cần từ 10 ký tự trở lên")
    if any(ord(c) < 32 for c in p):
        raise Fail("Mật khẩu có ký tự không dùng được")
    return p


def set_password(user, p):
    sh(["smbpasswd", "-s", "-a", user], f"{p}\n{p}\n")
    h = "x" if TEST else sh(["openssl", "passwd", "-6", "-stdin"], p + "\n").strip()
    lines = [x for x in read(ETC + "/web.htpasswd").splitlines() if x and x.split(":")[0] != user]
    write(ETC + "/web.htpasswd", "\n".join(lines + [f"{user}:{h}"]) + "\n", 0o640, 0 if TEST else __import__("pwd").getpwnam(OWNER).pw_gid)


def drop_sessions(user):
    """Ngat phien SMB cua tai khoan vua xoa/doi mat khau, tru ket noi dung chung voi Immich."""
    if TEST:
        return
    try:
        ss = json.loads(sh(["smbstatus", "-j"], check=False))["sessions"].values()
    except (ValueError, KeyError):                                     # Samba truoc 4.17 chua co JSON
        for x in re.findall(r"^\s*(\d+)\s", sh(["smbstatus", "-p", "-u", user], check=False), re.M):
            with contextlib.suppress(OSError):
                os.kill(int(x), signal.SIGTERM)
        return
    with contextlib.suppress(Exception):
        keep = {x["server_id"]["pid"] for x in ss if x["username"] != user}
        for x in ss:
            if x["username"] == user and x["server_id"]["pid"] not in keep:
                os.kill(int(x["server_id"]["pid"]), signal.SIGTERM)


def c_acct_add(user):
    if not re.fullmatch(r"[a-z][a-z0-9_-]{2,24}", user):
        raise Fail("Tên tài khoản: 3 đến 25 ký tự, chữ thường không dấu, số, gạch nối")
    p = password()
    with locked():
        if TEST:
            if user in accounts():
                raise Fail("Tên này đã có người dùng")
            write(ETC + "/tk.json", json.dumps(sorted(accounts() + [user])))
        else:
            with contextlib.suppress(KeyError):
                __import__("pwd").getpwnam(user)
                raise Fail("Tên này đã có người dùng")
            sh(["useradd", "-M", "-N", "-g", CFG.get("nhom0", "nogroup"), "-G", GROUP, "-d", "/nonexistent", "-s", "/usr/sbin/nologin", user])
        try:
            set_password(user, p)
        except BaseException:
            sh(["userdel", user], check=False)
            raise
        refresh_ftp()
    out({"ok": user})


def own(user):
    if user not in accounts():
        raise Fail("Không có tài khoản chia sẻ này")


def c_acct_pass(user):
    p = password()
    with locked():
        own(user)
        set_password(user, p)
        drop_sessions(user)
        refresh_ftp()
    out({"ok": user})


def c_acct_del(user):
    with locked():
        own(user)
        sh(["smbpasswd", "-x", user], check=False)
        drop_sessions(user)
        write(ETC + "/web.htpasswd", "".join(x + "\n" for x in read(ETC + "/web.htpasswd").splitlines() if x and x.split(":")[0] != user), 0o640, 0 if TEST else __import__("pwd").getpwnam(OWNER).pw_gid)
        if TEST:
            write(ETC + "/tk.json", json.dumps([x for x in accounts() if x != user]))
        else:
            sh(["userdel", user])
        refresh_ftp()
    out({"ok": user})


def shareable(p):
    parts = split(p)
    if not parts:
        raise Fail("Hãy chọn một thư mục bên trong. NAS không chia sẻ cả ổ dữ liệu")
    if is_locked(p):
        raise Fail("Ảnh của Immich không chia sẻ được từ đây. Hãy chia sẻ trong Immich.")
    full(p)
    return "/".join(parts)


def smb_sections():
    """Cac muc Samba dang nhan: {ten: noi dung}."""
    p = re.split(r"^\[(.+)\]$", sh(["testparm", "-s", SMB_MAIN]), flags=re.M)
    return dict(zip([x.casefold() for x in p[1::2]], [x.strip() for x in p[2::2]]))


def smb_foreign():
    """Cac share co san trong smb.conf, khong phai do trang nay tao."""
    mine = {x.casefold() for x in re.findall(r"^\[(.+)\]$", read(SMB_CONF), re.M)}
    return {k: v for k, v in smb_sections().items() if k not in mine}


def apply_smb(st):
    old = read(SMB_CONF)
    base = smb_foreign()
    t = "# Do trang Quan ly NAS tao. Dung sua tay.\n"
    for s in st["smb"]:
        t += (f"\n[{s['name']}]\npath = {BASE}/{s['path']}\nbrowseable = yes\nguest ok = no\nvalid users = +{GROUP}\n"
              f"force user = {OWNER}\nread only = {'yes' if s['ro'] else 'no'}\ncreate mask = 0664\ndirectory mask = 0775\n")
    write(SMB_CONF, t)
    try:
        names = [s["name"].casefold() for s in st["smb"]]
        now = smb_sections()
        if not TEST and (not set(names) <= set(now) or {k: v for k, v in now.items() if k not in names} != base):
            raise Fail("Samba không nhận cấu hình mới; đã trở về như cũ")
    except BaseException:
        write(SMB_CONF, old or "# trong\n")
        raise
    sh(["smbcontrol", "all", "reload-config"])


def c_smb_set(name, p, ro):
    if not re.fullmatch(r"\w[\w -]{0,39}", name) or name != name.strip():
        raise Fail("Tên chia sẻ chỉ gồm chữ, số, dấu cách và gạch nối")
    if name.casefold() in {"global", "homes", "printers", "print$", "ipc$", LOCK.casefold()}:
        raise Fail("Tên này không dùng được")
    path = shareable(p)
    if re.search(r'[%"\\]', path) or not os.path.isdir(full(p)):
        raise Fail("Thư mục này không chia sẻ được qua SMB (kiểm tra ký tự % trong tên)")
    if ro != "1":
        owner_can(p)
    with locked():
        if name.casefold() in smb_foreign():
            raise Fail("Tên này đã có sẵn trong smb.conf của máy. Hãy chọn tên khác.")
        st = load()
        rest = [s for s in st["smb"] if s["name"].casefold() != name.casefold() and s["path"].casefold() != path.casefold()]
        st["smb"] = sorted(rest + [{"name": name, "path": path, "ro": ro == "1"}], key=lambda s: s["name"].casefold())
        apply_smb(st)
        save(st)
    out({"ok": name})


def c_smb_del(name):
    with locked():
        st = load()
        n = len(st["smb"])
        st["smb"] = [s for s in st["smb"] if s["name"] != name]
        if len(st["smb"]) == n:
            raise Fail("Không có thư mục chia sẻ này")
        apply_smb(st)
        save(st)
        sh(["smbcontrol", "smbd", "close-share", name], check=False)
    out({"ok": name})


WEB = """# Do trang Quan ly NAS tao. Dung sua tay.
server.modules = ("mod_access", "mod_rewrite", "mod_alias", "mod_setenv", "mod_auth", "mod_authn_file", "mod_webdav", "mod_dirlisting", "mod_openssl")
server.document-root = "%(www)s"
server.port = %(port)d
server.bind = "%(bind)s"
server.tag = "nas"
server.feature-flags = ("server.h2proto" => "disable")
server.errorlog-use-syslog = "%(syslog)s"
server.upload-dirs = ("%(base)s/%(tmp)s")
server.max-request-size = 8388608
server.max-connections = 64
server.stream-response-body = 1
server.follow-symlink = "enable"
ssl.engine = "enable"
ssl.pemfile = "%(etc)s/web.pem"
ssl.openssl.ssl-conf-cmd = ("MinProtocol" => "TLSv1.2")
mimetype.assign = (".jpg" => "image/jpeg", ".jpeg" => "image/jpeg", ".png" => "image/png", ".gif" => "image/gif", ".webp" => "image/webp", ".heic" => "image/heic",
  ".mp4" => "video/mp4", ".m4v" => "video/mp4", ".mov" => "video/quicktime", ".webm" => "video/webm", ".mp3" => "audio/mpeg", ".m4a" => "audio/mp4", ".flac" => "audio/flac",
  ".pdf" => "application/pdf", ".txt" => "text/plain; charset=utf-8", "/nhan.html" => "text/html; charset=utf-8", "/nhan.js" => "text/javascript; charset=utf-8", "/nas.css" => "text/css; charset=utf-8", "" => "application/octet-stream")
$HTTP["url"] !~ "^/([tn]/[A-Za-z0-9_-]{22}/|nhan\\.(html|js)$|nas\\.css$%(davre)s)" { url.access-deny = ("") }
$HTTP["url"] =~ "^/t/" {
  $HTTP["request-method"] !~ "^(GET|HEAD)$" { url.access-deny = ("") }
  dir-listing.activate = "enable"
  dir-listing.encoding = "utf-8"
  dir-listing.external-css = "/nas.css"
  dir-listing.hide-dotfiles = "enable"
  dir-listing.set-footer = ""
}
$HTTP["url"] =~ "^/(t|dav)/" { setenv.add-response-header = ("Content-Security-Policy" => "sandbox; default-src 'none'; img-src 'self'; media-src 'self'; style-src 'self' 'unsafe-inline'", "X-Content-Type-Options" => "nosniff", "Referrer-Policy" => "no-referrer") }
else $HTTP["url"] =~ "" { setenv.add-response-header = ("Content-Security-Policy" => "default-src 'self'; frame-ancestors 'none'", "X-Content-Type-Options" => "nosniff", "Referrer-Policy" => "no-referrer") }
$HTTP["url"] =~ "^/n/" {
  $HTTP["request-method"] =~ "^(GET|HEAD)$" { url.rewrite-once = ("^/n/[A-Za-z0-9_-]{22}/" => "/nhan.html") }
  $HTTP["request-method"] == "PUT" {
    $HTTP["url"] =~ "^/n/[A-Za-z0-9_-]{22}/[^/]+$" { webdav.activate = "enable" }
    else $HTTP["url"] =~ "" { url.access-deny = ("") }
  }
  $HTTP["request-method"] !~ "^(GET|HEAD|PUT)$" { url.access-deny = ("") }
}
"""
WEB_DAV = """alias.url = ("/dav/" => "%(base)s/%(dav)s/")
$HTTP["url"] =~ "^/dav/" {
  webdav.activate = "enable"
  webdav.sqlite-db-name = "%(state)s/khoa.db"
  auth.backend = "htpasswd"
  auth.backend.htpasswd.userfile = "%(etc)s/web.htpasswd"
  auth.require = ("" => ("method" => "basic", "realm" => "NAS", "require" => "valid-user"))
}
"""


FTP = """# Do trang Quan ly NAS tao. Dung sua tay.
%(roi)sServerName "NAS"
ServerIdent on "NAS"
ServerType standalone
Port 0
UseIPv6 off
UseReverseDNS off
User %(user)s
Group %(group)s
MaxInstances 20
PidFile %(run)s/pid
ScoreboardFile %(run)s/scoreboard
<IfModule mod_delay.c>
  DelayTable %(run)s/delay
</IfModule>
WtmpLog off
TransferLog none
ControlsEngine off
<Global>
  UseEncoding UTF-8 UTF-8
  AuthOrder mod_auth_file.c
  AuthUserFile %(etc)s/ftp.passwd
  RequireValidShell off
  RootLogin %(rootlogin)s
  DefaultRoot ~
  Umask 022 022
  AllowOverwrite on
  <Limit SYMLINK SITE_SYMLINK>
    DenyAll
  </Limit>
  AllowStoreRestart on
  AllowRetrieveRestart on
  MaxLoginAttempts 3
  MaxClientsPerHost 8
  TimeoutLogin 60
  TimeoutIdle 900
  TimeoutNoTransfer 900
  TimeoutStalled 300
</Global>
"""
FTP_21 = """<VirtualHost %(bind)s>
  Port %(p21)s
  PassivePorts %(pas0)s %(pas1)s
%(tls)s</VirtualHost>
"""
FTP_TLS = """  TLSEngine on
  TLSProtocol TLSv1.2 TLSv1.3
  TLSECCertificateFile %(etc)s/ftp.pem
  TLSECCertificateKeyFile %(etc)s/ftp.pem
  TLSRequired %(req)s
  TLSVerifyClient off
  TLSRenegotiate none
  TLSOptions NoSessionReuseRequired
"""
FTP_SSH = """<VirtualHost %(bind)s>
  Port %(p22)s
  SFTPEngine on
  SFTPHostKey %(etc)s/sftp.key
  SFTPAuthMethods password
  SFTPCiphers aes256-ctr aes128-ctr
  SFTPDigests hmac-sha2-512 hmac-sha2-256
  SFTPKeyExchanges curve25519-sha256 ecdh-sha2-nistp256
  SFTPOptions IgnoreSFTPSetOwners IgnoreSFTPSetPerms IgnoreSCPUploadPerms
</VirtualHost>
"""


def ftp_ready():
    return bool(TEST) or os.path.exists("/usr/sbin/proftpd") or os.path.exists("/usr/bin/proftpd")


def ftp_mod():
    """Moi dong Linux de module cua ProFTPD mot noi; "" neu tat ca nam san ben trong (ban tu dung, AUR)."""
    ls = (CFG.get("proftpd"), "/usr/lib/proftpd", "/usr/lib64/proftpd", "/usr/libexec/proftpd")
    return next((d for d in ls if d and os.path.exists(d + "/mod_sftp.so")), "")


def ftp_user():
    try:
        return __import__("pwd").getpwnam("proftpd").pw_name
    except KeyError:
        return "nobody"


def ftp_conf(f, **kw):
    v = {"mod": ftp_mod(), "user": ftp_user(), "group": CFG.get("nhom0", "nogroup"), "run": "/run/nas-ftp", "etc": ETC, "rootlogin": "off", "bind": "0.0.0.0",
         "p21": 21, "p22": SFTP_PORT, "pas0": PASV[0], "pas1": PASV[-1], "req": "off" if f["ftp"] else "on", **kw}
    v["tls"] = FTP_TLS % v if f["ftps"] else ""
    # Phan nao nam rieng thi nap, phan nao co san ben trong thi bo qua; moi ban dong goi mot kieu
    v["roi"] = f"ModulePath {v['mod']}\n" if v["mod"] else ""
    v["roi"] += "".join(f"LoadModule {m}.c\n" for m in ("mod_ls", "mod_xfer", "mod_delay", "mod_auth_file", "mod_tls", "mod_sftp") if v["mod"] and os.path.exists(f"{v['mod']}/{m}.so"))
    return FTP % v + (FTP_21 % v if f["ftps"] or f["ftp"] else "") + (FTP_SSH % v if f["sftp"] else "")


def ftp_passwd(uid=None, gid=None, home=None):
    """Dung chung mat khau bam voi WebDAV. Moi tai khoan deu bi nhot trong thu muc Chia-se."""
    if uid is None:
        o = None if TEST else __import__("pwd").getpwnam(OWNER)
        uid, gid = (o.pw_uid, o.pw_gid) if o else (os.getuid(), os.getgid())
    home = home or os.path.join(BASE, DAV_DIR)
    ls = [x.split(":", 1) for x in read(ETC + "/web.htpasswd").splitlines() if x]
    write(ETC + "/ftp.passwd", "".join(f"{u}:{h}:{uid}:{gid}::{home}:/usr/sbin/nologin\n" for u, h in ls), 0o600)


def apply_ftp(st, restart=False):
    f, unit = st["ftp"], "nas-ftp.service"
    if not any(f.values()):
        sh(["systemctl", "disable", "--now", unit], check=False)
        sh(["systemctl", "reset-failed", unit], check=False)          # ProFTPD doi khi loi luc dang tat, vo hai
        return
    new = ftp_conf(f)
    old_kex, cur = new.replace("curve25519-sha256 ", ""), read(ETC + "/ftp.conf")          # ProFTPD 1.3.7 khong co curve25519-sha256
    changed = restart or cur not in (new, old_kex)
    if not changed:
        new = cur
    ftp_passwd()
    write(ETC + "/ftp.conf", new, 0o600)
    if changed:
        run = "/run/nas-ftp" if not TEST else ETC
        os.makedirs(run, exist_ok=True)
        try:
            sh(["proftpd", "-t", "-c", ETC + "/ftp.conf"])
        except Fail as e:
            if "curve25519" not in str(e):
                raise
            write(ETC + "/ftp.conf", old_kex, 0o600)
            os.makedirs(run, exist_ok=True)
            sh(["proftpd", "-t", "-c", ETC + "/ftp.conf"])
    sh(["systemctl", "enable", unit])
    sh(["systemctl", "restart" if changed else "start", unit])


def apply_fw(st):
    p = [PORT] if st["dav"] or st["links"] else []
    p += [21, *PASV] if st["ftp"]["ftps"] or st["ftp"]["ftp"] else []
    p += [SFTP_PORT] if st["ftp"]["sftp"] else []
    p += [NFS_PORT] if st["nfs"]["on"] and st["nfs"]["ips"] else []
    p += [22000] if st["sync"]["on"] else []
    write(FW, f"add element inet nas_fw tcp_them {{ {', '.join(map(str, p))} }}\n" if p else "# khong mo them cong nao\n")
    if sh(["systemctl", "is-active", "nas-firewall.service"], check=False).strip() == "active":      # dang tat thi luc bat lai se tu doc file nay
        sh(["systemctl", "reload", "nas-firewall.service"])
    if CFG.get("firewall") == "firewalld" and not TEST:
        apply_firewalld(p)


def apply_firewalld(p):
    """May dung firewalld: chi them bot dung cac luat cua NAS, ghi so de go sach. Moi dong: vung, tab, luat."""
    if sh(["firewall-cmd", "--state"], check=False).strip() != "running":
        return                                                       # dang tat; lan doi sau se bu lai vi so chua ghi
    f, zone = ETC + "/firewalld.txt", CFG.get("vung") or sh(["firewall-cmd", "--get-default-zone"]).strip()
    ports = ["445", "9090", *(str(x) for x in p if x not in PASV), *([f"{PASV[0]}-{PASV[-1]}"] if PASV[0] in p else [])]
    new = [f'{zone}\trule family="ipv4" source address="{n}" port port="{x}" protocol="tcp" accept' for n in LAN for x in ports]
    old = [x for x in read(f).splitlines() if x]
    for verb, ls in (("add", [x for x in new if x not in old]), ("remove", [x for x in old if x not in new])):
        for x in ls:
            z, r = x.split("\t", 1)
            for perm in ([], ["--permanent"]):
                sh(["firewall-cmd", *perm, "--zone=" + z, f"--{verb}-rich-rule={r}"], check=verb == "add")
    write(f, "".join(x + "\n" for x in new))


def c_fw_apply():
    with locked():
        apply_fw(load())
    out({"ok": True})


def nfs_ready():
    return bool(TEST) or os.path.exists(ETC + "/nfs-duoc")


def apply_nfs(st):
    """NFS khong hoi mat khau: chi mo cho dung cac dia chi IP da chon, moi thao tac deu thanh tai khoan OWNER."""
    f, units = ETC + "/nas.exports", ["nas-nfs-lop.service", "nfs-server.service"]
    n = st["nfs"]
    if not n["on"] or not n["ips"]:
        write(f, "")
        if nfs_ready():
            sh(["exportfs", "-ra"], check=False)
            sh(["systemctl", "disable", "--now", units[1], units[0]], check=False)
        return
    o = None if TEST else __import__("pwd").getpwnam(OWNER)
    opt = f"rw,sync,all_squash,anonuid={o.pw_uid if o else 0},anongid={o.pw_gid if o else 0},no_subtree_check,fsid=0,sec=sys"
    write(f, "/run/nas-nfs " + " ".join(f"{ip}({opt})" for ip in n["ips"]) + "\n")
    sh(["systemctl", "enable", "--now", *units])
    sh(["exportfs", "-ra"])


def lan_ip(ip):
    import ipaddress
    try:
        a = ipaddress.IPv4Address(ip)
        return str(a) == ip and any(a in w and a not in (w.network_address, w.broadcast_address) for w in map(ipaddress.IPv4Network, LAN))
    except ValueError:
        return False


def c_nfs(on, *ips):
    if not nfs_ready():
        raise Fail("NFS chưa chạy được trên NAS này")
    ok = []
    for ip in ips:
        if not lan_ip(ip):
            raise Fail("Địa chỉ phải nằm trong mạng nhà: " + ", ".join(LAN))
        if ip not in ok:
            ok.append(ip)
    if on == "1" and not ok:
        raise Fail("Hãy thêm ít nhất một máy được phép dùng NFS")
    with locked():
        old = load()
        st = {**old, "nfs": {"on": on == "1", "ips": ok}}
        ensure(DAV_DIR)
        try:
            apply_nfs(st)
            apply_fw(st)
        except BaseException:
            with contextlib.suppress(Exception):
                apply_nfs(old)
                apply_fw(old)
            raise
        save(st)
    out({"ok": st["nfs"]})


def web_conf(dav, **kw):
    v = {"www": WWW, "port": PORT, "bind": "0.0.0.0", "base": BASE, "tmp": TMP, "etc": ETC, "dav": DAV_DIR, "state": "/var/lib/nas-web", "syslog": "enable", "davre": "|dav/" if dav else "", **kw}
    return WEB % v + (WEB_DAV % v if dav else "")


def apply_web(st):
    on = st["dav"] or bool(st["links"])
    if on:
        ensure(TMP)
    new = web_conf(st["dav"])
    changed = new != read(ETC + "/web.conf")
    write(ETC + "/web.conf", new)
    if on:
        sh(["runuser", "-u", OWNER, "--", "/usr/sbin/lighttpd", "-tt", "-f", ETC + "/web.conf"])
    if on:
        sh(["systemctl", "enable", "--now", "nas-web.service", "nas-link.timer"])
        if changed:
            sh(["systemctl", "restart", "nas-web.service"])
    else:
        sh(["systemctl", "disable", "--now", "nas-web.service", "nas-link.timer"])
    apply_fw(st)


def sync_links(st):
    """Bo link het han, roi cho thu muc web khop voi danh sach."""
    now = time.time()
    st["links"] = {k: v for k, v in st["links"].items() if v["exp"] > now}
    for kind in ("t", "n"):
        d = os.path.join(WWW, kind)
        os.makedirs(d, exist_ok=True)
        for x in os.listdir(d):
            if x not in st["links"] or st["links"][x]["kind"] != kind:
                f = os.path.join(d, x)
                if os.path.islink(f):
                    os.unlink(f)
                else:
                    for y in os.listdir(f):
                        os.unlink(os.path.join(f, y))        # chi co symlink
                    os.rmdir(f)
    for k, v in st["links"].items():
        f, target = os.path.join(WWW, v["kind"], k), os.path.join(BASE, v["path"])
        if os.path.lexists(f):
            continue
        if v["kind"] == "n":
            os.symlink(target, f)
        else:
            os.mkdir(f, 0o755)
            os.symlink(target, os.path.join(f, os.path.basename(target)))


def c_dav(on):
    with locked():
        st = load()
        st["dav"] = on == "1"
        if st["dav"]:
            ensure(DAV_DIR)
        sync_links(st)
        apply_web(st)
        save(st)
    out({"ok": st["dav"]})


def c_proto(name, on):
    if name not in PROTO:
        raise Fail("Không có cách chia sẻ này")
    if on == "1" and not ftp_ready():
        raise Fail("Máy này chưa có ProFTPD. " + ("Cài gói proftpd từ AUR rồi thử lại." if CFG.get("pm") == "pacman" else "Cài gói proftpd rồi thử lại."))
    with locked():
        st = old = load()
        st = {**old, "ftp": {**old["ftp"], name: on == "1"}}
        ensure(DAV_DIR)
        try:
            apply_ftp(st)
            apply_fw(st)
        except BaseException:
            with contextlib.suppress(Exception):
                apply_ftp(old)
                apply_fw(old)
            raise
        save(st)
    out({"ok": st["ftp"][name]})


def refresh_ftp():
    """Doi tai khoan: cap nhat danh sach va ngat phien FTP/SFTP dang mo."""
    st = load()
    if any(st["ftp"].values()):
        apply_ftp(st, True)


def c_link_add(kind, p, hours):
    path, hours = shareable(p), int(hours)
    if kind not in ("t", "n") or not 1 <= hours <= 720:
        raise Fail("Thời hạn không hợp lệ")
    if kind == "n" and not os.path.isdir(full(p)):
        raise Fail("Link nhận file cần một thư mục")
    if kind == "n":
        owner_can(p)
    with locked():
        st = load()
        k = secrets.token_urlsafe(16)
        st["links"][k] = {"kind": kind, "path": path, "dir": os.path.isdir(full(p)), "t": int(time.time()), "exp": int(time.time()) + hours * 3600}
        sync_links(st)
        apply_web(st)
        save(st)
    out({"ok": k})


def c_link_del(k):
    with locked():
        st = load()
        if st["links"].pop(k, None) is None:
            raise Fail("Link này không còn nữa")
        sync_links(st)
        apply_web(st)
        save(st)
    out({"ok": k})


def c_link_clean():
    with locked():
        st = load()
        n = len(st["links"])
        sync_links(st)
        if len(st["links"]) != n:
            apply_web(st)
            save(st)


def c_qr(text):
    if len(text) > 400 or not (text.startswith("https://") or re.fullmatch(r"([A-Z2-7]{7}-){7}[A-Z2-7]{7}", text)):
        raise Fail("Không tạo được mã QR")
    if TEST:
        import subprocess
        r = subprocess.run(["qrencode", "-t", "ASCII", "-m", "0", "-l", "M", text], capture_output=True, text=True).stdout if shutil.which("qrencode") else "##  ##\n  ##  \n##  ##\n"
    else:
        r = sh(["qrencode", "-t", "ASCII", "-m", "0", "-l", "M", "--", text])
    out({"rows": ["".join("1" if x[i] == "#" else "0" for i in range(0, len(x), 2)) for x in r.splitlines()]})


def c_state():
    st = load()
    now = time.time()
    links = [{"k": k, **v, "gone": not os.path.lexists(os.path.join(BASE, v["path"]))} for k, v in st["links"].items() if v["exp"] > now]
    fp = key = ""
    if not TEST:
        with contextlib.suppress(Fail):
            fp = sh(["openssl", "x509", "-in", ETC + "/web.pem", "-noout", "-fingerprint", "-sha256"]).strip().split("=")[-1]
            key = sh(["ssh-keygen", "-lf", ETC + "/sftp.key.pub"]).split()[1]
    out({"smb": st["smb"], "dav": st["dav"], "ftp": st["ftp"], "ftp_ready": ftp_ready(), "nfs": {**st["nfs"], "ready": nfs_ready()}, "sftp_port": SFTP_PORT, "sftp_key": key, "davdir": DAV_DIR, "links": sorted(links, key=lambda x: -x["t"]), "accounts": accounts(), "port": PORT, "fp": fp,
         "web": bool(TEST and (st["dav"] or links)) or sh(["systemctl", "is-active", "nas-web.service"], check=False).strip() == "active"})


# ---------- o USB: chi chep khi nguoi dung bam ----------
class SrcErr(Exception):
    pass


def host(args, check=True):
    """Gan/thao o trong khong gian mount chinh cua may, de tac vu chay ngam cung thay."""
    return sh(["nsenter", "-t", "1", "-m", "--", *args], check=check)


def mounts():
    r = {}
    with contextlib.suppress(FileNotFoundError):
        for x in open("/proc/self/mounts", encoding="utf-8"):
            a = x.split()
            r[re.sub(r"\\([0-7]{3})", lambda m: chr(int(m[1], 8)), a[1])] = a[3].split(",")
    return r


def usb_all():
    if TEST:
        return [{"id": e, "disk": e, "path": e, "label": e, "size": 0, "fs": "vfat", "ok": True, "mp": []} for e in sorted(os.listdir(USB))] if os.path.isdir(USB) else []
    keep = {m[1].casefold() for m in re.finditer(r"^\s*UUID=(\S+)", read("/etc/fstab"), re.M)}
    fixed = {re.sub(r"\\([0-7]{3})", lambda m: chr(int(m[1], 8)), m[1]) for m in re.finditer(r"^\s*[^#\s]\S*\s+(/\S*)", read("/etc/fstab"), re.M)}
    system, res = {"/", "/boot", "/boot/efi", "/boot/firmware", BASE, MOUNT} | fixed, []
    for d in json.loads(sh(["lsblk", "-J", "-b", "-o", "NAME,PATH,TYPE,TRAN,SIZE,FSTYPE,LABEL,UUID,MODEL,MOUNTPOINTS"]))["blockdevices"]:
        ps = d.get("children") or [d]
        if d.get("tran") != "usb" or d["type"] != "disk":
            continue
        if any((p.get("uuid") or "").casefold() in keep or system & set(p["mountpoints"]) for p in ps):
            continue                                                   # o du lieu va o he thong, khong bao gio coi la o cam ngoai
        for p in ps:
            if not p.get("fstype") or (p.get("label") or "").upper() == "EFI" or p["type"] not in ("part", "disk"):
                continue
            i = re.sub(r"[^A-Za-z0-9-]", "", p.get("uuid") or "") or p["name"]
            res.append({"id": i, "disk": d["path"], "path": p["path"], "label": p.get("label") or (d.get("model") or "Ổ USB").strip(), "size": int(p["size"]), "fs": p["fstype"],
                        "ok": p["fstype"] in USB_FS, "mp": [m for m in p["mountpoints"] if m]})
    return res


def usb_find(i):
    for e in usb_all():
        if e["id"] == i:
            if not e["ok"]:
                raise Fail(f"NAS không đọc được định dạng {e['fs']} của ổ này")
            return e
    raise Fail("Ổ USB không còn cắm vào NAS")


def usb_mount(i, rw=False):
    e, mp = usb_find(i), os.path.join(USB, i)
    if TEST:
        return mp
    now = mounts().get(mp)
    if now and (not rw or "rw" in now):
        return mp
    if now:
        host(["umount", mp])
    if rw and e["fs"] == "hfsplus":
        raise Fail("Ổ định dạng của Mac (HFS+) chỉ đọc được, không chép ra ổ này được")
    os.makedirs(mp, mode=0o700, exist_ok=True)
    os.chmod(USB, 0o700)
    t, base = USB_FS[e["fs"]], "nosuid,nodev,noexec," + ("rw,noatime" if rw else "ro")
    other = [m for m in e["mp"] if m != mp]
    if other:                                                          # da duoc gan san o noi khac
        host(["mount", "--bind", other[0], mp])
        try:
            host(["mount", "-o", "remount,bind," + base, mp])
        except Fail:
            host(["umount", mp], check=False)
            raise
        return mp
    if t in ("vfat", "exfat", "ntfs3"):
        base += ",iocharset=utf8"
    if t == "ext4" and not rw:
        base += ",noload"
    try:
        host(["mount", "-t", t, "-o", base, e["path"], mp])
    except Fail as x:
        if rw and t == "ntfs3":
            raise Fail("Ổ NTFS này chưa được tháo đúng cách trên Windows nên chỉ đọc được. Hãy cắm lại vào Windows rồi chọn Eject.")
        raise Fail(f"Không mở được ổ USB ({x})")
    return mp


def under(root, p, exist=True):
    f = os.path.join(root, *split(p))
    if os.path.realpath(f) != os.path.normpath(os.path.join(os.path.realpath(root), os.path.relpath(f, root))):
        raise Fail("Đường dẫn không hợp lệ")
    if exist and not os.path.lexists(f):
        raise Fail("Không còn tồn tại: " + os.path.basename(f))
    return f


def c_usb():
    es = usb_all()
    if not TEST and os.path.isdir(USB):
        have, m = {e["id"] for e in es}, mounts()
        for x in os.listdir(USB):
            if x not in have:                                          # o da bi rut
                mp = os.path.join(USB, x)
                if mp in m:
                    host(["umount", "-l", mp], check=False)
                with contextlib.suppress(OSError):
                    os.rmdir(mp)
    m = mounts()
    out({"usb": [{k: e[k] for k in ("id", "label", "size", "fs", "ok")} | {"root": os.path.join(USB, e["id"]), "open": os.path.join(USB, e["id"]) in m} for e in es]})


def c_usb_ls(i, p=""):
    root = usb_mount(i)
    d = under(root, p)
    if not os.path.isdir(d):
        raise Fail("Đây không phải thư mục")
    out({"path": "/".join(split(p)), "locked": False, **scan(d)})


def c_usb_eject(i):
    j = job_read()
    if j.get("state") == "running" and j.get("usb") == i:
        raise Fail("Đang chép với ổ này. Hãy đợi xong hoặc bấm Huỷ.")
    e = usb_find(i)
    if not TEST:
        for x in [y for y in usb_all() if y["disk"] == e["disk"]]:
            for mp in reversed(x["mp"]):
                host(["sync", "-f", mp], check=False)
                try:
                    host(["umount", mp])
                except Fail:
                    raise Fail("Ổ đang được dùng ở nơi khác, chưa tháo được")
            with contextlib.suppress(OSError):
                os.rmdir(os.path.join(USB, x["id"]))
    out({"ok": True})


def job_read():
    try:
        j = json.loads(read(RUN + "/chep.json") or "{}")
    except ValueError:
        j = {}
    if j.get("state") == "running" and time.time() - j["t0"] > 5:
        if TEST:
            live = os.path.exists(RUN + "/pid") and _alive(int(read(RUN + "/pid")))
        else:
            live = sh(["systemctl", "is-active", "nas-chep.service"], check=False).strip() in ("active", "activating", "deactivating")
        if not live:
            j.update(state="fail", msg="Việc chép bị ngắt giữa chừng. Bấm chép lại để tiếp tục phần còn thiếu.")
    return j


def _alive(p):
    try:
        os.kill(p, 0)
        return True
    except OSError:
        return False


def job_write(j):
    os.makedirs(RUN, mode=0o700, exist_ok=True)
    write(RUN + "/chep.json", json.dumps(j, ensure_ascii=False), 0o600)


def c_job():
    out(job_read())


def c_job_stop():
    if TEST:
        os.kill(int(read(RUN + "/pid")), signal.SIGTERM)
    else:
        sh(["systemctl", "stop", "--no-block", "nas-chep.service"], check=False)
    out({"ok": True})


def c_job_clear():
    if job_read().get("state") != "running":
        with contextlib.suppress(FileNotFoundError):
            os.unlink(RUN + "/chep.json")
    out({"ok": True})


def usb_plan(way, i, dst, srcs):
    if way not in ("in", "out"):
        raise Fail("Lệnh không hợp lệ")
    if not srcs:
        raise Fail("Chưa chọn mục nào")
    if way == "in":
        writable(dst, True)
        a, d = usb_mount(i), isdir(dst)
    else:
        a, d = BASE, under(usb_mount(i, True), dst)
        if not os.path.isdir(d):
            raise Fail("Đây không phải thư mục")
    return a, d, [under(a, x) for x in srcs]


def c_usb_copy(way, i, dst, *srcs):
    """Kiem tra truoc roi giao cho mot tac vu ngam, dong trang web van chep tiep."""
    with locked():
        if job_read().get("state") == "running":
            raise Fail("Đang có một lần chép khác. Hãy đợi xong hoặc bấm Huỷ.")
        need_ssd()
        usb_plan(way, i, dst, srcs)
        job_write({"state": "running", "way": way, "usb": i, "label": usb_find(i)["label"], "dst": dst, "done": 0, "total": 0, "files": 0, "skip": 0, "bad": [], "nbad": 0, "t0": time.time()})
        me = os.path.join(os.path.dirname(os.path.realpath(__file__)), "nas-helper")
        if TEST:
            import subprocess
            p = subprocess.Popen([sys.executable, me, "job-run", way, i, dst, *srcs], start_new_session=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            write(RUN + "/pid", str(p.pid))
        else:
            sh(["systemctl", "reset-failed", "nas-chep.service"], check=False)
            try:
                sh(["systemd-run", "--unit=nas-chep", "--collect", "--no-block", "-p", "Nice=10", "-p", "MemoryHigh=300M", "-p", "PrivateNetwork=yes", "-p", "NoNewPrivileges=yes", "-p", "TimeoutStopSec=60", me, "job-run", way, i, dst, *srcs])
            except Fail:
                job_forget()
                raise
    out({"ok": True})


def job_forget():
    with contextlib.suppress(FileNotFoundError):
        os.unlink(RUN + "/chep.json")


def clean(n):
    n = re.sub(r'[\x00-\x1f\x7f"*/:<>?\\|]', "_", unicodedata.normalize("NFC", n)).rstrip(". ") or "_"
    return "_" + n if n.casefold() in (TRASH, TMP) else n


def tree(f, rel):
    """Chi file thuong va thu muc that. Bo qua symlink, thiet bi: o USB la khong dang tin."""
    s = os.lstat(f)
    if stat.S_ISREG(s.st_mode):
        yield f, rel, s
    elif stat.S_ISDIR(s.st_mode):
        yield f, rel, None
        try:
            names = sorted(os.listdir(f))
        except OSError:
            raise SrcErr(f)
        for n in names:
            if n.casefold() not in JUNK and not n.startswith("._") and not n.startswith(".dang-chep-"):
                with contextlib.suppress(FileNotFoundError):
                    yield from tree(os.path.join(f, n), rel + [clean(n)])


def same(b, s):
    try:
        x = os.lstat(b)
    except OSError:
        return False
    return stat.S_ISREG(x.st_mode) and x.st_size == s.st_size and abs(x.st_mtime - s.st_mtime) <= 2


def c_job_run(way, i, dst, *srcs):
    def stop(*_):
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM, stop)
    j, last, part = json.loads(read(RUN + "/chep.json")), 0.0, None

    def tick(force=False):
        nonlocal last
        if force or time.time() - last > 1:
            last = time.time()
            job_write(j)

    try:
        root, d, fs = usb_plan(way, i, dst, srcs)
        roots = [(f, [clean(os.path.basename(f) if f != root else (j["label"] if way == "in" else "NAS"))]) for f in fs]
        fat = way == "out" and usb_find(i)["fs"] == "vfat"
        need = 0
        for f, rel in roots:
            for a, r, s in tree(f, rel):
                if s:
                    j["total"] += s.st_size
                    j["files"] += 1
                    if not same(os.path.join(d, *r), s):
                        need += s.st_size
                    if fat and s.st_size >= 4294967295:
                        raise Fail(f"“{r[-1]}” lớn hơn 4 GB, ổ FAT32 không chứa được")
                    tick()
        v = os.statvfs(d)
        if v.f_bavail * v.f_frsize < need + (200_000_000 if way == "in" else 5_000_000):
            raise Fail(("Ổ dữ liệu" if way == "in" else "Ổ USB") + " không đủ chỗ trống")
        tick(True)
        for f, rel in roots:
            for a, r, s in tree(f, rel):
                b = os.path.join(d, *r)
                if s is None:
                    if os.path.lexists(b) and not os.path.isdir(b):
                        raise Fail(f"Nơi nhận đã có một file tên “{r[-1]}”, không tạo được thư mục")
                    if not os.path.isdir(b):
                        os.mkdir(b)
                        if way == "in":
                            give(b)
                    continue
                if same(b, s):
                    j["skip"] += 1
                    j["done"] += s.st_size
                    tick()
                    continue
                part, start, n = os.path.join(os.path.dirname(b), f".dang-chep-{os.getpid()}"), j["done"], 0
                try:
                    try:
                        fd = os.open(a, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
                    except OSError:
                        raise SrcErr(a)
                    with os.fdopen(fd, "rb", buffering=0) as x, open(part, "wb") as y:
                        while True:
                            try:
                                c = x.read(1 << 20)
                            except OSError:
                                raise SrcErr(a)
                            if not c:
                                break
                            y.write(c)
                            n += len(c)
                            j["done"] += len(c)
                            if n % (64 << 20) < len(c):
                                y.flush()
                                getattr(os, "fdatasync", os.fsync)(y.fileno())
                            tick()
                    if n != s.st_size:
                        raise SrcErr(a)
                    with contextlib.suppress(OSError):
                        os.utime(part, ns=(s.st_mtime_ns, s.st_mtime_ns))
                    if way == "in":
                        give(part)
                    os.rename(part, unique(os.path.dirname(b), os.path.basename(b)))
                    part = None
                except SrcErr:
                    with contextlib.suppress(OSError):
                        os.unlink(part)
                    part = None
                    if way == "in" and not TEST and root not in mounts() or not os.path.isdir(root) or not os.listdir(root):
                        raise Fail("Ổ USB bị rút ra giữa chừng")
                    j["done"] = start + s.st_size
                    j["nbad"] += 1
                    if len(j["bad"]) < 20:
                        j["bad"].append("/".join(r))
        j["msg"] = "Đang ghi nốt"
        tick(True)
        if not TEST:
            sh(["sync", "-f", d])
        j.update(state="done", msg="")
    except KeyboardInterrupt:
        j.update(state="cancel", msg="Đã huỷ. Các file đã chép xong vẫn được giữ.")
    except SrcErr as e:
        j.update(state="fail", msg="Không đọc được thư mục: " + os.path.basename(str(e)))
    except Fail as e:
        j.update(state="fail", msg=str(e))
    except OSError as e:
        j.update(state="fail", msg=e.strerror or "Lỗi ghi file")
    except Exception as e:
        j.update(state="fail", msg=f"Lỗi không rõ: {type(e).__name__}")
    finally:
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        if part:
            with contextlib.suppress(OSError):
                os.unlink(part)
        j["t1"] = time.time()
        job_write(j)
        if way == "out" and not TEST:                                  # tra o USB ve chi doc de rut an toan hon
            with contextlib.suppress(Exception):
                mp = os.path.join(USB, i)
                host(["sync", "-f", mp], check=False)
                host(["umount", mp])


CMDS = {n[2:].replace("_", "-"): f for n, f in list(globals().items()) if n.startswith("c_")}
NO_SSD = {"state", "qr", "acct-add", "acct-pass", "acct-del", "smb-del", "link-del", "link-clean", "fw-apply", "usb", "usb-ls", "usb-eject", "job", "job-stop", "job-clear"}


def main(a):
    os.umask(0o022)
    cmds, ssd = CMDS, a and a[0] not in NO_SSD
    if a and a[0].split("-")[0] in ("dongbo", "may", "viec"):            # chi nap khi can, cho nhe
        import nas_dongbo as d
        cmds, ssd = d.CMDS, a[0] in d.NEED_SSD
    if not a or a[0] not in cmds:
        raise Fail("Lệnh không hợp lệ")
    if ssd:
        need_ssd()
    try:
        cmds[a[0]](*a[1:])
    except TypeError as e:
        if "positional argument" in str(e):
            raise Fail("Thiếu tham số")
        raise


def start():
    try:
        main(sys.argv[1:])
    except Fail as e:
        sys.exit(str(e))
    except BrokenPipeError:
        os._exit(1)
    except OSError as e:
        if e.errno == errno.EXDEV:
            sys.exit("Hai thư mục này nằm trên hai ổ khác nhau. Hãy dùng Chép thay cho Chuyển.")
        sys.exit(f"{e.strerror or e}" + (f": {os.path.basename(str(e.filename))}" if e.filename else ""))
