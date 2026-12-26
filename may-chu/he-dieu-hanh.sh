# shellcheck shell=bash
# Khac biet giua cac dong Linux khong dung apt: Fedora, ho Red Hat (dnf), openSUSE (zypper), Arch (pacman).
# install.sh nap file nay. Phan apt (Debian, Ubuntu) nam ngay trong install.sh.

nhan_he(){ # -> PM SMBU NMBU SSHU KN
  . /etc/os-release
  local x
  for x in apt-get:apt dnf:dnf zypper:zypper pacman:pacman; do command -v ${x%%:*} >/dev/null && { PM=${x##*:}; break; }; done
  case " $ID ${ID_LIKE:-} " in *" debian "*|*" ubuntu "*) x=apt;; *" fedora "*|*" rhel "*|*" centos "*) x=dnf;; *suse*) x=zypper;; *" arch "*) x=pacman;; *) x=;; esac
  [ -n "$x" ] && [ "$x" = "$PM" ] || die "chưa hỗ trợ ${PRETTY_NAME:-$ID}. Bộ cài chạy trên họ Debian, Fedora, Red Hat, openSUSE và Arch. Máy chưa bị thay đổi gì."
  # Ban he thong chi doc (Silverblue, CoreOS, MicroOS, SteamOS): khong cai goi theo cach thuong duoc
  [ ! -e /run/ostree-booted ] && ! findmnt -nro OPTIONS -T /usr | tr , '\n' | grep -qx ro || die "${PRETTY_NAME:-$ID} là bản có hệ thống chỉ đọc nên chưa hỗ trợ. Hãy dùng bản thường, ví dụ Fedora Server hoặc openSUSE Leap."
  SMBU=smb; NMBU=nmb; SSHU=sshd; [ $PM = apt ] && { SMBU=smbd; NMBU=nmbd; SSHU=ssh; }
  KN=nobody; getent group nogroup >/dev/null && KN=nogroup
  EL=0; [ $PM = dnf ] && [ "$ID" != fedora ] && EL=1
  SE=0; command -v selinuxenabled >/dev/null && selinuxenabled && SE=1
  # Dong cuon chieu khong co kenh ban va rieng, tu cap nhat ca he thong luc khong ai trong coi la khong an toan
  VAK=$PM; case $PM:$ID in pacman:*|zypper:*tumbleweed*|zypper:*slowroll*|dnf:centos) VAK="";; esac
}

da_cai(){ case $PM in apt) dpkg-query -W -f='${db:Status-Status}' "$1" 2>/dev/null | grep -qx installed;; pacman) pacman -Qq "$1" >/dev/null 2>&1;; *) rpm -q --quiet "$1";; esac; }
co_goi(){ case $PM in dnf) dnf -q repoquery "$1" 2>/dev/null | grep -q .;; zypper) zypper -n -q search -x -t package "$1" >/dev/null 2>&1;; pacman) pacman -Si "$1" >/dev/null 2>&1;; esac; }
moi_goi(){ case $PM in pacman) pacman -Qq;; *) rpm -qa --qf '%{NAME}\n';; esac | sort -u; }
cai_goi(){ case $PM in
    dnf) dnf -y --setopt=install_weak_deps=False install "$@";;
    zypper) zypper -n install --no-recommends --auto-agree-with-licenses "$@";;
    pacman) pacman -S --needed --noconfirm "$@";; esac >> "$B/goi.log" 2>&1; }

