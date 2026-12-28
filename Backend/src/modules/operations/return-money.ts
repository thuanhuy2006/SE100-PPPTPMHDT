import { BadRequestException } from '@nestjs/common';
import { ReturnChargeInput, ReturnChargeLine, SurchargePolicy } from '@shared/types';
import { WritePlanOp } from '../../core/supabase/write-plan';
import { toVietnamDateKey } from '../../core/time/vietnam-date';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Hạn trả của công nợ mới, tính theo ngày Việt Nam. [NV-06] `dueDays` lấy từ cấu hình `debt_due_days`. */
export function debtDueDate(now: Date, dueDays = 7): string {
  return toVietnamDateKey(new Date(now.getTime() + dueDays * DAY_MS));
}

export const formatVnd = (amount: number): string => `${amount.toLocaleString('vi-VN')} đ`;

/** [NV-01] Tiền thuê còn thiếu khi xe cuối cùng về hoặc kết thúc bằng sự cố. */
export function unpaidRentalDebtOp(
  agreement: { agreement_id: string; customer_id: string; remaining_amount: number | string },
  branchId: string,
  now: Date,
  dueDays?: number,
): WritePlanOp {
  return {
    op: 'insert',
    table: 'receivable_debts',
    values: {
      customer_id: agreement.customer_id,
      agreement_id: agreement.agreement_id,
      branch_id: branchId,
      source: 'RULE',
      debt_type: 'UNPAID_RENTAL',
      amount: Number(agreement.remaining_amount),
      due_date: debtDueDate(now, dueDays),
      description: 'Tiền thuê còn thiếu khi kết thúc hợp đồng',
      status: 'UNPAID',
    },
  };
}

/** Tên phụ kiện ghi khác nhau giữa web khách và quầy, nên chỉ so phần đầu của tên. */
const ACCESSORY_NAME_PREFIX: Record<string, string> = {
  HELMET_LOST: 'mũ bảo hiểm',
  RAINCOAT_LOST: 'áo mưa',
  PHONE_HOLDER_LOST: 'giá đỡ',
};

/** [NV-01] Phí trả trễ của một xe, tính từ giờ hẹn trả trên hợp đồng. */
export function computeLateFee(dailyPrice: number, hoursLate: number, graceHours = 2): number {
  if (hoursLate <= graceHours) return 0;
  if (hoursLate <= 6) return Math.round(dailyPrice * 0.5);
  return Math.round(dailyPrice * Math.ceil(hoursLate / 24));
}

/** [NV-01] Định giá các mục nhân viên ghi nhận theo biểu phí của trạm nhận xe. */
export function priceReturnCharges(input: {
  charges: ReturnChargeInput[];
  policies: SurchargePolicy[];
  dailyPrice: number;
  accessories: { name: string; quantity: number }[] | null;
}): ReturnChargeLine[] {
  const seen = new Set<string>();

  return input.charges.map(({ policy_code, quantity }) => {
    const policy = input.policies.find((p) => p.policy_code === policy_code);
    if (!policy) {
      throw new BadRequestException(`Mục phụ thu ${policy_code} không có trong biểu phí của trạm`);
    }
    if (seen.has(policy_code)) {
      throw new BadRequestException(`Mục "${policy.policy_name}" bị ghi hai lần cho cùng một xe`);
    }
    seen.add(policy_code);
    if (!Number.isInteger(quantity) || quantity < 1) {
      throw new BadRequestException(`Số lượng của mục "${policy.policy_name}" phải từ 1 trở lên`);
    }
    if (policy.category === 'CLEANING' && quantity !== 1) {
      throw new BadRequestException('Phí vệ sinh chỉ tính một lần cho mỗi xe');
    }

    const prefix = ACCESSORY_NAME_PREFIX[policy_code];
    if (prefix) {
      const handedOver = (input.accessories || [])
        .filter((a) => typeof a?.name === 'string' && a.name.trim().toLowerCase().startsWith(prefix))
        .reduce((sum, a) => sum + (Number(a.quantity) || 0), 0);
      if (quantity > handedOver) {
        throw new BadRequestException(
          `Mục "${policy.policy_name}": số lượng ${quantity} vượt số đã giao cho khách (${handedOver})`,
        );
      }
    }

    const rate = Number(policy.amount);
    const unit_amount =
      policy.charge_type === 'PERCENT_DAILY_PRICE'
        ? Math.round((input.dailyPrice * rate) / 100)
        : rate;
    return {
      policy_code,
      policy_name: policy.policy_name,
      category: policy.category,
      quantity,
      unit_amount,
      amount: unit_amount * quantity,
    };
  });
}

/** [NV-01] Tiền thuê chưa dùng của một xe phải dừng vì lỗi kỹ thuật. */
export function computeUnusedRent(input: {
  dailyPrice: number;
  rentalDays: number;
  discountAmount: number;
  hoursUsed: number;
}): number {
  const daysUsed = input.hoursUsed < 2 ? 0 : Math.ceil(input.hoursUsed / 24);
  const rent = input.dailyPrice * input.rentalDays - input.discountAmount;
  return Math.max(0, Math.round(rent - input.dailyPrice * daysUsed));
}
