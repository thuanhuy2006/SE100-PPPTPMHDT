import React from 'react';
import type {
  AgreementStatus,
  CancelReason,
  VehicleStatus,
  VehicleType,
  DebtType,
  TransferOrderStatus,
  TransactionType,
  PaymentMethod,
  TransactionStatus,
  KycStatus,
  ReceivableDebt,
  UserRole,
} from '@shared/types';

export interface BadgeMeta {
  label: string;
  className: string;
  dotClass: string;
}

export const AGREEMENT_STATUS_META: Record<AgreementStatus, BadgeMeta> = {
  PENDING_DEPOSIT: {
    label: 'Chờ cọc (15p)',
    className: 'bg-warning-bg text-warning border-warning-border',
    dotClass: 'bg-warning-border',
  },
  CONFIRMED: {
    label: 'Đã cọc 30%',
    className: 'bg-success-bg text-success border-success-border',
    dotClass: 'bg-success-border',
  },
  CHECKED_OUT: {
    label: 'Đang thuê',
    className: 'bg-info-bg text-info border-info-border',
    dotClass: 'bg-info-border',
  },
  INCIDENT_PROCESSING: {
    label: 'Đang xử lý sự cố',
    className: 'bg-danger-bg text-danger border-danger-border',
    dotClass: 'bg-danger',
  },
  COMPLETED: {
    label: 'Hoàn tất',
    className: 'bg-slate-100 text-slate-700 border-slate-300',
    dotClass: 'bg-slate-500',
  },
  CANCELLED: {
    label: 'Đã hủy',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
    dotClass: 'bg-rose-500',
  },
};

export const CANCEL_REASON_LABELS: Record<CancelReason, string> = {
  CUSTOMER_CANCELLED: 'Khách tự hủy',
  NO_SHOW: 'Khách không đến nhận, hoặc hủy sau giờ hẹn nhận xe',
  PAYMENT_FAILED: 'Khách không thanh toán được tiền cọc',
  DEPOSIT_EXPIRED: 'Quá hạn 15 phút chưa cọc',
  CUSTOMER_FAULT: 'Lỗi do khách (không có giấy tờ hợp lệ...)',
  COMPANY_FAULT: 'Lỗi do công ty (hết xe, xe hỏng...)',
};

export const VEHICLE_STATUS_META: Record<VehicleStatus, BadgeMeta> = {
  AVAILABLE: {
    label: 'Sẵn sàng',
    className: 'bg-success-bg text-success border-success-border',
    dotClass: 'bg-success-border',
  },
  RESERVED: {
    label: 'Đã giữ chỗ',
    className: 'bg-violet-50 text-violet-700 border-violet-200',
    dotClass: 'bg-violet-500',
  },
  RENTED: {
    label: 'Đang cho thuê',
    className: 'bg-info-bg text-info border-info-border',
    dotClass: 'bg-info-border',
  },
  CLEANING: {
    label: 'Chờ vệ sinh',
    className: 'bg-attention-bg text-attention border-attention-border',
    dotClass: 'bg-attention',
  },
  MAINTENANCE: {
    label: 'Bảo dưỡng',
    className: 'bg-danger-bg text-danger border-danger-border',
    dotClass: 'bg-danger',
  },
  IN_TRANSIT: {
    label: 'Đang chuyển trạm',
    className: 'bg-sky-100 text-sky-800 border-sky-300',
    dotClass: 'bg-sky-600',
  },
  LOST: {
    label: 'Thất lạc',
    className: 'bg-red-950 text-white border-red-900',
    dotClass: 'bg-red-400',
  },
  DECOMMISSIONED: {
    label: 'Ngừng khai thác',
    className: 'bg-slate-100 text-slate-600 border-slate-300',
    dotClass: 'bg-slate-400',
  },
};

export const VEHICLE_TYPE_LABELS: Record<VehicleType, string> = {
  SCOOTER: 'Xe tay ga',
  SEMI_AUTOMATIC: 'Xe số',
  MANUAL_CLUTCH: 'Xe côn tay',
  ELECTRIC: 'Xe máy điện',
};

export const DEBT_STATUS_META: Record<ReceivableDebt['status'], BadgeMeta> = {
  UNPAID: {
    label: 'Chưa thu',
    className: 'bg-danger-bg text-danger border-danger-border',
    dotClass: 'bg-danger',
  },
  PAID: {
    label: 'Đã tất toán',
    className: 'bg-success-bg text-success border-success-border',
    dotClass: 'bg-success-border',
  },
  CANCELLED: {
    label: 'Đã hủy',
    className: 'bg-surface-soft text-muted border-hairline',
    dotClass: 'bg-subtle',
  },
};

