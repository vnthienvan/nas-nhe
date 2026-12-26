#!/bin/bash
# Thu that moi chuc nang tren may DA CAI, bang tai khoan va file tam, xong thi don sach.
# Chay: sudo kiem-tra/thu-that.sh      Khong chay khi dang bat chia se, vi phep thu se tat bat cac dich vu.
set -u -o pipefail
export LC_ALL=C.UTF-8 PATH=/usr/sbin:/usr/bin:/sbin:/bin
[ "$(id -u)" = 0 ] || { echo "Can chay bang sudo"; exit 1; }
L=/usr/local/lib/nas; H=$L/nas-helper; U=/etc/systemd/system; TK=thu-cai-dat; LOI=0
lay(){ python3 -I -c 'import json,sys;print(json.load(open("/etc/nas/cau-hinh.json"))[sys.argv[1]])' "$1"; }
DATA=$(lay data) || { echo "Chua cai NAS nhe"; exit 1; }; OWNER=$(lay owner); LOCK=$(lay lock); NHOM=$(id -gn "$OWNER"); FWM=$(lay firewall)
j(){ python3 -I -c "import json,sys; s=sys.stdin.read().strip(); d=json.loads(s if s[:2]=='{\n' else s.splitlines()[-1]); print(eval(sys.argv[1],{'d':d,'any':any}))" "$1"; }
$H state | j "d['dav'] or any(d['ftp'].values()) or d['nfs']['on'] or bool(d['links'])" | grep -q False || { echo "Dang co cach chia se bat, khong thu"; exit 1; }
say(){ echo; echo "== $*"; }; dat(){ echo "  DAT   $1"; }; hong(){ echo "  HONG  $1"; LOI=$((LOI+1)); }
kt(){ if [ "$2" = "$3" ]; then dat "$1"; else hong "$1 (duoc: ${2:0:200})"; fi; }
cho(){ local n=$1; shift; for _ in $(seq $((n*2))); do "$@" >/dev/null 2>&1 && return 0; sleep .5; done; return 1; }
ram(){ systemctl is-active -q "$1" || { echo "  RAM $1: khong chay"; return 0; }; echo "  RAM $1: $(awk '/^(anon|shmem) /{s+=$2}END{print int(s/1048576)}' "/sys/fs/cgroup$(systemctl show -p ControlGroup --value "$1")/memory.stat" 2>/dev/null) MB"; }
cong(){ if [ "$FWM" = firewalld ]; then a=$(firewall-cmd --zone="$(lay vung)" --list-rich-rules | grep -c "port=\"$1\""); b=$(firewall-cmd --permanent --zone="$(lay vung)" --list-rich-rules | grep -c "port=\"$1\""); [ "$a" = "$b" ] && echo "$a" || echo "lech $a $b"; elif [ "$FWM" = nas ]; then nft list set inet nas_fw tcp_them | grep -cw "$1"; else echo "${2:-0}"; fi; }
T="$DATA/Chia-se/.thu-cai"; W=$(mktemp -d /run/thu.XXXX); VB=/var/lib/nas-thu-b; PB=""; F=""; A=""; V=""; K=""; K2=""; XB="$DATA/.thu-dong-bo"; VE="$DATA/.thu-ve"
don(){ trap - EXIT; umount -f /run/thu-nfs /run/thu-smb 2>/dev/null; rmdir /run/thu-nfs /run/thu-smb 2>/dev/null; [ -z "$PB" ] || kill "$PB" 2>/dev/null; pkill -f -- "--home=$VB/h" 2>/dev/null; $H acct-del $TK >/dev/null 2>&1; rm -rf "$VB" "$T" "$XB" "$VE" "$W"; }
trap don EXIT
hh(){ $H "$@" > "$W/ra" 2> "$W/loi" || { hong "lenh $1: $(cat "$W/loi")"; return 1; }; }
[ ! -e "$T" ] || { echo "Con thu muc thu cu $T"; exit 1; }
install -d -o "$OWNER" -g "$NHOM" "$T" "$XB"; head -c 2000000 /dev/urandom > "$W/f"; echo "xin chào" > "$T/a.txt"; cp "$W/f" "$T/b.bin"; M=$(openssl rand -hex 12); C="curl -sk -m 20"; X="$TK:$M"
[ -z "$LOCK" ] || IM0=$(find "$DATA/$LOCK" -printf '%p %s %T@ %u\n' | sort | md5sum)

