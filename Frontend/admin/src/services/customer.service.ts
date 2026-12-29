import { adminApiClient } from './api-client';
import { readDocumentPhoto } from '@/lib/ocr-image';
import type {
  Customer,
  KycStatus,
  CreateCustomerDto,
  UpdateCustomerDto,
  OcrExtractRequestDto,
  OcrExtractResponse,
} from '@shared/types';

export async function fetchCustomers(search?: string): Promise<Customer[]> {
  const qs = search ? `?search=${encodeURIComponent(search)}` : '';
  return adminApiClient<Customer[]>(`/customers${qs}`);
}

export async function createCustomer(dto: CreateCustomerDto): Promise<Customer> {
  return adminApiClient<Customer>('/customers', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function updateCustomer(
  customerId: string,
  dto: UpdateCustomerDto,
): Promise<Customer> {
  return adminApiClient<Customer>(`/customers/${customerId}`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

export async function deleteCustomer(customerId: string): Promise<void> {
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
  return adminApiClient<CustomerKycImages>(
    `/customers/${encodeURIComponent(customer.customer_id)}/kyc-documents`,
  );
}

// [FE-ADMIN-02] Trich xuat OCR anh CCCD / Ho chieu / GPLX (khong ghi DB).
// Gui anh dang multipart (field "file") de tranh gioi han kich thuoc JSON body.
// Chu tren anh duoc doc ngay trong trinh duyet; backend chi tach truong, va tu doc anh neu trinh duyet khong doc duoc.
export async function extractCustomerOcr(
  documentType: OcrExtractRequestDto['document_type'],
  file: File,
): Promise<OcrExtractResponse> {
  const { text, photo } = await readDocumentPhoto(file, documentType);
  const form = new FormData();
  form.append('document_type', documentType);
  form.append('file', photo, 'giay-to.jpg');
  if (text) form.append('raw_text', text);
  return adminApiClient<OcrExtractResponse>('/customers/ocr', {
    method: 'POST',
    body: form,
  });
}