export const DEBT_TYPE_META: Record<DebtType, BadgeMeta> = {
  UNPAID_RENTAL: {
    label: 'Tiền thuê còn thiếu',
    className: 'bg-attention-bg text-attention border-attention-border',
    dotClass: 'bg-attention',
  },
  DAMAGE_COMPENSATION: {
    label: 'Bồi thường hư hại',
    className: 'bg-danger-bg text-danger border-danger-border',
    dotClass: 'bg-danger',
  },
  LOST_ACCESSORY: {
    label: 'Mất / hỏng phụ kiện',
    className: 'bg-attention-bg text-attention border-attention-border',
    dotClass: 'bg-attention',
  },
  LATE_RETURN: {
    label: 'Phụ thu trả xe trễ',
    className: 'bg-warning-bg text-warning border-warning-border',
    dotClass: 'bg-warning-border',
  },
  TRAFFIC_FINE: {
    label: 'Phạt nguội (CSGT)',
    className: 'bg-purple-50 text-purple-800 border-purple-200',
    dotClass: 'bg-purple-600',
  },
  OTHER: {
    label: 'Bồi thường khác',
    className: 'bg-slate-100 text-slate-700 border-slate-300',
    dotClass: 'bg-slate-500',
  },
};

export const TRANSFER_STATUS_META: Record<TransferOrderStatus, BadgeMeta> = {
  PENDING: {
    label: 'Chờ duyệt',
    className: 'bg-warning-bg text-warning border-warning-border',
    dotClass: 'bg-warning-border',
  },
  APPROVED: {
    label: 'Đã duyệt',
    className: 'bg-info-bg text-info border-info-border',
    dotClass: 'bg-info-border',
  },
  IN_TRANSIT: {
    label: 'Đang vận chuyển',
    className: 'bg-sky-100 text-sky-800 border-sky-300',
    dotClass: 'bg-sky-600',
  },
  COMPLETED: {
    label: 'Hoàn tất',
    className: 'bg-success-bg text-success border-success-border',
    dotClass: 'bg-success-border',
  },
  CANCELLED: {
    label: 'Đã hủy',
    className: 'bg-danger-bg text-danger border-danger-border',
    dotClass: 'bg-danger',
  },
};

export const TRANSFER_ITEM_STATUS_META: Record<string, BadgeMeta> = {
  PLANNED: {
    label: 'Đã lên kế hoạch',
    className: 'bg-slate-100 text-slate-700 border-slate-300',
    dotClass: 'bg-slate-400',
  },
  DISPATCHED: {
    label: 'Đã xuất bến',
    className: 'bg-info-bg text-info border-info-border',
    dotClass: 'bg-info-border',
  },
  RECEIVED: {
    label: 'Đã nhập bến',
    className: 'bg-success-bg text-success border-success-border',
    dotClass: 'bg-success-border',
  },
  DAMAGED: {
    label: 'Hư hỏng vận chuyển',
    className: 'bg-danger-bg text-danger border-danger-border',
    dotClass: 'bg-danger',
  },
  MISSING: {
    label: 'Thiếu xe',
    className: 'bg-red-950 text-white border-red-900',
    dotClass: 'bg-red-400',
  },
  CANCELLED: {
    label: 'Đã hủy',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
    dotClass: 'bg-rose-500',
  },
};

export const TRANSACTION_TYPE_META: Record<TransactionType, BadgeMeta> = {
  DEPOSIT: {
    label: 'Đặt cọc giữ chỗ',
    className: 'bg-info-bg text-info border-info-border',
    dotClass: 'bg-info-border',
  },
  RENTAL_PAYMENT: {
    label: 'Thanh toán tiền thuê',
    className: 'bg-success-bg text-success border-success-border',
    dotClass: 'bg-success-border',
  },
  SURCHARGE: {
    label: 'Thu phụ thu',
    className: 'bg-attention-bg text-attention border-attention-border',
    dotClass: 'bg-attention',
  },
  DEBT_PAYMENT: {
    label: 'Thu hồi công nợ',
    className: 'bg-purple-50 text-purple-800 border-purple-200',
    dotClass: 'bg-purple-600',
  },
  REFUND: {
    label: 'Hoàn tiền',
    className: 'bg-slate-100 text-slate-700 border-slate-300',
    dotClass: 'bg-slate-500',
  },
  REVERSAL: {
    label: 'Giao dịch đảo',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
    dotClass: 'bg-rose-500',
  },
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  VNPAY: 'Cổng VNPAY',
  BANK_TRANSFER: 'Chuyển khoản ngân hàng',
  CASH: 'Tiền mặt tại quầy',
};

