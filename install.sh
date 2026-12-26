#!/bin/bash
# NAS nhe: Cockpit + trang quan ly, chia se, dong bo. Cho ho Debian, Fedora, Red Hat, openSUSE va Arch.
# Cach dung: xem README.md, hoac  sudo ./install.sh --help
set -u -o pipefail
REPO=vnthienvan/nas-nhe; NHANH=main
export LC_ALL=C.UTF-8 DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1 PATH=/usr/sbin:/usr/bin:/sbin:/bin
L=/usr/local/lib/nas; H=$L/nas-helper; E=/etc/nas; C=$E/cau-hinh.json; U=/etc/systemd/system; TRANG=/usr/local/share/cockpit/nas

giup(){ cat <<'X'
Cài NAS nhẹ. Chạy bằng sudo. Không có tuỳ chọn nào thì bộ cài sẽ hỏi từng bước.

  --data ĐƯỜNG_DẪN     thư mục dữ liệu, ví dụ /srv/nas hoặc /mnt/o-cung
  --owner TÊN          tài khoản Linux sở hữu file (mặc định: chủ của thư mục dữ liệu, hoặc tạo "nas")
  --lan DẢI_MẠNG       mạng nhà, ví dụ 192.168.1.0/24 (mặc định: tự nhận; nhiều dải cách nhau bằng dấu phẩy)

  --immich MÁY[:CỔNG]  hiện trạng thái Immich, ví dụ 192.168.1.5:2283
  --immich-dir TÊN     thư mục ảnh Immich nằm trong thư mục dữ liệu; sẽ được khoá, chỉ đọc
  --immich-share TÊN   tên share Samba có sẵn mà Immich dùng
  --link-portainer URL, --link-adguard URL   thêm biểu tượng ở màn hình chính

  --no-sync            không cài đồng bộ thiết bị (Syncthing)
  --no-cloud           không cài sao chép đám mây (rclone)
  --no-nfs             không cài NFS
  --firewall           cài tường lửa kể cả khi bộ cài không chắc
  --no-firewall        không cài tường lửa
  --ssh-key-only       tắt đăng nhập SSH bằng mật khẩu (cần có SSH key trước)
  --no-auto-update     không bật tự cài bản vá bảo mật
  --yes                không hỏi, dùng giá trị mặc định
  --help               hiện bảng này
X
}
say(){ echo; echo "== $*"; }
bao(){ echo "  $*"; }
die(){ echo; echo "DỪNG LẠI: $*" >&2; exit 1; }
hoi(){ # hoi "cau hoi" "mac dinh" -> TL
  TL=$2; [ "$YES" = 1 ] && return; read -r -p "  $1 [${2:-bỏ trống}]: " TL < /dev/tty || TL=$2; TL=${TL:-$2}; }
co(){ local m=$2; [ "$YES" = 1 ] && { [ "$m" = c ]; return; }; read -r -p "  $1 (c/k) [$m]: " TL < /dev/tty || TL=$m; case "${TL:-$m}" in [cCyY]*) return 0;; *) return 1;; esac; }
cu(){ python3 -I -c 'import json,sys
try: v=json.load(open("/etc/nas/cau-hinh.json",encoding="utf-8")).get(sys.argv[1],"")
except OSError: v=""
print(",".join(v) if isinstance(v,list) else v if v is not None else "")' "$1"; }

chuan_bi(){
  [ "$(id -u)" = 0 ] || die "cần chạy bằng sudo"
  [ -d /run/systemd/system ] || die "máy này không chạy systemd nên chưa hỗ trợ"
  nhan_he
  [ -d /etc/openmediavault ] && die "máy này đang dùng OpenMediaVault. Hai bộ quản lý sẽ ghi đè cấu hình của nhau nên bộ cài không chạy tiếp."
  command -v python3 >/dev/null || case $PM in apt) apt-get update -q >/dev/null; apt-get install -y -q --no-install-recommends python3 >/dev/null;; *) B=/tmp cai_goi python3; rm -f /tmp/goi.log;; esac || die "không cài được python3"
  python3 -I -c 'import sys; sys.exit(sys.version_info < (3,9))' || die "cần Python 3.9 trở lên. Bản ${PRETTY_NAME:-$ID} này quá cũ."
  if [ -f $C ]; then NANG=1; elif [ -e $E/chia-se.json ]; then die "máy này có một bản NAS cài theo cách cũ trong /etc/nas. Bộ cài không ghi đè lên bản đó."; else NANG=0; fi
}

mac_dinh(){ # lay gia tri cu khi nang cap; tuy chon tren dong lenh luon duoc uu tien
  [ $NANG = 1 ] || return 0
  YES=1; DATA=${DATA:-$(cu data)}; OWNER=${OWNER:-$(cu owner)}; LAN=${LAN:-$(cu lan)}; IM=${IM:-$(cu immich)}; LOCK=${LOCK:-$(cu lock)}; SHARE=${SHARE:-$(cu share)}
  LP=${LP:-$(cu portainer)}; LA=${LA:-$(cu adguard)}; [ -n "$FW" ] || case "$(cu firewall)" in nas) FW=1;; firewalld) FWD=1;; khac|khong) FW=0;; esac
  [ -e $U/nas-dongbo.service ] || [ "$SYNC" = 2 ] || SYNC=0; [ -e $U/nas-dammay@.service ] || [ "$CLOUD" = 2 ] || CLOUD=0; [ -e $U/nas-nfs-lop.service ] || NFS=0
  [ -e /etc/apt/apt.conf.d/99-nas-tu-va ] || [ -e $U/nas-tu-va.timer ] || VA=0
}

