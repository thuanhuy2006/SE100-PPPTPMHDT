# Phân chia công việc Backend để chạy thật với Supabase

Cập nhật 23/12/2026, theo code tại commit `ace0b41`. Người phụ trách lấy theo bảng phân công trong [Backend/README.md](../Backend/README.md).

## 1. Tình trạng hiện tại

- **Code đã viết đủ module.** README còn ghi các service là khung rỗng (`NotImplementedException`), nhưng thông tin đó đã cũ. Việc còn lại là sửa lỗi và bù phần thiếu.
- **Database đã sẵn sàng.** Cấu trúc bảng trên Supabase khớp các migration trong repo đến `012`.
- **Backend kết nối được Supabase thật.** Ngày 23/12/2026 đã build, chạy đủ 246 test và gọi 52 API đọc trên database thật, không câu truy vấn nào lỗi. Phần ghi dữ liệu chưa thử trên Supabase thật.
- **Chưa có ai chạy trọn luồng.** Trên Supabase mới có 3 hợp đồng, đều đã hủy, và chưa có khoản thanh toán nào thành công. Kho ảnh chưa có file nào.
- **Chưa đủ tài khoản để thử.** Mới có 1 ADMIN, chưa có MANAGER và STAFF.

Cột **Cơ sở** trong các bảng bên dưới cho biết vì sao kết luận như vậy:

| Ký hiệu | Nghĩa |
|---|---|
| **Đã xác nhận** | Đã chạy backend thật với Supabase thật, hoặc đo trực tiếp trên database thật, và thấy đúng vấn đề |
| Chạy thử | Đã chạy phần code đó với database giả và thấy lỗi, chưa thử trên Supabase thật |
| Đọc code | Thấy trong code, chưa chạy |

Mức ưu tiên:

- **P0**: không sửa thì luồng chính không chạy được, hoặc sai tiền, sai dữ liệu.
- **P1**: cần xong trước khi nghiệm thu.
- **P2**: làm sau cũng được.

## 2. Tóm tắt

| Người | Phần phụ trách | P0 | P1 | P2 |
|---|---|---|---|---|
| **SANG** | Đăng nhập, dữ liệu nền, báo cáo, cấu hình Supabase | BE3-09 → 12 | BE3-13 → 17 | BE3-18, 19 |
| **TRẠNG** | Giao nhận xe, thanh toán, công nợ, tác vụ định kỳ | BE2-10 → 14 | BE2-15 → 17 | BE2-18 |
| **THUẬN** | Đặt xe, hợp đồng, điều chuyển, sự cố | BE1-09 → 12 | BE1-13 | BE1-14 |

Mã việc nối tiếp các mã đã dùng trong lịch sử commit (BE1-08, BE2-09, BE3-08). Nếu GitHub Issues đã dùng các số này thì đổi lại cho khớp.

## 3. Bước kết nối Supabase (cả nhóm làm trước)

1. **Cài lại thư viện** ở thư mục gốc. Máy nào chưa cài `nodemailer` và `tesseract.js` sẽ không build được backend. Hai gói này đã có trong `package.json`.

   ```powershell
   npm install
   ```

   ```powershell
   npm --prefix Shared/types run build
   ```

2. **Tạo `.env` ở thư mục gốc** từ [.env.example](../.env.example), không dùng `Backend/.env.example` vì file đó thiếu nhiều biến và ghi sai `VNP_RETURN_URL`. Backend ưu tiên `Backend/.env` rồi mới đến `.env` ở gốc, nên chỉ giữ một file.

   | Nhóm | Biến | Ghi chú |
   |---|---|---|
   | Bắt buộc | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Khóa service role chỉ đặt ở backend, không đưa lên Git hay frontend |
   | Đăng ký, quên mật khẩu | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Thiếu thì mã OTP chỉ hiện trong log backend |
   | Thanh toán | `VNP_TMN_CODE`, `VNP_HASH_SECRET`, `VNP_URL`, `VNP_RETURN_URL` | `VNP_RETURN_URL` trỏ về trang `/booking/vnpay-return` của web khách |
   | Khi deploy | `CLIENT_WEB_URL`, `ADMIN_WEB_URL`, `CORS_ORIGINS` | Chạy trên máy thì để mặc định |

