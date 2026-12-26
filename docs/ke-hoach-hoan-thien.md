# Kế hoạch hoàn thiện phần mềm và phân công

Cập nhật 26/12/2026, theo code nhánh `dev` tại commit `e4e6673`. Bản này nối tiếp [backend-task-allocation.md](backend-task-allocation.md) (23/12/2026). Nhóm có 4 người: **THUẬN**, **TRẠNG**, **SANG**, **SINH**. Toàn bộ Frontend giao cho SINH.

## 1. Tình trạng hiện tại

- **Các module đã có đủ code.** Việc còn lại là sửa lỗi nghiệp vụ, bù vài API thiếu và chạy thử thật.
- **Build và test đều đạt.** Backend qua 320/320 test; backend, admin và web khách đều build được.
- **Lint không chạy được.** Repo chưa cài ESLint và chưa có file cấu hình. Repo cũng chưa có CI, nên không có gì tự chặn code lỗi khi merge.
- **Còn một nhánh chưa merge:** `fix/thuan-be1-13-incident-photos` (ảnh sự cố). Git báo không xung đột với `dev`.
- **Chưa có bằng chứng ai đã chạy trọn luồng trên Supabase thật**, từ đặt xe đến trả xe. Đây là rủi ro lớn nhất.

Các lỗi bên dưới tìm được bằng cách **đọc code, chưa chạy lại từng lỗi**. Người nhận việc nên viết test tái hiện lỗi trước khi sửa.

**Mức ưu tiên**

- **P0**: sai tiền, sai dữ liệu hoặc chặn luồng chính.
- **P1**: cần xong trước khi nghiệm thu.
- **P2**: làm sau cũng được.

**Độ lớn**

- **S**: sửa một chỗ.
- **M**: sửa vài hàm trong một module.
- **L**: đụng nhiều module, hoặc cần cả API, database và giao diện.

## 2. Tóm tắt phân công

| Người | Phần phụ trách | P0 | P1 | P2 |
|---|---|---|---|---|
| **THUẬN** | Đặt xe, hợp đồng, sự cố, điều chuyển | BE1-13, 15 → 17 | BE1-18 → 22 | BE1-23, 24 |
| **TRẠNG** | Giao nhận xe, thanh toán, công nợ, tác vụ định kỳ | BE2-19 → 22 | BE2-23 → 25 | BE2-26 |
| **SANG** | Đăng nhập, dữ liệu nền, báo cáo, Supabase, CI | BE3-20, 21 | BE3-22 → 27 | BE3-28 |
| **SINH** | Toàn bộ Frontend: admin và web khách | FE-ADMIN-10 → 13, FE-CLIENT-07, 08 | FE-ADMIN-14 → 20, FE-CLIENT-09 → 11, FE-WEB-01 | FE-ADMIN-21, 22, FE-CLIENT-12 |

SINH có nhiều việc nhất (20 trên tổng 48 việc). Nếu thiếu thời gian, bỏ các việc P2 trước.

## 3. Cần nhóm chốt trước khi làm

| # | Câu hỏi | Đề xuất | Việc đang chờ |
|---|---|---|---|
| 1 | Có bắt buộc trả đủ tiền thuê trước khi giao xe không? | Có, backend chặn giao xe khi còn nợ | BE2-23, FE-ADMIN-15 |
| 2 | Quá hạn bao lâu thì coi là mất xe? Hiện sau 24 giờ xe tự chuyển sang `LOST` | Sau 24 giờ tự tạo hồ sơ sự cố; chỉ chuyển `LOST` khi nhân viên xác nhận | BE1-20 |
| 3 | Ai hoàn tiền cho khách? | Hệ thống ghi khoản chờ hoàn, nhân viên chuyển khoản tay rồi bấm xác nhận | BE2-19, BE1-17, FE-ADMIN-13 |
| 4 | Đổi đơn làm giá tăng thì thu phần chênh lệch lúc nào? | Cộng vào số tiền còn lại, thu khi giao xe | BE1-15, FE-CLIENT-08 |
| 5 | Khách hủy sau giờ nhận xe có được hoàn cọc không? Hiện hoàn 100% | Không, tính là không đến nhận xe | BE1-18 |
| 6 | Web khách có nhận chuyển khoản ngân hàng không? | Tạm ẩn, chỉ giữ VNPAY | FE-CLIENT-07 |

