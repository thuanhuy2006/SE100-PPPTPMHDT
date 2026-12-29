import { BadRequestException, Injectable, MessageEvent } from '@nestjs/common';
import type { RealtimeSignal, StaffNotification } from '@shared/types';
import { Observable, interval, map, merge, of, takeUntil, timer } from 'rxjs';
import { BranchScopedUser, getRestrictedBranchId } from '../../core/auth/branch-scope.helper';
import { signalsFor } from '../../core/realtime/realtime-hub';
import { SupabaseService } from '../../core/supabase/supabase.service';

const RECENT_DAYS = 7;
/** Số dòng mới nhất đọc ở mỗi bảng. */
const ROW_LIMIT = 200;
const KEEP_ALIVE_MS = 25_000;
/** Đóng sớm để web nối lại: xác thực lại token và vai trò, và có request mới trước mốc 15 phút Render cho ngủ. */
const STREAM_LIFETIME_MS = 10 * 60_000;

const AGREEMENT = 'agreement:rental_agreements(agreement_id, status, pickup_branch_id, return_branch_id, customer:customers(full_name))';

@Injectable()
export class NotificationsService {
  constructor(private supabaseService: SupabaseService) {}

  stream(user: BranchScopedUser): Observable<MessageEvent> {
    const keepAlive = interval(KEEP_ALIVE_MS).pipe(map((): RealtimeSignal => ({ topics: [] })));
    return merge(of<RealtimeSignal>({ topics: [] }), signalsFor(user), keepAlive).pipe(
      takeUntil(timer(STREAM_LIFETIME_MS)),
      map((data) => ({ data })),
    );
  }

  /** Mục mới 7 ngày gần nhất, mới nhất trước, theo đúng phạm vi chi nhánh của các API danh sách. */
  async findRecent(user: BranchScopedUser, now = new Date()): Promise<StaffNotification[]> {
    const ownBranchId = getRestrictedBranchId(user);
    const mine = (...branchIds: Array<string | null | undefined>) => !ownBranchId || branchIds.includes(ownBranchId);
    const since = new Date(now.getTime() - RECENT_DAYS * 86_400_000).toISOString();
    const client = this.supabaseService.getClient();

    const recent = async (table: string, columns: string, timeColumn: string, narrow = (q: any) => q): Promise<any[]> => {
      const { data, error } = await narrow(client.from(table).select(columns))
        .gte(timeColumn, since)
        .order(timeColumn, { ascending: false })
        .limit(ROW_LIMIT);
      if (error) throw new BadRequestException(`Không thể tải thông báo: ${error.message}`);
      return data || [];
    };

    const [agreements, payments, handedOver, incidents, transfers, customers, debts] = await Promise.all([
      recent(
        'rental_agreements',
        'agreement_id, created_at, rental_channel, total_rental_amount, pickup_branch_id, return_branch_id, customer:customers(full_name), pickup_branch:branches!pickup_branch_id(branch_name)',
        'created_at',
      ),
      recent(
        'payment_transactions',
        `transaction_id, transaction_type, amount, branch_id, updated_at, ${AGREEMENT}`,
        'updated_at',
        (q) => q.eq('status', 'SUCCESS'),
      ),
      recent('rental_agreement_items', `actual_pickup_at, ${AGREEMENT}`, 'actual_pickup_at', (q) =>
        q.eq('status', 'CHECKED_OUT'),
      ),
      recent('incident_reports', `incident_id, created_at, ${AGREEMENT}`, 'created_at', (q) => q.neq('status', 'CANCELLED')),
      recent('transfer_orders', 'transfer_order_id, created_at, from_branch_id, to_branch_id', 'created_at'),
      recent('customers', 'customer_id, full_name, kyc_status, created_at, updated_at', 'updated_at', (q) =>
        q.neq('kyc_status', 'ORIGINAL_VERIFIED'),
      ),
      recent(
        'receivable_debts',
        `debt_id, amount, branch_id, created_at, customer:customers(full_name), ${AGREEMENT}`,
        'created_at',
        (q) => q.eq('status', 'UNPAID'),
      ),
    ]);

    const items: StaffNotification[] = [];
    const add = (
      kind: StaffNotification['kind'],
      entityId: string,
      at: string,
      details: Partial<StaffNotification> = {},
    ) => items.push({ kind, entity_id: entityId, occurred_at: new Date(at).toISOString(), ...details });
    const nameOf = (row: any): string | null => row?.customer?.full_name ?? null;

    for (const ag of agreements) {
      if (!mine(ag.pickup_branch_id, ag.return_branch_id)) continue;
      add('BOOKING_CREATED', ag.agreement_id, ag.created_at, {
        customer_name: nameOf(ag),
        branch_name: ag.pickup_branch?.branch_name ?? null,
        amount: Number(ag.total_rental_amount),
        rental_channel: ag.rental_channel ?? null,
      });
    }
    for (const tx of payments) {
      const details = { amount: Number(tx.amount), customer_name: nameOf(tx.agreement) };
      if (mine(tx.branch_id)) add('PAYMENT_SUCCEEDED', tx.transaction_id, tx.updated_at, details);
      if (
        tx.transaction_type === 'DEPOSIT' &&
        tx.agreement?.status === 'CONFIRMED' &&
        mine(tx.agreement.pickup_branch_id)
      ) {
        add('DEPOSIT_PAID', tx.agreement.agreement_id, tx.updated_at, details);
      }
    }
    // Đơn nhiều xe chỉ tính một mục, theo lần giao gần nhất
    for (const { agreement, actual_pickup_at } of handedOver) {
      if (!agreement || !mine(agreement.return_branch_id)) continue;
      const known = items.find((i) => i.kind === 'VEHICLE_HANDED_OVER' && i.entity_id === agreement.agreement_id);
      const at = new Date(actual_pickup_at).toISOString();
      if (known) {
        if (at > known.occurred_at) known.occurred_at = at;
        continue;
      }
      add('VEHICLE_HANDED_OVER', agreement.agreement_id, at, { customer_name: nameOf(agreement) });
    }
    for (const incident of incidents) {
      if (!mine(incident.agreement?.pickup_branch_id, incident.agreement?.return_branch_id)) continue;
      add('INCIDENT_CREATED', incident.incident_id, incident.created_at, { customer_name: nameOf(incident.agreement) });
    }
    for (const order of transfers) {
      if (mine(order.from_branch_id, order.to_branch_id)) add('TRANSFER_CREATED', order.transfer_order_id, order.created_at);
    }
    for (const customer of customers) {
      const details = { customer_name: customer.full_name };
      if (customer.kyc_status === 'PRE_VERIFIED') {
        add('KYC_SUBMITTED', customer.customer_id, customer.updated_at, details);
      } else if (new Date(customer.created_at).toISOString() >= since) {
        add('CUSTOMER_REGISTERED', customer.customer_id, customer.created_at, details);
      }
    }
    for (const debt of debts) {
      if (!mine(debt.branch_id, debt.agreement?.pickup_branch_id, debt.agreement?.return_branch_id)) continue;
      add('DEBT_CREATED', debt.debt_id, debt.created_at, { amount: Number(debt.amount), customer_name: nameOf(debt) });
    }

    return items.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  }
}
