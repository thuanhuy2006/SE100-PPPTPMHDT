/**
 * ============================================================================
 * ADMIN SERVICES BARREL EXPORT (MODULAR ARCHITECTURE)
 * ============================================================================
 * Domain-driven modular services for the Admin & Operations Portal.
 * You can import directly from individual services or from this central barrel:
 *   import { fetchVehicles } from '@/services/fleet.service';
 *   or
 *   import { fetchVehicles, fetchBranches } from '@/services';
 * ============================================================================
 */

export * from './api-client';
export * from './auth.service';
export * from './report.service';
export * from './branch.service';
export * from './fleet.service';
export * from './rental.service';
export * from './operation.service';
export * from './transfer.service';
export * from './debt.service';
export * from './promotion.service';

