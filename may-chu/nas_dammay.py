"""Chay mot viec sao chep dam may bang rclone, voi quyen cua tai khoan NAS trong hop cach ly cua systemd.
Chi dung "rclone copy": khong bao gio xoa o dau nao. Ban bi ghi de tren NAS duoc giu trong thu muc rieng."""
import fcntl, json, os, signal, subprocess, sys, time

T = os.environ.get("NAS_DM_TEST") if os.geteuid() != 0 else None
CFG = {"lock": "immich_data"} if T else json.load(open("/etc/nas/cau-hinh.json", encoding="utf-8"))
BASE, MOUNT, LOCK = T + "/ssd" if T else CFG["data"], CFG.get("mount", ""), CFG.get("lock", "")
META = T + "/etc/dam-may.json" if T else "/etc/nas/dam-may.json"
CL, RUN = (T + "/may", T + "/may-run") if T else ("/var/lib/nas-dammay", "/run/nas-dammay")
OLD = "Bản cũ từ đám mây"
SKIP = ["/.nas-thung-rac/**", "/.nas-tam/**", ".stversions/**", ".stfolder/**", ".stfolder", ".syncthing.*.tmp", ".DS_Store", "Thumbs.db", "/System Volume Information/**"]


def main(i):
    if not i.isalnum():
        return 2
    m = json.load(open(META, encoding="utf-8"))
    j = m["jobs"][i]
    r = m["remotes"][j["remote"]]
    s = {"state": "wait", "t0": time.time(), "files": 0, "bytes": 0, "errs": [], "nerr": 0, "msg": ""}
    os.makedirs(CL + "/kq", mode=0o700, exist_ok=True)
    os.makedirs(RUN, mode=0o700, exist_ok=True)
    rc = None

    def save(final=False):
        for f in [f"{RUN}/{i}.json"] + ([f"{CL}/kq/{i}.json"] if final else []):
            with open(f + ".moi", "w", encoding="utf-8") as h:
                json.dump(s, h, ensure_ascii=False)
            os.replace(f + ".moi", f)

    def stop(*_):
        s["state"] = "cancel"
        if rc:
            rc.terminate()
        else:
            raise SystemExit(0)
    signal.signal(signal.SIGTERM, stop)
    save()
    try:
        lock = open(RUN + "/khoa", "w")
        fcntl.flock(lock, fcntl.LOCK_EX)                      # moi luc chi chay mot viec de nhe RAM
        here = os.path.join(BASE, j["path"])
        if MOUNT and not os.path.ismount(MOUNT):
            raise OSError("Ổ dữ liệu chưa được gắn vào NAS")
        if not os.path.isdir(here):
            raise OSError("Không còn thư mục này trên NAS: " + j["path"])
        there = f"r{j['remote']}:" + "/".join(x for x in (r.get("bucket", ""), j["dest"]) if x)
        a = ["/usr/bin/rclone" if not T else os.environ["NAS_RCLONE"], "copy", *((here, there) if j["way"] == "out" else (there, here)), "--config", CL + "/rclone.conf",
             "--transfers", "2", "--checkers", "4", "--buffer-size", "4M", "--use-mmap", "--max-backlog", "2000", "--modify-window", "2s", "--retries", "2", "--stats", "2s", "--stats-log-level", "NOTICE", "--log-level", "NOTICE", "--use-json-log",
             "--drive-chunk-size", "8M", "--drive-skip-gdocs", "--drive-stop-on-upload-limit", "--onedrive-chunk-size", "10M", "--b2-chunk-size", "16M", "--b2-upload-cutoff", "64M"]
        for x in SKIP + (["/thumbs/**", "/encoded-video/**"] if LOCK and j["path"].casefold() == LOCK.casefold() else []):
            a += ["--exclude", x]
        if j["lim"]:
            a += ["--bwlimit", f"{j['lim']}M"]
        if j["way"] == "in":
            a += ["--backup-dir", os.path.join(BASE, OLD, i, time.strftime("%Y-%m-%d %H%M"))]
        s["state"] = "run"
        save()
        rc = subprocess.Popen(a, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, errors="replace", cwd="/")
        for l in rc.stderr:
            try:
                x = json.loads(l)
            except ValueError:
                continue
            t = x.get("stats")
            if t:
                s.update(files=t.get("transfers", 0), bytes=t.get("bytes", 0), total=t.get("totalBytes", 0), speed=t.get("speed", 0), eta=t.get("eta"))
                save()
            elif x.get("level") in ("error", "critical", "fatal"):
                s["nerr"] += 1
                if len(s["errs"]) < 10:
                    s["errs"].append(((x.get("object", "") + ": ") if x.get("object") else "") + x.get("msg", "")[:240])
        c = rc.wait()
        if s["state"] != "cancel":
            s["state"] = "done" if c == 0 else "fail"
            s["msg"] = "" if c == 0 else "Một số file chưa chép được. Lần chạy sau sẽ thử lại." if s["files"] else "Không chép được"
        return 0 if s["state"] in ("done", "cancel") else 1
    except OSError as e:
        s.update(state="fail", msg=str(e))
        return 1
    finally:
        s["t1"] = time.time()
        save(True)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
