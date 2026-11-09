/**
 * ============================================================================
 * PROMOTION & CAMPAIGN SERVICE
 * ============================================================================
 * Connects to NestJS Promotions Controller (/api/v1/promotions).
 * Manages marketing discount vouchers and promotional campaigns.
 * ============================================================================
 */

import { adminApiClient } from './api-client';
import type { Promotion } from '@shared/types';

/**
 * Lấy danh sách tất cả các chương trình khuyến mãi và voucher giảm giá
 */
export async function fetchPromotions(): Promise<Promotion[]> {
  return adminApiClient<Promotion[]>('/promotions');
}

