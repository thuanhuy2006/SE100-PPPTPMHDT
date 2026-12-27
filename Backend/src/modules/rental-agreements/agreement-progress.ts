import { AgreementStatus } from '@shared/types';

/**
 * [NV-01] Trạng thái hợp đồng sau khi một xe về hoặc một sự cố được xử lý.
 * Hồ sơ sự cố chưa gắn xe (null) được tính cho mọi xe còn ở ngoài.
 */
export function agreementStatusAfterReturn(
  stillOutItemIds: string[],
  openIncidentItemIds: Array<string | null>,
): AgreementStatus {
  if (stillOutItemIds.length === 0) return 'COMPLETED';
  const hasOpenIncident = openIncidentItemIds.some(
    (itemId) => itemId === null || stillOutItemIds.includes(itemId),
  );
  return hasOpenIncident ? 'INCIDENT_PROCESSING' : 'CHECKED_OUT';
}

/** [NV-01] Điều kiện khớp phiên bản đã đọc, để hai trạm không ghi đè nhau. */
export function agreementLock(agreement: { lock_version?: number | null }): {
  lock_version?: number;
} {
  return agreement.lock_version == null ? {} : { lock_version: agreement.lock_version };
}

/** [NV-01] Xe còn ở ngoài thì nhân viên trạm nào cũng nhận được. */
export function canReceiveAtAnyBranch(status: AgreementStatus): boolean {
  return status === 'CHECKED_OUT' || status === 'INCIDENT_PROCESSING';
}
