/**
 * ============================================================================
 * RENTAL AGREEMENTS SERVICE
 * ============================================================================
 * Connects to NestJS Rental Agreements Controller (/api/v1/rental-agreements).
 * Handles core booking orders, 15m deposit locks, plate assignments, and cancellations.
 * ============================================================================
 */

import { adminApiClient } from './api-client';
import type {
  RentalAgreement,
  AssignVehicleDto,
  CancelBookingDto,
  QueryAgreementDto,
  StandardActionResponse,
} from '@shared/types';

/**
 * Lấy danh sách hợp đồng thuê xe theo bộ lọc (khách hàng, trạm, trạng thái)
 */
export async function fetchRentalAgreements(query?: QueryAgreementDto): Promise<RentalAgreement[]> {
  const params = new URLSearchParams();
  if (query?.customerId) params.set('customerId', query.customerId);
  if (query?.pickupBranchId) params.set('pickupBranchId', query.pickupBranchId);
  if (query?.returnBranchId) params.set('returnBranchId', query.returnBranchId);
  if (query?.status) params.set('status', query.status);
  if (query?.paymentStatus) params.set('paymentStatus', query.paymentStatus);
  const qs = params.toString();
  return adminApiClient<RentalAgreement[]>(`/rental-agreements${qs ? `?${qs}` : ''}`);
}

/**
 * Lấy thông tin chi tiết một hợp đồng theo agreement_id
 */
export async function fetchRentalAgreementById(agreementId: string): Promise<RentalAgreement> {
  return adminApiClient<RentalAgreement>(`/rental-agreements/${agreementId}`);
}

/**
 * Gán biển số xe vật lý cho hợp đồng trước giờ khách đến nhận
 */
export async function assignVehicleToAgreement(dto: AssignVehicleDto): Promise<StandardActionResponse> {
  return adminApiClient<StandardActionResponse>('/rental-agreements/assign-vehicle', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

/**
 * Hủy hợp đồng thuê xe và giải phóng lịch xe
 */
export async function cancelRentalAgreement(
  agreementId: string,
  dto: CancelBookingDto,
): Promise<StandardActionResponse> {
  return adminApiClient<StandardActionResponse>(`/rental-agreements/${agreementId}/cancel`, {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

