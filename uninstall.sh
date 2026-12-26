#!/bin/bash
# Go NAS nhe. Khong xoa du lieu, khong xoa Thung rac, khong doi lai cau hinh SSH.
set -u -o pipefail
export LC_ALL=C.UTF-8 DEBIAN_FRONTEND=noninteractive PATH=/usr/sbin:/usr/bin:/sbin:/bin
E=/etc/nas; U=/etc/systemd/system; YES=0; GOI=0
for x in "$@"; do case $x in --yes|-y) YES=1;; --purge-packages) GOI=1;; --help|-h) echo "sudo ./uninstall.sh [--purge-packages] [--yes]"; echo "  --purge-packages  gỡ luôn các gói mà bộ cài đã thêm"; exit 0;; *) echo "Không có tuỳ chọn $x"; exit 1;; esac; done
[ "$(id -u)" = 0 ] || { echo "Cần chạy bằng sudo"; exit 1; }
[ -d $E ] || { echo "Máy này chưa cài NAS nhẹ"; exit 1; }
[ $YES = 1 ] || { read -r -p "Gỡ NAS nhẹ? Dữ liệu được giữ nguyên, các cách chia sẻ sẽ ngừng. (c/k) [k]: " a < /dev/tty; case $a in [cCyY]*) ;; *) exit 1;; esac; }
lay(){ python3 -I -c 'import json,sys;print(json.load(open("/etc/nas/cau-hinh.json",encoding="utf-8")).get(sys.argv[1],""))' "$1" 2>/dev/null; }
DATA=$(lay data)
SMBU=$(lay smb); SMBU=${SMBU:-smbd}; for x in apt-get dnf zypper pacman; do command -v $x >/dev/null && { PM=$x; break; }; done
echo "== Dừng dịch vụ"
for t in $U/nas-dammay-*.timer; do [ -e "$t" ] && systemctl disable --now "$(basename "$t")" 2>/dev/null; rm -f "$t"; done
systemctl stop 'nas-dammay*' nas-chep nas-dangnhap 2>/dev/null
for x in nas-link.timer nas-web nas-ftp nas-dongbo; do systemctl disable --now $x 2>/dev/null; done
if [ -e $U/nas-nfs-lop.service ]; then systemctl disable --now nfs-server nas-nfs-lop 2>/dev/null; rm -f /etc/exports.d/nas.exports /etc/nfs.conf.d/nas.conf $U/nfs-server.service.d/nas.conf; rmdir $U/nfs-server.service.d 2>/dev/null; fi
for m in /run/nas-usb/*; do mountpoint -q "$m" 2>/dev/null && umount "$m"; done
[ -e $U/nas-firewall.service ] && { systemctl disable --now nas-firewall 2>/dev/null; nft delete table inet nas_fw 2>/dev/null; }
if [ -s $E/firewalld.txt ]; then while IFS=$'\t' read -r z l; do for x in "" --permanent; do firewall-cmd $x --zone="$z" --remove-rich-rule="$l" >/dev/null 2>&1; done; done < $E/firewalld.txt; fi
systemctl disable --now nas-tu-va.timer 2>/dev/null; rm -f $U/nas-tu-va.{service,timer}
rm -f $U/{nas-web,nas-ftp,nas-link,nas-nfs-lop,nas-dongbo,nas-firewall,nas-dammay@,nas-dammay-ve@}.service $U/nas-link.timer /etc/nas-firewall.nft /etc/nas-firewall-them.nft; systemctl daemon-reload; systemctl reset-failed 'nas-*' 2>/dev/null; rm -rf /run/nas-ftp

go_goi(){ case $PM in apt-get) apt-get purge -y -q "$@";; dnf) dnf -y --setopt=clean_requirements_on_remove=False remove "$@";; zypper) zypper -n remove "$@";; pacman) pacman -R --noconfirm "$@";; esac; }
echo "== Tài khoản chia sẻ và Samba"
for a in $(getent group nas-chiase | cut -d: -f4 | tr , ' '); do      # chi xoa tai khoan do trang nay tao: khong dang nhap duoc
  [ "$(getent passwd "$a" | cut -d: -f6,7)" = /nonexistent:/usr/sbin/nologin ] && { smbpasswd -x "$a" >/dev/null 2>&1; userdel "$a" 2>/dev/null; echo "  Đã xoá tài khoản chia sẻ $a"; }; done
getent group nas-chiase >/dev/null && groupdel nas-chiase
if grep -q 'include = /etc/samba/nas-them.conf' /etc/samba/smb.conf 2>/dev/null; then
  if grep -q '^# Do bo cai NAS nhe tao' /etc/samba/smb.conf && [ -e $E/goc/smb.conf ]; then cp -a /etc/samba/smb.conf /etc/samba/smb.conf.nas-nhe; cp -a $E/goc/smb.conf /etc/samba/smb.conf; echo "  Trả lại smb.conf gốc, bản đang dùng lưu ở smb.conf.nas-nhe"
  else sed -i -e '/^$/{' -e '$!N' -e '/^\n# NAS nhe: thu muc do trang Quan ly NAS chia se$/d' -e 'P;D' -e '}' /etc/samba/smb.conf; sed -i '/^# NAS nhe: thu muc do trang Quan ly NAS chia se$/d;\#^include = /etc/samba/nas-them.conf$#d' /etc/samba/smb.conf; fi
fi
rm -f /etc/samba/nas-them.conf; [ ! -e $E/goc/chua-co-smb ] || ! grep -q '^# Do bo cai NAS nhe tao' /etc/samba/smb.conf 2>/dev/null || mv /etc/samba/smb.conf /etc/samba/smb.conf.nas-nhe
if [ -e $E/goc/tat-smb ]; then systemctl disable --now "$SMBU" 2>/dev/null; else systemctl is-active -q "$SMBU" && smbcontrol all reload-config 2>/dev/null; fi
[ ! -e $E/semodule ] || semodule -r nas-nhe 2>/dev/null
for x in $(cat $E/sebool.txt 2>/dev/null); do setsebool -P "$x" off 2>/dev/null; done

echo "== Trang quản lý và cấu hình"
CHE=$(cat $E/che.txt 2>/dev/null); THEM=$(cat $E/goi.txt 2>/dev/null)
[ -e $E/goc-cockpit ] && rm -f /etc/cockpit/cockpit.conf
rm -rf /usr/local/share/cockpit/nas /usr/local/lib/nas /var/lib/nas-web /var/lib/nas-www /var/lib/nas-dongbo /var/lib/nas-dammay /run/nas /etc/nas; rm -f /etc/apt/apt.conf.d/99-nas-tu-va
if [ -n "$DATA" ] && [ -d "$DATA" ]; then rm -rf "$DATA/.nas-tam"; rmdir "$DATA/Chia-se" "$DATA/.nas-thung-rac" 2>/dev/null; fi
if [ $GOI = 1 ] && [ -n "$THEM" ]; then echo "== Gỡ gói đã thêm"; systemctl stop cockpit.socket cockpit 2>/dev/null; go_goi $THEM > /var/log/nas-nhe-go.log 2>&1 && echo "  Xong" || echo "  Có gói chưa gỡ được, xem /var/log/nas-nhe-go.log"; fi
for x in $CHE; do systemctl unmask $x >/dev/null 2>&1; done; systemctl daemon-reload
echo; echo "Đã gỡ NAS nhẹ. Dữ liệu trong ${DATA:-thư mục dữ liệu} còn nguyên."
[ $GOI = 1 ] || echo "Cockpit và Samba vẫn còn trên máy. Muốn gỡ các gói đã thêm, lần sau dùng --purge-packages."
[ -e /etc/ssh/sshd_config.d/10-nas-ssh.conf ] && echo "SSH vẫn chỉ nhận key. Muốn mở lại mật khẩu: xoá /etc/ssh/sshd_config.d/10-nas-ssh.conf rồi nạp lại dịch vụ ssh."
exit 0
