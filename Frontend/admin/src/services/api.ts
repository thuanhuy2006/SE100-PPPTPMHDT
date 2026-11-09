/**
 * ============================================================================
 * LEGACY API COMPATIBILITY ADAPTER
 * ============================================================================
 * Re-exports all domain services for backward compatibility with existing code.
 *
 * PREFERRED USAGE:
 * Import directly from the specialized domain service files:
 *   - '@/services/auth.service'
 *   - '@/services/branch.service'
 *   - '@/services/fleet.service'
 *   - '@/services/rental.service'
 *   - '@/services/operation.service'
 *   - '@/services/transfer.service'
 *   - '@/services/debt.service'
 *   - '@/services/promotion.service'
 *   - '@/services/report.service'
 * Or from the barrel module:
 *   - '@/services'
 * ============================================================================
 */

export * from './index';