goi_khac(){ # ban cua ham goi() cho cac may khong dung apt
  say "1/6. Cài gói từ kho của máy"
  local truoc x P T NFSG=nfs-utils; truoc=$(moi_goi); UU=0; SMB0=0; da_cai samba && [ -s /etc/samba/smb.conf ] && SMB0=1
  if [ $EL = 1 ] && ! dnf -q repolist 2>/dev/null | grep -qi '^epel'; then
    cai_goi epel-release || die "chưa bật được kho EPEL. Hãy bật theo https://docs.fedoraproject.org/en-US/epel/ rồi chạy lại."
    ! command -v crb >/dev/null || crb enable >> "$B/goi.log" 2>&1; bao "Đã bật kho EPEL"; fi
  case $PM in
    dnf) dnf -q makecache > "$B/kho.log" 2>&1 || bao "Có nguồn cập nhật báo lỗi, vẫn thử tiếp (xem $B/kho.log)"
      P="cockpit samba nftables lighttpd lighttpd-mod_webdav lighttpd-mod_openssl openssl qrencode openssh-server policycoreutils";;
    zypper) zypper -n refresh > "$B/kho.log" 2>&1 || bao "Có nguồn cập nhật báo lỗi, vẫn thử tiếp (xem $B/kho.log)"
      NFSG=nfs-kernel-server; P="cockpit samba nftables lighttpd lighttpd-mod_webdav openssl qrencode openssh"; [ $SE = 0 ] || P="$P policycoreutils";;
    pacman) P="cockpit samba nftables lighttpd openssl qrencode openssh"; pacman -Si samba >/dev/null 2>&1 || die "máy chưa có danh sách gói. Hãy chạy: sudo pacman -Syu, khởi động lại rồi cài tiếp.";;
  esac
  command -v curl >/dev/null || P="$P curl"
  if [ "$NFS" = 1 ] && [ $NANG = 0 ] && { systemctl is-active -q nfs-server || grep -qsE '^[^#[:space:]]' /etc/exports; }; then NFS=0; bao "Máy đã dùng NFS riêng, để nguyên và không cài phần NFS"; fi
  # Phan nao kho khong co thi bo rieng phan do, cac phan khac van cai
  them(){ if da_cai "$1" || co_goi "$1"; then P="$P $1"; else return 1; fi; }
  them proftpd; for x in lighttpd-mod_openssl cockpit-ws-selinux; do [ $PM = pacman ] || case " $P " in *" $x "*) ;; *) co_goi $x && P="$P $x";; esac; done
  [ "$NFS" = 0 ] || { P="$P $NFSG"; them bindfs; }
  [ "$SYNC" = 0 ] || them syncthing || { SYNC=0; bao "Kho của máy không có Syncthing nên bỏ phần đồng bộ thiết bị"; }
  [ "$CLOUD" = 0 ] || them rclone || { CLOUD=0; bao "Kho của máy không có rclone nên bỏ phần đám mây"; }
  [ -z "$VAK" ] && VA=0
  # Goi da co san thi bo qua: co the no den tu nguon khac (AUR, COPR) nen kho cua may khong biet
  T=""; for x in $P; do da_cai "$x" || T="$T $x"; done
  [ -z "$T" ] || cai_goi $T || { grep -iE "error|fail|nothing provides|conflict|not found|404" "$B/goi.log" | tail -12; tail -8 "$B/goi.log"
    [ $PM = pacman ] && die "chưa cài đủ gói. Trên Arch thường là do máy chưa cập nhật: chạy sudo pacman -Syu, khởi động lại rồi cài tiếp."; die "chưa cài đủ gói"; }
  # Nhan Linux va khoa kho goi co the bi keo theo: khong ghi vao danh sach se go
  THEM=$(comm -13 <(echo "$truoc") <(moi_goi) | grep -vE '^(kernel|linux|gpg-pubkey)' | tr '\n' ' '); CHE=""
  # NFS o day chi dung ban 4, khong can rpcbind mo cong 111
  case " $THEM " in *" rpcbind "*) CHE="rpcbind.socket rpcbind"; for x in $CHE; do systemctl mask --now $x >/dev/null 2>&1; done;; esac
  command -v proftpd >/dev/null || { [ $PM = pacman ] && bao "Kho chính của Arch không có ProFTPD, nên FTP và SFTP để trống. Muốn dùng thì cài gói proftpd từ AUR, trang quản lý tự nhận." || bao "Kho của máy không có ProFTPD nên chưa dùng được FTP và SFTP"; }
  if [ "$NFS" = 1 ] && ! command -v bindfs >/dev/null; then case $FS in ext4|xfs|btrfs|f2fs) NFS=2;; *) NFS=0; bao "Ổ $FS cần bindfs mới chia sẻ được qua NFS, mà kho không có, nên bỏ phần NFS";; esac; fi
  bao "Gói mới: ${THEM:-không có}"
}

# SELinux: chi noi dung phan can thiet. Dich vu cua NAS da bi nhot bang hop cach ly cua systemd.
selinux_dat(){
  [ $SE = 1 ] || return 0
  local x=samba_export_all_rw
  restorecon -RF $L $E $TRANG $U /var/lib/nas-www /var/lib/nas-web /etc/samba 2>/dev/null; chcon -t bin_t $H $L/go-bo.sh 2>/dev/null
  semodule -i "$S/may-chu/nas-nhe.cil" 2>$B/selinux.txt || die "SELinux không nhận chính sách của NAS: $(tail -1 $B/selinux.txt)"; touch $E/semodule
  if [ "$(getsebool $x 2>/dev/null)" = "$x --> off" ]; then setsebool -P $x on || die "SELinux không cho Samba mở thư mục dữ liệu"; echo $x >> $E/sebool.txt; bao "SELinux: cho Samba đọc ghi thư mục dữ liệu ($x)"; fi
}

va_khac(){ # tu cai ban va moi ngay cho dnf va zypper
  local l t
  for t in dnf-automatic dnf-automatic-install dnf5-automatic; do systemctl is-enabled -q $t.timer 2>/dev/null && { bao "Máy đã tự cập nhật bằng $t, để nguyên"; return; }; done
  case $VAK in dnf) l="/usr/bin/dnf -y upgrade --security";; zypper) l="/usr/bin/zypper --non-interactive patch --category security";; esac
  # 100-103: zypper bao con ban va hoac can khoi dong lai, khong phai loi
  printf '[Unit]\nDescription=NAS nhe: tu cai ban va bao mat\nWants=network-online.target\nAfter=network-online.target\n[Service]\nType=oneshot\nExecStart=%s\nSuccessExitStatus=100 101 102 103\nNice=15\nIOSchedulingClass=idle\n' "$l" > $U/nas-tu-va.service
  printf '[Unit]\nDescription=NAS nhe: tu cai ban va bao mat moi ngay\n[Timer]\nOnCalendar=*-*-* 04:00\nRandomizedDelaySec=1h\nPersistent=true\n[Install]\nWantedBy=timers.target\n' > $U/nas-tu-va.timer
  systemctl daemon-reload; systemctl enable -q --now nas-tu-va.timer && bao "Đã bật tự cài bản vá bảo mật mỗi ngày"
}
