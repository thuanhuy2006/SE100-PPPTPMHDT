---
version: alpha
name: MotoRental-admin-design-system
description: Hệ thống thiết kế cho Cổng quản trị MotoRental (nhân viên trạm, quản lý chi nhánh, Admin). Nền tảng thị giác kế thừa Airtable - canvas trắng, mực near-black, đường kẻ hairline mảnh, chữ weight khiêm tốn, bo góc vừa phải - nhưng được viết lại cho phần mềm vận hành dữ liệu dày. Nút chính màu near-black, sidebar dùng chính màu mực làm bề mặt tối, màu nhấn chỉ dành cho trạng thái nghiệp vụ. Ưu tiên đọc nhanh bảng, thao tác chính xác ở quầy và trên tablet.

colors:
  primary: "#181d26"
  primary-active: "#0d1218"
  ink: "#181d26"
  body: "#333840"
  muted: "#41454d"
  subtle: "#5f6670"
  hairline: "#dddddd"
  border-strong: "#9297a0"
  canvas: "#ffffff"
  surface-soft: "#f8fafc"
  surface-strong: "#e0e2e6"
  surface-dark: "#181d26"
  surface-dark-elevated: "#232834"
  on-primary: "#ffffff"
  on-dark: "#ffffff"
  on-dark-muted: "#a9afb9"
  link: "#1b61c9"
  link-active: "#1a3866"
  info: "#254fad"
  info-border: "#458fff"
  info-bg: "#e8effc"
  success: "#006400"
  success-border: "#39bf45"
  success-bg: "#e6f2e6"
  warning: "#6b4a00"
  warning-border: "#d9a441"
  warning-bg: "#fbf1d9"
  attention: "#8a3a0a"
  attention-border: "#fcab79"
  attention-bg: "#fee9dc"
  danger: "#aa2d00"
  danger-border: "#e29a82"
  danger-bg: "#fbe9e3"

typography:
  page-title:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: 24px
    fontWeight: 500
    lineHeight: 1.35
    letterSpacing: 0
  section-title:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: 18px
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: 0
  kpi-value:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: 32px
    fontWeight: 500
    lineHeight: 1.1
    letterSpacing: 0
  label:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: 0
  body:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: 0
  body-lg:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: 0
  button:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: 0
  button-lg:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: 16px
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: 0
  table-header:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: 0.2px
  caption:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: 0.1px
  badge:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: 0
  mono:
    fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: 0

rounded:
  xs: 2px
  sm: 6px
  md: 10px
  lg: 12px
  full: 9999px

spacing:
  xxs: 4px
  xs: 8px
  sm: 12px
  md: 16px
  lg: 24px
  xl: 32px
  xxl: 48px

components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    height: 40px
    padding: 0 16px
  button-primary-active:
    backgroundColor: "{colors.primary-active}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.md}"
  button-primary-lg:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.button-lg}"
    rounded: "{rounded.lg}"
    height: 48px
    padding: 0 24px
  button-secondary:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    height: 40px
    padding: 0 16px
  button-secondary-lg:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.button-lg}"
    rounded: "{rounded.lg}"
    height: 48px
    padding: 0 24px
  button-danger:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.on-primary}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    height: 40px
    padding: 0 16px
  button-ghost:
    backgroundColor: transparent
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    height: 40px
    padding: 0 12px
  button-icon:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    size: 40px
  text-link:
    backgroundColor: transparent
    textColor: "{colors.link}"
    typography: "{typography.body}"
  sidebar:
    backgroundColor: "{colors.surface-dark}"
    textColor: "{colors.on-dark-muted}"
    typography: "{typography.label}"
    width: 240px
  sidebar-item-active:
    backgroundColor: "{colors.surface-dark-elevated}"
    textColor: "{colors.on-dark}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    height: 40px
  top-bar:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    height: 64px
  app-canvas:
    backgroundColor: "{colors.surface-soft}"
    textColor: "{colors.body}"
    typography: "{typography.body}"
    padding: 24px
  card:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: 20px
  kpi-card:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.kpi-value}"
    rounded: "{rounded.md}"
    padding: 20px
  kpi-card-alert:
    backgroundColor: "{colors.danger-bg}"
    textColor: "{colors.danger}"
    typography: "{typography.kpi-value}"
    rounded: "{rounded.md}"
    padding: 20px
  data-table-header:
    backgroundColor: "{colors.surface-soft}"
    textColor: "{colors.muted}"
    typography: "{typography.table-header}"
    height: 40px
  data-table-row:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.body}"
    typography: "{typography.body}"
    height: 48px
  data-table-row-selected:
    backgroundColor: "{colors.info-bg}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    height: 48px
  status-badge-success:
    backgroundColor: "{colors.success-bg}"
    textColor: "{colors.success}"
    typography: "{typography.badge}"
    rounded: "{rounded.sm}"
    height: 24px
    padding: 0 8px
  status-badge-info:
    backgroundColor: "{colors.info-bg}"
    textColor: "{colors.info}"
    typography: "{typography.badge}"
    rounded: "{rounded.sm}"
    height: 24px
    padding: 0 8px
  status-badge-warning:
    backgroundColor: "{colors.warning-bg}"
    textColor: "{colors.warning}"
    typography: "{typography.badge}"
    rounded: "{rounded.sm}"
    height: 24px
    padding: 0 8px
  status-badge-attention:
    backgroundColor: "{colors.attention-bg}"
    textColor: "{colors.attention}"
    typography: "{typography.badge}"
    rounded: "{rounded.sm}"
    height: 24px
    padding: 0 8px
  status-badge-danger:
    backgroundColor: "{colors.danger-bg}"
    textColor: "{colors.danger}"
    typography: "{typography.badge}"
    rounded: "{rounded.sm}"
    height: 24px
    padding: 0 8px
  status-badge-neutral:
    backgroundColor: "{colors.surface-strong}"
    textColor: "{colors.muted}"
    typography: "{typography.badge}"
    rounded: "{rounded.sm}"
    height: 24px
    padding: 0 8px
  status-badge-solid-navy:
    backgroundColor: "{colors.link-active}"
    textColor: "{colors.on-dark}"
    typography: "{typography.badge}"
    rounded: "{rounded.sm}"
    height: 24px
    padding: 0 8px
  status-badge-solid-ink:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.on-dark}"
    typography: "{typography.badge}"
    rounded: "{rounded.sm}"
    height: 24px
    padding: 0 8px
  plate-chip:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.mono}"
    rounded: "{rounded.xs}"
    padding: 2px 8px
  text-input:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: 0 12px
    height: 40px
  text-input-lg:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.body-lg}"
    rounded: "{rounded.sm}"
    padding: 0 16px
    height: 48px
  text-input-focus:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
  text-input-error:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
  alert-banner-danger:
    backgroundColor: "{colors.danger-bg}"
    textColor: "{colors.danger}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: 12px 16px
  alert-banner-warning:
    backgroundColor: "{colors.warning-bg}"
    textColor: "{colors.warning}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: 12px 16px
  restricted-customer-panel:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.on-primary}"
    typography: "{typography.section-title}"
    rounded: "{rounded.lg}"
    padding: 24px
  toast:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: 12px 16px
  modal:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: 24px
  stepper-step-current:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    size: 32px
  stepper-step-done:
    backgroundColor: "{colors.success}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    size: 32px
  photo-slot:
    backgroundColor: "{colors.surface-soft}"
    textColor: "{colors.subtle}"
    typography: "{typography.caption}"
    rounded: "{rounded.md}"
  capacity-bar:
    backgroundColor: "{colors.surface-strong}"
    textColor: "{colors.ink}"
    typography: "{typography.caption}"
    rounded: "{rounded.full}"
    height: 8px