chon(){
  local g
  if [ -z "$DATA" ]; then
    g=$(findmnt -rnbo TARGET,SIZE,FSTYPE -t ext4,xfs,btrfs,exfat,ntfs3,fuseblk,f2fs 2>/dev/null | awk '$1 ~ "^/(mnt|media|srv|data|DATA|opt)(/|$)" && $2>m {m=$2; t=$1} END{print t}')
    [ "$YES" = 1 ] || { say "Chọn nơi chứa dữ liệu"; findmnt -rno TARGET,SIZE,FSTYPE,LABEL -t ext4,xfs,btrfs,exfat,ntfs3,fuseblk,f2fs | sed 's/^/    /'; }
    hoi "Thư mục dữ liệu" "${g:-/srv/nas}"; DATA=$TL
  fi
  DATA=$(realpath -m -- "$DATA")
  [[ $DATA =~ ^/[A-Za-z0-9/._-]+$ ]] || die "đường dẫn dữ liệu chỉ dùng chữ không dấu, số, dấu / . _ -"
  case "$DATA/" in /home/*|/root/*|/etc/*|/usr/*|/var/*|/boot/*|/dev/*|/proc/*|/sys/*|/run/*|/tmp/*|/bin/*|/sbin/*|/lib*/*) die "không dùng được $DATA làm nơi chứa dữ liệu. Hãy chọn trong /srv, /mnt, /media hoặc /data.";; esac
  [ "$DATA" != / ] || die "hãy chọn một thư mục, không phải /"
  if [ -z "$IM" ] && [ $NANG = 0 ] && [ "$YES" = 0 ]; then
    say "Immich (không dùng thì cứ bấm Enter)"; hoi "Địa chỉ Immich, ví dụ 192.168.1.5:2283" ""; IM=$TL
    [ -z "$IM" ] || { hoi "Tên thư mục ảnh Immich nằm trong $DATA, nếu có" "$LOCK"; LOCK=$TL; }
  fi
  if [ -n "$IM" ]; then IM=${IM#http://}; IM=${IM%/}; [[ $IM == *:* ]] || IM=$IM:2283; [[ $IM =~ ^[A-Za-z0-9.-]+:[0-9]{1,5}$ ]] || die "địa chỉ Immich không đúng: $IM"; fi
  [ -z "$LOCK" ] || { [[ $LOCK =~ ^[A-Za-z0-9._-]+$ && $LOCK != .* && $LOCK != Chia-se ]] || die "tên thư mục ảnh Immich không đúng"; [ -d "$DATA/$LOCK" ] && [ ! -L "$DATA/$LOCK" ] || die "không thấy thư mục $DATA/$LOCK"; }
  for g in "$LP" "$LA"; do [ -z "$g" ] || [[ $g =~ ^https?://[A-Za-z0-9.:/_-]+$ ]] || die "đường link không đúng: $g"; done
  [ -n "$LAN" ] || LAN=$(ip -o -4 route show scope link 2>/dev/null | awk -v d="$(ip -o -4 route show default | sed -n 's/.* dev \([^ ]*\).*/\1/p' | head -n 1)" '$3==d && $1 ~ "/" {print $1; exit}')
  LAN=$(python3 -I -c 'import ipaddress,sys
l=[str(ipaddress.IPv4Network(x.strip())) for x in sys.argv[1].split(",") if x.strip()]
assert l and all(ipaddress.IPv4Network(x).is_private for x in l); print(",".join(l))' "$LAN" 2>/dev/null) || die "không nhận ra mạng nhà. Hãy thêm --lan, ví dụ --lan 192.168.1.0/24"
  IP=$(ip -o -4 addr show scope global | awk '{split($4,a,"/"); print a[1]}' | python3 -I -c 'import ipaddress,sys
n=[ipaddress.IPv4Network(x) for x in sys.argv[1].split(",")]
print(next((i for i in sys.stdin.read().split() if any(ipaddress.IPv4Address(i) in w for w in n)),""))' "$LAN"); [ -n "$IP" ] || IP=$(ip -o -4 addr show scope global | awk '{split($4,a,"/"); print a[1]; exit}')
}

chu(){ # tai khoan so huu file
  local c; CO=0; [ -d "$DATA" ] && CO=1
  G=$DATA; while [ ! -d "$G" ]; do G=$(dirname "$G"); done
  GAN=$(findmnt -nro TARGET -T "$G"); FS=$(findmnt -nro FSTYPE -T "$G"); [ "$GAN" = / ] && MOUNT="" || MOUNT=$GAN
  if [ -z "$OWNER" ]; then c=root; [ $CO = 1 ] && c=$(stat -c %U "$DATA"); [ "$c" = root ] || [ "$c" = UNKNOWN ] || OWNER=$c; OWNER=${OWNER:-nas}; fi
  [[ $OWNER =~ ^[a-z_][a-z0-9_-]*$ ]] && [ "$OWNER" != root ] || die "tài khoản sở hữu file không hợp lệ: $OWNER"
}

tom_tat(){
  say "Sẽ cài như sau"
  bao "Dữ liệu:       $DATA ($FS$([ -n "$MOUNT" ] && echo ", ổ gắn tại $MOUNT" || echo ", cùng ổ hệ thống"))"
  bao "Chủ của file:  $OWNER"; bao "Mạng nhà:      $LAN"; bao "Immich:        ${IM:-không dùng}${LOCK:+, khoá thư mục $LOCK}"
  bao "Đồng bộ:       thiết bị $([ "$SYNC" != 0 ] && echo có || echo không), đám mây $([ "$CLOUD" != 0 ] && echo có || echo không) (cài xong vẫn tắt)"
  if [ -n "$MOUNT" ] && ! awk -v m="$MOUNT" '$1 !~ /^#/ && $2==m {f=1} END{exit !f}' /etc/fstab && ! systemctl is-enabled -q "$(systemd-escape -p --suffix=mount "$MOUNT")" 2>/dev/null; then bao "LƯU Ý: ổ $MOUNT không có trong /etc/fstab nên có thể không tự gắn lại sau khi khởi động. Xem docs/HUONG-DAN.md, mục Ổ cứng."; fi
  [ $EL = 0 ] || da_cai epel-release || bao "Kho gói:       bật thêm EPEL, kho phụ chính thức của Fedora cho họ Red Hat"
  [ $FWD = 0 ] || bao "Tường lửa:     dùng firewalld đang có, chỉ mở cổng cho mạng nhà"
  [ "$YES" = 1 ] || co "Tiếp tục cài?" c || die "bạn đã chọn không cài"
}

# Trong luc apt cai goi, chan rieng cac dich vu trong CHE tu chay (policy-rc.d la cach Debian quy dinh). Xong thi tra lai file cu.
PRC=/usr/sbin/policy-rc.d; PCHAN=0
chan_dv(){
  if [ -e $PRC ] || [ -L $PRC ]; then mv $PRC "$B/policy-rc.d"; fi; PCHAN=1
  { echo '#!/bin/sh'; echo "# Tam thoi, do bo cai NAS nhe tao"; echo "if [ -d /proc/$$ ]; then case \"\$1\" in"; for x in $CHE; do echo "  ${x%.*}|${x%.*}.*) exit 101;;"; done; echo "  __khong__) ;; esac; fi"; echo "[ ! -x '$B/policy-rc.d' ] || exec '$B/policy-rc.d' \"\$@\""; echo 'exit 0'; } > $PRC; chmod 755 $PRC
}
tha_dv(){ [ $PCHAN = 1 ] || return 0; rm -f $PRC; if [ -e "$B/policy-rc.d" ] || [ -L "$B/policy-rc.d" ]; then mv "$B/policy-rc.d" $PRC; fi; PCHAN=0; }

goi(){
  [ $PM = apt ] || { goi_khac; return; }
  say "1/6. Cài gói từ kho của máy"
  local P T="" v; apt-get update -q > $B/apt-update.log 2>&1 || bao "Có nguồn cập nhật báo lỗi, vẫn thử tiếp (xem $B/apt-update.log)"
  v=$(apt-cache policy cockpit | awk '/Candidate:/{print $2}'); [ -n "$v" ] && [ "$v" != "(none)" ] || die "kho của máy không có Cockpit"
  if dpkg --compare-versions "$v" lt 265; then
    T="$VERSION_CODENAME-backports"; v=$(apt-cache madison cockpit | awk -v t="$T/" 'index($0,t){print $3; exit}')
    [ -n "$v" ] && dpkg --compare-versions "$v" ge 265 || die "Cockpit trong kho quá cũ. Hãy bật kho $T rồi chạy lại."
  fi
  P="samba nftables lighttpd lighttpd-mod-webdav lighttpd-mod-openssl proftpd-core proftpd-mod-crypto openssl qrencode curl"
  if [ "$NFS" = 1 ] && [ $NANG = 0 ] && { systemctl is-active -q nfs-server || grep -qsE '^[^#[:space:]]' /etc/exports; }; then NFS=0; bao "Máy đã dùng NFS riêng, để nguyên và không cài phần NFS"; fi
  [ "$NFS" = 1 ] && P="$P bindfs nfs-kernel-server"; [ "$SYNC" = 0 ] || P="$P syncthing"; [ "$CLOUD" = 0 ] || P="$P rclone"; [ "$VA" = 0 ] || P="$P unattended-upgrades"
  UU=0; da_cai unattended-upgrades && UU=1; SMB0=0; da_cai samba && SMB0=1;
  MOI=""; for x in cockpit $P; do da_cai $x || MOI="$MOI $x"; done
  # Dich vu cua goi moi khong duoc tu chay; goi da co san thi khong dung toi
  CHE=""; for x in lighttpd:lighttpd proftpd-core:proftpd nfs-kernel-server:nfs-server nfs-kernel-server:nfs-blkmap rpcbind:rpcbind.socket rpcbind:rpcbind; do case " $P rpcbind:$NFS " in *" ${x%%:*} "*|*" ${x%%:*}:1 "*) ;; *) continue;; esac; da_cai ${x%%:*} || CHE="$CHE ${x##*:}"; done; chan_dv
  cai(){ apt-get -s --no-install-recommends install "$@" > $B/mo-phong.txt 2>&1 || { tail -5 $B/mo-phong.txt; return 1; }; ! grep -q '^Remv' $B/mo-phong.txt || { echo "  Gói mới đòi gỡ gói đang có:"; grep '^Remv' $B/mo-phong.txt; return 1; }
    THEM="$THEM $(awk '/^Inst/ && $3 !~ /^\[/ {print $2}' $B/mo-phong.txt | tr '\n' ' ')"; apt-get install -y -q --no-install-recommends -o DPkg::Lock::Timeout=120 -o Dpkg::Options::=--force-confold "$@" >> $B/apt.log 2>&1 || { grep -iE "error|fail|lỗi" $B/apt.log | tail -15; tail -15 $B/apt.log; return 1; }; }
  if [ -n "$T" ]; then da_cai cockpit && dpkg --compare-versions "$(dpkg-query -W -f='${Version}' cockpit)" ge 265 || cai -t "$T" cockpit || die "chưa cài được Cockpit"; else cai cockpit || die "chưa cài được Cockpit"; fi
  cai $P || die "chưa cài đủ gói"
  tha_dv; for x in $CHE; do systemctl mask --now $x >/dev/null 2>&1; done
  bao "Gói mới:${MOI:- không có}"
}

dat(){
  say "2/6. Đặt bộ quản lý và cấu hình"
  local x NH k st
  id "$OWNER" >/dev/null 2>&1 || { useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$OWNER"; bao "Đã tạo tài khoản $OWNER để sở hữu file"; }
  NH=$(id -gn "$OWNER"); getent group nas-chiase >/dev/null || groupadd --system nas-chiase
  [ -d "$DATA" ] || { install -d -m 755 "$DATA"; bao "Đã tạo $DATA"; }
  [ -L "$DATA/Chia-se" ] && die "$DATA/Chia-se là liên kết tắt, hãy đổi thành thư mục thật"
  [ -d "$DATA/Chia-se" ] || { mkdir "$DATA/Chia-se"; chown "$OWNER:$NH" "$DATA/Chia-se" 2>/dev/null; }
  runuser -u "$OWNER" -- test -r "$DATA/Chia-se" -a -w "$DATA/Chia-se" -a -x "$DATA/Chia-se" || die "tài khoản $OWNER chưa ghi được vào $DATA/Chia-se. Xem docs/HUONG-DAN.md, mục Quyền file."
  install -d -m 755 $L $E; install -m 755 "$S/may-chu/nas-helper" $H; install -m 644 "$S"/may-chu/nas_*.py $L/; install -m 755 "$S/uninstall.sh" $L/go-bo.sh; python3 -I -m compileall -q $L
  FWM=khong; [ "$FW" = 1 ] && FWM=nas; [ $FWD = 1 ] && FWM=firewalld; [ $FWD = 0 ] && [ "$FW" = 0 ] && [ "$KHAC" = 1 ] && FWM=khac
  python3 -I - "$DATA" "$MOUNT" "$OWNER" "$LOCK" "$LAN" "$IM" "$SHARE" "$LP" "$LA" "$FWM" "$([ -n "$MOUNT" ] && systemd-escape -p --suffix=mount "$MOUNT")" "$(dirname "$(find /usr/lib /usr/libexec -path '*proftpd*' -name mod_sftp.so 2>/dev/null | head -n 1)")" "$PM" "$SMBU" "$SSHU" "$(if [ -z "$VAK" ]; then echo khong-co; elif [ "$VA" != 0 ]; then echo "$VAK"; fi)" "$KN" "$VUNG" <<'Y' || die "không ghi được cấu hình"
import json,os,sys
k=["data","mount","owner","lock","lan","immich","share","portainer","adguard","firewall","mountUnit","proftpd","pm","smb","ssh","va","nhom0","vung"]
c=dict(zip(k,sys.argv[1:])); c["lan"]=c["lan"].split(",")
if c["proftpd"]==".": c["proftpd"]=""
def w(f,s):
    with open(f+".moi","w",encoding="utf-8") as h: h.write(s)
    os.chmod(f+".moi",0o644); os.replace(f+".moi",f)
w("/etc/nas/cau-hinh.json",json.dumps(c,ensure_ascii=False,indent=1)+"\n")
h,_,p=c["immich"].partition(":"); u={**c,"lan":c["lan"][0],"immich":{"host":h,"port":int(p)} if h else None}
[u.pop(x) for x in ("proftpd","nhom0","vung")]; os.makedirs("/usr/local/share/cockpit/nas",exist_ok=True)
w("/usr/local/share/cockpit/nas/cau-hinh.js","window.NAS_CFG = "+json.dumps(u,ensure_ascii=False).replace("<","\\u003c")+";\n")
Y
  install -m 644 "$S"/giao-dien/{index.html,manifest.json,nas.css,nas.js,tep.js,chia-se.js,dong-bo.js,nen.svg} $TRANG/
  if [ ! -s $E/web.pem ]; then
    openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -keyout $E/.k -out $E/.c -days 3650 -subj "/CN=NAS" -addext "subjectAltName=IP:$IP,DNS:$(uname -n),DNS:$(uname -n).local" 2>/dev/null || die "không tạo được chứng chỉ"
    (umask 077; cat $E/.k $E/.c > $E/web.pem); rm -f $E/.k $E/.c; install -m 600 $E/web.pem $E/ftp.pem
  fi
  # ECDSA dang PEM: ProFTPD cua moi dong Linux deu doc duoc, ed25519 thi khong
  [ -s $E/sftp.key ] || ssh-keygen -q -t ecdsa -b 256 -m PEM -N "" -C nas-sftp -f $E/sftp.key; [ -e $E/web.htpasswd ] || : > $E/web.htpasswd
  chown root:"$NH" $E/web.pem $E/web.htpasswd; chmod 640 $E/web.pem $E/web.htpasswd
  install -d -o "$OWNER" -g "$NH" -m 750 /var/lib/nas-web; install -d -o root -g "$NH" -m 750 /var/lib/nas-www; install -d -m 755 /var/lib/nas-www/t /var/lib/nas-www/n; install -m 644 "$S"/may-chu/{nhan.html,nhan.js,nas.css} /var/lib/nas-www/
  st=""; [ "$SYNC" = 0 ] || { k=$(syncthing serve --help 2>&1); for x in --no-browser --no-restart; do grep -q -- "${x#--}" <<< "$k" && st="$st $x"; done; grep -q -- logflags <<< "$k" && st="$st --logflags=0"; }
  for x in "$S"/may-chu/don-vi/*; do k=$(basename "$x")
    case $k in nas-dongbo.service) [ "$SYNC" = 0 ] && continue;; nas-dammay*) [ "$CLOUD" = 0 ] && continue;; nas-nfs-lop.service) [ "$NFS" = 1 ] || continue;; nas-nfs-gan.service) [ "$NFS" = 2 ] || continue; k=nas-nfs-lop.service;; nas-firewall.service) [ "$FW" = 1 ] || continue;; esac
    sed -e "s|@DATA@|$DATA|g;s|@OWNER@|$OWNER|g;s|@NHOM@|$NH|g;s|@ST_CO@|${st# }|g" -e "$([ $SE = 1 ] && echo 's|^#SELINUX#||' || echo '/^#SELINUX#/d')" -e "$([ -n "$LOCK" ] && echo "s|^#KHOA#||;s|@LOCK@|$LOCK|g" || echo '/^#KHOA#/d')" "$x" > $U/$k; chmod 644 $U/$k; done
  [ "$SYNC" = 0 ] || { install -d -o "$OWNER" -g "$NH" -m 700 /var/lib/nas-dongbo; systemctl --global disable syncthing.service >/dev/null 2>&1; }
  [ "$CLOUD" = 0 ] || install -d -o "$OWNER" -g "$NH" -m 700 /var/lib/nas-dammay
  if [ "$NFS" != 0 ]; then
    mkdir -p $U/nfs-server.service.d /etc/exports.d /etc/nfs.conf.d; printf '[Unit]\nRequires=nas-nfs-lop.service\nAfter=nas-nfs-lop.service\n' > $U/nfs-server.service.d/nas.conf
    printf '[nfsd]\nvers3=n\nvers4=y\nudp=n\nthreads=2\ngrace-time=15\nlease-time=15\n[mountd]\nthreads=1\n' > /etc/nfs.conf.d/nas.conf
    [ -e $E/nas.exports ] || : > $E/nas.exports; ln -sfn $E/nas.exports /etc/exports.d/nas.exports
    # May moi chua tung dung NFS thi chua co file nay, mountd cua ban moi se tu thoat
    [ ! -d /var/lib/nfs ] || [ -e /var/lib/nfs/etab ] || { : > /var/lib/nfs/etab; [ $SE = 0 ] || restorecon /var/lib/nfs/etab; }
    systemctl unmask nfs-server.service >/dev/null 2>&1; [ $NANG = 1 ] || systemctl disable nfs-server.service >/dev/null 2>&1
    if modprobe nfsd 2>/dev/null || grep -qw nfsd /proc/filesystems; then touch $E/nfs-duoc; else rm -f $E/nfs-duoc; bao "Nhân Linux của máy không có NFS, phần này sẽ tắt"; fi
  fi
  selinux_dat; systemctl daemon-reload
}

samba(){
  say "3/6. Samba"
  local x=/etc/samba/smb.conf
  [ -e /etc/samba/nas-them.conf ] || echo "# Do trang Quan ly NAS tao." > /etc/samba/nas-them.conf
  if grep -qE '^[[:space:]]*include[[:space:]]*=[[:space:]]*/etc/samba/nas-them.conf' $x 2>/dev/null; then bao "Đã nối từ trước"; return; fi
  mkdir -p $E/goc; cp -a $x $E/goc/smb.conf 2>/dev/null || touch $E/goc/chua-co-smb; [ $PM = apt ] || [ $SMB0 = 1 ] || touch $E/goc/tat-smb
  if [ $SMB0 = 0 ]; then install -m 644 "$S/may-chu/smb.conf" $x; [ $PM = apt ] || sed -i '/panic action/d' $x; systemctl disable --now $NMBU >/dev/null 2>&1; bao "Đặt cấu hình gọn, chỉ SMB2 trở lên, không cho khách vào"; else bao "Giữ nguyên cấu hình Samba đang có, chỉ thêm một dòng ở cuối"; fi
  printf '\n# NAS nhe: thu muc do trang Quan ly NAS chia se\ninclude = /etc/samba/nas-them.conf\n' >> $x
  testparm -s >/dev/null 2>$B/testparm.txt || { cp -a $E/goc/smb.conf $x 2>/dev/null || rm -f $x; die "Samba không nhận cấu hình, đã trả lại như cũ: $(tail -1 $B/testparm.txt)"; }
  systemctl enable -q $SMBU 2>/dev/null
  if [ $SMB0 = 0 ]; then systemctl restart $SMBU; else systemctl is-active -q $SMBU && smbcontrol all reload-config || systemctl start $SMBU; fi
  systemctl is-active -q $SMBU || die "Samba không chạy được"
}

cockpit(){
  say "4/6. Cockpit"
  mkdir -p /etc/cockpit; [ -e /etc/cockpit/cockpit.conf ] || { printf '[WebService]\nLoginTo = false\n\n[Session]\nIdleTimeout = 15\n' > /etc/cockpit/cockpit.conf; touch $E/goc-cockpit; }
  systemctl enable -q --now cockpit.socket || die "không bật được Cockpit"
  local m; m=$(curl -ks -o /dev/null -m 25 -w '%{http_code}' https://127.0.0.1:9090/); [ "$m" = 200 ] && bao "Trang đăng nhập đã mở được" || die "Cockpit không trả lời (mã $m). Có thể cổng 9090 đang bị phần mềm khác dùng."
}

ssh_cong(){ local s; mkdir -p /run/sshd; s=$({ sshd -T 2>/dev/null | awk '/^port /{print $2}'; ss -ltnpH 2>/dev/null | awk '/"sshd"/{sub(/.*:/,"",$4); print $4}'; } | sort -nu | paste -sd,); echo "${s:-22}"; }

tuong_lua_xet(){ # quyet dinh truoc khi cai, de bang tom tat dung
  local r; KHAC=0; command -v ufw >/dev/null && LC_ALL=C ufw status 2>/dev/null | grep -q '^Status: active' && KHAC=1
  if systemctl is-active -q firewalld; then if [ "$FW" = 0 ]; then KHAC=1; else FWD=1; fi; fi
  if [ $FWD = 1 ]; then FW=0; VUNG=$(firewall-cmd --get-zone-of-interface="$(ip -o -4 route show default | sed -n 's/.* dev \([^ ]*\).*/\1/p' | head -n 1)" 2>/dev/null) || VUNG=$(firewall-cmd --get-default-zone 2>/dev/null) || VUNG=$(cu vung); return; fi
  [ -z "$FW" ] || return 0; FW=1
  if [ $KHAC = 1 ]; then FW=0; bao "Máy đang dùng tường lửa riêng (ufw), bộ cài để nguyên. Bạn tự mở cổng 445 và 9090 ở đó."; return; fi
  r=$(ss -tnH state established 2>/dev/null | awk -v p=",$(ssh_cong)," '{l=$3; sub(/.*:/,"",l); if (index(p,","l",")) {x=$4; sub(/:[0-9]+$/,"",x); gsub(/[][]|^::ffff:|%.*/,"",x); print x}}' | python3 -I -c 'import ipaddress,sys
n=[ipaddress.ip_network(x) for x in sys.argv[1].split(",")]+[ipaddress.ip_network(x) for x in ("fe80::/10","fc00::/7","100.64.0.0/10","127.0.0.0/8","::1/128")]
for i in sys.stdin.read().split():
    a=ipaddress.ip_address(i.replace("::ffff:",""))
    if not any(a.version==w.version and a in w for w in n): print(i)' "$LAN")
  [ -z "$r" ] || { FW=0; bao "Có phiên SSH từ ngoài mạng nhà ($(echo $r)). Bộ cài không bật tường lửa để khỏi khoá bạn ở ngoài. Muốn vẫn bật thì thêm --firewall."; }
}

tuong_lua(){
  say "5/6. Tường lửa"
  if [ $FWD = 1 ]; then $H fw-apply >/dev/null || die "firewalld không nhận luật mới"; bao "firewalld (vùng $VUNG): mở SMB (445) và Cockpit (9090) cho mạng nhà. Các luật khác giữ nguyên."; return; fi
  [ "$FW" = 1 ] || { bao "Không cài"; return; }
  [ -e /etc/nas-firewall-them.nft ] || echo "# khong mo them cong nao" > /etc/nas-firewall-them.nft
  if [ $NANG = 1 ] && [ -e /etc/nas-firewall.nft ]; then bao "Giữ nguyên bộ luật đang có"; systemctl is-active -q nas-firewall && systemctl reload nas-firewall; return; fi
  local s t u g=""; s=$(ssh_cong)
  t=$(ss -ltnH | awk '{print $4}' | grep -vE '^(127\.|\[::1\]|\[::ffff:127)' | sed 's/.*://' | sort -nu | grep -vxE "$(echo "$s" | tr , '|')|111|139|445|9090|5355" | paste -sd,)
  u=$(ss -lunH | awk '{print $4}' | grep -vE '^(127\.|\[::1\]|\[fe80)' | sed 's/.*://' | sort -nu | awk '$1<32768' | grep -vxE '68|111|137|138|323|546|5355' | paste -sd,)
  command -v wg >/dev/null && u=$(printf '%s\n' ${u//,/ } $(wg show all listen-port 2>/dev/null | awk '{print $2}') | grep -E '^[0-9]+$' | sort -nu | paste -sd,)
  [ -z "$t" ] || g="    tcp dport { ${t//,/, } } accept"; [ -z "$u" ] || g="$g
    udp dport { ${u//,/, } } accept"
  G2=$g L2=${LAN//,/, } S2=${s//,/, } python3 -I -c 'import os,sys
s=open(sys.argv[1]).read()
for k,v in (("@GIU@",os.environ["G2"] or "    # (khong co)"),("@LAN@",os.environ["L2"]),("@SSH@",os.environ["S2"])): s=s.replace(k,v)
open("/etc/nas-firewall.nft","w").write(s)' "$S/may-chu/nas-firewall.nft"
  nft -c -f /etc/nas-firewall.nft 2>$B/nft.txt || die "luật tường lửa không hợp lệ: $(head -3 $B/nft.txt)"
  systemctl enable -q --now nas-firewall || die "không bật được tường lửa"
  bao "Chỉ mạng nhà và VPN vào được SSH ($s), SMB (445), Cockpit (9090)"; [ -z "$t$u" ] || bao "Giữ nguyên các cổng đang dùng: ${t:+TCP $t} ${u:+UDP $u}"
}

va_ssh(){
  say "6/6. Bản vá tự động và SSH"
  local F=/etc/apt/apt.conf.d/99-nas-tu-va N=/etc/ssh/sshd_config.d/10-nas-ssh.conf K
  if [ -z "$VAK" ]; then bao "Dòng Linux này không có kênh bản vá riêng. Bạn tự cập nhật cả máy theo cách quen dùng."; elif [ "$VA" = 0 ]; then bao "Không bật tự cài bản vá"; elif [ $PM != apt ]; then va_khac; else
    { echo '// NAS nhe: moi ngay tu cai ban va. Khong tu khoi dong lai. Tat: xoa file nay.'; printf 'APT::Periodic::%s "%s";\n' Enable 1 Update-Package-Lists 1 Unattended-Upgrade 1 AutocleanInterval 7
      [ $UU = 1 ] || { [ "$ID" = debian ] && printf '#clear Unattended-Upgrade::Origins-Pattern;\nUnattended-Upgrade::Origins-Pattern {\n  "origin=Debian,codename=${distro_codename},label=Debian-Security";\n  "origin=Debian,codename=${distro_codename}-security,label=Debian-Security";\n};\n'; printf 'Unattended-Upgrade::Automatic-Reboot "false";\n'; }; } > $F
    apt-config dump >/dev/null 2>&1 && bao "Đã bật tự cài bản vá bảo mật mỗi ngày" || { rm -f $F; bao "apt không nhận cấu hình, đã bỏ phần này"; }
  fi
  [ "$KEY" = 1 ] || { bao "SSH: giữ nguyên"; return 0; }
  K=$(getent passwd "${SUDO_USER:-root}" | cut -d: -f6)/.ssh/authorized_keys
  if ! grep -qE '^[^#]*(ssh-|ecdsa-|sk-)' "$K" 2>/dev/null; then bao "SSH: chưa tắt mật khẩu, vì tài khoản ${SUDO_USER:-root} chưa có SSH key nào"; return 0; fi
  mkdir -p /run/sshd /etc/ssh/sshd_config.d; printf '# NAS nhe: chi cho dang nhap SSH bang key. Xoa file nay va nap lai ssh de mo lai mat khau.\nPasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\n' > $N
  if sshd -t && sshd -T | grep -qx 'passwordauthentication no'; then systemctl reload $SSHU 2>/dev/null || systemctl try-restart $SSHU; bao "SSH: chỉ nhận key. Đừng đóng cửa sổ này trước khi thử đăng nhập bằng một cửa sổ khác."; else rm -f $N; bao "SSH: cấu hình không có hiệu lực, đã bỏ"; fi
}

ket(){
  local r=$?; trap - EXIT; [ -z "$TAM" ] || rm -rf "$TAM"; [ $XONG = 1 ] && exit $r; [ -n "$B" ] || exit $r; tha_dv
  if [ $NANG = 1 ]; then [ -d $B/lib ] && { cp -a $B/lib/. $L/; cp -a $B/trang/. $TRANG/; cp -a $B/etc-nas/. $E/; cp -a $B/don-vi/. $U/ 2>/dev/null; systemctl daemon-reload; }; echo "Đã trả lại bản trước. Nhật ký: $B" >&2
  elif [ "$DOI" = 1 ]; then echo "Đang trả máy về như trước khi cài…" >&2; mkdir -p $E; printf '%s\n' $THEM > $E/goi.txt; printf '%s\n' $CHE > $E/che.txt; bash "$S/uninstall.sh" --yes --purge-packages > $B/go.log 2>&1; echo "Xong. Dữ liệu trong $DATA không bị đụng tới. Nhật ký: $B" >&2; fi
  exit 1
}

chinh(){
  DATA=""; OWNER=""; LAN=""; IM=""; LOCK=""; SHARE=""; LP=""; LA=""; SYNC=1; CLOUD=1; NFS=1; FW=""; KEY=0; VA=1; YES=0; B=""; THEM=""; CHE=""; XONG=0; NANG=0; DOI=0; TAM=${NAS_NHE_TAM:-}; KHAC=0; FWD=0; VUNG=""; PM=""; local GOC=("$@")
  while [ $# -gt 0 ]; do case $1 in
    --data|--owner|--lan|--immich|--immich-dir|--immich-share|--link-portainer|--link-adguard) [ $# -ge 2 ] && [[ $2 != --* ]] || die "thiếu giá trị sau $1"
      case $1 in --data) DATA=$2;; --owner) OWNER=$2;; --lan) LAN=$2;; --immich) IM=$2;; --immich-dir) LOCK=$2;; --immich-share) SHARE=$2;; --link-portainer) LP=$2;; --link-adguard) LA=$2;; esac; shift;;
    --no-sync) SYNC=0;; --sync) SYNC=2;; --no-cloud) CLOUD=0;; --cloud) CLOUD=2;; --no-nfs) NFS=0;; --firewall) FW=1;; --no-firewall) FW=0;; --ssh-key-only) KEY=1;; --no-auto-update) VA=0;; --yes|-y) YES=1;; --help|-h) giup; exit 0;;
    *) die "không có tuỳ chọn $1. Xem: sudo ./install.sh --help";; esac; shift; done
  S=$(cd "$(dirname "${BASH_SOURCE[0]:-/khong-co}")" 2>/dev/null && pwd); [ "$(id -u)" = 0 ] || die "cần chạy bằng sudo"
  if [ ! -f "$S/may-chu/nas_helper.py" ]; then      # chay kieu curl | bash: tai ca bo ve roi chay lai
    TAM=$(mktemp -d /root/nas-nhe.XXXXXX); echo "Đang tải bộ cài từ github.com/$REPO"
    { command -v curl >/dev/null && curl -fsSL "https://github.com/$REPO/archive/refs/heads/$NHANH.tar.gz" || wget -qO- "https://github.com/$REPO/archive/refs/heads/$NHANH.tar.gz"; } | tar -xz -C "$TAM" --strip-components=1 || { rm -rf "$TAM"; die "không tải được bộ cài"; }
    NAS_NHE_TAM=$TAM exec bash "$TAM/install.sh" "${GOC[@]}"
  fi
  . "$S/may-chu/he-dieu-hanh.sh"; trap ket EXIT
  chuan_bi; [ "$YES" = 1 ] || { : < /dev/tty; } 2>/dev/null || YES=1; mac_dinh; echo "NAS nhẹ trên ${PRETTY_NAME:-Linux}$([ $NANG = 1 ] && echo ': cập nhật bản đang có')"
  chon; chu; tuong_lua_xet; tom_tat
  B=/root/nas-nhe-sao-luu-$(date +%Y%m%d-%H%M%S); mkdir -m 700 "$B"; cp -a /etc/fstab "$B/"; cp -a /etc/samba "$B/samba" 2>/dev/null
  [ $NANG = 0 ] || { cp -a $L $B/lib; cp -a $TRANG $B/trang; cp -a $E $B/etc-nas; mkdir $B/don-vi; cp -a $U/nas-* $B/don-vi/; }
  DOI=1; goi; dat; samba; cockpit; tuong_lua; va_ssh
  $H state > /dev/null || die "bộ quản lý không chạy được"
  if [ $NANG = 0 ]; then printf '%s\n' $THEM > $E/goi.txt; printf '%s\n' $CHE > $E/che.txt; else printf '%s\n' $THEM >> $E/goi.txt; for x in nas-web nas-ftp nas-dongbo; do systemctl try-restart $x 2>/dev/null; done; fi
  XONG=1; echo; echo "ĐÃ CÀI XONG"; bao "Mở https://$IP:9090/nas và đăng nhập bằng tài khoản Linux của máy."; bao "Trình duyệt sẽ cảnh báo chứng chỉ tự ký, bấm tiếp tục."; bao "Mọi cách chia sẻ và đồng bộ đang tắt. Bật trong ứng dụng Chia sẻ và Đồng bộ."; bao "Bản sao cấu hình cũ: $B"; bao "Gỡ bỏ: sudo $L/go-bo.sh"
}
chinh "$@"