## 4. THUẬN: đặt xe, hợp đồng, sự cố, điều chuyển

| Mã | Mức | Lớn | Vấn đề | Cần làm | Xong khi |
|---|---|---|---|---|---|
| BE1-13 | P0 | S | Code ảnh sự cố đã xong nhưng còn ở nhánh riêng; trên `dev`, ảnh vẫn gửi dạng base64 | Mở PR vào `dev` và merge trước mọi việc khác | `dev` có API lấy link tải ảnh sự cố; test đạt |
| BE1-15 | P0 | M | Đổi đơn đã cọc làm giá tăng: phần cọc thêm bị trừ khỏi `remaining_amount`, trong khi API chỉ nhận cọc của đơn `PENDING_DEPOSIT`. Khoản này không thu được | Sửa `computeModificationDeposit`: phần chưa trả nằm trong `remaining_amount` (theo mục 3, câu 4) | Tiền đã trả + `remaining_amount` = giá mới, có test |
| BE1-16 | P0 | M | Đổi xe giữa chuyến không cập nhật `checkout_odometer`. Nếu xe mới có ODO thấp hơn xe cũ thì không nhận trả xe được. Cũng không kiểm tra chi nhánh và bảo hiểm của xe mới | Trong `prepareSwapVehicle`: ghi ODO xe mới, chặn xe khác chi nhánh hoặc hết bảo hiểm | Đổi sang xe ODO thấp hơn rồi trả xe vẫn thành công |
| BE1-17 | P0 | S | Hủy đơn và xử lý sự cố ghi khoản hoàn tiền là `SUCCESS` ngay, dù chưa ai chuyển tiền | Ghi `PENDING` ở `cancelBooking` và `incidents.service.ts`. Làm sau BE2-19 | Khoản hoàn chỉ thành `SUCCESS` khi nhân viên xác nhận |
| BE1-18 | P1 | M | Đặt được đơn có giờ nhận xe trong quá khứ. Khách hủy sau giờ nhận xe vẫn được hoàn đủ. Không có xử lý khách không đến | Chặn giờ quá khứ, chừa khoảng trễ nhỏ cho đơn tại quầy; áp dụng mục 3, câu 5 | Có test cho cả ba trường hợp |
| BE1-19 | P1 | M | `modifyBooking` giữ xe đã gán khi đổi chi nhánh hoặc đổi giờ, và không dùng khóa chống đặt trùng như lúc tạo đơn | Bỏ gán khi xe không còn hợp lệ; kiểm tra xe trống trong cùng một khóa | Hai yêu cầu đồng thời không lấy cùng chiếc xe cuối |
| BE1-20 | P1 | M | Đơn quá hạn chuyển sang `INCIDENT_PROCESSING` và xe sang `LOST` mà không có hồ sơ sự cố, nên trang Sự cố không có gì để xử lý | Tạo `incident_reports` khi chuyển trạng thái; áp dụng mục 3, câu 2 | Đơn quá hạn hiện ở trang Sự cố |
| BE1-21 | P1 | M | Kiểm tra sức chứa không tính xe đang trên đường tới. Duyệt lệnh không kiểm tra lại trạm đi có thiếu xe không. Sửa lệnh thì xóa rồi mới thêm lại xe; lỗi đọc dữ liệu bị bỏ qua | Cộng xe của các lệnh đã duyệt và đang chuyển; kiểm tra trạm đi khi duyệt; sửa lệnh trong một transaction | Hai lệnh cùng tới một trạm không làm vượt `max_capacity` |
| BE1-22 | P1 | S | Công nợ sinh từ sự cố không có hạn trả, và chỉ khóa khách khi mất xe. Tổng tiền đã trả không trừ khoản hoàn và khoản đảo | Thêm `due_date`, khóa khách cho mọi khoản nợ, sửa `computeAgreementPaidAmount` | Công nợ sự cố giống công nợ lúc trả xe |
| BE1-23 | P2 | S | Hủy đơn không trả lại lượt dùng mã khuyến mãi. Gia hạn báo "đã thông báo quản lý" nhưng không có code gửi thông báo | Trả lượt mã khi hủy đơn đã cọc; sửa câu thông báo cho đúng | |
| BE1-24 | P2 | M | Đổi xe ghi đè xe cũ, nên phạt nguội của xe cũ không tìm ra khách | Lưu lịch sử đổi xe bằng migration mới | |