export const TRANSACTION_STATUS_META: Record<TransactionStatus, BadgeMeta> = {
  SUCCESS: {
    label: 'Thành công',
    className: 'bg-success-bg text-success border-success-border',
    dotClass: 'bg-success-border',
  },
  PENDING: {
    label: 'Đang xử lý',
    className: 'bg-warning-bg text-warning border-warning-border',
    dotClass: 'bg-warning-border',
  },
  FAILED: {
    label: 'Thất bại',
    className: 'bg-danger-bg text-danger border-danger-border',
    dotClass: 'bg-danger',
  },
  CANCELLED: {
    label: 'Đã hủy',
    className: 'bg-slate-100 text-slate-600 border-slate-300',
    dotClass: 'bg-slate-400',
  },
};

export const KYC_STATUS_META: Record<KycStatus, BadgeMeta> = {
  ORIGINAL_VERIFIED: {
    label: 'Đã đối chiếu bản gốc',
    className: 'bg-success-bg text-success border-success-border',
    dotClass: 'bg-success-border',
  },
  PRE_VERIFIED: {
    label: 'Đã xác minh online',
    className: 'bg-info-bg text-info border-info-border',
    dotClass: 'bg-info-border',
  },
  PENDING: {
    label: 'Chờ xác minh',
    className: 'bg-warning-bg text-warning border-warning-border',
    dotClass: 'bg-warning-border',
  },
};

export const ROLE_META: Record<UserRole, BadgeMeta> = {
  ADMIN: {
    label: 'Quản trị viên',
    className: 'bg-slate-900 text-white border-slate-800',
    dotClass: 'bg-sky-400',
  },
  MANAGER: {
    label: 'Quản lý trạm',
    className: 'bg-info-bg text-info border-info-border',
    dotClass: 'bg-info-border',
  },
  STAFF: {
    label: 'Nhân viên trạm',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dotClass: 'bg-emerald-500',
  },
  CUSTOMER: {
    label: 'Khách hàng',
    className: 'bg-slate-100 text-slate-700 border-slate-300',
    dotClass: 'bg-slate-400',
  },
};

export const GPS_STATUS_META: Record<'ONLINE' | 'SIGNAL_LOST' | 'OUT_OF_ZONE', BadgeMeta> = {
  ONLINE: {
    label: 'Trực tuyến',
    className: 'bg-success-bg text-success border-success-border',
    dotClass: 'bg-success-border',
  },
  SIGNAL_LOST: {
    label: 'Mất tín hiệu',
    className: 'bg-danger-bg text-danger border-danger-border',
    dotClass: 'bg-danger',
  },
  OUT_OF_ZONE: {
    label: 'Ngoài địa bàn',
    className: 'bg-attention-bg text-attention border-attention-border',
    dotClass: 'bg-attention',
  },
};

export const PROMOTION_STATUS_META: Record<'ACTIVE' | 'EXPIRED' | 'DISABLED', BadgeMeta> = {
  ACTIVE: {
    label: 'Đang hoạt động',
    className: 'bg-success-bg text-success border-success-border',
    dotClass: 'bg-success-border',
  },
  DISABLED: {
    label: 'Tạm dừng',
    className: 'bg-warning-bg text-warning border-warning-border',
    dotClass: 'bg-warning-border',
  },
  EXPIRED: {
    label: 'Hết hạn',
    className: 'bg-slate-100 text-slate-600 border-slate-300',
    dotClass: 'bg-slate-400',
  },
};

export function StatusBadge({ meta, fallback }: { meta?: BadgeMeta; fallback?: string }) {
  const m = meta || {
    label: fallback || 'Không xác định',
    className: 'bg-slate-100 text-slate-700 border-slate-300',
    dotClass: 'bg-slate-400',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium border ${m.className}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${m.dotClass}`} />
      <span>{m.label}</span>
    </span>
  );
}
