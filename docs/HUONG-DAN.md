# Hướng dẫn

## Ổ cứng

Bộ cài không định dạng ổ và không sửa `/etc/fstab`. Ổ dữ liệu cần tự gắn lại sau mỗi lần khởi động.

1. Xem các ổ và lấy UUID:

   ```bash
   lsblk -o NAME,SIZE,FSTYPE,LABEL,UUID,MOUNTPOINTS
   ```

2. Tạo nơi gắn ổ:

   ```bash
   sudo mkdir -p /mnt/o-cung
   ```

3. Thêm **một** dòng vào `/etc/fstab`, thay `UUID-CUA-BAN`:

   ```
   # ổ ext4
   UUID=UUID-CUA-BAN  /mnt/o-cung  ext4  defaults,nofail,noatime  0 2
   # ổ exFAT (dùng chung với Windows, Mac)
   UUID=UUID-CUA-BAN  /mnt/o-cung  exfat  defaults,nofail,noatime,uid=nas,gid=nas,umask=022  0 0
   ```

   Ổ exFAT cần tài khoản `nas` có trước: `sudo useradd --system --user-group --no-create-home --shell /usr/sbin/nologin nas`

4. Gắn thử, không báo lỗi là được:

   ```bash
   sudo systemctl daemon-reload && sudo mount -a
   ```

5. Cài với ổ đó:

   ```bash
   sudo ./install.sh --data /mnt/o-cung
   ```

Khi ổ bị rút hoặc chưa gắn, NAS từ chối ghi, để file không rơi nhầm vào thẻ nhớ hệ thống.

Nên chọn định dạng nào: **ext4** nếu ổ luôn nằm trong NAS, **exFAT** nếu bạn còn rút ra cắm vào Windows hoặc Mac.

## Quyền file

Mọi file trên NAS thuộc về một tài khoản Linux duy nhất, mặc định là chủ của thư mục dữ liệu, hoặc `nas` nếu thư mục thuộc root. Nhờ vậy SMB, FTP, đồng bộ và trang Tệp đều sửa được file của nhau.

Nếu trang báo *“chưa có quyền ghi vào thư mục này”*, thường là do thư mục được chép vào bằng root. Xem ai là chủ:

```bash
ls -ld /srv/nas/TEN-THU-MUC
```

Rồi đổi chủ cho đúng thư mục đó. **Đừng** làm với thư mục của Docker, Immich hay phần mềm khác:

```bash
sudo chown -R nas:nas /srv/nas/TEN-THU-MUC
```

## Tài khoản chia sẻ

Vào **Chia sẻ → Tài khoản**. Tài khoản này chỉ để mở thư mục mạng, WebDAV, FTP. Không đăng nhập được vào Cockpit hay SSH.

## Kết nối

Đổi `NAS` thành địa chỉ IP của máy.

| Máy | Cách mở |
|---|---|
| Windows | File Explorer, gõ `\\NAS` vào thanh địa chỉ |
| macOS | Finder, Command K, gõ `smb://NAS` |
| iPhone, iPad | Tệp, dấu ba chấm, Kết nối máy chủ, `smb://NAS` |
| Android, TV | Ứng dụng quản lý file có SMB, ví dụ VLC, Solid Explorer |
| FileZilla | `sftp://NAS:2222` |
| Linux (NFS) | `sudo mount -t nfs4 NAS:/ /mnt`, sau khi thêm IP của máy đó trong **Chia sẻ → NFS** |

SFTP, FTPS, WebDAV và NFS chỉ mở thư mục `Chia-se`.

## Immich

```bash
sudo ./install.sh --immich 192.168.1.5:2283 --immich-dir immich_data
```

- `--immich` hiện trạng thái Immich ở màn hình chính.
- `--immich-dir` là thư mục ảnh nằm trong thư mục dữ liệu. Thư mục này bị khoá: không sửa, không xoá, không chia sẻ được. Khi thật sự cần, mở khoá trong ứng dụng Tệp, sau 1 giờ tự khoá lại.
- Nếu Immich đọc ảnh qua Samba từ máy khác, thêm `--immich-share TÊN` để xem nó còn kết nối không.

## Đồng bộ với điện thoại, máy tính

1. **Đồng bộ → Giữa các thiết bị**, bật công tắc.
2. Cài Syncthing trên máy kia, quét mã QR của NAS.
3. NAS hỏi thì bấm **Đồng ý**, rồi chọn thư mục.

File bị xoá hoặc bị thay ở máy khác được NAS giữ 30 ngày trong thư mục ẩn `.stversions`. Chỉ thêm thiết bị của chính bạn.

## Đám mây

NAS chỉ **chép**, không bao giờ xoá file ở hai đầu.

- **OneDrive:** bấm kết nối, đăng nhập Microsoft, chép địa chỉ trang cuối cùng dán lại vào NAS.
- **Backblaze B2:** tạo Application Key cho đúng một bucket rồi nhập vào.
- **Google Drive:** cần Client ID riêng, miễn phí. Làm theo [hướng dẫn của rclone](https://rclone.org/drive/#making-your-own-client-id), chọn loại **Desktop app** và nhớ bấm **Publish app**, nếu không cứ 7 ngày phải đăng nhập lại.

## Tường lửa

Cài thêm phần mềm sau này, ví dụ Jellyfin ở cổng 8096, thì phải tự mở cổng:

```bash
sudo nano /etc/nas-firewall.nft
```

Thêm vào dưới dòng `cong giu nguyen`:

```
    tcp dport { 8096 } accept
```

```bash
sudo systemctl reload nas-firewall
```

Phần mềm chạy bằng Docker có `ports:` thì không cần làm bước này.

Máy dùng **firewalld** thì mở cổng bằng lệnh của firewalld:

```bash
sudo firewall-cmd --permanent --add-port=8096/tcp && sudo firewall-cmd --reload
```

## Khác biệt giữa các dòng Linux

| Dòng | Cần biết |
|---|---|
| AlmaLinux, Rocky, RHEL | Bộ cài bật thêm kho EPEL. RHEL phải đăng ký và tự bật EPEL trước |
| Arch | Kho chính không có ProFTPD, nên FTP và SFTP để trống. Cài gói `proftpd` từ AUR rồi mở lại trang Chia sẻ là dùng được |
| Arch, Tumbleweed | Không tự cài bản vá, vì các dòng này phải cập nhật cả hệ thống cùng lúc. Bạn tự chạy `sudo pacman -Syu` hoặc `sudo zypper dup` |
| Arch | Cập nhật cả máy và khởi động lại **trước** khi cài. Nhân mới chưa được nạp thì NFS không chạy |

Phần nào kho của máy không có gói thì bộ cài bỏ riêng phần đó, báo rõ, và vẫn cài các phần còn lại.

## Xử lý sự cố

| Hiện tượng | Cách xử lý |
|---|---|
| Trình duyệt báo không an toàn | NAS dùng chứng chỉ tự ký, bấm tiếp tục |
| Không thấy mục Quản lý NAS | Đăng xuất Cockpit rồi vào lại |
| Nút bị mờ | Bấm **Limited access** ở góc trên và nhập mật khẩu |
| Không vào được từ máy khác | `sudo systemctl stop nas-firewall` rồi thử lại. Nếu vào được thì `--lan` đang sai |
| Một dịch vụ báo lỗi | Xem ứng dụng Nhật ký, hoặc `sudo journalctl -u nas-web -n 50` |

Kiểm tra mọi chức năng bằng file tạm (cần tắt hết chia sẻ trước):

```bash
sudo ./kiem-tra/thu-that.sh
```
