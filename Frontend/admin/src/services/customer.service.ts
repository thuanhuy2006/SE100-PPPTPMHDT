import { adminApiClient } from './api-client';
import { IS_DEMO_MODE, loadDemoDb, saveDemoDb } from './demo-store';
import type { Customer, KycStatus } from '@shared/types';

export async function fetchCustomers(search?: string): Promise<Customer[]> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    if (!search?.trim()) return db.customers;
    const q = search.trim().toLowerCase();
    return db.customers.filter(
      (c) =>
        c.full_name.toLowerCase().includes(q) ||
        c.phone.includes(q) ||
        c.id_number.includes(q),
    );
  }
  const qs = search ? `?search=${encodeURIComponent(search)}` : '';
  return adminApiClient<Customer[]>(`/customers${qs}`);
}

export async function updateCustomerKyc(
  customerId: string,
  kycStatus: KycStatus,
): Promise<Customer> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const cust = db.customers.find((c) => c.customer_id === customerId);
    if (!cust) throw new Error('Không tìm thấy khách hàng');
    cust.kyc_status = kycStatus;
    saveDemoDb(db);
    return cust;
  }
  return adminApiClient<Customer>(`/customers/${customerId}`, {
    method: 'PUT',
    body: JSON.stringify({ kyc_status: kycStatus }),
  });
}

export async function toggleCustomerRestriction(
  customerId: string,
  isRestricted: boolean,
): Promise<Customer> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const cust = db.customers.find((c) => c.customer_id === customerId);
    if (!cust) throw new Error('Không tìm thấy khách hàng');
    cust.is_restricted = isRestricted;
    saveDemoDb(db);
    return cust;
  }
  return adminApiClient<Customer>(`/customers/${customerId}`, {
    method: 'PUT',
    body: JSON.stringify({ is_restricted: isRestricted }),
  });
}
