import { adminApiClient } from './api-client';
import type {
  ApplyPromotionDto,
  CreatePromotionDto,
  Promotion,
  PromotionCalculationResponse,
} from '@shared/types';

export type UpdatePromotionDto = Partial<CreatePromotionDto> & {
  status?: Promotion['status'];
};

export async function fetchPromotions(): Promise<Promotion[]> {
  return adminApiClient<Promotion[]>('/promotions');
}

/** Kiểm tra mã và tính số tiền giảm, không ghi gì. */
export async function validatePromotion(dto: ApplyPromotionDto): Promise<PromotionCalculationResponse> {
  return adminApiClient<PromotionCalculationResponse>('/promotions/validate', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function createPromotion(dto: CreatePromotionDto): Promise<Promotion> {
  return adminApiClient<Promotion>('/promotions', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function updatePromotion(
  promotionId: string,
  dto: UpdatePromotionDto,
): Promise<Promotion> {
  return adminApiClient<Promotion>(`/promotions/${promotionId}`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

export async function togglePromotionStatus(
  promotionId: string,
  currentStatus?: Promotion['status'],
): Promise<Promotion> {
  const nextStatus: Promotion['status'] = currentStatus === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
  return updatePromotion(promotionId, { status: nextStatus });
}

export async function deletePromotion(promotionId: string): Promise<void> {
  await adminApiClient(`/promotions/${promotionId}`, { method: 'DELETE' });
}
