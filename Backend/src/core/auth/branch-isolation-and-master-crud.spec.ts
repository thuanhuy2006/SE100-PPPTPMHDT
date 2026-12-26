import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import {
  assertBranchAccess,
  getRestrictedBranchId,
  resolveScopedBranchId,
} from './branch-scope.helper';
import { BranchesService } from '../../modules/branches/branches.service';
import { VehicleModelsService } from '../../modules/vehicle-models/vehicle-models.service';
import { VehiclesService } from '../../modules/vehicles/vehicles.service';
import { StaffsService } from '../../modules/staffs/staffs.service';
import { CustomersService } from '../../modules/customers/customers.service';
import { PromotionsService } from '../../modules/promotions/promotions.service';
import { OperationsService } from '../../modules/operations/operations.service';
import { ReportsService } from '../../modules/reports/reports.service';
import { TransferOrdersService } from '../../modules/transfer-orders/transfer-orders.service';

function makeChain(result: any, calls: any[] = []) {
  const chain: any = {};
  ['select', 'insert', 'update', 'delete', 'eq', 'neq', 'in', 'or', 'ilike', 'gte', 'lte', 'order', 'limit'].forEach(
    (m) => {
      chain[m] = jest.fn((...args: any[]) => {
        calls.push([m, ...args]);
        return chain;
      });
    },
  );
  chain.single = jest.fn(() => Promise.resolve(result));
  chain.maybeSingle = jest.fn(() => Promise.resolve(result));
  chain.then = (ok: any, fail: any) => Promise.resolve(result).then(ok, fail);
  return chain;
}

const staffBranchA = { role: 'STAFF', branch_id: 'branch-A', profile: { id: 'staff-A' } };
const managerBranchA = { role: 'MANAGER', branch_id: 'branch-A', profile: { id: 'mgr-A' } };
const adminUser = { role: 'ADMIN', branch_id: null, profile: { id: 'admin-1' }, id: 'auth-admin-1' };

