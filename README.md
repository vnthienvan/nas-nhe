# NAS nhẹ

Biến một máy Linux nhỏ thành NAS có trang quản lý bằng tiếng Việt, chạy ngay trong [Cockpit](https://cockpit-project.org/). Dành cho máy ít RAM: máy thử chính là một bo mạch ARM có 1 GB RAM.

Không cần Docker. Mọi cách chia sẻ và đồng bộ **mặc định tắt**, tắt thì không tốn RAM.

## Cài đặt

Dùng được trên Debian 12 trở lên, Ubuntu 22.04 trở lên và các bản dựa trên chúng: Raspberry Pi OS, Armbian, DietPi, Linux Mint. Cần systemd và quyền sudo.

```bash
sudo apt install -y git
git clone https://github.com/vnthienvan/nas-nhe.git
cd nas-nhe
sudo ./install.sh
```

Hoặc một dòng, không cần git:

```bash
curl -fsSL https://raw.githubusercontent.com/vnthienvan/nas-nhe/main/install.sh | sudo bash
```

Bộ cài hỏi nơi chứa dữ liệu, tóm tắt những gì sắp làm rồi mới cài. Xong thì mở `https://ĐỊA-CHỈ-NAS:9090/nas` và đăng nhập bằng tài khoản Linux của máy.

Cài không cần hỏi:

```bash
sudo ./install.sh --yes --data /srv/nas
```

| Hệ điều hành | Trạng thái |
|---|---|
| Debian 12, 13 | Đã thử cài tự động |
| Ubuntu 22.04, 24.04, 26.04 | Đã thử cài tự động |
| Raspberry Pi OS, Armbian, DietPi, Linux Mint | Cùng họ Debian, chưa có bài thử tự động |
| OpenMediaVault | Không cài được, vì hai bộ quản lý ghi đè cấu hình của nhau |
| Fedora, Arch, openSUSE, Alpine | Chưa hỗ trợ, bộ cài sẽ dừng và không đổi gì |

## Có gì bên trong

| Phần | Làm được gì | Chạy bằng |
|---|---|---|
| Tệp | Xem, tải lên, tải xuống, chép, chuyển, tìm, thùng rác | Python có sẵn |
| Thư mục mạng (SMB) | Windows, macOS, iPad, Android, TV | Samba |
| WebDAV, link tải, link nhận file, mã QR | Gửi file cho người khác trong mạng nhà, tự hết hạn | lighttpd |
| SFTP, FTPS, FTP | FileZilla, camera, máy quét | ProFTPD |
| NFS | Máy Linux, đầu phát | NFS của nhân Linux, bindfs |
| Đồng bộ thiết bị | Hai chiều hoặc một chiều với điện thoại, máy tính | Syncthing |
| Đám mây | Google Drive, OneDrive, Backblaze B2, hẹn giờ | rclone |
| Ổ USB | Cắm vào rồi chép hai chiều bằng tay | |
| Hệ thống | CPU, RAM, nhiệt độ, dịch vụ, nhật ký, bản vá | Cockpit |
| Bảo mật | Tường lửa chỉ mở cho mạng nhà, tự cài bản vá, SSH chỉ dùng key (tuỳ chọn) | nftables, unattended-upgrades |

Nếu bạn dùng Immich và để ảnh trên NAS, bộ cài có thể khoá thư mục ảnh: chỉ đọc, không chia sẻ, chỉ chép ra ngoài.

### RAM đo trên máy thử (ARM, 1 GB RAM)

| | RAM |
|---|---|
| Samba | khoảng 8 MB |
| Syncthing khi bật | 25 đến 50 MB |
| rclone khi đang chép | khoảng 56 MB |

## Tuỳ chọn hay dùng

| Tuỳ chọn | Ý nghĩa |
|---|---|
| `--data /mnt/o-cung` | Nơi chứa dữ liệu |
| `--lan 192.168.1.0/24` | Mạng nhà, nếu bộ cài không tự nhận ra |
| `--immich 192.168.1.5:2283 --immich-dir immich_data` | Hiện trạng thái Immich và khoá thư mục ảnh |
| `--no-sync`, `--no-cloud`, `--no-nfs` | Bỏ bớt phần không cần |
| `--no-firewall` | Không cài tường lửa |
| `--ssh-key-only` | Tắt đăng nhập SSH bằng mật khẩu |

Xem đủ: `./install.sh --help`

## Bộ cài thay đổi gì trên máy

- **Samba đã có sẵn** thì giữ nguyên cấu hình, chỉ thêm một dòng ở cuối `smb.conf`. Chưa có thì đặt cấu hình gọn, chỉ SMB2 trở lên, không cho khách vào.
- **Dịch vụ khác đang chạy** không bị dừng, và các cổng đang mở vẫn mở sau khi bật tường lửa. Đang dùng ufw hoặc firewalld thì bộ cài để nguyên.
- **SSH và Cockpit** chỉ vào được từ mạng nhà và VPN khi bật tường lửa. Nếu bạn đang SSH từ ngoài vào, bộ cài không bật tường lửa.
- **Cài lỗi giữa chừng** thì tự gỡ và trả lại cấu hình cũ. Bản sao cấu hình nằm trong `/root/nas-nhe-sao-luu-*`.
- **Không định dạng ổ, không sửa `/etc/fstab`.**

## Cập nhật và gỡ bỏ

```bash
cd nas-nhe && git pull && sudo ./install.sh
```

```bash
sudo ./uninstall.sh
```

Cả hai đều giữ nguyên dữ liệu. Thêm `--purge-packages` khi gỡ để xoá luôn các gói mà bộ cài đã thêm.

## Hướng dẫn chi tiết

[docs/HUONG-DAN.md](docs/HUONG-DAN.md): gắn ổ cứng, quyền file, Immich, kết nối từ từng loại máy, Google Drive, xử lý sự cố.

[docs/BAO-MAT.md](docs/BAO-MAT.md): NAS được bảo vệ thế nào và những điều cần biết trước khi dùng.

## Giấy phép

[MIT](LICENSE). Logo DZU thuộc về tác giả.
