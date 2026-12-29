'use client';

import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ReceivableDebt } from '@shared/types';
import { useToast } from '@/components/ToastProvider';
import { useAuth } from '@/context/auth-context';
import { useLanguage } from '@/i18n/LanguageContext';
import { startRealtime, useLiveRefresh } from '@/lib/realtime';
import { formatMoney } from '@/lib/rental-format';
import { fetchMyDebts } from '@/services/api';

const UnpaidDebtsContext = createContext<ReceivableDebt[]>([]);

/** Kết nối realtime của khách đang đăng nhập và các khoản cần thanh toán, dùng cho dải báo ở mọi trang. */
export function UnpaidDebtsProvider({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated } = useAuth();
  const toast = useToast();
  const { t } = useLanguage();
  const customerId = isAuthenticated && user?.type === 'CUSTOMER' ? user.id : null;
  const [unpaid, setUnpaid] = useState<ReceivableDebt[]>([]);
  /** null: chưa tải lần nào nên chưa bật toast cho khoản có sẵn. */
  const knownIds = useRef<Set<string> | null>(null);
  const activeCustomer = useRef(customerId);
  activeCustomer.current = customerId;

  const load = async () => {
    if (!customerId) return;
    // Lỗi mạng: giữ số cũ, lần làm mới sau sẽ tải lại
    const list = await fetchMyDebts(customerId).catch(() => null);
    if (!list || activeCustomer.current !== customerId) return;
    const current = list.filter((d) => d.status === 'UNPAID');
    const known = knownIds.current;
    if (known) {
      current
        .filter((d) => !known.has(d.debt_id))
        .forEach((d) => toast.warning(t.public.navbar.newDebt, formatMoney(d.amount)));
    }
    knownIds.current = new Set(current.map((d) => d.debt_id));
    setUnpaid(current);
  };

  useEffect(() => {
    setUnpaid([]);
    knownIds.current = null;
    if (!customerId) return;
    load();
    return startRealtime();
    // Chỉ chạy lại khi đổi tài khoản
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId]);

  useLiveRefresh(['debts'], load, !customerId);

  return <UnpaidDebtsContext.Provider value={unpaid}>{children}</UnpaidDebtsContext.Provider>;
}

export const useUnpaidDebts = () => useContext(UnpaidDebtsContext);
