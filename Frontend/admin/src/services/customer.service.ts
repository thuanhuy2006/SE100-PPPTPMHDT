import { adminApiClient } from './api-client';
import { IS_DEMO_MODE, loadDemoDb, saveDemoDb, makeDemoId } from './demo-store';
import type {
  Customer,
  KycStatus,
  CreateCustomerDto,
  UpdateCustomerDto,
  OcrExtractRequestDto,
  OcrExtractResponse,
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
        c.id_number?.includes(q) ||
        (c.email && c.email.toLowerCase().includes(q)),
    );
  }
  const qs = search ? `?search=${encodeURIComponent(search)}` : '';
  return adminApiClient<Customer[]>(`/customers${qs}`);
}

export async function createCustomer(dto: CreateCustomerDto): Promise<Customer> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const idNumber = dto.id_number?.trim() || '';
    const dupPhone = db.customers.some((c) => c.phone === dto.phone.trim());
    if (dupPhone) throw new Error('Số điện thoại này đã tồn tại trong hệ thống.');
    const dupId = !!idNumber && db.customers.some((c) => c.id_number === idNumber);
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
      id_number: idNumber,
      license_number: dto.license_number?.trim() || undefined,
      license_class: dto.license_class,
      license_issue_date: dto.license_issue_date || null,
      license_expiry_date: dto.license_expiry_date || null,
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

// [FE-ADMIN-01] Xac nhan da doi chieu ban goc CCCD/Ho chieu + GPLX
export async function verifyCustomerOriginal(customerId: string): Promise<Customer> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const idx = db.customers.findIndex((c) => c.customer_id === customerId);
    if (idx === -1) throw new Error('Không tìm thấy khách hàng');
    if (!db.customers[idx].id_number) {
      throw new Error('Hồ sơ khách hàng thiếu số CCCD/Hộ chiếu, chưa thể xác minh bản gốc');
    }
    db.customers[idx] = { ...db.customers[idx], kyc_status: 'ORIGINAL_VERIFIED' };
    saveDemoDb(db);
    return db.customers[idx];
  }
  return adminApiClient<Customer>(`/customers/${customerId}/verify-original`, {
    method: 'PUT',
  });
}

/** Link xem ảnh giấy tờ, chỉ có hiệu lực vài phút. null: khách chưa nộp ảnh đó. */
export interface CustomerKycImages {
  id_front_url: string | null;
  id_back_url: string | null;
  license_url: string | null;
}

/**
 * [BE3-11] GET /customers/:id/kyc-documents. Kiểu trả về khai báo tạm tại Admin vì
 * KycDocumentUrlsResponse chưa có trong @shared/types của dev (nằm ở PR backend BE3-09 → 19).
 */
export async function fetchCustomerKycImages(customer: Customer): Promise<CustomerKycImages> {
  if (IS_DEMO_MODE) {
    return {
      id_front_url: customer.id_front_image_url || null,
      id_back_url: customer.id_back_image_url || null,
      license_url: customer.license_image_url || null,
    };
  }
  return adminApiClient<CustomerKycImages>(
    `/customers/${encodeURIComponent(customer.customer_id)}/kyc-documents`,
  );
}

// [FE-ADMIN-02] Trich xuat OCR anh CCCD / Ho chieu / GPLX (khong ghi DB).
// Gui anh dang multipart (field "file") de tranh gioi han kich thuoc JSON body.
export async function extractCustomerOcr(
  documentType: OcrExtractRequestDto['document_type'],
  file: File,
): Promise<OcrExtractResponse> {
  if (IS_DEMO_MODE) {
    return {
      success: false,
      document_type: documentType,
      provider: 'demo',
      confidence: 0,
      warning: 'Chế độ demo không gọi dịch vụ OCR. Vui lòng nhập tay thông tin giấy tờ.',
    };
  }
  const form = new FormData();
  form.append('document_type', documentType);
  form.append('file', file);
  return adminApiClient<OcrExtractResponse>('/customers/ocr', {
    method: 'POST',
    body: form,
  });
}