## 5. TRẠNG: giao nhận xe, thanh toán, công nợ, tác vụ định kỳ

| Mã | Mức | Lớn | Vấn đề | Cần làm | Xong khi |
|---|---|---|---|---|---|
| BE2-19 | P0 | M | Không có API nào chuyển khoản hoàn tiền từ `PENDING` sang `SUCCESS` | Thêm API xác nhận đã hoàn cho ADMIN và MANAGER, kèm mã giao dịch ngân hàng; giới hạn theo chi nhánh. Cập nhật `@shared/types` và OpenAPI | Xác nhận hai lần thì lần sau bị từ chối |
| BE2-20 | P0 | M | Đảo giao dịch gồm nhiều bước ghi rời và bỏ qua lỗi, có thể đảo xong mà hợp đồng hoặc công nợ không đổi | Gộp `reversePayment` và `rollbackReversedEffects` vào `applyWritePlan` | Một bước lỗi thì không có gì thay đổi |
| BE2-21 | P0 | M | Hai lần thu tiền thuê cùng lúc có thể ghi đè nhau. Khách trả thừa qua VNPAY thì phần thừa biến mất | Thêm `remaining_amount` cũ vào điều kiện ghi; phần thừa tạo khoản hoàn `PENDING` | Có test thu đồng thời và trả thừa |
| BE2-22 | P0 | M | `PUT /debts/:id` đặt được `PAID` mà không có giao dịch thu tiền. MANAGER và STAFF xem được công nợ của chi nhánh khác, MANAGER còn sửa và hủy được. Lỗi đọc công nợ bị coi là hết nợ và mở khóa khách | Chỉ cho `PAID` qua thanh toán; lọc theo chi nhánh; lỗi đọc thì dừng lại | Công nợ `PAID` nào cũng có giao dịch đi kèm |
| BE2-23 | P1 | M | Giao xe nhận cả xe đang giữ cho hợp đồng khác, không bắt buộc 4 ảnh, không kiểm tra tiền còn thiếu | Kiểm tra xe đúng của hợp đồng này, đủ 4 ảnh; áp dụng mục 3, câu 1 | Có test từng trường hợp bị từ chối |
| BE2-24 | P1 | M | Cảnh báo bảo hiểm bỏ sót xe **đã** hết hạn. Giao dịch VNPAY bỏ dở của đơn còn hiệu lực nằm `PENDING` mãi. Lỗi truy vấn cảnh báo bị bỏ qua | Tính cả xe đã hết hạn; đóng giao dịch VNPAY quá hạn; báo lỗi rõ | |
| BE2-25 | P1 | S | Thu nợ qua VNPAY không ghi chi nhánh. Khoản phụ thu và hoàn tiền nhập tay không giới hạn số tiền. Lọc `endDate` theo giờ UTC | Ghi chi nhánh, chặn hoàn quá số đã thu, lọc theo giờ Việt Nam | Báo cáo theo chi nhánh có đủ khoản thu nợ |
| BE2-26 | P2 | S | Quét phạt nguội cần `TRAFFIC_FINE_API_URL`; không có thì bỏ qua | Chuẩn bị nguồn dữ liệu mẫu, hoặc khi demo thì tạo công nợ phạt nguội bằng tay | |

## 6. SANG: đăng nhập, dữ liệu nền, báo cáo, Supabase, CI

