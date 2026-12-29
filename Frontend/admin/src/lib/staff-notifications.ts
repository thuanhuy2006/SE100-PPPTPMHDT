import { useEffect, useRef, useState } from 'react';
import type { StaffNotification, StaffNotificationKind } from '@shared/types';
import type { NotificationEntry } from '@/components/NotificationCenter';
import { useToast } from '@/components/ToastProvider';
import { startRealtime, useLiveRefresh } from '@/lib/realtime';
import { adminApiClient } from '@/services/api-client';

/** Thẻ sidebar mà mỗi loại mục mới thuộc về. */
const TAB_OF_KIND: Record<StaffNotificationKind, string> = {
  BOOKING_CREATED: '/rentals',
  DEPOSIT_PAID: '/operations/checkout',
  VEHICLE_HANDED_OVER: '/operations/checkin',
  INCIDENT_CREATED: '/operations/incidents',
  TRANSFER_CREATED: '/transfers',
  CUSTOMER_REGISTERED: '/customers',
  KYC_SUBMITTED: '/customers',
  DEBT_CREATED: '/debts',
  PAYMENT_SUCCEEDED: '/finance/transactions',
};

const DAY_MS = 86_400_000;
const MAX_BELL_BOOKINGS = 10;

const isOnlineBooking = (item: StaffNotification) =>
  item.kind === 'BOOKING_CREATED' && item.rental_channel !== 'WALK_IN';

const describe = (item: StaffNotification) =>
  [item.branch_name, item.amount != null && `${item.amount.toLocaleString('vi-VN')} đ`].filter(Boolean).join(' · ');

/**
 * Kết nối realtime của web admin và các mục mới cho sidebar, chuông, toast.
 * Mốc "đã xem" của từng thẻ lưu theo tài khoản trên trình duyệt này; thẻ chưa mở lần nào tính 24 giờ gần nhất.
 */
export function useStaffNotifications(userId: string | null, pathname: string) {
  const toast = useToast();
  const [items, setItems] = useState<StaffNotification[]>([]);
  const [seen, setSeen] = useState<Record<string, string>>({});
  /** Đơn mới nhất đã biết; null: chưa tải lần nào nên chưa bật toast. */
  const newestBookingAt = useRef<string | null>(null);
  const activeUser = useRef(userId);
  activeUser.current = userId;
  const seenKey = `motorental_admin_seen_${userId}`;

  const load = async () => {
    if (!userId) return;
    // Lỗi mạng: giữ số cũ, lần làm mới sau sẽ tải lại
    const list = await adminApiClient<StaffNotification[]>('/notifications').catch(() => null);
    if (!list || activeUser.current !== userId) return;
    setItems(list);

    const known = newestBookingAt.current;
    const bookings = list.filter(isOnlineBooking);
    newestBookingAt.current = bookings[0]?.occurred_at ?? known ?? '';
    if (known === null) return;
    const fresh = bookings.filter((b) => b.occurred_at > known);
    if (fresh.length > 3) {
      toast.info(`Có ${fresh.length} đơn đặt xe mới`, 'Mở trang Hợp đồng thuê xe để xem.');
    } else {
      fresh.forEach((b) => toast.info(`Đơn đặt xe mới từ ${b.customer_name || 'khách'}`, describe(b)));
    }
  };

  useEffect(() => {
    setItems([]);
    newestBookingAt.current = null;
    if (!userId) return;
    try {
      setSeen(JSON.parse(localStorage.getItem(seenKey) || '{}'));
    } catch {
      setSeen({});
    }
    load();
    return startRealtime();
    // Chỉ chạy lại khi đổi tài khoản
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  useLiveRefresh(['rentals', 'incidents', 'transfers', 'customers', 'debts', 'payments'], load, !userId);

  // Đang mở thẻ nào thì các mục mới của thẻ đó coi như đã xem
  useEffect(() => {
    if (!userId || document.hidden) return;
    const newest = items.find((i) => pathname.startsWith(TAB_OF_KIND[i.kind]));
    if (!newest) return;
    const tab = TAB_OF_KIND[newest.kind];
    setSeen((prev) => {
      if ((prev[tab] ?? '') >= newest.occurred_at) return prev;
      const next = { ...prev, [tab]: newest.occurred_at };
      try {
        localStorage.setItem(seenKey, JSON.stringify(next));
      } catch {
        /* Hết chỗ lưu: badge vẫn đúng tới khi tải lại trang */
      }
      return next;
    });
  }, [items, pathname, userId, seenKey]);

  const dayAgo = new Date(Date.now() - DAY_MS).toISOString();
  const unseen = items.filter((i) => i.occurred_at > (seen[TAB_OF_KIND[i.kind]] ?? dayAgo));
  const badges: Record<string, number> = {};
  for (const item of unseen) badges[TAB_OF_KIND[item.kind]] = (badges[TAB_OF_KIND[item.kind]] ?? 0) + 1;

  const newBookings: NotificationEntry[] = unseen
    .filter(isOnlineBooking)
    .slice(0, MAX_BELL_BOOKINGS)
    .map((b) => ({
      id: `booking-${b.entity_id}`,
      category: 'OPERATIONS',
      severity: 'info',
      title: `Đơn đặt xe mới từ ${b.customer_name || 'khách'}`,
      message: describe(b),
      timeLabel: new Date(b.occurred_at).toLocaleString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
      }),
      href: `/rentals?q=${b.entity_id}`,
      actionLabel: 'Xem đơn',
    }));

  return { badges, newBookings };
}
