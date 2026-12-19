import type { Customer } from '@shared/types';

/** Mirror of Backend `isKycComplete` + eligibility rule in rental-domain.engine.ts (backend still enforces). */
export function isKycReady(c?: Customer | null): boolean {
  if (!c) return false;
  if (c.kyc_status === 'ORIGINAL_VERIFIED') return true;
  if (c.kyc_status !== 'PRE_VERIFIED') return false;
  const needBack = (c.id_type || 'CCCD') === 'CCCD';
  return !!(
    c.id_number &&
    c.id_front_image_url &&
    (!needBack || c.id_back_image_url) &&
    c.date_of_birth &&
    c.license_number &&
    c.license_class &&
    c.license_expiry_date &&
    c.license_image_url
  );
}