| Mã | Mức | Lớn | Vấn đề | Cần làm | Xong khi |
|---|---|---|---|---|---|
| BE3-20 | P0 | S | `Database/README.md` chưa ghi migration `015` và `017` đã chạy trên Supabase chung. Bản 23/12 ghi mới có 1 ADMIN, chưa có MANAGER và STAFF | Kiểm tra, chạy nếu thiếu, ghi ngày chạy. Tạo tài khoản và dữ liệu mẫu cho 3 chi nhánh. Đủ cấu hình VNPAY sandbox và SMTP | Cả nhóm chạy được với cùng một database |
| BE3-21 | P0 | S | Backend bỏ qua `kyc_status`, `maintenance_interval_km` và `last_maintenance_odo` vì DTO không khai báo. Admin đổi trạng thái KYC hoặc chu kỳ bảo dưỡng thì báo thành công nhưng không lưu. Tắt chế độ demo thì bước duyệt KYC trong kịch bản demo không lưu được | Thêm vào DTO. Chỉ nhân viên được đổi `kyc_status`; `ORIGINAL_VERIFIED` chỉ đặt qua `verify-original`. Khách không được đổi `user_id` | Đổi trên admin, tải lại trang vẫn còn |
| BE3-22 | P1 | M | Không có CI, lint không chạy | Cài ESLint cho 3 ứng dụng. Thêm GitHub Actions: build types, test backend, build cả ba. **Nên làm sớm** | PR lỗi build hoặc test thì hiện đỏ |
| BE3-23 | P1 | S | Đăng nhập và gửi OTP không giới hạn số lần gọi | Thêm giới hạn theo IP ở các API `auth` | Gọi dồn dập thì nhận 429 |
| BE3-24 | P1 | M | STAFF sửa được mọi trạng thái và ODO của xe. Hủy phiếu bảo dưỡng luôn đưa xe về `AVAILABLE` | Giới hạn các bước chuyển trạng thái, không cho giảm ODO; hủy phiếu thì trả xe về trạng thái trước đó | Không đưa được xe đang `RENTED` về `AVAILABLE` bằng form sửa xe |
| BE3-25 | P1 | S | Khách `ORIGINAL_VERIFIED` thiếu ngày sinh, hạn hoặc hạng bằng lái vẫn đặt được xe. API `eligibility` không xét KYC | Thiếu thông tin thì từ chối kèm lý do; `eligibility` dùng chung quy tắc với lúc đặt xe | Hai nơi cho cùng kết quả |
| BE3-26 | P1 | S | Mã khuyến mãi tính ngày theo UTC. Mã nhập tay chỉ cần một dòng xe phù hợp, còn mã tự chọn cần tất cả | Dùng giờ Việt Nam và một quy tắc chung | |
| BE3-27 | P1 | S | Doanh thu theo chi nhánh chưa trừ hoàn tiền, theo ngày thì có. OpenAPI thiếu 4 API: `POST /auth/login`, `POST /auth/register`, `GET` và `DELETE /surcharge-policies/{id}` | Trả cả doanh thu gộp và thực thu; bổ sung OpenAPI | Hai báo cáo khớp nhau trong cùng khoảng ngày |
| BE3-28 | P2 | S | `storage.helper.ts` và `storage.service.ts` trùng chức năng. `Backend/README.md` còn ghi các service là khung rỗng | Gộp lại, sửa README, xóa các nhánh đã merge | |

## 7. SINH: toàn bộ Frontend

### Admin

