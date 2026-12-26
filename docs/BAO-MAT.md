# Bảo mật

NAS nhẹ được làm cho **mạng nhà**. Đừng mở cổng của NAS ra internet trên router. Muốn vào từ xa, hãy dùng VPN như Tailscale hoặc WireGuard.

## Được bảo vệ thế nào

- Trang web không tự có quyền. Mọi thao tác đi qua `/usr/local/lib/nas/nas-helper`, và các giới hạn an toàn nằm ở đó, không nằm trong giao diện.
- Web, đồng bộ và đám mây chạy bằng tài khoản thường, trong hộp cách ly của systemd, có trần RAM.
- Tài khoản chia sẻ không có quyền đăng nhập hệ thống. FTP và SFTP bị giữ trong `Chia-se`.
- Syncthing không mở trang web. NAS điều khiển nó qua một socket riêng. Relay và dò tìm toàn cầu tắt sẵn.
- Khoá đám mây nằm trong file chỉ tài khoản của NAS đọc được.
- Thao tác trên file không đi theo liên kết tắt, nên không bị dẫn ra ngoài thư mục dữ liệu.

## Những điều cần biết

- **Người có tài khoản quản trị Cockpit có toàn quyền trên máy.** Đừng dùng chung mật khẩu đó với tài khoản chia sẻ.
- **NFS không hỏi mật khẩu.** Máy nào giữ đúng địa chỉ IP trong danh sách là vào được.
- **FTP thường không mã hoá.** Chỉ bật khi thiết bị cũ không dùng được SFTP hoặc FTPS.
- **Thiết bị đồng bộ được tin tưởng.** Chỉ chấp nhận thiết bị của bạn.
- **Syncthing và rclone lấy từ kho của máy**, trên Debian, Ubuntu thường cũ hơn bản mới nhất. Các tính năng dễ bị tấn công từ mạng (trang web, `serve`, `rc`) không được dùng.
- **Đồng bộ không phải sao lưu.** Hãy giữ thêm một bản ở ổ khác hoặc trên đám mây.
- `curl … | sudo bash` chạy mã từ GitHub bằng quyền root. Muốn đọc trước, hãy dùng cách `git clone`.

## Báo lỗi bảo mật

Dùng mục **Security → Report a vulnerability** của repo, đừng đăng chi tiết trong Issues.