say "Bo quan ly file"
hh mkdir Chia-se/.thu-cai "Mới"; kt "muc moi thuoc $OWNER" "$(stat -c %U "$T/Mới")" "$OWNER"
$H put "Chia-se/.thu-cai/Mới" len.bin 2000000 < "$W/f" > /dev/null; kt "tai len giong het" "$(md5sum < "$T/Mới/len.bin")" "$(md5sum < "$W/f")"; kt "file tai len thuoc $OWNER" "$(stat -c %U "$T/Mới/len.bin")" "$OWNER"
if ln -s /etc/shadow "$T/Mới/trom" 2>/dev/null; then hh copy Chia-se/.thu-cai/Mới Chia-se/.thu-cai/a.txt; mkdir "$T/noi"; hh copy Chia-se/.thu-cai/noi Chia-se/.thu-cai/Mới
  kt "khong chep theo lien ket tat" "$(ls -A "$T/noi/Mới" | tr '\n' ' ')" "a.txt len.bin "; kt "khong tai duoc qua lien ket tat" "$($H zip Chia-se/.thu-cai/Mới | python3 -I -c 'import io,sys,zipfile; print("trom" in str(zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())).namelist()))')" False; $H text Chia-se/.thu-cai/Mới/trom >/dev/null 2>&1 && hong "doc duoc qua lien ket tat" || dat "khong doc qua lien ket tat"; fi
[ -z "$LOCK" ] || { $H mkdir "$LOCK" x >/dev/null 2>&1 && hong "phai khoa $LOCK" || dat "khoa thu muc anh Immich"; $H link-add t "$LOCK" 1 >/dev/null 2>&1 && hong "phai chan chia se $LOCK" || dat "khong chia se duoc anh Immich"; }

say "Tai khoan, SMB"
echo "$M" | $H acct-add $TK > /dev/null 2>"$W/loi" && dat "tao tai khoan chia se" || hong "tao tai khoan: $(cat "$W/loi")"
hh smb-set ThuCaiDat Chia-se/.thu-cai 0; kt "Samba nhan thu muc moi" "$(testparm -s --section-name=ThuCaiDat 2>/dev/null | grep -c 'valid users = +nas-chiase')" 1; sleep 1
if command -v smbclient >/dev/null; then S="smbclient //127.0.0.1/ThuCaiDat -m SMB3"; $S -U "$TK%$M" -c "get a.txt $W/smb.txt; put $W/f smb.bin" >"$W/smb" 2>&1; kt "SMB doc" "$(cat "$W/smb.txt" 2>&1)" "xin chào"; kt "SMB ghi" "$(md5sum < "$T/smb.bin" 2>&1)" "$(md5sum < "$W/f")"; kt "file SMB thuoc $OWNER" "$(stat -c %U "$T/smb.bin" 2>&1)" "$OWNER"
  $S -N -c ls >/dev/null 2>&1 && hong "khach vao duoc SMB" || dat "khach khong vao duoc SMB"; $S -U "$TK%sai" -c ls >/dev/null 2>&1 && hong "sai mat khau van vao" || dat "sai mat khau thi chan"; else echo "  BO QUA thu SMB: may khong co smbclient"; fi
hh smb-del ThuCaiDat

say "WebDAV va link"
D=https://127.0.0.1:8443; hh dav 1; cho 10 $C -o /dev/null $D/dav/; kt "WebDAV can dang nhap" "$($C -o /dev/null -w '%{http_code}' $D/dav/)" 401; kt "tuong lua mo 8443" "$(cong 8443 1)" 1
$C -u "$X" -T "$W/f" $D/dav/.thu-cai/web.bin >/dev/null; kt "WebDAV ghi, doc" "$($C -u "$X" $D/dav/.thu-cai/web.bin | md5sum)" "$(md5sum < "$W/f")"
[ -z "$LOCK" ] || kt "web khong thay anh Immich" "$(nsenter -t "$(systemctl show -p MainPID --value nas-web)" -m runuser -u "$OWNER" -- ls "$DATA/$LOCK" 2>/dev/null | wc -l)" 0
hh link-add t Chia-se/.thu-cai/a.txt 1 && K=$(j "d['ok']" < "$W/ra"); sleep 1; kt "link tai" "$($C "$D/t/$K/a.txt")" "xin chào"; hh link-add n Chia-se/.thu-cai 1 && K2=$(j "d['ok']" < "$W/ra"); sleep 1; $C -T "$W/f" "$D/n/$K2/gui.bin" >/dev/null; kt "link nhan file" "$(md5sum < "$T/gui.bin" 2>&1)" "$(md5sum < "$W/f")"
kt "ngoai link thi chan" "$($C -o /dev/null -w '%{http_code}' $D/t/aaaaaaaaaaaaaaaaaaaaaa/a.txt) $($C -o /dev/null -w '%{http_code}' $D/)" "404 403"; ram nas-web
hh link-del "$K"; hh link-del "$K2"; hh dav 0; kt "tat het thi web dung" "$(systemctl is-active nas-web) $(cong 8443)" "inactive 0"

