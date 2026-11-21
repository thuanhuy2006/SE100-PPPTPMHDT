/**
 * ============================================================================
 * FIELD OPERATIONS SERVICE (CHECK-OUT & CHECK-IN)
 * ============================================================================
 * Connects to NestJS Operations Controller (/api/v1/operations).
 * Orchestrates on-site handovers: odometer logging, 4-angle vehicle photos,
 * accessory checklist, return inspections, and penalty computations.
 * ============================================================================
 */

import { adminApiClient } from './api-client';
import type { CheckoutAgreementDto, CheckinAgreementDto } from '@shared/types';

/**
 * Thủ tục Check-out: Bàn giao xe cho khách tại quầy (bắt buộc chụp 4 góc ảnh & ODO)
 */
export async function checkoutRentalAgreement(dto: CheckoutAgreementDto): Promise<any> {
  return adminApiClient('/operations/checkout', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

/**
 * Thủ tục Check-in: Tiếp nhận xe khi khách trả (kiểm tra ODO, phụ kiện, tổn hại phát sinh)
 */
export async function checkinRentalAgreement(dto: CheckinAgreementDto): Promise<any> {
  return adminApiClient('/operations/checkin', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

