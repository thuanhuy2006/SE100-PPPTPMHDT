import { adminApiClient } from './api-client';
import { IS_DEMO_MODE, loadDemoDb } from './demo-store';
import type { PaymentTransaction } from '@shared/types';

export async function fetchPaymentTransactions(): Promise<PaymentTransaction[]> {
  if (IS_DEMO_MODE) {
    return loadDemoDb().transactions;
  }
  return adminApiClient<PaymentTransaction[]>('/payments');
}
