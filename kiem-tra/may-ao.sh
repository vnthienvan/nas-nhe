#!/bin/bash
# Chay ci.sh trong may ao that: nhan Linux, systemd, SELinux cua chinh dong Linux do. Chi dung tren GitHub Actions.
# Cach dung: may-ao.sh URL_ANH_DIA "lenh chuan bi trong may ao" [khoi-dong-lai]
set -eu -o pipefail
S=$(cd "$(dirname "$0")/.." && pwd); mkdir -p /tmp/mayao; cd /tmp/mayao
(sudo apt-get update -q; sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends qemu-system-x86 qemu-utils cloud-image-utils) >/dev/null 2>&1 &
curl -fsSL --retry 5 --retry-all-errors -o goc.qcow2 "$1"; wait
qemu-img create -q -f qcow2 -b goc.qcow2 -F qcow2 o.qcow2 16G; ssh-keygen -q -t ed25519 -N "" -f khoa
printf '#cloud-config\ndisable_root: false\nusers:\n  - name: root\n    ssh_authorized_keys: ["%s"]\nruncmd:\n  - "mkdir -p /root/.ssh; echo '\''%s'\'' > /root/.ssh/authorized_keys; chmod 700 /root/.ssh; restorecon -R /root/.ssh || true"\n' "$(cat khoa.pub)" "$(cat khoa.pub)" > ud; cloud-localds seed.img ud
sudo qemu-system-x86_64 -enable-kvm -cpu host -m 3072 -smp "$(nproc)" -drive file=o.qcow2,if=virtio,cache=unsafe -drive file=seed.img,format=raw,if=virtio \
  -nic user,model=virtio-net-pci,hostfwd=tcp:127.0.0.1:2299-:22 -device virtio-rng-pci -display none -serial file:/tmp/mayao/serial.txt -daemonize
M=(ssh -q -i khoa -p 2299 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=5 -o ServerAliveInterval=15 root@127.0.0.1)
cho(){ for _ in $(seq 60); do "${M[@]}" true 2>/dev/null && return 0; sleep 3; done; echo "HONG: may ao khong len"; sudo tail -40 serial.txt; exit 1; }
cho; "${M[@]}" "cloud-init status --wait >/dev/null 2>&1; true"
[ -z "${2:-}" ] || "${M[@]}" "set -e; { $2; } > /root/chuan-bi.log 2>&1 || { tail -30 /root/chuan-bi.log; exit 1; }"
[ -z "${3:-}" ] || { "${M[@]}" "systemctl reboot" || true; sleep 8; cho; }
tar -C "$S" -c --exclude=.git --exclude=kq.txt . | "${M[@]}" "mkdir -p /root/bo-cai && tar -x --no-same-owner -C /root/bo-cai"
"${M[@]}" "bash /root/bo-cai/kiem-tra/ci.sh"
