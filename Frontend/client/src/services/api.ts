import { apiClient } from './api-client';

export interface Branch {
  branch_id: string;
  branch_name: string;
  address: string;
  phone?: string;
  max_capacity: number;
  status: string;
}

export interface VehicleModel {
  model_id: string;
  model_name: string;
  brand: string;
  vehicle_type: 'SCOOTER' | 'SEMI_AUTOMATIC' | 'MANUAL_CLUTCH' | 'ELECTRIC';
  displacement?: number;
  daily_rent_price: number;
  thumbnail_url?: string;
  description?: string;
  status: string;
}

export interface BookingPayload {
  customer_id: string;
  pickup_branch_id: string;
  return_branch_id: string;
  expected_pickup_at: string;
  expected_return_at: string;
  promotion_code?: string;
  items: {
    model_id: string;
    accessories?: { name: string; quantity: number }[];
  }[];
  note?: string;
}

export interface BookingResponse {
  message: string;
  agreement_id: string;
  total_rental_amount: number;
  deposit_amount: number;
  remaining_amount: number;
  booking_expires_at: string;
  status: string;
  payment_status: string;
}

export interface User {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: 'ADMIN' | 'MANAGER' | 'STAFF' | 'CUSTOMER';
  type: 'STAFF' | 'CUSTOMER';
  branchId?: string | null;
  idNumber?: string;
  licenseClass?: string;
  licenseNumber?: string;
  address?: string;
}

export interface AuthResponse {
  access_token: string;
  user: User;
  message?: string;
}

export async function fetchBranches(): Promise<Branch[]> {
  const res = await apiClient<any>('/branches');
  return res.data || res;
}

export async function fetchVehicleModels(type?: string): Promise<VehicleModel[]> {
  const query = type ? `?type=${type}` : '';
  const res = await apiClient<any>(`/vehicle-models${query}`);
  return res.data || res;
}

export async function checkAvailability(
  branchId: string,
  modelId: string,
  pickupAt: string,
  returnAt: string,
): Promise<{ available: boolean; remainingSlots: number }> {
  const query = `?branchId=${branchId}&modelId=${modelId}&pickupAt=${pickupAt}&returnAt=${returnAt}`;
  const res = await apiClient<any>(`/rental-agreements/check-availability${query}`);
  return res.data || res;
}

export async function createBooking(payload: BookingPayload): Promise<BookingResponse> {
  const res = await apiClient<any>('/rental-agreements/booking', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data || res;
}

export async function getAgreementDetails(agreementId: string): Promise<any> {
  const res = await apiClient<any>(`/rental-agreements/${agreementId}`);
  return res.data || res;
}

export async function confirmBookingDeposit(agreementId: string): Promise<any> {
  const res = await apiClient<any>(`/rental-agreements/${agreementId}/confirm-deposit`, {
    method: 'POST',
  });
  return res.data || res;
}

// ---------------------------------------------------------
// AUTHENTICATION APIS
// ---------------------------------------------------------

export async function loginApi(identifier: string, password: string): Promise<AuthResponse> {
  const res = await apiClient<any>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier, password }),
  });
  return res.data || res;
}

export async function quickLoginApi(
  roleKey: 'CUSTOMER_A1' | 'CUSTOMER_A' | 'STAFF' | 'ADMIN',
): Promise<AuthResponse> {
  const res = await apiClient<any>('/auth/quick-login', {
    method: 'POST',
    body: JSON.stringify({ roleKey }),
  });
  return res.data || res;
}

export async function registerCustomerApi(payload: {
  fullName: string;
  phone: string;
  email: string;
  password: string;
  idNumber?: string;
  licenseClass?: string;
  licenseNumber?: string;
  address?: string;
}): Promise<AuthResponse> {
  const res = await apiClient<any>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data || res;
}

export async function getMeApi(): Promise<{ user: User; profile: User }> {
  const res = await apiClient<any>('/auth/me');
  return res.data || res;
}
