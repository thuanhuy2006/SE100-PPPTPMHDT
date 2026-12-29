import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { throwIfDuplicate } from '../../core/supabase/duplicate-error';
import { CreatePromotionDto } from './dto/create-promotion.dto';
import { UpdatePromotionDto } from './dto/update-promotion.dto';
import { ApplyPromotionDto } from './dto/apply-promotion.dto';
import { toVietnamDateKey } from '../../core/time/vietnam-date';
import {
  evaluateSinglePromotion,
  getPromotionIneligibleReason,
} from '../rental-agreements/rental-domain.engine';
import { publishChange } from '../../core/realtime/realtime-hub';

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
      throw new BadRequestException(`Không thể lấy danh sách khuyến mãi: ${error.message}`);
    }
    return data || [];
  }

  async findOne(promotionId: string): Promise<any> {
    const client = this.supabaseService.getClient();
    const { data, error } = await client
      .from('promotions')
      .select('*')
      .eq('promotion_id', promotionId)
      .single();

    if (error || !data) {
      throw new NotFoundException(`Không tìm thấy khuyến mãi có ID '${promotionId}'`);
    }
    return data;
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
          min_rental_days: dto.min_rental_days ?? 1,
          applicable_model_ids: dto.applicable_model_ids ?? null,
          applicable_branch_ids: dto.applicable_branch_ids ?? null,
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
      throwIfDuplicate(error);
      throw new BadRequestException(`Không thể tạo khuyến mãi: ${error.message}`);
    }
    void publishChange(client, [{ table: 'promotions' }]);
    return data;
  }

  async update(promotionId: string, dto: UpdatePromotionDto): Promise<any> {
    const existing = await this.findOne(promotionId);
    const nextStart = dto.start_date ?? existing.start_date;
    const nextEnd = dto.end_date ?? existing.end_date;
    if (nextStart && nextEnd && String(nextEnd).slice(0, 10) < String(nextStart).slice(0, 10)) {
      throw new BadRequestException('Ngày kết thúc (end_date) phải lớn hơn hoặc bằng ngày bắt đầu (start_date)');
    }

    const payload: Record<string, any> = {};
    if (dto.code !== undefined) payload.code = dto.code.trim().toUpperCase();
    if (dto.discount_type !== undefined) payload.discount_type = dto.discount_type;
    if (dto.discount_value !== undefined) payload.discount_value = dto.discount_value;
    if (dto.max_discount_amount !== undefined) payload.max_discount_amount = dto.max_discount_amount;
    if (dto.min_rental_amount !== undefined) payload.min_rental_amount = dto.min_rental_amount;
    if (dto.min_rental_days !== undefined) payload.min_rental_days = dto.min_rental_days;
    if (dto.applicable_model_ids !== undefined) payload.applicable_model_ids = dto.applicable_model_ids;
    if (dto.applicable_branch_ids !== undefined) payload.applicable_branch_ids = dto.applicable_branch_ids;
    if (dto.usage_limit !== undefined) payload.usage_limit = dto.usage_limit;
    if (dto.start_date !== undefined) payload.start_date = dto.start_date;
    if (dto.end_date !== undefined) payload.end_date = dto.end_date;
    if (dto.status !== undefined) payload.status = dto.status;

    if (Object.keys(payload).length === 0) {
      return existing;
    }

    const client = this.supabaseService.getClient();
    const { data, error } = await client
      .from('promotions')
      .update(payload)
      .eq('promotion_id', promotionId)
      .select()
      .single();

    if (error || !data) {
      throwIfDuplicate(error);
      throw new BadRequestException(`Không thể cập nhật khuyến mãi: ${error?.message || 'Lỗi không xác định'}`);
    }
    void publishChange(client, [{ table: 'promotions' }]);
    return data;
  }

  async remove(
    promotionId: string,
  ): Promise<{ success: boolean; softDeleted: boolean; status?: string; message: string }> {
    const existing = await this.findOne(promotionId);
    const client = this.supabaseService.getClient();

    if (Number(existing.used_count || 0) > 0) {
      const { error } = await client
        .from('promotions')
        .update({ status: 'DISABLED' })
        .eq('promotion_id', promotionId);

      if (error) {
        throw new BadRequestException(`Không thể vô hiệu hóa khuyến mãi: ${error.message}`);
      }
      void publishChange(client, [{ table: 'promotions' }]);

      return {
        success: true,
        softDeleted: true,
        status: 'DISABLED',
        message: `Mã khuyến mãi '${existing.code}' đã được sử dụng (${existing.used_count} lượt) nên được chuyển sang DISABLED`,
      };
    }

    const { error } = await client.from('promotions').delete().eq('promotion_id', promotionId);
    if (error) {
      throw new BadRequestException(`Không thể xóa khuyến mãi: ${error.message}`);
    }
    void publishChange(client, [{ table: 'promotions' }]);

    return {
      success: true,
      softDeleted: false,
      message: `Mã khuyến mãi '${existing.code}' đã được xóa thành công`,
    };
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
      throw new BadRequestException('Không có kết nối cơ sở dữ liệu');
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

    const context = {
      promo,
      totalRentalAmount: dto.total_rental_amount,
      rentalDays: dto.rental_days,
      branchId: dto.branch_id,
      modelIds: dto.model_ids,
    };
    const reason = getPromotionIneligibleReason(context);
    if (reason) throw new BadRequestException(reason);

    return evaluateSinglePromotion(context)!;
  }

  /**
   * [PROMO-04] Increment promotion usage count with conditional optimistic update (BE3-16)
   */
  async incrementUsage(promotionId: string): Promise<void> {
    const client = this.supabaseService.getClient();

    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: promo, error: fetchErr } = await client
        .from('promotions')
        .select('used_count, usage_limit, status')
        .eq('promotion_id', promotionId)
        .single();

      if (fetchErr || !promo) return;

      const currentUsed = Number(promo.used_count || 0);
      const usageLimit = promo.usage_limit !== null && promo.usage_limit !== undefined
        ? Number(promo.usage_limit)
        : null;

      if (usageLimit !== null && currentUsed >= usageLimit) {
        throw new ConflictException('Mã khuyến mãi đã hết lượt sử dụng');
      }

      const newUsedCount = currentUsed + 1;
      const isExpired = usageLimit !== null && newUsedCount >= usageLimit;

      let updateQuery = client
        .from('promotions')
        .update({
          used_count: newUsedCount,
          // Chỉ chuyển ACTIVE -> EXPIRED; mã Admin đã tắt (DISABLED) phải giữ nguyên
          status: isExpired && promo.status === 'ACTIVE' ? 'EXPIRED' : promo.status,
        })
        .eq('promotion_id', promotionId)
        .eq('used_count', currentUsed);

      if (usageLimit !== null) {
        updateQuery = updateQuery.lt('used_count', usageLimit);
      }

      const { data: updated, error: updateErr } = await updateQuery
        .select('promotion_id')
        .maybeSingle();

      if (updateErr) {
        throw new BadRequestException(
          `Không thể cập nhật lượt sử dụng khuyến mãi: ${updateErr.message}`,
        );
      }

      if (updated) {
        void publishChange(client, [{ table: 'promotions' }]);
        return;
      }
    }

    throw new ConflictException(
      'Mã khuyến mãi vừa hết lượt hoặc đang có giao dịch đồng thời, vui lòng thử lại',
    );
  }

  /**
   * [BE3-16] Hoàn lại 1 lượt sử dụng khuyến mãi khi giao dịch ghi đơn/xác nhận cọc thất bại
   * sau khi đã giữ lượt trước đó.
   */
  async decrementUsage(promotionId: string): Promise<void> {
    const client = this.supabaseService.getClient();

    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: promo, error: fetchErr } = await client
        .from('promotions')
        .select('used_count, usage_limit, status, end_date')
        .eq('promotion_id', promotionId)
        .single();

      if (fetchErr || !promo) return;

      const currentUsed = Number(promo.used_count || 0);
      if (currentUsed <= 0) return;

      const newUsedCount = currentUsed - 1;
      const todayStr = toVietnamDateKey();
      const endDateStr = promo.end_date ? String(promo.end_date).slice(0, 10) : null;
      const canReactivate =
        promo.status === 'EXPIRED' &&
        (!endDateStr || todayStr <= endDateStr) &&
        (promo.usage_limit === null ||
          promo.usage_limit === undefined ||
          newUsedCount < Number(promo.usage_limit));

      const { data: updated, error: updateErr } = await client
        .from('promotions')
        .update({
          used_count: newUsedCount,
          status: canReactivate ? 'ACTIVE' : promo.status,
        })
        .eq('promotion_id', promotionId)
        .eq('used_count', currentUsed)
        .select('promotion_id')
        .maybeSingle();

      if (updateErr || updated) {
        if (updated) void publishChange(client, [{ table: 'promotions' }]);
        return;
      }
    }
  }
}