---

## Overview

MotoRental Admin là phần mềm vận hành, không phải trang giới thiệu. Người dùng ngồi quầy lễ tân hoặc cầm tablet ngoài bãi xe, thao tác liên tục từ sáng đến tối, và sai một con số (ODO, tiền cọc, biển số) là thất thoát thật. Vì vậy hệ thống giữ lại phần "tính cách" của Airtable - sạch, điềm tĩnh, mực near-black trên nền trắng, chữ không in đậm - và bỏ toàn bộ ngôn ngữ marketing (hero 96px, card màu lớn, sọc cầu vồng, pricing pill).

Ba nguyên tắc dẫn đường:

1. **Đọc nhanh hơn đẹp.** Mật độ bảng cao, số liệu căn phải và dùng chữ số đều chiều rộng (tabular-nums), trạng thái nhận ra trong một cái liếc.
2. **Màu chỉ để nói trạng thái.** Giao diện cơ bản là trắng, xám và mực. Màu (xanh lá, xanh dương, vàng, cam, đỏ) chỉ xuất hiện ở badge, cảnh báo và chỉ số bất thường, nên khi có màu thì nhân viên biết có việc cần chú ý.
3. **Chống bấm nhầm.** Màn hình thao tác tại quầy và tablet dùng bản "thoáng" (nút 48px, input 48px). Hành động không hoàn tác được phải qua hộp xác nhận hai bước.

Hệ thống có hai chế độ mật độ:

- **Compact** (mặc định): bảng Hợp đồng, Đội xe, Giao dịch. Hàng 48px, khoảng 12-15 dòng trên laptop 14 inch.
- **Comfortable**: wizard Bàn giao xe và Tiếp nhận xe, form tạo hợp đồng. Control 48px, khoảng cách rộng, ảnh lớn.

## Colors