| Mã | Mức | Lớn | Vấn đề | Cần làm | Chờ |
|---|---|---|---|---|---|
| FE-ADMIN-10 | P0 | S | Thiếu biến `NEXT_PUBLIC_DEMO_MODE` thì admin lặng lẽ hiện dữ liệu giả. `Frontend/client/.env.example` cũng đang bật demo | Chỉ bật demo khi biến bằng `'true'`; file mẫu để `false`; hiện nhãn "Dữ liệu demo" khi bật | |
| FE-ADMIN-11 | P0 | S | Form tạo lệnh điều chuyển điền sẵn biển số xe tải, tên và số điện thoại tài xế giả, bấm lưu là vào database thật. Không tải được sức chứa thì tự coi là còn 50 chỗ | Để trống các ô; trạm đi mặc định là chi nhánh của người dùng; lỗi thì báo lỗi | |
| FE-ADMIN-12 | P0 | S | Xác nhận cọc luôn ghi là chuyển khoản, kể cả khi thu tiền mặt. Hủy đơn luôn ghi khách tự hủy | Cho chọn hình thức thu và lý do hủy | |
| FE-ADMIN-13 | P0 | S | Trang giao dịch không có nút xác nhận đã hoàn tiền | Thêm nút và bộ lọc "Chờ hoàn" | BE2-19 |
| FE-ADMIN-14 | P1 | M | Nhận trả xe: mỗi hợp đồng chỉ báo hư hại được một xe; phí phụ kiện và vệ sinh dồn vào xe đầu | Nhập riêng cho từng xe | |
| FE-ADMIN-15 | P1 | M | Giao xe: chọn được hợp đồng ở mọi trạng thái, đến bước cuối mới báo lỗi; phụ kiện nhập chung cho mọi xe | Chỉ hiện đơn `CONFIRMED`; nhập phụ kiện từng xe; thu đủ tiền trước khi giao | BE2-23 |
| FE-ADMIN-16 | P1 | S | Trang sự cố: danh sách xe thay thế không lọc | Kiểm tra lại tải ảnh sau khi merge; lọc xe theo dòng, giá và chi nhánh | BE1-13, BE1-16 |
| FE-ADMIN-17 | P1 | S | Form khách hàng thiếu ngày sinh, ngày cấp và hạn bằng lái, địa chỉ | Thêm các ô; bỏ lựa chọn `ORIGINAL_VERIFIED`, dùng nút đối chiếu bản gốc | BE3-21 |
| FE-ADMIN-18 | P1 | M | Trang chủ chỉ hiện sức chứa chi nhánh đầu tiên. Cảnh báo bảo hiểm, bảo dưỡng và quá hạn đã có API nhưng admin chưa gọi | Hiện đủ chi nhánh theo quyền; thêm khối cảnh báo từ `/scheduler/alerts` | |
| FE-ADMIN-19 | P1 | S | Công nợ: chưa cấu hình nguồn phạt nguội mà vẫn báo "Đã quét 0 xe"; tạo nợ không gắn được hợp đồng và ảnh | Hiện đúng thông báo của backend; thêm hai ô này | |
| FE-ADMIN-20 | P1 | S | Biểu phí đã tắt biến mất khỏi danh sách nên không bật lại được; dòng xe ngưng kinh doanh cũng vậy. MANAGER thấy nút chỉ ADMIN dùng được | Gọi với `includeInactive=true`; ẩn nút theo vai trò | |
| FE-ADMIN-21 | P2 | L | Chưa có giao diện sửa đơn. Đơn tại quầy chỉ một xe, không có mã khuyến mãi, không thêm nhanh khách | Bổ sung | BE1-19 |
| FE-ADMIN-22 | P2 | S | Mỗi lần chuyển trang gọi lại 5 API. Vài kiểu dữ liệu khai báo lại dù `@shared/types` đã có | Lưu tạm kết quả; dùng kiểu chung | |

### Web khách

| Mã | Mức | Lớn | Vấn đề | Cần làm | Chờ |
|---|---|---|---|---|---|
| FE-CLIENT-07 | P0 | S | Trang thanh toán hiện một số tài khoản ngân hàng ghi cứng trong code, không có mã QR, không có cách báo đã chuyển. Khách chuyển tiền xong đơn vẫn tự hủy sau 15 phút | Ẩn lựa chọn này (mục 3, câu 6) | |
| FE-CLIENT-08 | P0 | S | Nút "trả thêm cọc" sau khi đổi đơn luôn bị backend từ chối | Thay bằng thông báo phần chênh lệch sẽ thu khi nhận xe | BE1-15 |
| FE-CLIENT-09 | P1 | M | Phiên hết hạn là khách bị đăng xuất, kể cả khi đang đặt xe | Tự gia hạn phiên, làm giống `api-client.ts` của admin | |
| FE-CLIENT-10 | P1 | S | Số CCCD và hạng bằng lái bị ghi vào ghi chú hợp đồng. Bằng A1 cấp trước 01/01/2025 bị chặn dù backend cho phép | Bỏ thông tin giấy tờ khỏi ghi chú; dùng cùng quy tắc với backend | |
| FE-CLIENT-11 | P1 | S | Trả nợ qua VNPAY xong bị đưa về trang đơn thuê hoặc nhầm hợp đồng | Phân biệt trả nợ và trả tiền đơn khi quay về | |
| FE-CLIENT-12 | P2 | M | Lọc "Tất cả" trạm gọi số API bằng số dòng xe × số chi nhánh và nuốt lỗi. Kiểm tra từng mã khuyến mãi mỗi lần đổi lựa chọn. Đơn nhiều xe không đổi được dòng xe | Giảm số lần gọi, hiện lỗi, hỗ trợ đơn nhiều xe | |

### Cả hai web

| Mã | Mức | Lớn | Vấn đề | Cần làm | Chờ |
|---|---|---|---|---|---|
| FE-WEB-01 | P1 | S | Next.js 14.2.3 có lỗ hổng bảo mật đã công bố (npm cảnh báo khi cài) | Nâng lên bản vá mới nhất của nhánh 14.2, build lại cả hai web | |

