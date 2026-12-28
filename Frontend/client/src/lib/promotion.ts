import type { ApplyPromotionDto, Promotion } from '@shared/types';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Còn trong hạn (tính theo ngày Việt Nam, gồm cả ngày cuối) và còn lượt dùng. */
export function isPromotionLive(p: Promotion): boolean {
  const today = new Date(Date.now() + VN_OFFSET_MS).toISOString().slice(0, 10);
  return (
    p.status === 'ACTIVE' &&
    p.start_date.slice(0, 10) <= today &&
    today <= p.end_date.slice(0, 10) &&
    (p.usage_limit == null || p.used_count < p.usage_limit)
  );
}

/** Số tiền giảm ước tính, 0 nếu mã không áp dụng được. Cùng quy tắc với rental-domain.engine.ts. */
export function estimateDiscount(p: Promotion, order: Omit<ApplyPromotionDto, 'code'>): number {
  const { total_rental_amount: total, rental_days: days = 0, branch_id: branchId, model_ids: modelIds } = order;
  const minDays = Number(p.min_rental_days || 1);
  if (!isPromotionLive(p) || total < Number(p.min_rental_amount || 0) || (minDays > 1 && days < minDays)) return 0;
  if (p.applicable_branch_ids?.length && (!branchId || !p.applicable_branch_ids.includes(branchId))) return 0;
  const allowed = p.applicable_model_ids;
  if (allowed?.length && (!modelIds?.length || !modelIds.every((id) => allowed.includes(id)))) return 0;

  const value = Number(p.discount_value || 0);
  let discount = value;
  if (p.discount_type === 'PERCENTAGE') {
    discount = (total * value) / 100;
    if (p.max_discount_amount) discount = Math.min(discount, Number(p.max_discount_amount));
  }
  return Math.round(Math.max(0, Math.min(discount, total)));
}

/** Mã giảm nhiều nhất cho đơn này, chọn tại chỗ để không phải gọi API cho từng mã. */
export function pickBestPromotion(
  promotions: Promotion[],
  order: Omit<ApplyPromotionDto, 'code'>,
): Promotion | undefined {
  let best: Promotion | undefined;
  let bestDiscount = 0;
  for (const p of promotions) {
    const discount = estimateDiscount(p, order);
    if (discount > bestDiscount) [best, bestDiscount] = [p, discount];
  }
  return best;
}
