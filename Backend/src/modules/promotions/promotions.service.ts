import { Injectable, NotImplementedException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreatePromotionDto } from './dto/create-promotion.dto';
import { ApplyPromotionDto } from './dto/apply-promotion.dto';

/**
 * ============================================================================
 * PROMOTIONS SERVICE
 * ============================================================================
 * Assigned to: SANG
 * Domain: Discounts, Vouchers, and Campaign Redemptions
 * ============================================================================
 */
@Injectable()
export class PromotionsService {
  constructor(private supabaseService: SupabaseService) {}

  /**
   * TODO [PROMO-01] List all promotion codes
   * Assigned to: SANG
   */
  async findAll(): Promise<any[]> {
    throw new NotImplementedException('TODO [PROMO-01]: Implement findAll promotions');
  }

  /**
   * TODO [PROMO-02] Create new promotion campaign
   * Assigned to: SANG
   */
  async create(dto: CreatePromotionDto): Promise<any> {
    throw new NotImplementedException('TODO [PROMO-02]: Implement create promotion');
  }

  /**
   * TODO [PROMO-03] Validate promotion code and calculate discount
   * Assigned to: SANG
   *
   * Objective:
   * Validate voucher code and compute discount deduction for rental booking.
   *
   * Steps:
   * 1. Query `promotions` table where `code = dto.code.toUpperCase()`.
   *    - Throw NotFoundException if not found.
   * 2. Validate campaign constraints:
   *    - `status === 'ACTIVE'`
   *    - Current date is between `start_date` and `end_date`.
   *    - If `usage_limit` is set: `used_count < usage_limit`.
   *    - `dto.total_rental_amount >= min_rental_amount`.
   * 3. Compute discount:
   *    - If `discount_type === 'PERCENTAGE'`:
   *      `discount = (total_rental_amount * discount_value) / 100`, capped at `max_discount_amount`.
   *    - If `discount_type === 'FIXED_AMOUNT'`:
   *      `discount = min(discount_value, total_rental_amount)`.
   * 4. Return `{ promotion_id, code, discount_amount, final_amount }`.
   */
  async validateAndCalculate(dto: ApplyPromotionDto): Promise<{
    promotion_id: string;
    code: string;
    discount_amount: number;
    final_amount: number;
  }> {
    throw new NotImplementedException('TODO [PROMO-03]: Implement validateAndCalculate');
  }

  /**
   * TODO [PROMO-04] Increment promotion usage count
   * Assigned to: SANG
   *
   * Objective:
   * Called when a rental agreement deposit is successfully paid.
   *
   * Steps:
   * 1. Fetch promotion by `promotionId`.
   * 2. Increment `used_count = used_count + 1`.
   * 3. If `used_count >= usage_limit`, set `status = 'EXPIRED'`.
   * 4. Update record in `promotions` table.
   */
  async incrementUsage(promotionId: string): Promise<void> {
    throw new NotImplementedException('TODO [PROMO-04]: Implement incrementUsage');
  }
}
