'use client';

import { useEffect, useState } from 'react';
import type { PublicSettings } from '@shared/types';
import { getPublicSettings } from '@/services/api';

let cachedSettings: PublicSettings | null = null;

/**
 * [NV-06] Tỷ lệ cọc và thời gian giữ chỗ công khai từ backend.
 * Trả về `null` khi chưa tải xong hoặc lỗi để giao diện hiển thị "…", không thay bằng số ghi cứng.
 */
export function usePublicSettings(): PublicSettings | null {
  const [settings, setSettings] = useState<PublicSettings | null>(cachedSettings);

  useEffect(() => {
    let active = true;
    getPublicSettings()
      .then((next) => {
        cachedSettings = next;
        if (active) setSettings(next);
      })
      .catch(() => {
        // Giữ trạng thái chưa tải (null -> hiển thị "…")
      });
    return () => {
      active = false;
    };
  }, []);

  return settings;
}

export function formatPublicSettingsLabels(settings: PublicSettings | null) {
  return {
    rate: settings ? `${settings.deposit_rate_percent}%` : '…',
    rest: settings ? `${100 - settings.deposit_rate_percent}%` : '…',
    mins: settings ? String(settings.booking_hold_minutes) : '…',
  };
}