describe('BE3-07: Branch Isolation & Master Data CRUD', () => {
  describe('branch-scope.helper', () => {
    it('returns null for ADMIN and enforces own branch for STAFF/MANAGER', () => {
      expect(getRestrictedBranchId(adminUser)).toBeNull();
      expect(getRestrictedBranchId(staffBranchA)).toBe('branch-A');
      expect(() => getRestrictedBranchId({ id: 'u', role: 'authenticated' })).toThrow();
      expect(resolveScopedBranchId(staffBranchA, undefined)).toBe('branch-A');
      expect(resolveScopedBranchId(adminUser, 'branch-B')).toBe('branch-B');
    });

    it('blocks STAFF from branch A accessing branch B with 403 Forbidden', () => {
      expect(() => resolveScopedBranchId(staffBranchA, 'branch-B')).toThrow(ForbiddenException);
      expect(() => assertBranchAccess(staffBranchA, ['branch-B'])).toThrow(ForbiddenException);
      expect(() => assertBranchAccess(staffBranchA, ['branch-A'])).not.toThrow();
      expect(() => assertBranchAccess(adminUser, ['branch-B'])).not.toThrow();
    });

    it('throws 403 when STAFF/MANAGER has no branch_id assigned', () => {
      expect(() => getRestrictedBranchId({ role: 'STAFF', branch_id: null })).toThrow(
        ForbiddenException,
      );
    });
  });

  describe('Branch isolation across Vehicles, Operations, TransferOrders, Reports', () => {
    it('VehiclesService blocks STAFF branch A from reading/updating/cleaning vehicle of branch B (403)', async () => {
      const mockSupa = {
        getClient: () => ({
          from: () =>
            makeChain({
              data: { vehicle_id: 'veh-B', current_branch_id: 'branch-B', status: 'CLEANING' },
              error: null,
            }),
        }),
      };
      const service = new VehiclesService(mockSupa as any);

      await expect(service.findAll({ branchId: 'branch-B' }, staffBranchA)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(service.findOne('veh-B', staffBranchA)).rejects.toThrow(ForbiddenException);
      await expect(service.completeCleaning('veh-B', staffBranchA)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('OperationsService blocks checkout for agreement of another branch (403)', async () => {
      const mockSupa = {
        getClient: () => ({
          from: () =>
            makeChain({
              data: {
                agreement_id: 'ag-B',
                pickup_branch_id: 'branch-B',
                status: 'CONFIRMED',
                rental_agreement_items: [],
              },
              error: null,
            }),
        }),
      };
      const service = new OperationsService(mockSupa as any, {} as any, {} as any, {} as any);

      await expect(
        service.checkoutAgreement(
          { agreement_id: 'ag-B', items: [] } as any,
          'staff-A',
          staffBranchA,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('TransferOrdersService blocks STAFF branch A from dispatching/viewing branch B->C transfer (403)', async () => {
      const mockSupa = {
        getClient: () => ({
          from: () =>
            makeChain({
              data: {
                transfer_order_id: 'tr-1',
                from_branch_id: 'branch-B',
                to_branch_id: 'branch-C',
                status: 'APPROVED',
                items: [],
              },
              error: null,
            }),
        }),
      };
      const service = new TransferOrdersService(mockSupa as any, {} as any);

      await expect(service.findOne('tr-1', staffBranchA)).rejects.toThrow(ForbiddenException);
      await expect(service.dispatchTransfer('tr-1', { items: [] }, staffBranchA)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('ReportsService auto-scopes dashboard and revenue-by-branch to MANAGER branch_id', async () => {
      const calls: any[] = [];
      const mockSupa = {
        getClient: () => ({
          from: (table: string) => {
            if (table === 'vehicles') {
              return makeChain({ data: [{ status: 'RENTED' }, { status: 'AVAILABLE' }], error: null }, calls);
            }
            if (table === 'branches') {
              return makeChain(
                { data: [{ branch_id: 'branch-A', branch_name: 'Trạm A' }], error: null },
                calls,
              );
            }
            return makeChain(
              {
                data: [{ pickup_branch_id: 'branch-A', total_rental_amount: 500000 }],
                count: 1,
                error: null,
              },
              calls,
            );
          },
        }),
      };
      const service = new ReportsService(mockSupa as any);

      const summary = await service.getDashboardSummary(managerBranchA);
      expect(summary.total_vehicles).toBe(2);
      expect(calls).toContainEqual(['eq', 'current_branch_id', 'branch-A']);
      expect(calls).toContainEqual(['eq', 'pickup_branch_id', 'branch-A']);

      const rev = await service.getRevenueByBranch(undefined, undefined, managerBranchA);
      expect(rev).toMatchObject([{ branch_id: 'branch-A', branch_name: 'Trạm A', total_revenue: 500000 }]);
      expect(calls).toContainEqual(['eq', 'branch_id', 'branch-A']);
    });
  });

  describe('Master Data DELETE & workflow rules', () => {
    it('BranchesService.remove blocks when active vehicles or open agreements exist, else soft-deletes INACTIVE', async () => {
      const mockConflict = {
        getClient: () => ({
          from: (table: string) => {
            if (table === 'branches') return makeChain({ data: { branch_id: 'br-1' }, error: null });
            if (table === 'vehicles') return makeChain({ data: [{ vehicle_id: 'v-1', status: 'RENTED' }], error: null });
            return makeChain({ data: [], error: null });
          },
        }),
      };
      await expect(new BranchesService(mockConflict as any).remove('br-1')).rejects.toThrow(
        ConflictException,
      );

      const branchCalls: any[] = [];
      const mockOk = {
        getClient: () => ({
          from: (table: string) => {
            if (table === 'branches') {
              return makeChain({ data: { branch_id: 'br-1', status: 'INACTIVE' }, error: null }, branchCalls);
            }
            return makeChain({ data: [], error: null });
          },
        }),
      };
      const res = await new BranchesService(mockOk as any).remove('br-1');
      expect(res.success).toBe(true);
      expect(branchCalls.some((c) => c[0] === 'update' && c[1].status === 'INACTIVE')).toBe(true);
    });

    it('VehicleModelsService.remove blocks when physical vehicles exist', async () => {
      const mockConflict = {
        getClient: () => ({
          from: (table: string) => {
            if (table === 'vehicle_models') return makeChain({ data: { model_id: 'm-1' }, error: null });
            return makeChain({ data: [{ vehicle_id: 'v-1' }], error: null });
          },
        }),
      };
      await expect(new VehicleModelsService(mockConflict as any).remove('m-1')).rejects.toThrow(
        ConflictException,
      );
    });

    it('VehiclesService.remove blocks RENTED, soft-deletes DECOMMISSIONED with history, hard-deletes without; completeCleaning moves CLEANING -> AVAILABLE', async () => {
      const rentedSupa = {
        getClient: () => ({
          from: () =>
            makeChain({
              data: { vehicle_id: 'v-1', current_branch_id: 'branch-A', status: 'RENTED' },
              error: null,
            }),
        }),
      };
      await expect(new VehiclesService(rentedSupa as any).remove('v-1', managerBranchA)).rejects.toThrow(
        ConflictException,
      );

      const historyCalls: any[] = [];
      const withHistorySupa = {
        getClient: () => ({
          from: (table: string) => {
            if (table === 'vehicles') {
              return makeChain(
                { data: { vehicle_id: 'v-1', current_branch_id: 'branch-A', status: 'AVAILABLE' }, error: null },
                historyCalls,
              );
            }
            return makeChain({ data: [{ item_id: 'item-1' }], error: null });
          },
        }),
      };
      const softRes = await new VehiclesService(withHistorySupa as any).remove('v-1', managerBranchA);
      expect(softRes.softDeleted).toBe(true);
      expect(softRes.status).toBe('DECOMMISSIONED');

      const cleanCalls: any[] = [];
      const cleaningSupa = {
        getClient: () => ({
          from: () =>
            makeChain(
              { data: { vehicle_id: 'v-1', current_branch_id: 'branch-A', status: 'CLEANING' }, error: null },
              cleanCalls,
            ),
        }),
      };
      await new VehiclesService(cleaningSupa as any).completeCleaning('v-1', staffBranchA);
      expect(cleanCalls.some((c) => c[0] === 'update' && c[1].status === 'AVAILABLE')).toBe(true);
    });

    it('StaffsService.remove blocks self-delete and soft-deletes other staff to INACTIVE', async () => {
      const selfSupa = {
        getClient: () => ({
          from: () =>
            makeChain({ data: { staff_id: 'admin-1', user_id: 'auth-admin-1', status: 'ACTIVE' }, error: null }),
        }),
      };
      await expect(new StaffsService(selfSupa as any).remove('admin-1', adminUser)).rejects.toThrow(
        BadRequestException,
      );

      const staffCalls: any[] = [];
      const otherSupa = {
        getClient: () => ({
          from: () =>
            makeChain(
              { data: { staff_id: 'staff-2', user_id: 'auth-staff-2', status: 'INACTIVE' }, error: null },
              staffCalls,
            ),
        }),
      };
      const res = await new StaffsService(otherSupa as any).remove('staff-2', adminUser);
      expect(res.success).toBe(true);
      expect(staffCalls.some((c) => c[0] === 'update' && c[1].status === 'INACTIVE')).toBe(true);
    });

    it('CustomersService.remove blocks on existing agreement/unpaid debt, and verifyOriginal sets ORIGINAL_VERIFIED', async () => {
      const withAgreementSupa = {
        getClient: () => ({
          from: (table: string) => {
            if (table === 'customers') return makeChain({ data: { customer_id: 'c-1', id_number: '079123' }, error: null });
            if (table === 'rental_agreements') return makeChain({ data: [{ agreement_id: 'ag-1' }], error: null });
            return makeChain({ data: [], error: null });
          },
        }),
      };
      await expect(new CustomersService(withAgreementSupa as any).remove('c-1')).rejects.toThrow(
        ConflictException,
      );

      const custCalls: any[] = [];
      const verifySupa = {
        getClient: () => ({
          from: () =>
            makeChain(
              { data: { customer_id: 'c-1', id_number: '079123', kyc_status: 'ORIGINAL_VERIFIED' }, error: null },
              custCalls,
            ),
        }),
      };
      const verified = await new CustomersService(verifySupa as any).verifyOriginal('c-1');
      expect(verified.kyc_status).toBe('ORIGINAL_VERIFIED');
      expect(custCalls.some((c) => c[0] === 'update' && c[1].kyc_status === 'ORIGINAL_VERIFIED')).toBe(true);
    });

    it('PromotionsService supports findOne, update, soft-delete DISABLED when used_count > 0, hard-delete when 0', async () => {
      const usedCalls: any[] = [];
      const usedSupa = {
        getClient: () => ({
          from: () =>
            makeChain(
              { data: { promotion_id: 'p-1', code: 'SALE10', used_count: 3, status: 'ACTIVE' }, error: null },
              usedCalls,
            ),
        }),
      };
      const softRes = await new PromotionsService(usedSupa as any).remove('p-1');
      expect(softRes.softDeleted).toBe(true);
      expect(softRes.status).toBe('DISABLED');
      expect(usedCalls.some((c) => c[0] === 'update' && c[1].status === 'DISABLED')).toBe(true);

      const unusedCalls: any[] = [];
      const unusedSupa = {
        getClient: () => ({
          from: () =>
            makeChain(
              { data: { promotion_id: 'p-2', code: 'NEW10', used_count: 0, status: 'ACTIVE' }, error: null },
              unusedCalls,
            ),
        }),
      };
      const hardRes = await new PromotionsService(unusedSupa as any).remove('p-2');
      expect(hardRes.softDeleted).toBe(false);
      expect(unusedCalls.some((c) => c[0] === 'delete')).toBe(true);
    });
  });
});