## 8. Thứ tự làm

1. **Chuẩn bị.** Nhóm chốt mục 3. THUẬN merge BE1-13. SANG làm BE3-20 và BE3-22. Mọi người cập nhật máy từ `dev`.
2. **P0.** TRẠNG làm BE2-19 trước tiên vì BE1-17 và FE-ADMIN-13 đang chờ. THUẬN làm BE1-15 trước BE1-16. Trong lúc chờ, SINH làm FE-ADMIN-10, 11, 12 và FE-CLIENT-07.
3. **Chạy trọn luồng lần 1** trên Supabase thật, tắt demo. Lỗi mới tìm được xếp trước các việc P1.
4. **P1.** Backend xong việc nào thì báo SINH nối giao diện việc đó.
5. **Chạy trọn luồng lần 2** theo mục 9, rồi tập demo theo `Demo_UI_Script_SE100.docx`.
6. **Chốt bản nộp.** Merge `dev` vào `main`. `main` đang có 3 merge commit mà `dev` chưa có, nên merge `main` vào `dev` trước.

**Quy ước**

- Migration mới bắt đầu từ `018`, không sửa file cũ. Báo nhau số trước khi tạo, vì đã có hai file trùng số `010` và hai file trùng số `011`.
- Đổi API thì sửa theo thứ tự: `@shared/types`, build types, OpenAPI, rồi code.
- Mỗi việc một nhánh và một PR vào `dev`, kèm test cho lỗi vừa sửa.
- Nếu GitHub Issues đã dùng các mã trên thì đổi lại cho khớp.

## 9. Nghiệm thu

Dùng [danh sách ở mục 11 của bản trước](backend-task-allocation.md#11-nghiệm-thu), thêm các bước bên dưới. Người thử không phải người viết phần đó:

| Người thử | Phần cần thử |
|---|---|
| **THUẬN** | Giao nhận xe, thanh toán, công nợ (phần của TRẠNG) |
| **TRẠNG** | Đăng nhập, phân quyền, KYC, khuyến mãi, báo cáo (phần của SANG) |
| **SANG** | Đặt xe, đổi và hủy đơn, sự cố, điều chuyển (phần của THUẬN) |
| **SINH** | Sửa lỗi giao diện ba người kia báo |

Cả ba thử qua giao diện web, nên phần Frontend của SINH cũng được kiểm tra cùng lúc.


- [ ] Đổi đơn đã cọc sang xe đắt hơn: tổng tiền thu đúng bằng giá mới.
- [ ] Đổi xe giữa chuyến do sự cố, sau đó trả xe và đóng hợp đồng được.
- [ ] Hủy đơn đã cọc: có khoản chờ hoàn; nhân viên xác nhận xong thì báo cáo mới trừ tiền.
- [ ] Đảo một giao dịch thu nợ: công nợ mở lại và khách bị khóa lại.
- [ ] Hợp đồng 2 xe, cả hai hư hại: phí ghi đúng từng xe.
- [ ] MANAGER chi nhánh A không xem hoặc sửa được công nợ của chi nhánh B.
- [ ] Duyệt KYC trên admin, tải lại trang vẫn giữ trạng thái.
- [ ] Khách để trang mở quá thời hạn phiên vẫn đặt xe tiếp được.
- [ ] CI xanh trên `dev`; cả hai web chạy với `NEXT_PUBLIC_DEMO_MODE=false`.

## 10. Phạm vi kiểm tra

- **Đã chạy:** cài thư viện, build types, 320 test backend, build backend và hai web. Lint lỗi vì chưa cài ESLint.
- **Đã đọc:** toàn bộ module backend, phần lớn trang admin và web khách, danh sách API trong OpenAPI, các trường trong DTO so với `@shared/types`.
- **Chưa đọc kỹ:**
  - Admin: xe, chi nhánh, dòng xe, khuyến mãi, nhân sự, báo cáo và GPS.
  - Web khách: trang chủ, đăng ký, quên mật khẩu, danh sách đơn, chi tiết xe.
  - Backend và database: nhận diện giấy tờ (OCR), các file SQL cũ, dữ liệu mẫu.
- **Chưa làm:** chạy với Supabase thật, mở web trên trình duyệt, thử VNPAY và email OTP, đọc Issues và PR trên GitHub.