say "FTPS, SFTP"
if command -v proftpd >/dev/null; then
hh proto ftps 1; hh proto sftp 1; cho 10 $C -u "$X" sftp://127.0.0.1:2222/
kt "FTPS doc" "$($C --ssl-reqd -u "$X" ftp://127.0.0.1/.thu-cai/a.txt)" "xin chào"; $C --ssl-reqd -u "$X" -T "$W/f" ftp://127.0.0.1/.thu-cai/ftp.bin; kt "FTPS ghi" "$(md5sum < "$T/ftp.bin" 2>&1)" "$(md5sum < "$W/f")"
$C -u "$X" ftp://127.0.0.1/ >/dev/null; kt "FTPS tu choi khi khong ma hoa" $? 67
if curl -V | grep -qw sftp; then kt "SFTP doc" "$($C -u "$X" sftp://127.0.0.1:2222/.thu-cai/a.txt)" "xin chào"; $C -u "$X" -T "$W/f" sftp://127.0.0.1:2222/.thu-cai/sftp.bin; kt "SFTP ghi" "$(md5sum < "$T/sftp.bin" 2>&1)" "$(md5sum < "$W/f")"
  kt "file gui len thuoc $OWNER" "$(stat -c %U "$T/sftp.bin" 2>&1)" "$OWNER"; $C -u "$X" -Q "symlink /etc/passwd /.thu-cai/tro" sftp://127.0.0.1:2222/ >/dev/null 2>&1; [ -L "$T/tro" ] && hong "SFTP tao duoc lien ket tat" || dat "SFTP khong tao duoc lien ket tat"
  kt "SFTP khong ra khoi Chia-se" "$($C -u "$X" --path-as-is sftp://127.0.0.1:2222/../../etc/passwd | wc -c)" 0; $C -u "root:sai-$M" sftp://127.0.0.1:2222/ >/dev/null; kt "SFTP khong nhan tai khoan he thong" $? 67; else echo "  BO QUA thu SFTP: curl cua may khong co SFTP"; fi
ram nas-ftp; hh proto ftps 0; hh proto sftp 0; kt "tat het thi FTP dung" "$(systemctl is-active nas-ftp) $(cong 2222)" "inactive 0"
else echo "  BO QUA: may khong co ProFTPD"; $H proto sftp 1 >/dev/null 2>"$W/loi"; kt "bao ro la thieu ProFTPD" "$(grep -c "chưa có ProFTPD" "$W/loi")" 1; fi

if [ -e /etc/nas/nfs-duoc ]; then say "NFS"
  printf '/run/nas-nfs 127.0.0.1(rw,sync,all_squash,anonuid=%s,anongid=%s,no_subtree_check,fsid=0,sec=sys)\n' "$(id -u "$OWNER")" "$(id -g "$OWNER")" > /etc/nas/nas.exports; systemctl start nas-nfs-lop nfs-server 2>"$W/nfs"; exportfs -ra 2>>"$W/nfs"
  mkdir -p /run/thu-nfs; N=/run/thu-nfs/.thu-cai
  if timeout 40 mount -t nfs4 -o soft,timeo=50,retrans=2 127.0.0.1:/ /run/thu-nfs 2>>"$W/nfs"; then kt "NFS doc" "$(timeout 10 cat $N/a.txt)" "xin chào"; timeout 40 cp "$W/f" $N/nfs.bin && timeout 10 mv $N/nfs.bin "$N/nfs đổi tên.bin"; sync; kt "NFS ghi va doi ten" "$(md5sum < "$T/nfs đổi tên.bin" 2>&1)" "$(md5sum < "$W/f")"; kt "file NFS thuoc $OWNER" "$(stat -c %U "$T/nfs đổi tên.bin" 2>&1)" "$OWNER"; umount -f /run/thu-nfs; else hong "mo NFS: $(tail -2 "$W/nfs")"; systemctl --no-pager -l -n 8 status nfs-server nfs-mountd nfsdcld nas-nfs-lop 2>&1 | grep -vE "CGroup|Memory|Tasks|CPU|Docs|Invocation" | sed "s/^/  | /"; exportfs -v | sed "s/^/  | /"; ss -ltn | grep 2049; dmesg | grep -iE "nfs|rpc" | tail -8 | sed "s/^/  | /"; fi
  ram nas-nfs-lop; : > /etc/nas/nas.exports; exportfs -ra; systemctl stop nfs-server nas-nfs-lop; else echo; echo "== NFS: may nay khong co, bo qua"; fi

