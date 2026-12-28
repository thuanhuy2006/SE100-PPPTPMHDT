import type { Customer, VehicleModel } from '@shared/types';

/** A1 / A / A2 không thời hạn nên được bỏ trống ngày hết hạn; chỉ bằng quốc tế (IDP) bắt buộc. */
export function requiresLicenseExpiry(licenseClass?: string | null): boolean {
  return licenseClass?.toUpperCase() === 'INTERNATIONAL';
}

export type MissingKycField = 'idExpiry' | 'dateOfBirth' | 'licenseClass' | 'licenseExpiry';

/** Các ô mà thiếu thì backend từ chối đặt xe, kể cả khi nhân viên đã đối chiếu bản gốc (BE3-25). */
export function missingKycFields(c: Customer): MissingKycField[] {
  const missing: MissingKycField[] = [];
  if (c.id_type === 'PASSPORT' && !c.id_expiry_date) missing.push('idExpiry');
  if (!c.date_of_birth) missing.push('dateOfBirth');
  if (!c.license_class) missing.push('licenseClass');
  if (!c.license_expiry_date && requiresLicenseExpiry(c.license_class)) missing.push('licenseExpiry');
  return missing;
}

/** Cùng quy tắc với `validateCustomerLegalAndLicenseEligibility` trong rental-domain.engine.ts (backend vẫn kiểm tra lại). */
export function isKycReady(c?: Customer | null): boolean {
  if (!c || missingKycFields(c).length > 0) return false;
  if (c.kyc_status === 'ORIGINAL_VERIFIED') return true;
  if (c.kyc_status !== 'PRE_VERIFIED') return false;
  const needBack = (c.id_type || 'CCCD') === 'CCCD';
  return !!(
    c.id_number &&
    c.id_front_image_url &&
    (!needBack || c.id_back_image_url) &&
    c.license_number &&
    c.license_image_url
  );
}

/** Bằng A1 cấp trước 01/01/2025 lái được xe dưới 175cc; cấp từ 01/01/2025 (hoặc chưa khai ngày cấp) tối đa 125cc. */
export function isA1IssuedBefore2025(c: Customer): boolean {
  return !!c.license_issue_date && c.license_issue_date.slice(0, 10) < '2025-01-01';
}

/** Bằng lái trong hồ sơ có lái được dòng xe này không (cùng quy tắc phân khối với backend). */
export function licenseAllowsModel(
  c: Customer,
  model: Pick<VehicleModel, 'vehicle_type' | 'displacement'>,
): boolean {
  if (c.license_class?.toUpperCase() !== 'A1' || model.vehicle_type === 'ELECTRIC') return true;
  const cc = model.displacement ?? 110;
  return isA1IssuedBefore2025(c) ? cc < 175 : cc <= 125;
}
