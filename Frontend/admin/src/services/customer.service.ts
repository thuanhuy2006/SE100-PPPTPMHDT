import { adminApiClient } from './api-client';
import { IS_DEMO_MODE, loadDemoDb, saveDemoDb, makeDemoId } from './demo-store';
import type {
  Customer,
  KycStatus,
  CreateCustomerDto,
  UpdateCustomerDto,
} from '@shared/types';

export async function fetchCustomers(search?: string): Promise<Customer[]> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    if (!search?.trim()) return db.customers;
    const q = search.trim().toLowerCase();
    return db.customers.filter(
      (c) =>
        c.full_name.toLowerCase().includes(q) ||
        c.phone.includes(q) ||
        c.id_number.includes(q) ||
        (c.email && c.email.toLowerCase().includes(q)),
    );
  }
  const qs = search ? `?search=${encodeURIComponent(search)}` : '';
  return adminApiClient<Customer[]>(`/customers${qs}`);
}

export async function createCustomer(dto: CreateCustomerDto): Promise<Customer> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const dupPhone = db.customers.some((c) => c.phone === dto.phone.trim());
    if (dupPhone) throw new Error('Số điện thoại này đã tồn tại trong hệ thống.');
    const dupId = db.customers.some((c) => c.id_number === dto.id_number.trim());
    if (dupId) throw new Error('Số CCCD/Hộ chiếu này đã tồn tại trong hệ thống.');

    const created: Customer = {
      customer_id: makeDemoId('cust'),
      user_id: dto.user_id || null,
      full_name: dto.full_name.trim(),
      phone: dto.phone.trim(),
      email: dto.email?.trim() || undefined,
      address: dto.address?.trim() || undefined,
      date_of_birth: dto.date_of_birth || null,
      nationality: dto.nationality || 'Việt Nam',
      id_type: dto.id_type,
      id_number: dto.id_number.trim(),
      license_number: dto.license_number?.trim() || undefined,
      license_class: dto.license_class,
      kyc_status: dto.kyc_status || 'PENDING',
      is_restricted: false,
      created_at: new Date().toISOString(),
    };
    db.customers.unshift(created);
    saveDemoDb(db);
    return created;
  }
  return adminApiClient<Customer>('/customers', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function updateCustomer(
  customerId: string,
  dto: UpdateCustomerDto,
): Promise<Customer> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const idx = db.customers.findIndex((c) => c.customer_id === customerId);
    if (idx === -1) throw new Error('Không tìm thấy khách hàng');
    db.customers[idx] = { ...db.customers[idx], ...dto };
    saveDemoDb(db);
    return db.customers[idx];
  }
  return adminApiClient<Customer>(`/customers/${customerId}`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

export async function deleteCustomer(customerId: string): Promise<void> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const hasActiveAg = db.agreements.some(
      (a) =>
        a.customer_id === customerId &&
        ['PENDING_DEPOSIT', 'CONFIRMED', 'CHECKED_OUT', 'INCIDENT_PROCESSING'].includes(a.status),
    );
    if (hasActiveAg) {
      throw new Error('Không thể xóa khách hàng đang có hợp đồng thuê xe hoạt động.');
    }
    const hasUnpaidDebt = db.debts.some(
      (d) => d.customer_id === customerId && d.status === 'UNPAID',
    );
    if (hasUnpaidDebt) {
      throw new Error('Không thể xóa khách hàng đang có công nợ chưa thanh toán.');
    }
    db.customers = db.customers.filter((c) => c.customer_id !== customerId);
    saveDemoDb(db);
    return;
  }
  await adminApiClient(`/customers/${customerId}`, { method: 'DELETE' });
}

export async function updateCustomerKyc(
  customerId: string,
  kycStatus: KycStatus,
): Promise<Customer> {
  return updateCustomer(customerId, { kyc_status: kycStatus });
}

export async function toggleCustomerRestriction(
  customerId: string,
  isRestricted: boolean,
): Promise<Customer> {
  return updateCustomer(customerId, { is_restricted: isRestricted });
}
