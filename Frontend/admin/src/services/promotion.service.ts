import { adminApiClient } from './api-client';
import { IS_DEMO_MODE, loadDemoDb, saveDemoDb, makeDemoId } from './demo-store';
import type { Promotion, CreatePromotionDto } from '@shared/types';

export async function fetchPromotions(): Promise<Promotion[]> {
  if (IS_DEMO_MODE) {
    return loadDemoDb().promotions;
  }
  return adminApiClient<Promotion[]>('/promotions');
}

export async function createPromotion(dto: CreatePromotionDto): Promise<Promotion> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const created: Promotion = {
      promotion_id: makeDemoId('promo'),
      code: dto.code.trim().toUpperCase(),
      discount_type: dto.discount_type,
      discount_value: dto.discount_value,
      max_discount_amount: dto.max_discount_amount,
      min_rental_amount: dto.min_rental_amount,
      min_rental_days: dto.min_rental_days,
      usage_limit: dto.usage_limit ?? 100,
      used_count: 0,
      start_date: dto.start_date,
      end_date: dto.end_date,
      status: 'ACTIVE',
    };
    db.promotions.unshift(created);
    saveDemoDb(db);
    return created;
  }
  return adminApiClient<Promotion>('/promotions', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function togglePromotionStatus(promotionId: string): Promise<Promotion> {
  const db = loadDemoDb();
  const promo = db.promotions.find((p) => p.promotion_id === promotionId);
  if (!promo) throw new Error('Không tìm thấy mã khuyến mãi');
  promo.status = promo.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
  saveDemoDb(db);
  return promo;
}
