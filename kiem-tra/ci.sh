#!/bin/bash
# Cai, thu that, cai lai (nang cap), thu cai loi, go bo. Chi chay tren may thu cua GitHub Actions.
set -u -o pipefail; export DEBIAN_FRONTEND=noninteractive; S=$(cd "$(dirname "$0")/.." && pwd); D=/srv/nas-thu
b(){ echo; echo "######## $*"; }; loi(){ echo "HONG: $*"; journalctl -u 'nas-*' -u smbd -u cockpit --no-pager -n 60 2>/dev/null; tail -150 /root/nas-nhe-sao-luu-*/apt.log 2>/dev/null; exit 1; }
b "Chuan bi: thu muc anh Immich gia, tuong lua cu tat"
mkdir -p $D/immich_data/library; echo anh > $D/immich_data/library/a.jpg; echo x > $D/immich_data/library/.immich; systemctl is-active -q ufw && ufw disable >/dev/null 2>&1
dpkg -l | awk '/^ii/{print $2}' | sort > /root/goi-truoc; ss -ltnH | awk '{print $4}' | sort -u > /root/cong-truoc
b "Cai lan dau"; bash "$S/install.sh" --yes --data $D --immich-dir immich_data --immich 10.255.255.1 --firewall || loi "cai lan dau"
systemctl --failed --no-legend; ss -ltnpH | awk '{print $4,$6}' | sort -u; cat /etc/nas-firewall.nft | sed -n 25,40p; apt-get install -y -q --no-install-recommends smbclient > /dev/null 2>&1
b "Thu that"; bash "$S/kiem-tra/thu-that.sh" || loi "thu that"
b "Cai lai phai giu cau hinh"; printf 'mat-khau-thu-1\n' | /usr/local/lib/nas/nas-helper acct-add khach >/dev/null; /usr/local/lib/nas/nas-helper smb-set Giu Chia-se 1 >/dev/null; A=$(md5sum /etc/nas/{cau-hinh.json,chia-se.json,web.pem,sftp.key,web.htpasswd} /etc/samba/*.conf /etc/nas-firewall*.nft)
bash "$S/install.sh" --yes || loi "cai lai"; [ "$A" = "$(md5sum /etc/nas/{cau-hinh.json,chia-se.json,web.pem,sftp.key,web.htpasswd} /etc/samba/*.conf /etc/nas-firewall*.nft)" ] && echo "DAT giu nguyen" || loi "cau hinh bi doi khi cai lai"
b "Go bo"; echo giu > $D/Chia-se/giu.txt; bash /usr/local/lib/nas/go-bo.sh --yes --purge-packages || loi "go bo"
[ "$(cat $D/Chia-se/giu.txt $D/immich_data/library/a.jpg)" = $'giu\nanh' ] || loi "mat du lieu"; for x in /etc/nas /usr/local/lib/nas /usr/local/share/cockpit/nas /etc/nas-firewall.nft /var/lib/nas-www; do [ -e $x ] && loi "con $x"; done
ls /etc/systemd/system | grep nas- && loi "con dich vu"; getent passwd khach && loi "con tai khoan"; nft list table inet nas_fw >/dev/null 2>&1 && loi "con tuong lua"
b "Goi con lai sau khi go"; dpkg -l | awk '/^ii/{print $2}' | sort | comm -13 /root/goi-truoc - ; echo "(het)"
b "Cai hong giua chung phai tu tra lai"; mkdir /tmp/hong; cp -a "$S/." /tmp/hong/; echo 'raise SystemExit("hong gia")' > /tmp/hong/may-chu/nas_helper.py
bash /tmp/hong/install.sh --yes --data $D --no-sync --no-cloud --no-nfs --no-firewall && loi "phai bao loi"; for x in /etc/nas /usr/local/lib/nas /usr/local/share/cockpit/nas; do [ -e $x ] && loi "chua tra lai: $x"; done; [ "$(cat $D/Chia-se/giu.txt)" = giu ] || loi "mat du lieu"
b "May da co san Samba va web rieng: phai giu nguyen"
apt-get install -y -q --no-install-recommends samba lighttpd >/dev/null 2>&1; mkdir -p /srv/cu; printf '[global]\n  workgroup = NHACU\n  map to guest = bad user\n[cu]\n  path = /srv/cu\n  guest ok = yes\n' > /etc/samba/smb.conf; systemctl restart smbd lighttpd; A=$(md5sum < /etc/samba/smb.conf)
bash "$S/install.sh" --yes --data $D --no-sync --no-cloud --no-nfs --firewall || loi "cai tren may co san dich vu"
[ "$(head -6 /etc/samba/smb.conf | md5sum)" = "$A" ] || loi "smb.conf cu bi sua"; /usr/local/lib/nas/nas-helper smb-set Moi Chia-se 1 >/dev/null || loi "khong them duoc share"; k=$(testparm -s 2>/dev/null); grep -q '^\[cu\]' <<< "$k" && grep -q '^\[Moi\]' <<< "$k" && grep -q NHACU <<< "$k" || loi "thieu share cu hoac moi"
/usr/local/lib/nas/nas-helper smb-set cu Chia-se 1 >/dev/null 2>&1 && loi "phai chan trung ten share cu"
systemctl is-active -q lighttpd || loi "web cu bi dung"; sed -n '/cong giu nguyen/,/9090/p' /etc/nas-firewall.nft | grep -qw 80 || loi "cong 80 cu bi chan"
bash /usr/local/lib/nas/go-bo.sh --yes --purge-packages || loi "go bo lan 2"; [ "$(md5sum < /etc/samba/smb.conf)" = "$A" ] || loi "smb.conf khong tro ve nhu cu"
systemctl is-active -q lighttpd && systemctl is-active -q smbd || loi "go bo lam dung dich vu cu"; echo "DAT giu nguyen dich vu co san"
echo; echo "TAT CA DEU DAT"