if [ -e $U/nas-dongbo.service ]; then say "Dong bo thiet bi (Syncthing) voi mot may gia lap"
  if hh dongbo-on 1; then
  P=$(systemctl show -p MainPID --value nas-dongbo); IA=$($H dongbo | j "d['id']"); V=/var/lib/nas-dongbo/config.xml
  kt "chi nghe cong 22000, khong co trang web" "$(ss -ltnpH | grep "pid=$P," | awk '{print $4}' | sed 's/.*://' | sort -u | tr '\n' ' ')" "22000 "; kt "tuong lua mo 22000" "$(cong 22000 1)" 1
  kt "khong ra internet, khong gui thong ke" "$(grep -oE '<(globalAnnounceEnabled|relaysEnabled|natEnabled|crashReportingEnabled)>false|<urAccepted>-1' $V | sort -u | wc -l)" 5
  [ -z "$LOCK" ] || kt "Syncthing khong thay anh Immich" "$(nsenter -t "$P" -m runuser -u "$OWNER" -- ls "$DATA/$LOCK" 2>/dev/null | wc -l)" 0
  install -d -o "$OWNER" -g "$NHOM" -m 700 $VB; for o in "generate --home=$VB/h --no-default-folder --skip-port-probing" "generate --home=$VB/h --no-default-folder" "generate --home=$VB/h --no-port-probing" "serve --generate=$VB/h --no-default-folder"; do runuser -u "$OWNER" -- env HOME=$VB syncthing $o >/dev/null 2>&1 && break; done
  sed -i 's#AnnounceEnabled>true#AnnounceEnabled>false#;s#<relaysEnabled>true#<relaysEnabled>false#;s#<natEnabled>true#<natEnabled>false#;s#<urAccepted>0#<urAccepted>-1#;s#<crashReportingEnabled>true#<crashReportingEnabled>false#;s#<listenAddress>default#<listenAddress>tcp://127.0.0.1:22998#;s#127.0.0.1:8384#127.0.0.1:18384#' $VB/h/config.xml
  runuser -u "$OWNER" -- env HOME=$VB STNOUPGRADE=1 syncthing serve --no-restart --no-browser --home=$VB/h --gui-address=127.0.0.1:18384 > "$W/b.log" 2>&1 & PB=$!
  Q="curl -s -m 8 -H X-API-Key:$(grep -oP '(?<=<apikey>)[^<]+' $VB/h/config.xml) http://127.0.0.1:18384/rest"; cho 20 $Q/system/status -f; IB=$($Q/system/status | j "d['myID']"); hh dongbo-dev "$IB" "Máy thử"
  $Q/config/devices/"$IA" -X PUT -d "{\"deviceID\":\"$IA\",\"name\":\"nas\",\"addresses\":[\"tcp://127.0.0.1:22000\"]}"
  [ -z "$LOCK" ] || { $H dongbo-fold "$LOCK" hai 0 1 "" "$IB" >/dev/null 2>&1 && hong "phai chan dong bo $LOCK" || dat "chan dong bo anh Immich"; }
  hh dongbo-fold .thu-dong-bo hai 0 0 "" "$IB" && F=$(j "d['ok']" < "$W/ra"); $Q/config/folders/"$F" -X PUT -d "{\"id\":\"$F\",\"path\":\"$VB/d\",\"type\":\"sendreceive\",\"devices\":[{\"deviceID\":\"$IA\"}]}"
  cp "$W/f" "$XB/lớn.bin"; cho 60 cmp "$W/f" "$VB/d/lớn.bin"; kt "NAS gui sang may kia" "$(md5sum < "$VB/d/lớn.bin" 2>&1)" "$(md5sum < "$W/f")"
  runuser -u "$OWNER" -- sh -c "echo 'từ máy kia' > $VB/d/b.txt"; cho 60 test -s "$XB/b.txt"; kt "may kia gui ve NAS" "$(cat "$XB/b.txt" 2>&1)" "từ máy kia"; rm "$VB/d/b.txt"; cho 60 test -s "$XB/.stversions/b.txt"; kt "bi xoa thi NAS giu ban cu" "$(cat "$XB/.stversions/b.txt" 2>&1)" "từ máy kia"
  ram nas-dongbo; [ $LOI = 0 ] || tail -5 "$W/b.log"; hh dongbo-fold-del "$F"; hh dongbo-dev-del "$IB"; hh dongbo-on 0; kt "tat thi dung va dong cong" "$(systemctl is-active nas-dongbo) $(cong 22000)" "inactive 0"; kill $PB 2>/dev/null; PB=""
  else journalctl -u nas-dongbo -n 15 --no-pager -o cat | sed 's/^/  | /'; fi; fi