3. **Tạo `.env.local` cho hai web** (`Frontend/client`, `Frontend/admin`) với `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` và `NEXT_PUBLIC_DEMO_MODE=false`. Riêng Admin mặc định là demo nếu thiếu biến cuối.

4. **Chạy backend rồi kiểm tra kết nối.** Kết quả đạt là `connected: true` và `branchCount` lớn hơn 0.

   ```powershell
   npm run dev:backend
   ```

   ```powershell
   Invoke-RestMethod http://localhost:5000/api/v1/health/supabase
   ```

> Trước khi xong BE2-10, đừng bấm "Quét phạt nguội" và đừng để backend chạy liên tục quá 24 giờ trên database thật: hệ thống sẽ ghi công nợ phạt nguội giả.

## 4. SANG: đăng nhập, dữ liệu nền, cấu hình Supabase

| Mã | Mức | Vấn đề | Cần làm | Xong khi | Cơ sở |
|---|---|---|---|---|---|
| **BE3-09** | P0 | [Tạo nhân viên](../Backend/src/modules/staffs/staffs.service.ts#L53) chỉ thêm dòng vào `staffs`, đòi sẵn `user_id` và không tạo tài khoản đăng nhập. Admin gửi mã giả nên bị từ chối (`user_id must be a UUID`) | `POST /staffs` nhận email và mật khẩu tạm, tạo tài khoản Supabase Auth rồi mới thêm hồ sơ. Thêm hồ sơ lỗi thì xóa tài khoản vừa tạo | ADMIN tạo được MANAGER và STAFF trên web, hai người đó đăng nhập được | **Đã xác nhận** |
| **BE3-10** | P0 | [Đăng ký](../Backend/src/core/auth/auth.service.ts#L223) tự điền số CCCD và GPLX giả khi khách không nhập. Trên database đã có 2 khách mang số CCCD giả và 3 khách mang số GPLX giả | Bỏ giá trị mặc định, để trống đến khi khách nộp giấy tờ (cần migration cho phép NULL). Xóa số giả của khách đã đăng ký | Đăng ký mới không còn số giả trong DB | **Đã xác nhận** |
| **BE3-11** | P0 | Backend chưa dùng Supabase Storage ở đâu cả. Nhân viên không xem được ảnh CCCD, GPLX vì kho ảnh là riêng tư | Viết một hàm dùng chung: cấp link tải lên và link xem có thời hạn. Thêm API xem ảnh giấy tờ cho nhân viên. Đưa 3 kho ảnh còn thiếu vào migration | Nhân viên mở được ảnh khách đã nộp; khách khác không mở được | **Đã xác nhận** (không có API ảnh, kho ảnh trống) |
| **BE3-12** | P0 | Thiếu biến môi trường thì [backend vẫn chạy](../Backend/src/core/supabase/supabase.service.ts#L23) với một địa chỉ Supabase giả. Các API danh sách đợi khoảng 7 giây rồi trả danh sách rỗng | Dừng ngay khi khởi động và ghi rõ thiếu biến nào. Bổ sung `Backend/.env.example`, sửa `VNP_RETURN_URL` | Bỏ trống `SUPABASE_URL` thì backend không khởi động | **Đã xác nhận** |
| **BE3-13** | P1 | Đăng nhập chỉ trả access token, không có cách gia hạn phiên. Mất kết nối Supabase cũng trả 401 nên người dùng bị đẩy ra trang đăng nhập, và đăng nhập lúc đó thì báo "mật khẩu không chính xác" | Trả thêm refresh token, thêm `POST /auth/refresh`. Lỗi kết nối trả 503, cả trong [jwt-auth.guard.ts](../Backend/src/core/auth/guards/jwt-auth.guard.ts) và khi đăng nhập | Phiên hết hạn vẫn làm tiếp được; tắt mạng không bị đăng xuất | **Đã xác nhận** |
| **BE3-14** | P1 | Nhiều API danh sách trả `[]` khi database lỗi (chi nhánh, khách, nhân viên, xe, dòng xe, GPS), báo cáo trả số 0 | Có `error` thì ném lỗi, không trả rỗng | Dùng sai khóa thì API báo lỗi, không trả danh sách trống | **Đã xác nhận** với chi nhánh, xe, dòng xe; còn lại đọc code |
| **BE3-15** | P1 | [Tạo khách tại quầy](../Backend/src/modules/customers/customers.service.ts#L98) bỏ mất ngày sinh, quốc tịch, hạng và hạn GPLX, link ảnh | Lưu đủ các trường mà DTO đã nhận | Tạo khách hạng A2 rồi đọc lại vẫn là A2 | Đọc code |
| **BE3-16** | P1 | [Mã khuyến mãi](../Backend/src/modules/promotions/promotions.service.ts#L158) không kiểm tra số ngày thuê tối thiểu, dòng xe, chi nhánh. Form tạo mã cũng thiếu 3 trường này | Kiểm tra đủ điều kiện khi áp mã, thêm trường vào DTO tạo. Đếm lượt dùng bằng một lệnh cập nhật có điều kiện | Mã yêu cầu 3 ngày bị từ chối với đơn 1 ngày | Đọc code (2 mã đang có không đặt điều kiện nên chưa lộ) |
| **BE3-17** | P1 | [Doanh thu theo chi nhánh](../Backend/src/modules/reports/reports.service.ts#L132) mất dữ liệu của ngày cuối kỳ (3 đơn tạo ngày 18/12, lọc đến 18/12 ra 0 đơn) và bỏ sót hợp đồng đang xử lý sự cố. Chưa có API doanh thu theo ngày | Dùng `normalizeEndBound` như các báo cáo khác, thêm trạng thái còn thiếu, thêm API doanh thu theo ngày | Đơn tạo hôm nay có trong báo cáo đến hôm nay | **Đã xác nhận** phần ngày cuối kỳ |
| **BE3-18** | P2 | Dòng xe đã tắt biến mất khỏi danh sách; tạo dòng xe mất `description`; bộ lọc chi nhánh không có tác dụng | Thêm `includeInactive`, lưu đủ trường, sửa bộ lọc | Admin bật lại được dòng xe đã tắt | **Đã xác nhận** phần bộ lọc chi nhánh; còn lại đọc code |
| **BE3-19** | P2 | Nhân viên không tự đặt lại được mật khẩu. Một số chỗ còn lấy vai trò từ `user_metadata`, là dữ liệu người dùng tự sửa được | Cho nhân viên dùng luồng quên mật khẩu, bỏ đoạn lấy vai trò đó. Xử lý cảnh báo Security Advisor, bật chặn mật khẩu đã lộ | Security Advisor không còn cảnh báo mức WARN | **Đã xác nhận** phần cảnh báo; còn lại đọc code |

SANG cũng cập nhật tài liệu: [Database/README.md](../Database/README.md) và `supabase_sync_and_seed.sql` đang thiếu `011_kyc_documents_storage` và `012_email_otps`, nên project Supabase mới dựng theo file này sẽ không đăng ký được. Cần ghi thêm cách tạo tài khoản ADMIN đầu tiên.

## 5. TRẠNG: giao nhận xe, thanh toán, công nợ

| Mã | Mức | Vấn đề | Cần làm | Xong khi | Cơ sở |
|---|---|---|---|---|---|
| **BE2-10** | P0 | Không có `TRAFFIC_FINE_API_URL` thì [quét phạt nguội](../Backend/src/modules/debts/traffic-fine.service.ts#L113) dùng dữ liệu giả và ghi nợ 800.000 đ thật cho khách. 4 trong 11 xe trên database thật bị dính, tổng 3.200.000 đ mỗi lần quét nếu các xe đó đang được thuê | Không có URL thì bỏ qua và báo "chưa cấu hình". Dữ liệu giả chỉ dùng trong test | Quét khi chưa cấu hình không sinh công nợ | **Đã xác nhận** đang dùng nguồn giả; chưa cho ghi nợ |
| **BE2-11** | P0 | Ảnh giao và nhận xe gửi thẳng trong JSON. Gói 120 KB đã bị từ chối (lỗi 413) | Dùng hàm ở BE3-11: Admin tải ảnh lên kho `inspection-photos`, backend chỉ lưu đường dẫn và trả link xem có thời hạn | Giao xe với 4 ảnh chụp từ điện thoại, mở lại xem được | **Đã xác nhận** |
| **BE2-12** | P0 | [Giao xe](../Backend/src/modules/operations/operations.service.ts#L46) với danh sách xe rỗng vẫn thành công. Giao 1 trong 2 xe thì cả hợp đồng cũng thành đã giao. Lỗi giữa chừng để lại dữ liệu dở dang | Bắt buộc đủ mọi xe chưa hủy, kiểm tra xe đúng dòng và chi nhánh, thêm `@ValidateNested` cho DTO giao và nhận. Ghi bằng `applyWritePlan` như phần nhận xe | Danh sách rỗng hoặc thiếu xe trả 400 và không ghi gì | Chạy thử |
| **BE2-13** | P0 | [VNPAY](../Backend/src/modules/payments/payments.service.ts#L502): khách trả tiền sau khi đơn bị hủy thì giao dịch vẫn SUCCESS nhưng không có đơn và không có hoàn tiền. Link thiếu `vnp_ExpireDate` (bắt buộc), giờ tạo theo giờ máy chủ, IP cố định. Chưa có API đúng chuẩn IPN | Xem [mục 5.1](#51-chi-tiết-be2-13-vnpay) | Trả tiền thử trên sandbox: đơn được xác nhận; trả trễ thì có khoản cần hoàn | **Đã xác nhận** chưa có API IPN; trả trễ: chạy thử; [tài liệu VNPAY](https://sandbox.vnpayment.vn/apis/docs/thanh-toan-pay/pay.html) |
| **BE2-14** | P0 | [Tiền mặt và chuyển khoản](../Backend/src/modules/payments/payments.service.ts#L52) ghi SUCCESS trước khi xác nhận đơn, nên bước sau lỗi là dư giao dịch. Số tiền không được kiểm tra: trả bao nhiêu cũng xóa hết nợ | Kiểm tra trạng thái và số tiền trước, rồi ghi giao dịch cùng đơn hoặc công nợ trong một `applyWritePlan` | Trả 1.000 đ cho nợ 500.000 đ không thành PAID | Đọc code |
| **BE2-15** | P1 | Nhận xe chỉ có một ô phí `damage_penalty`: xe chỉ bẩn cũng thành bồi thường hư hại và bị chuyển sang bảo dưỡng. Chữ ký giao nhận không có chỗ lưu | Tách phí vệ sinh, phụ kiện, hư hại; chỉ hư hại mới chuyển bảo dưỡng. Thêm cột lưu chữ ký hai bên | Thu phí vệ sinh thì xe về CLEANING; mở lại biên bản thấy chữ ký | Đọc code |
| **BE2-16** | P1 | [Tạo công nợ](../Backend/src/modules/debts/debts.service.ts#L122) không khóa khách (`is_restricted`) dù quy định có ghi. Nợ sinh lúc nhận xe không có hạn trả nên không bao giờ bị tính quá hạn | Đặt `is_restricted = true` khi tạo nợ, thêm `due_date` mặc định | Khách có nợ không đặt được xe; trả hết thì tự mở khóa | Đọc code |
| **BE2-17** | P1 | [Việc hằng ngày](../Backend/src/jobs/scheduler/scheduler.service.ts#L49) chỉ chạy sau 24 giờ kể từ lúc bật, server khởi động lại mỗi ngày thì không bao giờ chạy | Chạy theo giờ cố định trong ngày (giờ Việt Nam) và chạy bù khi khởi động | Khởi động lại backend, cảnh báo bảo hiểm vẫn có | Đọc code |
| **BE2-18** | P2 | Đơn hết hạn giữ chỗ ghi lý do "khách hủy". Cảnh báo chỉ ADMIN xem được, quản lý trạm không thấy xe của mình sắp hết bảo hiểm | Thêm lý do riêng cho đơn hết hạn, mở `GET /scheduler/alerts` cho MANAGER và lọc theo chi nhánh | Quản lý thấy cảnh báo của đúng trạm mình | Đọc code |

### 5.1. Chi tiết BE2-13 (VNPAY)

1. **Thêm API IPN riêng**, ví dụ `GET /payments/vnpay-ipn`, trả JSON `{ "RspCode": "00", "Message": "Confirm Success" }`. Các mã trong tài liệu VNPAY: `01` không thấy đơn, `02` đã xử lý, `04` sai số tiền, `97` sai chữ ký, `99` lỗi khác.
2. **Giữ `vnpay-callback`** cho trang kết quả của web khách và dùng chung phần xử lý. Gọi hai lần không được ghi tiền hai lần.
3. **Sửa link thanh toán**: `vnp_CreateDate` theo giờ GMT+7, thêm `vnp_ExpireDate` bằng hạn giữ chỗ của đơn, lấy IP thật của khách.
4. **Tiền đến khi đơn đã hủy**: vẫn ghi nhận đã thu, đồng thời tạo khoản cần hoàn và cảnh báo cho nhân viên.
5. **Giao dịch PENDING của đơn đã hủy**: chỉ đóng sau khi link VNPAY hết hạn. Nếu đóng ngay, khoản tiền đến trễ sẽ bị bỏ qua. Trên DB đang có 4 giao dịch như vậy.

VNPAY yêu cầu địa chỉ IPN có SSL và máy chủ của họ gọi trực tiếp vào backend, nên `localhost` không nhận được IPN. Chạy trên máy thì đơn chỉ được xác nhận khi khách quay lại trang kết quả.

## 6. THUẬN: đặt xe, hợp đồng, điều chuyển

| Mã | Mức | Vấn đề | Cần làm | Xong khi | Cơ sở |
|---|---|---|---|---|---|
| **BE1-09** | P0 | [Tạo đơn](../Backend/src/modules/rental-agreements/rental-agreements.service.ts#L428) ghi hợp đồng trước, ghi xe sau và bỏ qua lỗi, nên có thể có đơn không có xe. Hai khách đặt cùng lúc có thể cùng nhận chiếc cuối | Ghi hợp đồng và xe trong một giao dịch, kiểm tra xe trống trong cùng giao dịch đó và có khóa theo chi nhánh, dòng xe | Gửi 2 yêu cầu cùng lúc cho 1 xe còn lại: một thành công, một trả 409 | Đọc code |
| **BE1-10** | P0 | [Xét quá hạn](../Backend/src/modules/rental-agreements/rental-agreements.service.ts#L1421) tính 20:00 theo giờ UTC nên trễ 7 tiếng: hạn 22:00 thành 05:00 sáng hôm sau. Quá 24 giờ thì ghi nợ trễ hạn, lúc nhận xe lại ghi thêm lần nữa | Tính theo giờ Việt Nam. Thống nhất với TRẠNG một nơi duy nhất ghi nợ `LATE_RETURN` (đề xuất: lúc nhận xe) | Trễ 2 ngày rồi trả xe: chỉ có một khoản nợ trễ hạn | Chạy thử |
| **BE1-11** | P0 | Xác nhận cọc, thanh toán, sửa đơn, gán xe, gia hạn không kiểm tra kết quả ghi, nên lỗi vẫn báo thành công. Sửa đơn còn xóa danh sách xe cũ trước khi thêm danh sách mới, lỗi giữa chừng là mất xe trong đơn. [Xác nhận cọc](../Backend/src/modules/rental-agreements/rental-agreements.service.ts#L1166) có thể ghi đè đơn vừa bị hủy tự động. Tính xe trống cũng bỏ qua lỗi đọc: sai khóa Supabase thì khách thấy "hết xe" thay vì báo lỗi | Kiểm tra `error` ở mọi lệnh ghi và trong `loadSchedulingSnapshot`. Cập nhật xác nhận cọc chỉ khi đơn còn `PENDING_DEPOSIT` và trả lỗi nếu không khớp dòng nào | Database lỗi thì API báo lỗi; đơn đã hủy không tự sống lại | **Đã xác nhận** phần tính xe trống; còn lại đọc code |
| **BE1-12** | P0 | [Điều chuyển](../Backend/src/modules/transfer-orders/transfer-orders.service.ts#L545): duyệt, xuất phát, nhận, hủy đều bỏ qua lỗi ghi. Xe không có trong lần nhận bị kẹt ở `IN_TRANSIT` dù lệnh đã hoàn tất | Migration cho phép `fn_apply_write_plan` ghi hai bảng điều chuyển, rồi chuyển các bước sang `applyWritePlan`. Bắt buộc khai đủ xe, xe thiếu ghi `MISSING` | Nhận 2 trong 3 xe: xe thứ ba có trạng thái rõ ràng, không kẹt | **Đã xác nhận** database chưa cho ghi hai bảng này; còn lại đọc code |
| **BE1-13** | P1 | Ảnh sự cố cũng gửi trong JSON nên bị giới hạn như BE2-11. Tạo sự cố không kiểm tra việc chuyển trạng thái hợp đồng | Dùng hàm ở BE3-11 cho ảnh, kiểm tra kết quả ghi | Tạo sự cố kèm ảnh, mở lại xem được | **Đã xác nhận** giới hạn ảnh; còn lại đọc code |
| **BE1-14** | P2 | `buffer_days` nhận từ yêu cầu đặt xe nhưng không có cột trong database, nên các lần tính sau luôn dùng 1 ngày | Bỏ trường này hoặc thêm cột | Không còn trường nhận vào mà không lưu | **Đã xác nhận** không có cột |

## 7. Số migration

Không sửa file migration cũ. Số `010` và `011` đã từng bị trùng, nên giữ số trước như sau:

| Số | Người | Nội dung | Cho việc |
|---|---|---|---|
| `013` | THUẬN | Thêm bảng điều chuyển vào `fn_apply_write_plan` | BE1-12 |
| `014` | THUẬN | Hàm đặt xe có khóa | BE1-09 |
| `015` | SANG | CCCD, GPLX được để trống; kho ảnh và quyền truy cập | BE3-10, BE3-11 |
| `016` | TRẠNG | Cột phí vệ sinh, phụ kiện, chữ ký; lý do hủy do hết hạn | BE2-15, BE2-18 |
| `017` | SANG | Xử lý cảnh báo bảo mật | BE3-19 |

Ai cần thêm số thì báo SANG. Mỗi migration chạy xong trên Supabase thì ghi vào `Database/README.md`.

## 8. Thứ tự làm

| Đợt | SANG | TRẠNG | THUẬN |
|---|---|---|---|
| **1** | BE3-12, BE3-11, BE3-10, BE3-09 | BE2-10, BE2-12 | BE1-11, BE1-10 |
| **2** | BE3-13, BE3-14 | BE2-11 (cần BE3-11), BE2-14, BE2-13 (cần BE1-11) | BE1-09, BE1-12 |
| **3** | BE3-15, BE3-16, BE3-17 | BE2-15, BE2-16, BE2-17 | BE1-13 (cần BE3-11) |
| **4** | Cùng nghiệm thu (mục 11), rồi BE3-18, BE3-19 | Cùng nghiệm thu, rồi BE2-18 | Cùng nghiệm thu, rồi BE1-14 |

Việc nào đổi dữ liệu gửi hoặc nhận thì làm theo thứ tự trong `CLAUDE.md`: sửa `Shared/types`, build lại, cập nhật `openapi.yaml`, rồi mới sửa code.

## 9. Frontend phải sửa theo

| Việc backend | Admin | Web khách |
|---|---|---|
| BE3-09 | Form tạo nhân viên thêm mật khẩu tạm, bỏ mã giả | |
| BE3-10 | Hiện "chưa có" khi thiếu CCCD, GPLX | Kiểm tra trang giấy tờ khi số còn trống |
| BE3-11 | Xem ảnh giấy tờ khi duyệt khách | |
| BE3-13 | Tự gia hạn phiên, xử lý lỗi 503 | Tự gia hạn phiên |
| BE3-17 | Thay biểu đồ doanh thu đang dùng số cố định | |
| BE2-11, BE1-13 | Tải ảnh lên kho rồi gửi đường dẫn | |
| BE2-15 | Gửi từng loại phí và chữ ký | |

## 10. Cần nhóm chốt

1. **Có bắt buộc trả đủ tiền thuê trước khi giao xe không?** Backend hiện cho giao xe khi hợp đồng còn nợ tiền.
2. **Quá hạn bao lâu thì coi là mất xe?** Hiện quá 24 giờ là xe bị chuyển sang `LOST`.
3. **Ai xử lý hoàn tiền VNPAY?** Đề xuất: hệ thống chỉ ghi khoản cần hoàn, nhân viên chuyển khoản tay.
4. **Giữ OTP email tự viết hay chuyển sang OTP có sẵn của Supabase Auth?** Đề xuất: giữ bản tự viết. Cách nào cũng cần một tài khoản SMTP: email mặc định của Supabase [chỉ gửi cho thành viên trong tổ chức](https://supabase.com/docs/guides/auth/auth-smtp), và project gói Free tạo từ 03/06/2026 [không sửa được mẫu email](https://supabase.com/docs/guides/auth/auth-email-templates) để hiện mã 6 số nếu chưa gắn SMTP riêng.

## 11. Nghiệm thu

Tắt chế độ demo ở cả hai web và chạy trên Supabase thật.

- [ ] Build và test backend không lỗi trên máy cả ba người.
- [ ] `health/supabase` trả `connected: true`.
- [ ] ADMIN tạo MANAGER và STAFF; cả hai đăng nhập được và chỉ thấy dữ liệu chi nhánh mình.
- [ ] Khách đăng ký bằng OTP, nộp giấy tờ; nhân viên xem ảnh và duyệt.
- [ ] Khách đặt xe, trả cọc 30% qua VNPAY sandbox; đơn thành `CONFIRMED`.
- [ ] Đơn không trả cọc tự hủy sau 15 phút và nhả xe.
- [ ] Trả tiền sau khi đơn đã hủy: có khoản cần hoàn.
- [ ] Nhân viên gán xe, giao xe với 4 ảnh và chữ ký.
- [ ] Nhận xe đúng hạn: xe về trạm trả với trạng thái `CLEANING`.
- [ ] Nhận xe trễ và hư hại: đúng số nợ, không trùng, khách bị khóa. Trả hết nợ thì mở khóa.
- [ ] Điều chuyển xe giữa hai trạm; trạm đầy thì bị từ chối.
- [ ] Báo cáo doanh thu khớp tổng các giao dịch vừa tạo.

## 12. Phạm vi kiểm tra

- **Đã chạy:** build và 246 test đều đạt. Backend thật đã nối Supabase thật, kèm các tình huống thiếu cấu hình, sai khóa, mất mạng. Không phép thử nào ghi vào database.
- **Chưa thử trên Supabase thật vì phải ghi dữ liệu:** BE1-09, BE1-10, BE2-12, BE2-14 đến BE2-17, BE3-15 và phần ghi của các việc khác. Các dòng này còn ghi "Chạy thử" hoặc "Đọc code".
- **Chưa thử được vì thiếu cấu hình trên máy kiểm tra:** thanh toán VNPAY sandbox (thiếu `VNP_TMN_CODE`, `VNP_HASH_SECRET`) và gửi email OTP (nhóm tự viết phần OTP, gửi qua SMTP riêng; máy này thiếu `SMTP_*`). Nhận diện giấy tờ (OCR) cũng chưa thử.
- **Các lỗi trong file** chưa có test nào bắt được. Ai sửa lỗi nào thì thêm test cho lỗi đó.