### Brand & Neutral
- **Primary / Ink** (`{colors.primary}` #181d26): nút chính, tiêu đề, chữ mạnh nhất, và cũng là nền sidebar. Giống Airtable, "đen là màu thương hiệu". Không dùng indigo hay xanh dương làm nút chính.
- **Primary Active** (`{colors.primary-active}`): trạng thái nhấn của nút chính.
- **Body** (`{colors.body}` #333840): chữ nội dung và giá trị trong bảng.
- **Muted** (`{colors.muted}` #41454d): chữ phụ, tiêu đề cột bảng, nhãn trường.
- **Subtle** (`{colors.subtle}` #5f6670): placeholder, gợi ý, chữ vô hiệu hóa nhẹ. Tương phản trên nền trắng vẫn đạt AA.
- **Hairline** (`{colors.hairline}` #dddddd): viền 1px của input, thẻ, đường kẻ bảng.
- **Border Strong** (`{colors.border-strong}` #9297a0): viền nút phụ bị vô hiệu hóa, viền biển số.

### Surface
- **Canvas** (`{colors.canvas}` #ffffff): mặt thẻ, bảng, top bar, modal.
- **Surface Soft** (`{colors.surface-soft}` #f8fafc): nền vùng làm việc (app canvas), header bảng, hàng khi rê chuột.
- **Surface Strong** (`{colors.surface-strong}` #e0e2e6): nền thanh tiến trình, badge trung tính, skeleton loading.
- **Surface Dark** (`{colors.surface-dark}` #181d26) và **Surface Dark Elevated** (`{colors.surface-dark-elevated}`): sidebar và mục menu đang chọn. Sidebar luôn tối để giảm chói cho ca tối; vùng nội dung luôn sáng để đối chiếu giấy tờ dưới đèn quầy.
- **On Dark** (`{colors.on-dark}`) và **On Dark Muted** (`{colors.on-dark-muted}` #a9afb9): chữ trên sidebar.

### Link & Focus
- **Link** (`{colors.link}` #1b61c9): link trong văn bản, tab đang chọn, mã hợp đồng bấm được. Nhấn thì chuyển `{colors.link-active}`.
- **Info Border** (`{colors.info-border}` #458fff): viền focus của input và vòng focus bàn phím (ring 2px, offset 2px).

### Semantic (trạng thái nghiệp vụ)
Mỗi nhóm gồm chữ, nền nhạt và viền. Bộ gốc lấy từ Airtable (info, success, coral, mustard, peach); các nền nhạt (`*-bg`) và chữ đậm của warning/attention được suy ra từ màu gốc để đạt tương phản AA, cần kiểm tra lại bằng lint.

| Nhóm | Chữ | Nền | Viền | Ý nghĩa chung |
|---|---|---|---|---|
| success | `{colors.success}` | `{colors.success-bg}` | `{colors.success-border}` | Hoàn tất, sẵn sàng, đã thu đủ |
| info | `{colors.info}` | `{colors.info-bg}` | `{colors.info-border}` | Đang diễn ra, đã duyệt |
| warning | `{colors.warning}` | `{colors.warning-bg}` | `{colors.warning-border}` | Chờ xử lý, chờ duyệt, cảnh báo nhẹ |
| attention | `{colors.attention}` | `{colors.attention-bg}` | `{colors.attention-border}` | Cần làm việc ngay (vệ sinh, sự cố) |
| danger | `{colors.danger}` | `{colors.danger-bg}` | `{colors.danger-border}` | Hủy, hỏng, nợ, vi phạm |

### Status Badge Mapping
Mọi badge gồm **icon + nhãn tiếng Việt**, không chỉ dựa vào màu (để người khó phân biệt màu vẫn đọc được). Mã trạng thái tiếng Anh (`AVAILABLE`...) chỉ dùng trong code, không hiện lên giao diện.

**Xe vật lý (VehicleStatus)**

| Trạng thái | Nhãn | Badge | Icon gợi ý |
|---|---|---|---|
| `AVAILABLE` | Sẵn sàng | success | check-circle |
| `RESERVED` | Đã giữ chỗ | warning | clock |
| `RENTED` | Đang thuê | info | bike |
| `IN_TRANSIT` | Đang chuyển trạm | solid-navy (nền `{colors.link-active}`, chữ trắng) | truck |
| `CLEANING` | Chờ vệ sinh | attention | spray-can |
| `MAINTENANCE` | Bảo dưỡng | danger | wrench |
| `DECOMMISSIONED` | Đã thanh lý | neutral | archive |
| `LOST` | Mất / thất lạc | solid-ink (nền `{colors.ink}`, chữ trắng) | alert-octagon |

**Hợp đồng (AgreementStatus)**

| Trạng thái | Nhãn | Badge |
|---|---|---|
| `PENDING_DEPOSIT` | Chờ cọc | warning |
| `CONFIRMED` | Đã xác nhận | success |
| `CHECKED_OUT` | Đang thuê | info |
| `INCIDENT_PROCESSING` | Đang xử lý sự cố | attention |
| `COMPLETED` | Hoàn thành | neutral |
| `CANCELLED` | Đã hủy | danger |

`COMPLETED` dùng neutral thay vì success để `CONFIRMED` (cần hành động tiếp) và `COMPLETED` (đã xong) không cùng một màu xanh lá.

**Thanh toán**: `UNPAID` Chưa thanh toán (danger), `DEPOSITED` Đã cọc (warning), `FULLY_PAID` Đã thanh toán đủ (success).

**Lệnh điều chuyển**: `PENDING` Chờ duyệt (warning), `APPROVED` Đã duyệt (info), `IN_TRANSIT` Đang vận chuyển (solid-navy), `COMPLETED` Hoàn tất (success), `CANCELLED` Đã hủy (danger).

**Công nợ**: `UNPAID` Chưa thu (danger), `PAID` Đã thu (success), `CANCELLED` Đã miễn (neutral).

**Khách hàng**: `ORIGINAL_VERIFIED` Đã đối chiếu giấy tờ gốc (success), `PRE_VERIFIED` Đã kiểm tra ảnh online (info), `PENDING` Chưa xác minh (warning). Khách `is_restricted` dùng badge **danger đặc** (nền `{colors.danger}`, chữ trắng, icon ban) kèm chữ "Bị hạn chế thuê".

## Typography

### Font Family
**Inter** cho toàn bộ giao diện. Airtable dùng Haas có bản quyền; file gốc đã ghi Inter là bản thay thế gần nhất, và Inter hiển thị dấu tiếng Việt chuẩn. Fallback: `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`. Dùng `font-variant-numeric: tabular-nums` cho mọi số: tiền, ODO, số lượng, phần trăm.

**JetBrains Mono** (`{typography.mono}`) chỉ dành cho mã định danh: mã hợp đồng (`#AG-882194`), mã lệnh điều chuyển (`#TRF-0012`), biển số xe. Số tiền KHÔNG dùng mono; dùng Inter tabular-nums, căn phải, có dấu phân cách nghìn và đơn vị `đ`.

### Hierarchy

| Token | Size | Weight | Line height | Dùng cho |
|---|---|---|---|---|
| `{typography.page-title}` | 24px | 500 | 1.35 | Tiêu đề trang |
| `{typography.section-title}` | 18px | 500 | 1.4 | Tiêu đề khối, card, modal |
| `{typography.kpi-value}` | 32px | 500 | 1.1 | Con số KPI |
| `{typography.label}` | 14px | 500 | 1.4 | Nhãn trường, mục menu, tab |
| `{typography.body}` | 14px | 400 | 1.45 | Nội dung, ô bảng, input |
| `{typography.body-lg}` | 16px | 400 | 1.5 | Input và nội dung trong wizard |
| `{typography.button}` / `{typography.button-lg}` | 14px / 16px | 500 | 1.4 | Nhãn nút |
| `{typography.table-header}` | 12px | 500 | 1.3 | Tiêu đề cột |
| `{typography.caption}` | 12px | 400 | 1.4 | Gợi ý, thời gian, ghi chú phụ |
| `{typography.badge}` | 12px | 500 | 1.2 | Nhãn badge |
| `{typography.mono}` | 13px | 500 | 1.3 | Mã hợp đồng, biển số |

### Principles
- **Tối đa weight 500.** Không dùng 600, 700, 900. Nhấn mạnh bằng cỡ chữ, màu mực đậm hơn hoặc vị trí. Điều này khác tài liệu đặc tả ban đầu (bold 700, KPI black 900); lý do: hệ thống kế thừa triết lý "không in đậm để nhấn mạnh" của Airtable, và bảng nhiều chữ đậm thì mất điểm nhấn.
- **Tiêu đề cột bảng không viết hoa toàn bộ.** Chữ Việt viết hoa khiến dấu chồng dấu, khó đọc, nên giữ chữ thường 12px, màu `{colors.muted}`.
- Cỡ chữ tối thiểu 12px, chỉ dùng cho badge, caption, tiêu đề cột. Nội dung chính 14px; trong wizard tablet tăng lên 16px.

## Layout

### Spacing System
Đơn vị cơ sở 4px. Token `{spacing.xxs}` 4 · `{spacing.xs}` 8 · `{spacing.sm}` 12 · `{spacing.md}` 16 · `{spacing.lg}` 24 · `{spacing.xl}` 32 · `{spacing.xxl}` 48. Không có khoảng cách 96px kiểu marketing.
- Padding vùng làm việc: 24px (16px trên mobile).
- Padding card: 20px; khoảng cách giữa các card: 16-24px.
- Hàng bảng Compact: cao 48px, padding ngang 16px. Header bảng cao 40px.

### App Shell
- **Sidebar** 240px cố định, nền `{colors.surface-dark}`. Nhóm menu có tiêu đề nhỏ `{typography.caption}` màu `{colors.on-dark-muted}`. Mục đang chọn: nền `{colors.surface-dark-elevated}`, chữ trắng, thanh dọc 2px màu `{colors.info-border}` bên trái. Từ 768-1024px thu thành rail 72px chỉ có icon; dưới 768px thành drawer mở bằng nút hamburger.
- **Top bar** cao 64px, nền trắng, viền dưới hairline. Trái: tên trang hoặc breadcrumb. Giữa: ô tìm kiếm toàn cục. Phải: bộ chọn chi nhánh, chuông thông báo, avatar kèm vai trò.
  - **Admin**: dropdown "Tất cả chi nhánh / từng chi nhánh".
  - **Quản lý, Nhân viên**: chip chi nhánh cố định, không đổi được.
- **Vùng nội dung**: nền `{colors.surface-soft}`, nội dung nằm trong card trắng viền hairline. Chiều rộng tối đa 1440px cho bảng; các trang form/wizard giới hạn khoảng 960px.

### Menu theo vai trò
Menu hiển thị theo quyền, không dùng màu để phân vai.

| Nhóm | Mục | Nhân viên | Quản lý | Admin |
|---|---|:---:|:---:|:---:|
| Tổng quan | Dashboard (phạm vi trạm / toàn hệ thống) | ✅ | ✅ | ✅ |
| Vận hành | Bàn giao xe, Tiếp nhận xe, Hợp đồng | ✅ | ✅ | ✅ |
| Đội xe | Đội xe, Chi nhánh, Lệnh điều chuyển | ✅ | ✅ | ✅ |
| Đội xe | Dòng xe & giá thuê | ❌ | ❌ | ✅ |
| Tài chính & Khách hàng | Khách hàng, Công nợ bồi thường, Giao dịch | ✅ | ✅ | ✅ |
| Tài chính & Khách hàng | Khuyến mãi | ❌ | ❌ | ✅ |
| Hệ thống | Báo cáo (phạm vi trạm / toàn hệ thống) | ✅ | ✅ | ✅ |
| Hệ thống | Biểu phí phụ thu | xem | sửa cấp trạm | sửa toàn quốc |
| Hệ thống | Tài khoản & phân quyền | ❌ | ❌ | ✅ |

Quy tắc hiển thị quyền:
- **Cả module không có quyền**: ẩn mục menu.
- **Có quyền xem nhưng không có quyền thao tác**: vẫn hiện nút, ở trạng thái vô hiệu hóa, kèm tooltip nêu lý do ("Cần quyền Quản lý để duyệt").
- **Nhân viên hủy hợp đồng / hoàn cọc**: nút đổi nhãn thành "Gửi yêu cầu hủy" (gửi cho Quản lý duyệt) thay vì "Hủy hợp đồng".
- Dữ liệu ngoài phạm vi chi nhánh không hiển thị, không chỉ làm mờ.

## Elevation & Depth

Phẳng, ưu tiên đường kẻ hơn đổ bóng.

| Mức | Xử lý | Dùng cho |
|---|---|---|
| Flat | Không viền, không bóng | Nền app, top bar, sidebar |
| Hairline | Viền 1px `{colors.hairline}` | Card, bảng, input, nút phụ |
| Overlay | Bóng mờ nhẹ (0 8px 24px, alpha thấp) + lớp phủ `{colors.ink}` 48% | Modal, dropdown, toast, drawer |
| Focus | Ring 2px `{colors.info-border}`, offset 2px | Mọi phần tử focus bằng bàn phím |

Không có gradient, mesh, kính mờ hay bóng "glow" trong giao diện quản trị.

## Shapes

| Token | Giá trị | Dùng cho |
|---|---|---|
| `{rounded.xs}` | 2px | Chip biển số (gần với biển số thật) |
| `{rounded.sm}` | 6px | Input, badge, mục menu |
| `{rounded.md}` | 10px | Nút mặc định, card, KPI, alert, toast, photo slot |
| `{rounded.lg}` | 12px | Nút lớn (48px), modal, panel cảnh báo toàn màn hình |
| `{rounded.full}` | 9999px | Avatar, bước của stepper, thanh capacity |

Không dùng pill cho nút. Nếu cần dạng pill cho tag lọc, dùng `{rounded.full}` có chủ đích.

## Components

> Khác với Airtable gốc (không tài liệu hóa hover), giao diện quản trị **có** trạng thái hover và focus vì người dùng thao tác bằng chuột và bàn phím cả ngày. Hover chỉ đổi nền rất nhẹ, `transition 150ms ease-in-out`, và tôn trọng `prefers-reduced-motion`.

### Buttons
- **`button-primary`**: nút chính, nền mực, chữ trắng. Mỗi vùng thao tác chỉ có **một** nút chính (ví dụ "Tạo hợp đồng", "Xác nhận bàn giao & In phiếu"). Cao 40px; trên tablet và wizard dùng **`button-primary-lg`** cao 48px.
- **`button-secondary`**: nền trắng, viền hairline, chữ mực. Cặp với nút chính ("Quay lại", "Hủy").
- **`button-danger`**: nền `{colors.danger}`, chữ trắng; chỉ dùng trong modal xác nhận hành động phá hủy, không dùng ngoài bảng.
- **`button-ghost`**: không nền, dùng cho thao tác nhẹ trong hàng bảng ("Xem", "Gọi khách").
- **`button-icon`**: 40px (44px trên thiết bị cảm ứng). Mọi nút chỉ có icon phải có `aria-label` và tooltip.
- Hover: nút chính đậm dần về `{colors.primary-active}`; nút phụ và ghost nền `{colors.surface-soft}`.
- Disabled: nền `{colors.surface-strong}`, chữ `{colors.subtle}`, con trỏ not-allowed; luôn có tooltip lý do.

### KPI Cards
**`kpi-card`**: trắng, viền hairline, padding 20px. Gồm nhãn `{typography.label}` màu muted, giá trị `{typography.kpi-value}` tabular-nums, dòng phụ `{typography.caption}`. Mức thay đổi so kỳ trước dùng chữ success (tăng) hoặc danger (giảm) kèm mũi tên, không dùng riêng màu. **`kpi-card-alert`** (nền danger-bg) chỉ dành cho chỉ số bất thường như công nợ tồn đọng hoặc xe trễ hạn; tối đa 1-2 thẻ tô màu trên một dashboard.

KPI chuẩn: Tổng đội xe (kèm số xe đang thuê/sẵn sàng/bảo dưỡng), Tỷ lệ khai thác (xanh khi ≥ 65%, vàng khi < 50%), Hợp đồng đang hoạt động, Doanh thu tháng (kèm % so tháng trước), Công nợ tồn đọng.

### Data Table
- Header `{component.data-table-header}`: nền `{colors.surface-soft}`, 12px muted, sticky khi cuộn.
- Hàng cao 48px, đường kẻ hairline; hover nền `{colors.surface-soft}`; hàng được chọn nền `{colors.info-bg}`.
- Cột số tiền và ODO căn phải, tabular-nums. Cột trạng thái dùng badge. Mã hợp đồng dùng mono màu `{colors.link}` (bấm mở chi tiết).
- Cột thao tác cuối hàng, tối đa 1 nút hành động chính theo ngữ cảnh + menu "...".
- Nút hành động theo trạng thái ở bảng Hợp đồng: `CONFIRMED` chưa có xe → "Gán xe"; `CONFIRMED` đã có xe → "Giao xe"; `CHECKED_OUT` → "Nhận xe".
- Có thanh lọc phía trên: tab trạng thái kèm số đếm, bộ lọc chi nhánh/kênh/khoảng ngày, ô tìm kiếm.
- **Dưới 768px**: bảng chuyển thành danh sách thẻ; mỗi thẻ hiển thị mã, khách, trạng thái và 1 nút hành động chính.

### Status Tabs
Tab lọc trạng thái: chữ `{typography.label}`, đang chọn có chữ mực và gạch chân 2px màu mực, kèm badge số đếm nền `{colors.surface-strong}`. Tab chưa chọn chữ `{colors.muted}`.

### Plate Chip & Vehicle Cell
**`plate-chip`**: nền trắng, viền 1px `{colors.border-strong}`, bo `{rounded.xs}`, chữ mono mực, ví dụ `59-X3 123.45`. Khi hợp đồng chưa gán xe, thay chip bằng nút nhỏ **"Gán xe"** kiểu warning (nền `{colors.warning-bg}`, chữ `{colors.warning}`). Xe đến hạn bảo dưỡng hiện icon mỏ lết màu `{colors.danger}` cạnh biển số; xe sắp hết bảo hiểm TNDS (còn < 15 ngày) hiện ngày hết hạn màu `{colors.warning}`, đã hết hạn màu `{colors.danger}`.

### Inputs & Forms
- **`text-input`**: cao 40px (Compact) hoặc **`text-input-lg`** 48px (Comfortable, wizard, tablet), bo `{rounded.sm}`, viền hairline.
- **Focus**: viền `{colors.info-border}` + ring 2px.
- **Lỗi** (`text-input-error`): viền `{colors.danger}`, thông báo lỗi 12px màu `{colors.danger}` kèm icon bên dưới; không chỉ đổi màu viền. (Tài liệu Airtable gốc chưa có trạng thái này; đây là bổ sung.)
- Nhãn trường nằm phía trên input, `{typography.label}`; trường bắt buộc có dấu `*` màu `{colors.danger}`.
- **Ô tìm kiếm chính** ở Bàn giao xe, Tiếp nhận xe, Hợp đồng: tự focus khi mở trang, hỗ trợ máy quét mã vạch/QR, hiển thị gợi ý phím tắt (`F2` tạo hợp đồng mới).
- Phím tắt: `Enter` sang bước tiếp, `Esc` đóng modal hoặc hủy.

### Wizard Stepper (Bàn giao xe, Tiếp nhận xe)
Dùng chế độ **Comfortable**.
- **Thanh bước** 4 bước, mỗi bước là vòng tròn 32px + nhãn. Bước hiện tại nền mực (`stepper-step-current`), bước đã xong nền `{colors.success}` kèm dấu tích (`stepper-step-done`), bước chưa tới viền hairline chữ muted.
- Nội dung mỗi bước chiếm một card; chân trang dính đáy có "Quay lại" (`button-secondary-lg`) và "Tiếp tục" (`button-primary-lg`, kích hoạt bằng `Enter`). Bước cuối đổi nhãn thành "Xác nhận bàn giao & In phiếu" hoặc "Xác nhận quyết toán".
- Tóm tắt hợp đồng (khách, xe, số tiền còn phải thu) luôn hiển thị ở khung bên phải trên desktop; thu gọn thành thanh trên cùng ở tablet.
- Các ràng buộc cứng (ví dụ ODO trả ≥ ODO giao, bắt buộc báo giá Garage khi có hư hại) hiển thị lỗi ngay tại trường và vô hiệu hóa "Tiếp tục".
- Phụ phí tự động tính (trễ hạn, thiếu phụ kiện, phí rửa xe) hiện thành dòng riêng trong bảng quyết toán, có giải thích cách tính, người dùng không phải tự cộng.

### Photo Slot & Signature Pad
- **`photo-slot`**: ô ảnh tỷ lệ 4:3, nền `{colors.surface-soft}`, viền đứt nét hairline, bo `{rounded.md}`, icon máy ảnh và nhãn góc chụp ("Mặt trước", "Đuôi xe", "Sườn trái", "Sườn phải"). Đã có ảnh: hiển thị ảnh thu nhỏ, dấu tích success ở góc, nút "Chụp lại". Bắt buộc đủ 4 ô mới đi tiếp.
- **Signature pad**: nền trắng, viền hairline, bo `{rounded.md}`, cao tối thiểu 200px, có đường kẻ chân chữ ký và nút "Xóa" để ký lại.

### Alerts & Warnings
- **`alert-banner-danger`**: xe trễ hạn trả > 1 giờ mà khách chưa gia hạn. Đặt đầu Dashboard và trang Hợp đồng, kèm nút "Gọi khách". **Không nhấp nháy** (tài liệu đặc tả ban đầu có yêu cầu nhấp nháy; thay bằng banner tĩnh có chấm xung nhẹ, tắt khi `prefers-reduced-motion`, vì chớp nháy gây xao nhãng và là rủi ro tiếp cận).
- **`alert-banner-warning`**: trạm đạt ≥ 85% sức chứa, có nút gợi ý "Tạo lệnh điều chuyển".
- **`restricted-customer-panel`**: khách `is_restricted` khi mở hợp đồng hoặc tạo đơn mới. Panel nền `{colors.danger}`, chữ trắng, chặn tạo đơn: "Khách hàng đang có khoản nợ bồi thường chưa giải quyết. Không thể tạo đơn mới." Chỉ có nút "Xem công nợ" và "Quay lại"; Admin có thêm "Mở khóa".

### Capacity Bar
**`capacity-bar`**: thanh cao 8px, track `{colors.surface-strong}`. Màu phần đầy theo tỷ lệ: dưới 85% màu `{colors.success-border}`, từ 85% đến dưới 100% màu `{colors.warning-border}`, từ 100% trở lên màu `{colors.danger}`. Luôn kèm nhãn số "42/50 xe · 84%" để không phụ thuộc màu. Ngưỡng cảnh báo 85% đồng nhất cho mọi trạm (tài liệu đặc tả ghi 80% ở một chỗ; hệ thống dùng 85% là ngưỡng cảnh báo, chỉ để cảnh báo/đề xuất điều chuyển, không chặn trả xe).

### Toast
Góc trên bên phải, rộng tối đa 360px, trắng, viền hairline, bo `{rounded.md}`, thanh màu 4px bên trái + icon + nội dung. Ba loại: success (`{colors.success}`), warning (`{colors.warning-border}`), lỗi (`{colors.danger}`). Tự đóng sau **4 giây**; riêng toast **lỗi** nằm lại đến khi người dùng đóng (để không lỡ thông báo quan trọng). Dùng `role="status"` (lỗi dùng `role="alert"`).

### Destructive Confirmation Modal
Modal trắng, bo `{rounded.lg}`, padding 24px, lớp phủ `{colors.ink}` 48%. Cấu trúc: tiêu đề → mô tả hậu quả bằng chữ thường (không in đậm cả đoạn) → trường bắt buộc → hai nút. Nút xác nhận là `button-danger`, **vô hiệu hóa cho đến khi nhập đủ**.

| Hành động | Trường bắt buộc |
|---|---|
| Hủy hợp đồng | Chọn lý do (khách hủy / không đến nhận / lỗi nhà xe...) + ghi chú. Cảnh báo "Xe sẽ được giải phóng, không thể hoàn tác" |
| Miễn/Xóa công nợ (Admin) | Lý do giải trình |
| Hoàn tiền cọc | Hiển thị số tiền và tài khoản thụ hưởng + nhập mật mã xác thực ca trực |
| Thanh lý xe, báo mất | Gõ lại đúng biển số xe |

Nút "Hủy" nhận focus mặc định, `Esc` đóng modal.

### Charts
Biểu đồ dùng palette hạn chế, đồng nhất với badge:
- Đường doanh thu: `{colors.link}`; đường số lượt: `{colors.ink}`; kỳ so sánh: `{colors.border-strong}` nét đứt.
- Cột so sánh chi nhánh: `{colors.link}`; trạm đang chọn: `{colors.ink}`.
- Donut cơ cấu đội xe: dùng đúng màu badge trạng thái xe (Đang thuê = info, Sẵn sàng = success, Đang chuyển = navy, Bảo dưỡng/Vệ sinh = attention/danger), có chú thích bằng chữ và số lượng.
- Lưới và trục dùng `{colors.hairline}`; nhãn trục 12px `{colors.muted}`. Mọi biểu đồ phải có bảng số liệu hoặc tooltip tương đương.

### In ấn (Check-out Slip, Check-in Receipt, Transfer Waybill)
Chạy riêng stylesheet in: nền trắng, chữ mực, không màu trạng thái; mã và biển số dùng mono; số tiền căn phải. Biên bản A4/A5 có khung chữ ký hai bên; phiếu quyết toán K80 (80mm) dùng một cột, 12-13px. Không in sidebar hay top bar.

## Responsive Behavior

| Thiết bị | Width | Thay đổi chính |
|---|---|---|
| Mobile | < 768px | Sidebar thành drawer; bảng thành danh sách thẻ; nút chính full-width ở chân màn hình; ưu tiên tra cứu biển số, nhập ODO |
| Tablet | 768-1024px | Sidebar thu thành rail icon 72px; wizard dùng control 48px, ảnh lớn, signature pad rộng; bảng cuộn ngang với cột mã/trạng thái cố định |
| Desktop | 1024-1440px | Sidebar 240px; bảng đầy đủ cột; wizard hai cột (nội dung + tóm tắt) |
| Wide | > 1440px | Giới hạn nội dung 1440px, thêm lề ngoài thay vì phóng to chữ |

### Touch Targets
- Mọi phần tử bấm được tối thiểu **44 × 44px** trên thiết bị cảm ứng (`pointer: coarse`). Wizard, tablet và các nút thao tác ở quầy dùng **48px**.
- Khoảng cách giữa hai nút bấm cạnh nhau tối thiểu 8px để tránh bấm nhầm khi đeo găng.

## Do's and Don'ts

### Do
- Giữ nút chính màu mực. Chỉ một nút chính trong một vùng thao tác.
- Dùng màu trạng thái đúng bảng map; luôn kèm icon và nhãn chữ.
- Giữ trắng và xám làm nền; để màu dành cho thông tin cần chú ý.
- Dùng tabular-nums cho số, căn phải cột tiền và ODO.
- Dùng mono cho mã hợp đồng, mã lệnh và biển số.
- Hiển thị lý do khi vô hiệu hóa nút do thiếu quyền hoặc điều kiện nghiệp vụ.
- Dùng bản Comfortable cho wizard và mọi màn hình khách đứng chờ.
- Luôn có trạng thái focus bàn phím rõ ràng.

### Don't
- Không dùng link blue làm màu nút chính; không dùng indigo hay màu thương hiệu mới. Màu `{colors.link}` chỉ cho link, tab và biểu đồ.
- Không dùng weight 600, 700, 900.
- Không dùng chữ viết hoa toàn bộ cho tiêu đề cột hay nhãn tiếng Việt.
- Không dùng card màu lớn, hero, gradient, sọc màu, pricing pill của website Airtable.
- Không nhấp nháy hay chớp cảnh báo.
- Không truyền đạt trạng thái chỉ bằng màu.
- Không dùng quá 2 thẻ KPI tô màu trên một dashboard.
- Không dùng `button-danger` ngoài modal xác nhận.
- Không để người dùng thực hiện hủy, hoàn tiền, miễn nợ, thanh lý mà không qua modal xác nhận.
- Không hiển thị dữ liệu ngoài phạm vi chi nhánh của người dùng (trừ Admin).

## Dark Mode (tùy chọn)

Chế độ mặc định là "hybrid": sidebar tối, nội dung sáng. Full dark mode chỉ bật khi người dùng gạt công tắc ở top bar. Các giá trị dưới đây suy ra từ `{colors.ink}`, chưa được kiểm chứng như phần còn lại:

| Vai trò | Giá trị |
|---|---|
| Nền app | `#12151c` |
| Mặt card | `#181d26` (`{colors.ink}`) |
| Mặt nổi (dropdown, hàng hover) | `#232834` |
| Viền | `#2f3643` |
| Chữ chính | `#f1f3f5` |
| Chữ phụ | `{colors.on-dark-muted}` |

Các badge trạng thái giữ cùng hue nhưng đảo thành nền tối trong suốt 16% + chữ sáng hơn; kiểm tra tương phản ≥ 4.5:1 cho từng cặp trước khi phát hành.

## Accessibility

- Tương phản chữ thường ≥ 4.5:1, chữ lớn và số KPI ≥ 3:1 (WCAG 2.1 AA). Cặp chữ-nền của badge cần được lint kiểm tra.
- Focus bàn phím: ring 2px `{colors.info-border}`, offset 2px, không bao giờ `outline: none` mà không thay thế.
- Mọi biểu mẫu có nhãn gắn với input; lỗi được liên kết bằng `aria-describedby`.
- Toast và banner động dùng `aria-live`; modal bẫy focus và trả focus về nút gọi khi đóng.
- Hoạt ảnh chỉ 150ms và tắt khi người dùng bật giảm chuyển động.

## Localization

- Ngôn ngữ giao diện: **tiếng Việt 100%**, sẵn sàng tách file `locales/vi.json` và `locales/en.json`. Chừa 30-40% chiều rộng dư cho bản dịch tiếng Anh ở nhãn nút và tiêu đề cột.
- Thuật ngữ chuẩn: "Bàn giao xe", "Tiếp nhận xe", "Số km ODO", "Lệnh điều chuyển xe", "Công nợ bồi thường".
- Định dạng: tiền `1.250.000 đ` (dấu chấm phân cách nghìn), ngày `09/11/2026`, giờ 24h `20:00`, ODO `14.250 km`.

## Iteration Guide

1. Làm từng component một, tham chiếu trực tiếp khóa YAML (`{component.data-table-row}`, `{component.status-badge-info}`).
2. Thêm trạng thái mới: chọn nhóm ngữ nghĩa (success, info, warning, attention, danger, neutral) trước, rồi mới thêm nhãn; không tạo màu mới.
3. Biến thể (`-active`, `-focus`, `-error`, `-lg`) là mục riêng trong `components:`, không lồng trạng thái.
4. Dùng `{token.refs}` trong mô tả; hex chỉ xuất hiện một lần cạnh token.
5. Khi cần nhấn mạnh: tăng cỡ chữ hoặc đổi sang màu mực đậm trước, không tăng weight.
6. Chạy `npx @google/design.md lint DESIGN.md` sau khi chỉnh để bắt `broken-ref`, `contrast-ratio`, `orphaned-tokens`.
7. Khi triển khai Tailwind: map token sang `theme.extend.colors` / `borderRadius` / `spacing` trong `tailwind.config`, thay vì dùng thẳng lớp slate/indigo trong tài liệu đặc tả cũ.

## Known Gaps

- Các nền nhạt (`info-bg`, `success-bg`, `warning-bg`, `attention-bg`, `danger-bg`) và chữ đậm của `warning`, `attention` là giá trị suy ra từ bảng màu Airtable, chưa được kiểm tra bằng lint tương phản.
- `{colors.surface-dark-elevated}` được chỉnh từ #1d1f25 (Airtable) thành #232834 để mục menu đang chọn trên sidebar đủ tách khỏi nền; cần xem lại trên màn hình thực tế.
- Badge `IN_TRANSIT` (nền navy đặc) và `LOST` (nền mực đặc) dùng chung nhóm "đặc" nên có thể gần giống nhau; cần phân biệt bằng icon và nhãn.
- Dark mode chưa kiểm thử; không có số liệu gốc từ Airtable.
- Logo MotoRental (chữ M cách điệu + vệt bánh xe) chưa có file; wordmark tạm dùng Inter weight 500.
- Chưa có thông số animation, trạng thái skeleton loading và empty state chi tiết.
- Một số quy tắc nghiệp vụ trong tài liệu đặc tả (đặc biệt cơ chế chặn cứng khi trạm đích vượt sức chứa so với chỉ cảnh báo, và ngưỡng 80% so với 85%) có thể chưa đồng nhất với bản nghiệp vụ đã chốt của đồ án; cần đối chiếu trước khi hiện thành thông báo trên giao diện.
