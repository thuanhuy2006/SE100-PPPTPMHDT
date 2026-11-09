import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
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
   * [PROMO-01] List all promotion codes
   */
  async findAll(): Promise<any[]> {
    const client = this.supabaseService.getClient();
    const { data, error } = await client
      .from('promotions')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      throw new BadRequestException(`Failed to retrieve promotions: ${error.message}`);
    }
    return data || [];
  }

  /**
   * [PROMO-02] Create new promotion campaign
   */
  async create(dto: CreatePromotionDto): Promise<any> {
    const client = this.supabaseService.getClient();
    const { data, error } = await client
      .from('promotions')
      .insert([
        {
          code: dto.code.toUpperCase(),
          discount_type: dto.discount_type,
          discount_value: dto.discount_value,
          max_discount_amount: dto.max_discount_amount,
          min_rental_amount: dto.min_rental_amount ?? 0,
          usage_limit: dto.usage_limit,
          used_count: 0,
          start_date: dto.start_date,
          end_date: dto.end_date,
          status: 'ACTIVE',
        },
      ])
      .select()
      .single();

    if (error) {
      throw new BadRequestException(`Failed to create promotion: ${error.message}`);
    }
    return data;
  }

  /**
   * [PROMO-03] Validate promotion code and calculate discount
   */
  async validateAndCalculate(dto: ApplyPromotionDto): Promise<{
    promotion_id: string;
    code: string;
    discount_amount: number;
    final_amount: number;
  }> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new BadRequestException('Database connection not available');
    }
    const normalizedCode = dto.code.trim().toUpperCase();

    const { data: promo, error } = await client
      .from('promotions')
      .select('*')
      .eq('code', normalizedCode)
      .single();

    if (error || !promo) {
      throw new NotFoundException(`Mã khuyến mãi "${dto.code}" không tồn tại`);
    }

    if (promo.status !== 'ACTIVE') {
      throw new BadRequestException(`Mã khuyến mãi "${dto.code}" không còn hiệu lực`);
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const startDateStr = String(promo.start_date).slice(0, 10);
    const endDateStr = String(promo.end_date).slice(0, 10);
    if (todayStr < startDateStr || todayStr > endDateStr) {
      throw new BadRequestException(`Mã khuyến mãi đã hết hạn hoặc chưa tới ngày áp dụng`);
    }

    if (promo.usage_limit && promo.used_count >= promo.usage_limit) {
      throw new BadRequestException(`Mã khuyến mãi đã hết lượt sử dụng`);
    }

    if (dto.total_rental_amount < (promo.min_rental_amount || 0)) {
      throw new BadRequestException(
        `Đơn hàng chưa đạt giá trị tối thiểu ${promo.min_rental_amount.toLocaleString('vi-VN')}đ để áp dụng voucher`,
      );
    }

    let discountAmount = 0;
    if (promo.discount_type === 'PERCENTAGE') {
      discountAmount = (dto.total_rental_amount * promo.discount_value) / 100;
      if (promo.max_discount_amount && discountAmount > promo.max_discount_amount) {
        discountAmount = promo.max_discount_amount;
      }
    } else {
      discountAmount = Math.min(promo.discount_value, dto.total_rental_amount);
    }

    discountAmount = Math.round(discountAmount);
    const finalAmount = Math.max(0, dto.total_rental_amount - discountAmount);

    return {
      promotion_id: promo.promotion_id,
      code: promo.code,
      discount_amount: discountAmount,
      final_amount: finalAmount,
    };
  }

  /**
   * [PROMO-04] Increment promotion usage count
   */
  async incrementUsage(promotionId: string): Promise<void> {
    const client = this.supabaseService.getClient();
    const { data: promo } = await client
      .from('promotions')
      .select('used_count, usage_limit')
      .eq('promotion_id', promotionId)
      .single();

    if (!promo) return;

    const newUsedCount = (promo.used_count || 0) + 1;
    const isExpired = promo.usage_limit && newUsedCount >= promo.usage_limit;

    await client
      .from('promotions')
      .update({
        used_count: newUsedCount,
        status: isExpired ? 'EXPIRED' : 'ACTIVE',
      })
      .eq('promotion_id', promotionId);
  }
}
