/**
 * ============================================================================
 * SHARED API TYPES & CONTRACT INTERFACES (SE100 THUÊ XE MÁY)
 * ============================================================================
 * Auto-aligned with OpenAPI 3.0 Contract: Shared/api-contract/openapi.yaml
 * Shared across: Frontend (client/admin) and Backend (NestJS).
 * ============================================================================
 */

// ----------------------------------------------------------------------------
// COMMON
// ----------------------------------------------------------------------------
export interface ApiResponse<T = any> {
  statusCode: number;
  success: boolean;
  message?: string;
  data?: T;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface StandardActionResponse {
  success: boolean;
  message: string;
}

// ----------------------------------------------------------------------------
// AUTH & USERS
// ----------------------------------------------------------------------------
export type UserRole = 'ADMIN' | 'MANAGER' | 'STAFF' | 'CUSTOMER';

export interface UserProfileResponse {
  type: 'STAFF' | 'CUSTOMER';
  role: UserRole;
  profile: any;
  branch_id?: string | null;
}

export type OtpPurpose = 'REGISTER' | 'RESET_PASSWORD';

/** POST /auth/otp/send (REGISTER) và POST /auth/forgot-password (RESET_PASSWORD) */
export interface SendOtpDto {
  email: string;
}

/** POST /auth/verify-reset-otp: kiểm tra mã trước khi cho nhập mật khẩu mới */
export interface VerifyOtpDto {
  email: string;
  otpCode: string;
}

export interface ResetPasswordDto extends VerifyOtpDto {
  newPassword: string;
}

/** POST /auth/refresh (BE3-13) */
export interface RefreshTokenDto {
  refresh_token: string;
}

export interface AuthSessionResponse {
  access_token: string;
  refresh_token: string;
  user: any;
}

export type StorageBucket =
  | 'kyc-documents'
  | 'inspection-photos'
  | 'incident-photos'
  | 'evidence-photos'
  | 'vehicle-images';

export interface SignedUploadUrlResponse {
  bucket: StorageBucket | string;
  path: string;
  signedUrl: string;
  token: string;
}

/** Yêu cầu cấp link tải ảnh dòng xe lên kho công khai `vehicle-images`. */
export interface CreateModelPhotoUploadUrlDto {
  content_type?: 'image/jpeg' | 'image/png' | 'image/webp';
}

/** Tải ảnh lên `signedUrl` xong thì lưu `publicUrl` vào `thumbnail_url` của dòng xe. */
export interface ModelPhotoUploadUrlResponse extends SignedUploadUrlResponse {
  publicUrl: string;
}

export interface KycDocumentUrlsResponse {
  customer_id: string;
  expires_in: number;
  id_front_url: string | null;
  id_back_url: string | null;
  license_url: string | null;
}

// ----------------------------------------------------------------------------
// BRANCHES
// ----------------------------------------------------------------------------
export interface Branch {
  branch_id: string;
  branch_name: string;
  address: string;
  /** [FE-WEB-03] Bản tiếng Anh cho web khách; trống thì hiện bản tiếng Việt. */
  branch_name_en?: string | null;
  address_en?: string | null;
  phone?: string;
  max_capacity: number;
  target_capacity_rate: number;
  status: 'ACTIVE' | 'INACTIVE';
  created_at: string;
}

export interface CreateBranchDto {
  branch_name: string;
  address: string;
  branch_name_en?: string;
  address_en?: string;
  phone?: string;
  max_capacity?: number;
  target_capacity_rate?: number;
}

export interface UpdateBranchDto extends Partial<CreateBranchDto> {
  status?: 'ACTIVE' | 'INACTIVE';
}

export interface BranchCapacityResponse {
  canAccept: boolean;
  currentCount: number;
  /** [FIX-09] Xe đang trên đường tới, đã trừ khỏi `remainingSlots`. Chỉ có ở GET /branches/{id}/capacity. */
  incomingCount?: number;
  maxCapacity: number;
  remainingSlots: number;
}

// ----------------------------------------------------------------------------
// VEHICLE MODELS
// ----------------------------------------------------------------------------
export type VehicleType = 'SCOOTER' | 'SEMI_AUTOMATIC' | 'MANUAL_CLUTCH' | 'ELECTRIC';

export interface VehicleModel {
  model_id: string;
  model_name: string;
  brand: string;
  vehicle_type: VehicleType;
  displacement?: number;
  daily_rent_price: number;
  thumbnail_url?: string;
  description?: string;
  /** [FE-WEB-03] Bản tiếng Anh cho web khách; trống thì hiện bản tiếng Việt. */
  description_en?: string | null;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface CreateVehicleModelDto {
  model_name: string;
  brand: string;
  vehicle_type: VehicleType;
  displacement?: number;
  daily_rent_price: number;
  thumbnail_url?: string;
  description?: string;
  description_en?: string;
}

export interface UpdateVehicleModelDto extends Partial<CreateVehicleModelDto> {
  status?: 'ACTIVE' | 'INACTIVE';
}

// ----------------------------------------------------------------------------
// VEHICLES (PHYSICAL FLEET)
// ----------------------------------------------------------------------------
export type VehicleStatus =
  | 'AVAILABLE'
  | 'RESERVED'
  | 'RENTED'
  | 'MAINTENANCE'
  | 'IN_TRANSIT'
  | 'CLEANING'
  | 'DECOMMISSIONED'
  | 'LOST';

export interface Vehicle {
  vehicle_id: string;
  model_id: string;
  current_branch_id: string;
  license_plate: string;
  odometer: number;
  insurance_expiry_date?: string;
  maintenance_interval_km?: number;
  last_maintenance_odo?: number;
  status: VehicleStatus;
  created_at: string;
  model?: VehicleModel;
  branch?: Branch;
}

export interface CreateVehicleDto {
  model_id: string;
  current_branch_id: string;
  license_plate: string;
  odometer?: number;
  /** Gửi null để xóa. */
  insurance_expiry_date?: string | null;
  maintenance_interval_km?: number;
  last_maintenance_odo?: number;
  /** [FIX-05] Xe mới chưa có hợp đồng hay lệnh điều chuyển nên chỉ nhận ba trạng thái này. */
  status?: Extract<VehicleStatus, 'AVAILABLE' | 'CLEANING' | 'MAINTENANCE'>;
}

export interface UpdateVehicleDto extends Partial<Omit<CreateVehicleDto, 'status'>> {
  status?: VehicleStatus;
}

export interface QueryVehicleDto {
  branchId?: string;
  modelId?: string;
  status?: VehicleStatus;
  licensePlate?: string;
}

// ----------------------------------------------------------------------------
// CUSTOMERS & KYC
// ----------------------------------------------------------------------------
export type LicenseClass = 'A1' | 'A' | 'A2' | 'INTERNATIONAL';
export type KycStatus = 'PENDING' | 'PRE_VERIFIED' | 'ORIGINAL_VERIFIED';

export interface Customer {
  customer_id: string;
  user_id?: string | null;
  full_name: string;
  phone: string;
  email?: string;
  address?: string;
  date_of_birth?: string | null;
  nationality?: string;
  id_type: 'CCCD' | 'PASSPORT';
  id_number?: string | null;
  /** [NV-06] Ngày hết hạn hộ chiếu, bắt buộc với PASSPORT. */
  id_expiry_date?: string | null;
  id_front_image_url?: string;
  id_back_image_url?: string;
  license_number?: string;
  license_class?: LicenseClass;
  license_issue_date?: string | null;
  license_expiry_date?: string | null;
  license_image_url?: string;
  kyc_status?: KycStatus;
  is_restricted: boolean;
  created_at: string;
}

export interface CreateCustomerDto {
  user_id?: string;
  full_name: string;
  phone: string;
  /** Gửi null để xóa. */
  email?: string | null;
  address?: string;
  date_of_birth?: string;
  nationality?: string;
  id_type: 'CCCD' | 'PASSPORT';
  id_number?: string | null;
  /** [NV-06] Ngày hết hạn hộ chiếu, gửi null để xóa. */
  id_expiry_date?: string | null;
  id_front_image_url?: string;
  id_back_image_url?: string;
  license_number?: string;
  license_class?: LicenseClass;
  license_issue_date?: string | null;
  license_expiry_date?: string | null;
  license_image_url?: string;
  kyc_status?: KycStatus;
}

export interface UpdateCustomerDto extends Partial<CreateCustomerDto> {
  is_restricted?: boolean;
}

export interface CustomerEligibilityResponse {
  eligible: boolean;
  reason?: string;
  debts?: ReceivableDebt[];
}

export type OcrDocumentType = 'CCCD' | 'PASSPORT' | 'DRIVER_LICENSE';

export interface OcrExtractRequestDto {
  document_type: OcrDocumentType;
  image_base64?: string;
  image_url?: string;
  raw_text?: string;
}

export interface OcrExtractResponse {
  success: boolean;
  document_type: OcrDocumentType;
  provider: string;
  full_name?: string | null;
  id_number?: string | null;
  date_of_birth?: string | null;
  nationality?: string | null;
  address?: string | null;
  license_number?: string | null;
  license_class?: LicenseClass | null;
  issue_date?: string | null;
  expiry_date?: string | null;
  confidence: number;
  warning?: string | null;
  raw_text?: string | null;
}

// ----------------------------------------------------------------------------
// STAFFS
// ----------------------------------------------------------------------------
export interface Staff {
  staff_id: string;
  user_id: string;
  branch_id?: string | null;
  full_name: string;
  phone: string;
  email?: string;
  role: 'ADMIN' | 'MANAGER' | 'STAFF';
  status: 'ACTIVE' | 'INACTIVE';
}

export interface CreateStaffDto {
  user_id?: string;
  branch_id?: string;
  full_name: string;
  phone: string;
  email: string;
  password?: string;
  role: 'ADMIN' | 'MANAGER' | 'STAFF';
}

export interface UpdateStaffDto extends Partial<CreateStaffDto> {
  status?: 'ACTIVE' | 'INACTIVE';
}

// ----------------------------------------------------------------------------
// PROMOTIONS
// ----------------------------------------------------------------------------
export interface Promotion {
  promotion_id: string;
  code: string;
  discount_type: 'PERCENTAGE' | 'FIXED_AMOUNT';
  discount_value: number;
  max_discount_amount?: number;
  min_rental_amount?: number;
  min_rental_days?: number;
  applicable_model_ids?: string[] | null;
  applicable_branch_ids?: string[] | null;
  usage_limit?: number;
  used_count: number;
  start_date: string;
  end_date: string;
  status: 'ACTIVE' | 'EXPIRED' | 'DISABLED';
}

export interface CreatePromotionDto {
  code: string;
  discount_type: 'PERCENTAGE' | 'FIXED_AMOUNT';
  discount_value: number;
  /** null = không giới hạn. */
  max_discount_amount?: number | null;
  min_rental_amount?: number;
  min_rental_days?: number;
  applicable_model_ids?: string[];
  applicable_branch_ids?: string[];
  usage_limit?: number;
  start_date: string;
  end_date: string;
}

export interface UpdatePromotionDto extends Partial<CreatePromotionDto> {
  status?: 'ACTIVE' | 'EXPIRED' | 'DISABLED';
}

export interface ApplyPromotionDto {
  code: string;
  total_rental_amount: number;
  rental_days?: number;
  branch_id?: string;
  model_ids?: string[];
}

export interface PromotionCalculationResponse {
  promotion_id: string;
  code: string;
  discount_amount: number;
  final_amount: number;
}

// ----------------------------------------------------------------------------
// RENTAL AGREEMENTS (BOOKING)
// ----------------------------------------------------------------------------
export type AgreementStatus =
  | 'PENDING_DEPOSIT'
  | 'CONFIRMED'
  | 'CHECKED_OUT'
  | 'INCIDENT_PROCESSING'
  | 'COMPLETED'
  | 'CANCELLED';

export type PaymentStatus = 'UNPAID' | 'DEPOSITED' | 'FULLY_PAID';
export type RentalChannel = 'ONLINE' | 'WALK_IN';
export type CancelReason =
  | 'CUSTOMER_CANCELLED'
  | 'NO_SHOW'
  | 'PAYMENT_FAILED'
  | 'DEPOSIT_EXPIRED'
  | 'CUSTOMER_FAULT'
  | 'COMPANY_FAULT';

export interface RentalAgreementItem {
  item_id: string;
  agreement_id: string;
  model_id: string;
  vehicle_id?: string | null;
  daily_price: number;
  rental_days: number;
  discount_amount: number;
  accessories?: { name: string; quantity: number }[];
  status: 'RESERVED' | 'CHECKED_OUT' | 'CHECKED_IN' | 'CANCELLED';
  checkout_odometer?: number | null;
  checkin_odometer?: number | null;
  checkout_condition?: string | null;
  checkin_condition?: string | null;
  checkout_photos?: string[];
  checkin_photos?: string[];
  checkout_staff_id?: string | null;
  checkin_staff_id?: string | null;
  actual_pickup_at?: string | null;
  actual_return_at?: string | null;
  late_fee?: number;
  damage_fee?: number;
  accessory_fee?: number;
  cleaning_fee?: number;
  penalty_amount: number;
  /** [NV-01] Trạm thực tế nhận xe, có thể khác trạm trả trong hợp đồng. */
  actual_return_branch_id?: string | null;
  checkin_customer_signature?: string | null;
  checkin_staff_signature?: string | null;
  model?: VehicleModel;
  vehicle?: Vehicle;
}

export interface RentalAgreement {
  agreement_id: string;
  customer_id: string;
  pickup_branch_id: string;
  return_branch_id: string;
  promotion_id?: string | null;
  rental_channel?: RentalChannel;
  expected_pickup_at: string;
  expected_return_at: string;
  total_rental_amount: number;
  discount_amount: number;
  deposit_amount: number;
  remaining_amount: number;
  payment_status: PaymentStatus;
  status: AgreementStatus;
  cancel_reason?: CancelReason | string | null;
  booking_expires_at?: string | null;
  checkout_customer_signature?: string | null;
  checkout_staff_signature?: string | null;
  checkin_customer_signature?: string | null;
  checkin_staff_signature?: string | null;
  /** [NV-02] Lúc giao xe, nhân viên xác nhận đã xem bản gốc giấy tờ. */
  originals_verified_at?: string | null;
  originals_verified_by?: string | null;
  note?: string | null;
  /** [NV-01] Tự tăng mỗi lần hợp đồng đổi, để hai trạm không ghi đè nhau. */
  lock_version?: number;
  /** [NV-06] Số giờ ân hạn trả trễ, chép từ cấu hình lúc tạo hợp đồng. */
  late_grace_hours?: number;
  created_at: string;
  items?: RentalAgreementItem[];
  customer?: Customer;
  pickup_branch?: Branch;
  return_branch?: Branch;
  /** [NV-03] Các khoản hoàn của đơn, chỉ có ở `GET /rental-agreements/:id`. */
  refunds?: AgreementRefund[];
}

/** [NV-03] Một khoản hoàn, phần khách được xem. `PENDING`: chưa hoàn; `SUCCESS`: đã hoàn. */
export interface AgreementRefund {
  transaction_id: string;
  amount: number;
  payment_method: PaymentMethod;
  status: 'PENDING' | 'SUCCESS';
}

/** Kết quả `PUT /rental-agreements/:id/cancel`. Các số tiền không có ở chế độ demo. */
export interface CancelBookingResponse extends StandardActionResponse {
  agreement_id?: string;
  /** Có thể khác lý do đã gửi: khách hủy sau giờ hẹn nhận xe được ghi là NO_SHOW. */
  cancel_reason?: CancelReason;
  /** Số tiền sẽ hoàn, đã ghi thành các khoản REFUND chờ hoàn. */
  refund_amount?: number;
  /** Số tiền cọc khách bị mất. */
  forfeited_amount?: number;
}

export interface BookingItemDto {
  model_id: string;
  vehicle_id?: string;
  accessories?: { name: string; quantity: number }[];
}

export interface CreateBookingDto {
  customer_id: string;
  pickup_branch_id: string;
  return_branch_id: string;
  expected_pickup_at: string;
  expected_return_at: string;
  promotion_code?: string;
  rental_channel?: RentalChannel;
  immediate_checkout?: boolean;
  items: BookingItemDto[];
  note?: string;
}

/**
 * [NV-02] Một xe trong đơn sau khi sửa. Có `item_id`: giữ hạng mục đó (cùng dòng xe thì giữ cả xe đã gán,
 * đơn giá và phụ kiện). Không có: xe thêm mới. Hạng mục cũ không được nhắc tới thì bị bỏ khỏi đơn.
 */
export interface ModifyBookingItemDto extends BookingItemDto {
  item_id?: string;
}

export interface ModifyBookingDto {
  pickup_branch_id?: string;
  return_branch_id?: string;
  expected_pickup_at?: string;
  expected_return_at?: string;
  promotion_code?: string;
  items?: ModifyBookingItemDto[];
  note?: string;
}

export interface ExtendRentalDto {
  new_expected_return_at: string;
  note?: string;
}

/** Kết quả sửa đơn; `/modify/preview` trả cùng dạng này mà không ghi gì. */
export interface ModifyBookingResponse {
  message: string;
  agreement_id: string;
  total_rental_amount: number;
  discount_amount: number;
  /** Tiền thuê sau giảm giá: mới trừ cũ. Âm là đơn rẻ đi. */
  price_difference: number;
  deposit_amount: number;
  /**
   * [BE1-15] Luôn bằng 0: không thu thêm cọc sau khi đổi đơn. Phần giá tăng nằm trong
   * `remaining_amount` và thu khi giao xe. Giữ trường để tương thích.
   */
  additional_deposit_required: number;
  remaining_amount: number;
  /**
   * Phần khách đã trả vượt giá mới (đổi đơn làm giá giảm). Được ghi là khoản REFUND chờ hoàn
   * (PENDING), nhân viên xác nhận qua POST /payments/:id/confirm-refund. 0 nếu không trả dư.
   */
  refund_amount?: number;
}

export interface ExtendRentalResponse {
  success: boolean;
  message: string;
  agreement_id: string;
  extra_days: number;
  additional_rental_amount: number;
  total_rental_amount: number;
  remaining_amount: number;
  shortageWarning: boolean;
}

export interface SwapVehicleDto {
  item_id: string;
  new_vehicle_id: string;
  reason?: string;
  mark_old_vehicle_maintenance?: boolean;
}

export interface CancelBookingDto {
  reason?: string;
  cancel_reason?: CancelReason;
}

export interface AssignVehicleDto {
  item_id: string;
  vehicle_id: string;
}

export interface QueryAgreementDto {
  customerId?: string;
  pickupBranchId?: string;
  returnBranchId?: string;
  status?: AgreementStatus;
  paymentStatus?: PaymentStatus;
}

export interface AlternativeSuggestion {
  alternativeModels: {
    model_id: string;
    model_name: string;
    brand: string;
    vehicle_type: VehicleType;
    displacement?: number;
    daily_rent_price: number;
    remainingSlots: number;
  }[];
  alternativeBranches: {
    branch_id: string;
    branch_name: string;
    address: string;
    remainingSlots: number;
  }[];
}

export interface AvailabilityCheckResponse {
  available: boolean;
  remainingSlots: number;
  physicalSupply?: number;
  unassignedDemand?: number;
  alternatives?: AlternativeSuggestion;
}

export interface BookingResponse {
  message: string;
  agreement_id: string;
  rental_channel?: RentalChannel;
  total_rental_amount: number;
  discount_amount?: number;
  deposit_amount: number;
  remaining_amount: number;
  booking_expires_at: string | null;
}

// ----------------------------------------------------------------------------
// OPERATIONS (CHECKOUT & CHECKIN)
// ----------------------------------------------------------------------------
export interface CheckoutItemDto {
  item_id: string;
  vehicle_id?: string;
  checkout_odometer: number;
  checkout_condition?: string;
  checkout_photos?: string[];
  accessories?: { name: string; quantity: number }[];
}

export interface CheckoutAgreementDto {
  agreement_id: string;
  /** [NV-02] Bắt buộc true: đã xem bản gốc giấy tờ của người đứng tên và bằng lái của mọi người lái. */
  originals_verified: boolean;
  items: CheckoutItemDto[];
  customer_signature?: string;
  staff_signature?: string;
}

export interface CheckinItemDto {
  item_id: string;
  checkin_odometer: number;
  checkin_condition?: string;
  checkin_photos?: string[];
  charges?: ReturnChargeInput[];
  /** Hư hỏng nặng: mở hồ sơ sự cố để quản lý định giá sau. Ảnh là đường dẫn trong kho `incident-photos`. */
  heavy_damage?: { description: string; photos: string[] };
}

export interface CheckinAgreementDto {
  agreement_id: string;
  /** Trạm nhận xe. ADMIN bắt buộc chọn; MANAGER và STAFF luôn là trạm của mình. */
  return_branch_id?: string;
  items: CheckinItemDto[];
  /** Bắt buộc khi trả xe cuối cùng mà hợp đồng còn thiếu tiền thuê. */
  unpaid_rent?: 'COLLECTED' | 'DEBT';
  unpaid_rent_method?: 'CASH' | 'BANK_TRANSFER';
  /** Số tiền thuê phải xử lý mà nhân viên đã xem (0 nếu chưa phải xe cuối). Khác số hiện tại thì trả 409. */
  expected_unpaid_rent?: number;
  customer_signature?: string;
  staff_signature?: string;
}

export interface CreateInspectionPhotoUploadUrlDto {
  phase: 'checkout' | 'checkin';
  item_id: string;
  content_type?: 'image/jpeg' | 'image/png' | 'image/webp';
  angle?: string;
}

export interface InspectionResponse {
  message: string;
  agreement_id: string;
  late_hours: number;
}

/** POST /operations/checkin/preview: xem trước số tiền, không ghi gì. */
export interface ReturnPreviewDto {
  agreement_id: string;
  return_branch_id?: string;
  items: { item_id: string; charges?: ReturnChargeInput[] }[];
}

export interface ReturnItemQuote {
  item_id: string;
  late_fee: number;
  /** Số giờ trễ tính phí của riêng xe này (dừng ở lúc xảy ra sự cố nếu xe có biên bản sự cố đang mở) */
  late_hours?: number;
  lines: ReturnChargeLine[];
  total: number;
}

export interface ReturnPreview {
  agreement_id: string;
  return_branch_id: string;
  late_hours: number;
  /** [NV-06] Ân hạn trả trễ của hợp đồng này (giờ). */
  late_grace_hours: number;
  items: ReturnItemQuote[];
  total: number;
  /** Sau lần trả này không còn xe nào ở ngoài. */
  is_last_return: boolean;
  /** Tiền thuê hợp đồng còn thiếu. */
  unpaid_rent: number;
  capacity: BranchCapacityResponse;
}

export interface CheckinResult extends InspectionResponse {
  success: boolean;
  status: AgreementStatus;
  preview: ReturnPreview;
}

/** GET /operations/returns: hợp đồng còn xe ở ngoài, chỉ gồm thông tin cần để nhận xe. */
export interface ReturnableAgreement {
  agreement_id: string;
  status: AgreementStatus;
  expected_return_at: string;
  remaining_amount: number;
  customer_name: string;
  customer_phone: string;
  return_branch_name: string;
  items: {
    item_id: string;
    model_name: string;
    license_plate: string | null;
    checkout_odometer: number;
    accessories: { name: string; quantity: number }[];
  }[];
}

export interface InspectionSide {
  odometer?: number | null;
  condition?: string | null;
  photos: string[];
  photo_paths?: string[];
  staff_id?: string | null;
  staff_name?: string | null;
  at?: string | null;
}

/** GET /operations/inspections/:agreementId — biên bản giao/nhận theo từng xe. */
export interface AgreementInspection {
  agreement_id: string;
  customer_id: string;
  status: AgreementStatus;
  pickup_branch_id: string;
  return_branch_id: string;
  expected_pickup_at: string;
  expected_return_at: string;
  checkout_customer_signature?: string | null;
  checkout_staff_signature?: string | null;
  checkin_customer_signature?: string | null;
  checkin_staff_signature?: string | null;
  items: {
    item_id: string;
    status: string;
    vehicle: { vehicle_id: string; license_plate: string; model_id: string } | null;
    accessories: { name: string; quantity: number }[];
    checkout: InspectionSide;
    checkin: InspectionSide & {
      penalty_amount: number;
      late_fee?: number;
      damage_fee?: number;
      accessory_fee?: number;
      cleaning_fee?: number;
      return_branch_id?: string | null;
      customer_signature?: string | null;
      staff_signature?: string | null;
    };
  }[];
}

// ----------------------------------------------------------------------------
// PAYMENTS
// ----------------------------------------------------------------------------
export type TransactionType =
  | 'DEPOSIT'
  | 'RENTAL_PAYMENT'
  | 'SURCHARGE'
  | 'DEBT_PAYMENT'
  | 'REFUND'
  | 'REVERSAL';

export type PaymentMethod = 'CASH' | 'BANK_TRANSFER' | 'VNPAY';
export type TransactionStatus = 'PENDING' | 'SUCCESS' | 'FAILED' | 'CANCELLED';

export interface PaymentTransaction {
  transaction_id: string;
  agreement_id?: string | null;
  debt_id?: string | null;
  branch_id?: string | null;
  transaction_type: TransactionType;
  payment_method: PaymentMethod;
  amount: number;
  status: TransactionStatus;
  provider_transaction_id?: string | null;
  related_transaction_id?: string | null;
  reason?: string | null;
  created_by?: string | null;
  expires_at?: string | null;
  /** [NV-03] `vnp_CreateDate` của link thanh toán VNPAY, cần khi gọi API hoàn tiền. */
  provider_request_date?: string | null;
  /** [NV-03] Khoản VNPAY đã thu mà dòng REFUND này hoàn lại. */
  refund_source_transaction_id?: string | null;
  /** [NV-03] Lúc gửi lệnh hoàn sang VNPAY. Còn giá trị nghĩa là không được gửi lại. */
  refund_requested_at?: string | null;
  /** [NV-03] Lời VNPAY trả về cho lệnh hoàn. */
  provider_message?: string | null;
  created_at: string;
}

export interface QueryPaymentDto {
  branchId?: string;
  paymentMethod?: PaymentMethod;
  transactionType?: TransactionType;
  status?: TransactionStatus;
  agreementId?: string;
  startDate?: string;
  endDate?: string;
}

export interface ReversePaymentDto {
  reason: string;
}

export interface ConfirmRefundDto {
  /** Cách trả thật tại quầy. Bỏ trống: giữ cách hoàn đang ghi trên khoản hoàn. */
  payment_method?: 'CASH' | 'BANK_TRANSFER';
  /** Bắt buộc khi chuyển khoản, hoặc khi xác nhận tay một khoản hoàn qua VNPAY. */
  provider_transaction_id?: string;
  /** Bắt buộc `true` khi trả tại quầy một khoản đã gửi lệnh hoàn sang VNPAY mà chưa rõ kết quả. */
  vnpay_checked?: boolean;
  note?: string;
}

export interface CreatePaymentDto {
  agreement_id?: string;
  debt_id?: string;
  branch_id?: string;
  /** Khoản hoàn (REFUND) và khoản đảo (REVERSAL) do hệ thống tạo, không nhập tay. */
  transaction_type: Exclude<TransactionType, 'REFUND' | 'REVERSAL'>;
  payment_method: PaymentMethod;
  amount: number;
  provider_transaction_id?: string;
}

export interface VnPayCallbackDto {
  vnp_Amount?: string;
  vnp_BankCode?: string;
  vnp_BankTranNo?: string;
  vnp_CardType?: string;
  vnp_OrderInfo?: string;
  vnp_PayDate?: string;
  vnp_ResponseCode?: string;
  vnp_TmnCode?: string;
  vnp_TransactionNo?: string;
  vnp_TransactionStatus?: string;
  vnp_TxnRef?: string;
  vnp_SecureHash?: string;
}

/** Backend trả về bản ghi giao dịch (spread) kèm paymentUrl khi phương thức là VNPAY. */
export interface PaymentResponse extends PaymentTransaction {
  paymentUrl?: string | null;
}

export interface VnPayCallbackResult {
  success: boolean;
  message: string;
  refund_required?: boolean;
}

export interface VnPayIpnResponse {
  RspCode: '00' | '01' | '02' | '04' | '97' | '99';
  Message: string;
}

// ----------------------------------------------------------------------------
// DEBTS
// ----------------------------------------------------------------------------
export type DebtType =
  | 'DAMAGE_COMPENSATION'
  | 'LOST_ACCESSORY'
  | 'LATE_RETURN'
  | 'TRAFFIC_FINE'
  | 'UNPAID_RENTAL'
  | 'OTHER';

export interface ReceivableDebt {
  debt_id: string;
  customer_id: string;
  agreement_id?: string | null;
  item_id?: string | null;
  debt_type: DebtType;
  amount: number;
  due_date?: string | null;
  description?: string | null;
  evidence_url?: string | null;
  provider_violation_id?: string | null;
  violated_at?: string | null;
  status: 'UNPAID' | 'PAID' | 'CANCELLED';
  /** [NV-01] RULE: hệ thống tính theo quy định, không ai hủy được. ENTERED: do người nhập. */
  source: 'RULE' | 'ENTERED';
  cancel_reason?: string | null;
  /** [FE-ADMIN-19] Link xem ảnh bằng chứng, có thời hạn (null nếu không ký được). */
  evidence_view_url?: string | null;
  /** [NV-01] Trạm phát sinh khoản nợ. */
  branch_id?: string | null;
  /** [NV-04] Biên bản sự cố sinh ra khoản này. Tìm lại xe thì hủy hoặc hoàn đúng khoản đó. */
  incident_id?: string | null;
  created_at: string;
}

/** Một vi phạm trả về từ nguồn tra cứu phạt nguội (BE2-06) */
export interface TrafficViolation {
  violation_code: string;
  license_plate: string;
  violated_at: string;
  fine_amount: number;
  location?: string | null;
  evidence_url?: string | null;
}

export interface TrafficFineScanResult {
  scannedVehicles: number;
  violationsFound: number;
  debtsCreated: number;
  /** [NV-06] Vi phạm của khách nhưng nguồn không trả số tiền phạt: không tạo nợ, nhân viên nhập tay. */
  missingAmount?: number;
  configured?: boolean;
  message?: string;
}

export interface SchedulerAlertsSummary {
  insuranceExpiring: any[];
  maintenanceDue: any[];
  overdueAgreements: any[];
  overdueDebts: any[];
  pendingRefunds: any[];
}

/** [NV-01] Loại nợ được nhập tay; phí trễ, phụ kiện và tiền thuê thiếu do hệ thống tính. */
export type EnteredDebtType = 'DAMAGE_COMPENSATION' | 'TRAFFIC_FINE' | 'OTHER';

export interface CreateDebtDto {
  customer_id: string;
  agreement_id?: string;
  item_id?: string;
  debt_type: EnteredDebtType;
  /** [NV-06] Với TRAFFIC_FINE là tiền phạt; backend cộng thêm phí xử lý vào công nợ. */
  amount: number;
  due_date?: string;
  description?: string;
  evidence_url?: string;
  /** [NV-06] Mã vi phạm của nguồn tra cứu, chỉ dùng cho TRAFFIC_FINE: lần quét sau không ghi nợ lần hai. */
  provider_violation_id?: string;
  /** [NV-06] Lúc vi phạm, chỉ dùng cho TRAFFIC_FINE. Bắt buộc (cùng hợp đồng và xe) khi không có mã vi phạm. */
  violated_at?: string;
}

/** [NV-01] Số tiền, loại, hạn và trạng thái của khoản nợ không sửa được. */
export interface UpdateDebtDto {
  description?: string;
  evidence_url?: string;
}

/** [FE-ADMIN-19] Xin link tải ảnh bằng chứng vào thư mục của hợp đồng. */
export interface DebtEvidenceUploadUrlDto {
  agreement_id: string;
  content_type?: 'image/jpeg' | 'image/png' | 'image/webp';
}

/** [NV-01] ADMIN hủy khoản nhập sai (`source = 'ENTERED'`), bắt buộc có lý do. */
export interface CancelDebtDto {
  reason: string;
}

// ----------------------------------------------------------------------------
// TRANSFER ORDERS
// ----------------------------------------------------------------------------
export type TransferOrderStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'IN_TRANSIT'
  | 'COMPLETED'
  | 'CANCELLED';

export interface TransferOrderItem {
  transfer_item_id: string;
  transfer_order_id: string;
  vehicle_id: string;
  odometer_at_dispatch?: number | null;
  odometer_at_receipt?: number | null;
  status: 'PLANNED' | 'DISPATCHED' | 'RECEIVED' | 'DAMAGED' | 'MISSING' | 'CANCELLED';
  condition_note?: string | null;
  dispatched_at?: string | null;
  received_at?: string | null;
  vehicle?: Vehicle;
}

export interface TransferOrder {
  transfer_order_id: string;
  from_branch_id: string;
  to_branch_id: string;
  created_by: string;
  approved_by?: string | null;
  truck_license_plate?: string | null;
  driver_name?: string | null;
  driver_phone?: string | null;
  expected_departure_at?: string | null;
  expected_arrival_at?: string | null;
  status: TransferOrderStatus;
  note?: string | null;
  created_at: string;
  approved_at?: string | null;
  completed_at?: string | null;
  items?: TransferOrderItem[];
  from_branch?: Branch;
  to_branch?: Branch;
}

export interface CreateTransferOrderDto {
  from_branch_id: string;
  to_branch_id: string;
  vehicle_ids: string[];
  truck_license_plate?: string;
  driver_name?: string;
  driver_phone?: string;
  expected_departure_at?: string;
  expected_arrival_at?: string;
  note?: string;
}

export interface UpdateTransferOrderDto {
  vehicle_ids?: string[];
  truck_license_plate?: string;
  driver_name?: string;
  driver_phone?: string;
  expected_departure_at?: string | null;
  expected_arrival_at?: string | null;
  note?: string;
}

export interface DispatchTransferItemDto {
  vehicle_id: string;
  odometer_at_dispatch: number;
}

export interface DispatchTransferOrderDto {
  items: DispatchTransferItemDto[];
}

export interface ReceiveTransferItemDto {
  vehicle_id: string;
  odometer_at_receipt: number;
  is_damaged?: boolean;
  condition_note?: string;
}

export interface ReceiveTransferOrderDto {
  items: ReceiveTransferItemDto[];
  /**
   * [BE1-12] Xe đã xuất bến nhưng không đến trạm đích: hạng mục MISSING, xe LOST.
   * Mọi xe đã xuất bến phải nằm trong `items` hoặc danh sách này.
   */
  missing_vehicle_ids?: string[];
  missing_note?: string;
}

export interface BranchAlertItem {
  branch_id: string;
  branch_name: string;
  alert_type: 'NEAR_FULL' | 'MODEL_SHORTAGE';
  message: string;
  current_count?: number;
  max_capacity?: number;
  occupancy_rate?: number;
  model_id?: string;
  model_name?: string;
  remaining_slots?: number;
}

// ----------------------------------------------------------------------------
// REPORTS & ANALYTICS
// ----------------------------------------------------------------------------
export interface DashboardSummaryResponse {
  total_vehicles: number;
  rented_vehicles: number;
  active_agreements: number;
  utilization_rate: number;
}

export interface RevenueByBranchResponse {
  branch_id: string;
  branch_name: string;
  /** Bằng net_revenue; giữ lại để tương thích */
  total_revenue: number;
  agreements_count: number;
  /** Tổng tiền thuê theo hợp đồng, chưa trừ khuyến mãi */
  gross_revenue: number;
  discount_amount: number;
  /** gross_revenue - discount_amount */
  net_revenue: number;
  /** Tiền đã hoàn thành công cho khách */
  refund_amount: number;
  /** Thực thu: tiền đã nhận trừ hoàn tiền và giao dịch đảo */
  collected_amount: number;
}

export interface RevenueByDayItem {
  date: string;
  agreements_count: number;
  /** Tổng tiền thuê theo hợp đồng, chưa trừ khuyến mãi */
  gross_revenue: number;
  discount_amount: number;
  /** gross_revenue - discount_amount */
  net_revenue: number;
  /** Tiền đã hoàn thành công cho khách */
  refund_amount: number;
  /** Thực thu: tiền đã nhận trừ hoàn tiền và giao dịch đảo */
  collected_amount: number;
}

export interface BranchOccupancyItem {
  branch_id: string;
  branch_name: string;
  actual_vehicles: number;
  rented_vehicles: number;
  max_capacity: number;
  occupancy_rate: number;
}

export interface ModelUtilizationItem {
  model_id: string;
  model_name: string;
  brand: string;
  total_rentals: number;
  online_rentals: number;
  walk_in_rentals: number;
  total_rental_days: number;
}

export interface OperationsReportResponse {
  branch_id?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  branch_occupancy: BranchOccupancyItem[];
  model_utilization: ModelUtilizationItem[];
  transfer_summary: {
    total_trips: number;
    completed_trips: number;
    total_vehicles_transferred: number;
  };
  maintenance_summary: {
    completed_records_count: number;
    in_progress_records_count: number;
    total_maintenance_cost: number;
  };
}

export interface CashflowByMethodItem {
  payment_method: 'CASH' | 'BANK_TRANSFER' | 'VNPAY';
  gross_inflow: number;
  refund_amount: number;
  reversal_amount: number;
  net_amount: number;
  transaction_count: number;
}

export interface FinanceReportResponse {
  branch_id?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  revenue: {
    gross_rental_revenue: number;
    total_discount_amount: number;
    net_rental_revenue: number;
    surcharge_revenue: number;
    total_net_revenue: number;
  };
  unapplied_deposits: {
    confirmed_agreements_count: number;
    total_deposit_amount: number;
  };
  debts: {
    unpaid_total: number;
    paid_total: number;
    traffic_fine_unpaid: number;
    traffic_fine_paid: number;
    other_debts_unpaid: number;
    other_debts_paid: number;
  };
  cashflow: {
    gross_inflow: number;
    total_refunds: number;
    total_reversals: number;
    net_collected: number;
    by_method: CashflowByMethodItem[];
  };
}

// ----------------------------------------------------------------------------
// SURCHARGE POLICIES & PENALTY CALCULATION
// ----------------------------------------------------------------------------
/** Loại biểu phí: thiếu phụ kiện, vệ sinh nặng, hư hỏng nhẹ. */
export type SurchargeCategory = 'ACCESSORY' | 'CLEANING' | 'DAMAGE';

export interface SurchargePolicy {
  policy_id: string;
  policy_code: string;
  policy_name: string;
  category: SurchargeCategory;
  charge_type: 'FIXED_AMOUNT' | 'PERCENT_DAILY_PRICE';
  amount: number;
  branch_id?: string | null;
  is_active: boolean;
  description?: string | null;
  created_at: string;
  updated_at: string;
}

/** Một mục phụ thu nhân viên ghi nhận khi nhận xe. Không có số tiền: backend tính theo biểu phí. */
export interface ReturnChargeInput {
  policy_code: string;
  quantity: number;
}

export interface ReturnChargeLine {
  policy_code: string;
  policy_name: string;
  category: SurchargeCategory;
  quantity: number;
  unit_amount: number;
  amount: number;
}

export interface CreateSurchargePolicyDto {
  policy_code: string;
  policy_name: string;
  /** Mặc định DAMAGE. */
  category?: SurchargeCategory;
  charge_type?: 'FIXED_AMOUNT' | 'PERCENT_DAILY_PRICE';
  amount: number;
  branch_id?: string | null;
  is_active?: boolean;
  description?: string;
}

export interface UpdateSurchargePolicyDto extends Partial<CreateSurchargePolicyDto> {}

// ----------------------------------------------------------------------------
// INCIDENT REPORTS (BE1-06)
// ----------------------------------------------------------------------------
export type IncidentSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type IncidentFaultParty = 'CUSTOMER' | 'VEHICLE_TECHNICAL' | 'FORCE_MAJEURE';
export type IncidentResolutionType =
  | 'CONTINUE'
  | 'SWAP_VEHICLE'
  | 'TERMINATE_TRIP'
  | 'VEHICLE_LOST';
export type IncidentStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CANCELLED';

/** [BE1-13] Yêu cầu cấp link tải ảnh sự cố lên bucket `incident-photos`. */
export interface CreateIncidentPhotoUploadUrlDto {
  content_type?: 'image/jpeg' | 'image/png' | 'image/webp';
}

export interface IncidentReport {
  incident_id: string;
  agreement_id: string;
  item_id?: string | null;
  vehicle_id?: string | null;
  reported_by?: string | null;
  occurred_at: string;
  location?: string | null;
  description: string;
  /** Đường dẫn Storage trong bucket `incident-photos` (hoặc URL cũ). */
  photos: string[];
  /** [BE1-13] Link xem có thời hạn cho từng ảnh trong `photos` (null nếu không ký được). */
  photo_urls?: Array<string | null>;
  severity: IncidentSeverity;
  fault_party: IncidentFaultParty;
  resolution_type?: IncidentResolutionType | null;
  garage_quote_amount: number;
  compensation_amount: number;
  refund_amount: number;
  resolution_note?: string | null;
  status: IncidentStatus;
  resolved_at?: string | null;
  resolved_by?: string | null;
  /** [NV-04] Lúc tìm lại được xe sau khi đã chốt mất. */
  vehicle_found_at?: string | null;
  created_at: string;
  updated_at: string;
  agreement?: RentalAgreement;
  vehicle?: Vehicle;
}

export interface CreateIncidentDto {
  agreement_id: string;
  item_id?: string;
  vehicle_id?: string;
  reported_by?: string;
  occurred_at?: string;
  location?: string;
  description: string;
  photos?: string[];
  severity?: IncidentSeverity;
  fault_party: IncidentFaultParty;
  garage_quote_amount?: number;
}

export interface UpdateIncidentDto {
  location?: string;
  description?: string;
  photos?: string[];
  severity?: IncidentSeverity;
  fault_party?: IncidentFaultParty;
  garage_quote_amount?: number;
  status?: 'OPEN' | 'IN_PROGRESS';
}

export interface ResolveIncidentDto {
  resolution_type: IncidentResolutionType;
  fault_party?: IncidentFaultParty;
  new_vehicle_id?: string;
  mark_old_vehicle_maintenance?: boolean;
  compensation_amount?: number;
  resolution_note?: string;
}

/** [NV-04] Đã tìm thấy xe sau khi chốt mất (ADMIN, MANAGER). */
export interface RecoverVehicleDto {
  /** Trạm nhận xe. ADMIN phải chọn; quản lý trạm luôn nhận về trạm mình. */
  branch_id?: string;
  odometer: number;
  /** Đường dẫn trong bucket `inspection-photos`, tải lên với phase `checkin`. */
  photos: string[];
  /** Xe hỏng thì vào MAINTENANCE thay vì CLEANING. */
  is_damaged?: boolean;
  note?: string;
}

export interface QueryIncidentDto {
  agreementId?: string;
  branchId?: string;
  status?: IncidentStatus;
}

// ----------------------------------------------------------------------------
// VEHICLE GPS & GEOFENCE (BE1-07)
// ----------------------------------------------------------------------------
export type GpsStatus = 'ONLINE' | 'SIGNAL_LOST' | 'OUT_OF_ZONE';

export interface VehicleGps {
  vehicle_id: string;
  lat: number;
  lng: number;
  speed_kmh: number;
  battery_pct: number;
  battery_percent?: number;
  location_label?: string | null;
  gps_status: GpsStatus;
  last_ping_at: string;
  updated_at: string;
  distance_from_center_km?: number;
  vehicle?: Vehicle;
}

export interface GpsPingDto {
  lat: number;
  lng: number;
  speed_kmh?: number;
  battery_pct?: number;
  battery_percent?: number;
  location_label?: string;
}

export interface UpdateGpsStatusDto {
  gps_status: GpsStatus;
  location_label?: string;
  speed_kmh?: number;
}

export interface QueryVehicleGpsDto {
  branchId?: string;
  gpsStatus?: GpsStatus;
}

// ----------------------------------------------------------------------------
// MAINTENANCE RECORDS (BE3-05 - EXTERNAL GARAGE)
// ----------------------------------------------------------------------------
export type MaintenanceStatus = 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

export interface MaintenanceRecord {
  record_id: string;
  vehicle_id: string;
  branch_id: string;
  garage_name: string;
  work_summary: string;
  cost: number;
  odo_at_maintenance: number;
  next_maintenance_odo?: number | null;
  status: MaintenanceStatus;
  /** Trạng thái xe trước khi vào gara (migration 018); hủy phiếu thì trả xe về trạng thái này. */
  previous_vehicle_status?: VehicleStatus | null;
  created_by?: string | null;
  started_at: string;
  completed_at?: string | null;
  created_at: string;
  updated_at?: string;
  vehicle?: Vehicle;
  branch?: Branch;
}

export interface CreateMaintenanceDto {
  vehicle_id: string;
  branch_id?: string;
  garage_name: string;
  work_summary: string;
  cost?: number;
  odo_at_maintenance?: number;
  next_maintenance_odo?: number;
  started_at?: string;
}

export interface UpdateMaintenanceDto {
  garage_name?: string;
  work_summary?: string;
  cost?: number;
  odo_at_maintenance?: number;
  next_maintenance_odo?: number;
}

export interface CompleteMaintenanceDto {
  cost?: number;
  work_summary?: string;
  odo_at_maintenance?: number;
  next_maintenance_odo?: number;
  completed_at?: string;
}

export interface QueryMaintenanceDto {
  vehicleId?: string;
  branchId?: string;
  status?: MaintenanceStatus;
  startDate?: string;
  endDate?: string;
}

// ----------------------------------------------------------------------------
// [NV-06] CẤU HÌNH HỆ THỐNG
// ----------------------------------------------------------------------------
export interface SystemSettings {
  /** Tỷ lệ cọc, %. */
  deposit_rate_percent: number;
  /** Thời gian giữ chỗ chờ cọc, phút. */
  booking_hold_minutes: number;
  /** Số ngày đệm giữa hai lượt thuê. */
  buffer_days: number;
  /** Ân hạn trả trễ, giờ. */
  late_grace_hours: number;
  /** Mở hồ sơ sự cố sau khi quá hạn bao nhiêu giờ. */
  overdue_incident_hours: number;
  /** Hạn trả công nợ, ngày. */
  debt_due_days: number;
  /** Phí xử lý mỗi khoản phạt nguội, đồng. */
  traffic_fine_processing_fee: number;
  updated_at: string;
}

/** Phần cấu hình mà web khách và trang chưa đăng nhập được đọc. */
export type PublicSettings = Pick<SystemSettings, 'deposit_rate_percent' | 'booking_hold_minutes'>;

export interface UpdateSystemSettingsDto extends Partial<Omit<SystemSettings, 'updated_at'>> {
  /** `updated_at` của bản đang xem: có người sửa sau thời điểm này thì bị từ chối (409). */
  updated_at: string;
}

// ----------------------------------------------------------------------------
// [NV-06] NHẬT KÝ THAO TÁC
// ----------------------------------------------------------------------------
export type AuditAction =
  | 'RETURN_VEHICLE'
  | 'CANCEL_DEBT'
  | 'UPDATE_MODEL_PRICE'
  | 'CREATE_SURCHARGE_POLICY'
  | 'UPDATE_SURCHARGE_POLICY'
  | 'DISABLE_SURCHARGE_POLICY'
  | 'UPDATE_SETTINGS'
  | 'HANDOVER_VEHICLE'
  | 'COLLECT_PAYMENT'
  | 'REFUND_PAYMENT'
  | 'REVERSE_PAYMENT'
  | 'RECOVER_VEHICLE';

export type AuditEntityType =
  | 'RENTAL_AGREEMENT'
  | 'RECEIVABLE_DEBT'
  | 'VEHICLE_MODEL'
  | 'SURCHARGE_POLICY'
  | 'SYSTEM_SETTINGS'
  | 'PAYMENT_TRANSACTION'
  | 'VEHICLE';

export interface AuditLog {
  log_id: string;
  /** null: hệ thống tự làm. */
  actor_id: string | null;
  actor_name: string;
  actor_role: string | null;
  action: AuditAction;
  entity_type: AuditEntityType;
  entity_id: string | null;
  branch_id: string | null;
  before_data: Record<string, unknown> | null;
  after_data: Record<string, unknown> | null;
  created_at: string;
}

export interface QueryAuditLogDto {
  action?: AuditAction;
  entity_type?: AuditEntityType;
  entity_id?: string;
  actor_id?: string;
  /** YYYY-MM-DD theo giờ Việt Nam, tính cả ngày này. */
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

export interface AuditLogPage {
  items: AuditLog[];
  total: number;
  page: number;
  limit: number;
}

// ----------------------------------------------------------------------------
// THÔNG BÁO REALTIME
// ----------------------------------------------------------------------------
/** Nhóm dữ liệu vừa thay đổi. Web nhận tín hiệu rồi tự gọi lại API của nhóm đó. */
export type RealtimeTopic =
  | 'rentals'
  | 'incidents'
  | 'transfers'
  | 'customers'
  | 'debts'
  | 'payments'
  /** Xe vật lý và phiếu bảo dưỡng. */
  | 'vehicles'
  | 'gps'
  | 'models'
  | 'branches'
  | 'promotions'
  | 'surcharges'
  | 'staffs'
  | 'settings'
  | 'audit';

/** Tín hiệu trên GET /notifications/stream. Không kèm dữ liệu nghiệp vụ. */
export interface RealtimeSignal {
  topics: RealtimeTopic[];
}

export type StaffNotificationKind =
  | 'BOOKING_CREATED'
  | 'DEPOSIT_PAID'
  | 'VEHICLE_HANDED_OVER'
  | 'INCIDENT_CREATED'
  | 'TRANSFER_CREATED'
  | 'CUSTOMER_REGISTERED'
  | 'KYC_SUBMITTED'
  | 'DEBT_CREATED'
  | 'PAYMENT_SUCCEEDED';

/** Mục mới trong 7 ngày gần nhất, dùng cho toast, chuông và badge của web admin. */
export interface StaffNotification {
  kind: StaffNotificationKind;
  entity_id: string;
  /** ISO 8601 UTC, đủ mili giây nên so sánh được như chuỗi. */
  occurred_at: string;
  customer_name?: string | null;
  branch_name?: string | null;
  amount?: number | null;
  /** Chỉ có với BOOKING_CREATED. */
  rental_channel?: string | null;
}