if [ -e $U/nas-dammay@.service ]; then say "Dam may (rclone) voi mot kho gia lap"
  python3 -I - > "$W/r" 2>&1 <<'Y' || hong "tao kho gia lap: $(tail -1 "$W/r")"
import sys; sys.path.insert(0,"/usr/local/lib/nas"); import nas_dongbo as d
m=d.meta(); assert not m["jobs"], "da co viec that"; c=d.conf(); c["rTHU1"]={"type":"alias","remote":"/var/lib/nas-dammay/thu"}; d.save_conf(c); m["remotes"]["THU1"]={"type":"b2","name":"Thử","read":True}; d.save_meta(m)
Y
  K=/var/lib/nas-dammay/thu; install -d -o "$OWNER" -g "$NHOM" -m 700 $K; echo a > "$XB/a.txt"; cp "$W/f" "$XB/lớn.bin"; chown "$OWNER" "$XB/a.txt" "$XB/lớn.bin"; A=""; V=""
  [ -z "$LOCK" ] || { $H viec-them THU1 in "$LOCK" x '*' 02:00 0 >/dev/null 2>&1 && hong "phai chan ghi vao $LOCK" || dat "dam may khong ghi duoc vao anh Immich"; }
  hh viec-them THU1 out .thu-dong-bo Kho '*' 02:00 0 && A=$(j "d['ok']" < "$W/ra"); kt "hen gio 02:00" "$(systemctl show -p NextElapseUSecRealtime --value "nas-dammay-$A.timer" | grep -c ' 02:00')" 1; hh viec-chay "$A"; cho 40 sh -c "$H may | grep -q '\"state\": \"done\"'"
  kt "chep len giong het" "$(md5sum < "$K/Kho/lớn.bin" 2>&1)" "$(md5sum < "$W/f")"
  install -d -o "$OWNER" -g "$NHOM" "$VE"; runuser -u "$OWNER" -- sh -c "echo cu > '$VE/a.txt'; touch -d 2001-01-01 '$VE/a.txt'"; hh viec-them THU1 in .thu-ve Kho Sun 03:00 0 && V=$(j "d['ok']" < "$W/ra"); hh viec-chay "$V"; cho 40 cmp "$W/f" "$VE/lớn.bin"; cho 20 sh -c "! systemctl is-active 'nas-dammay-ve@$V' | grep -q activ[ai]"
  kt "chep ve giong het" "$(md5sum < "$VE/lớn.bin" 2>&1) $(cat "$VE/a.txt")" "$(md5sum < "$W/f") a"; O="$DATA/Bản cũ từ đám mây"; kt "file bi thay duoc giu lai" "$(cat "$O/$V/"*/a.txt 2>&1)" cu; [ -z "$V" ] || rm -rf "${O:?}/$V"; rmdir "$O" 2>/dev/null
  [ $LOI = 0 ] || { tail -n +1 /var/lib/nas-dammay/kq/*.json; echo; }; [ $LOI = 0 ] || journalctl -u 'nas-dammay*' -n 15 --no-pager -o cat | sed 's/^/  | /'; hh viec-xoa "$A"; hh viec-xoa "$V"; hh may-xoa THU1; rm -rf $K; kt "xoa sach viec va hen gio" "$(ls $U | grep -c 'nas-dammay-.*timer')" 0; fi

say "Cockpit va kiem tra cuoi"; hh acct-del $TK
kt "Cockpit thay trang Quan ly NAS" "$(cd / && cockpit-bridge --packages 2>/dev/null | grep -c '/usr/local/share/cockpit/nas')" 1
kt "khong con tai khoan tam" "$(getent passwd $TK | wc -l)$(pdbedit -L 2>/dev/null | grep -c $TK)" 00; kt "tat ca dang tat" "$(systemctl is-active nas-web nas-ftp nas-dongbo nas-nfs-lop | grep -c '^active')" 0
[ -z "$LOCK" ] || kt "anh Immich khong doi" "$(find "$DATA/$LOCK" -printf '%p %s %T@ %u\n' | sort | md5sum)" "$IM0"
kt "khong dich vu nas nao loi" "$(systemctl list-units --failed --no-legend 'nas-*' | wc -l)" 0
don; echo; [ $LOI = 0 ] && echo "KET QUA: DAT" || { echo "KET QUA: $LOI phep thu HONG"; exit 1; }
