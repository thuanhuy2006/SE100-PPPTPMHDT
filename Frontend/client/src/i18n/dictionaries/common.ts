/** Nhãn dùng chung: trạng thái hợp đồng, loại nợ, lý do hủy, thanh toán (dùng bởi src/lib/rental-format.ts). */
export const commonVi = {
  agreementStatus: {
    PENDING_DEPOSIT: 'Chờ cọc',
    CONFIRMED: 'Đã cọc – chờ nhận xe',
    CHECKED_OUT: 'Đang thuê',
    INCIDENT_PROCESSING: 'Đang xử lý sự cố',
    COMPLETED: 'Hoàn tất',
    CANCELLED: 'Đã hủy',
  },
  cancelReason: {
    PAYMENT_FAILED: 'Thanh toán đặt cọc thất bại',
    DEPOSIT_EXPIRED: 'Hết hạn giữ chỗ (quá 15 phút chưa đặt cọc)',
    CUSTOMER_CANCELLED: 'Khách hàng chủ động hủy đơn',
    NO_SHOW: 'Khách không đến nhận xe theo lịch hẹn',
    CUSTOMER_FAULT: 'Hủy do chưa đủ điều kiện nhận xe',
    COMPANY_FAULT: 'Hủy do sự cố vận hành từ trạm',
  },
  debtType: {
    DAMAGE_COMPENSATION: 'Bồi thường hư hại',
    LOST_ACCESSORY: 'Mất phụ kiện',
    LATE_RETURN: 'Trả xe trễ hạn',
    TRAFFIC_FINE: 'Phạt nguội CSGT',
    OTHER: 'Phát sinh khác',
  },
  paymentStatus: {
    UNPAID: 'Chưa thanh toán',
    DEPOSITED: 'Đã đặt cọc 30%',
    FULLY_PAID: 'Đã thanh toán đủ',
  },
};

export const commonEn: typeof commonVi = {
  agreementStatus: {
    PENDING_DEPOSIT: 'Awaiting deposit',
    CONFIRMED: 'Deposit paid – awaiting pickup',
    CHECKED_OUT: 'On rental',
    INCIDENT_PROCESSING: 'Incident in progress',
    COMPLETED: 'Completed',
    CANCELLED: 'Cancelled',
  },
  cancelReason: {
    PAYMENT_FAILED: 'Deposit payment failed',
    DEPOSIT_EXPIRED: 'Reservation expired (deposit not paid within 15 minutes)',
    CUSTOMER_CANCELLED: 'Cancelled by customer',
    NO_SHOW: 'Customer did not show up for pickup',
    CUSTOMER_FAULT: 'Cancelled: rental requirements not met',
    COMPANY_FAULT: 'Cancelled due to a station issue',
  },
  debtType: {
    DAMAGE_COMPENSATION: 'Damage compensation',
    LOST_ACCESSORY: 'Lost accessory',
    LATE_RETURN: 'Late return',
    TRAFFIC_FINE: 'Traffic fine',
    OTHER: 'Other charge',
  },
  paymentStatus: {
    UNPAID: 'Unpaid',
    DEPOSITED: '30% deposit paid',
    FULLY_PAID: 'Fully paid',
  },
};
