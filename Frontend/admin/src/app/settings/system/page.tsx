'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Save } from 'lucide-react';
import { fetchSystemSettings, updateSystemSettings } from '@/services/settings.service';
import { ApiError } from '@/services/api-client';
import { AlertBanner } from '@/components/AlertBanner';
import { useToast } from '@/components/ToastProvider';
import NumberInput from '@/components/NumberInput';
import type { SystemSettings } from '@shared/types';
import { useLiveRefresh } from '@/lib/realtime';

type SettingKey = Exclude<keyof SystemSettings, 'updated_at'>;

interface SettingField {
  key: SettingKey;
  label: string;
  unit: string;
  min: number;
  max: number;
  hint: string;
}

const SETTING_FIELDS: SettingField[] = [
  {
    key: 'deposit_rate_percent',
    label: 'Tỷ lệ cọc',
    unit: '%',
    min: 1,
    max: 100,
    hint: 'Tính trên tổng tiền thuê, áp dụng cho đơn đặt mới.',
  },
  {
    key: 'booking_hold_minutes',
    label: 'Thời gian giữ chỗ chờ cọc',
    unit: 'phút',
    min: 5,
    max: 1440,
    hint: 'Quá thời gian này mà chưa cọc thì đơn tự hủy. Chỉ áp dụng cho đơn đặt mới.',
  },
  {
    key: 'buffer_days',
    label: 'Số ngày đệm giữa hai lượt thuê',
    unit: 'ngày',
    min: 0,
    max: 30,
    hint: 'Khoảng nghỉ của một xe trước khi giao cho khách kế tiếp.',
  },
  {
    key: 'late_grace_hours',
    label: 'Ân hạn trả trễ',
    unit: 'giờ',
    min: 0,
    max: 24,
    hint: 'Trễ trong thời gian này thì chưa tính phí trễ. Chốt theo từng hợp đồng lúc tạo.',
  },
  {
    key: 'overdue_incident_hours',
    label: 'Mở hồ sơ sự cố khi xe quá hạn',
    unit: 'giờ',
    min: 1,
    max: 720,
    hint: 'Tính từ lúc hết ân hạn trả trễ, áp dụng cho cả lần quét tự động và nút "Đánh dấu quá hạn".',
  },
  {
    key: 'debt_due_days',
    label: 'Hạn trả công nợ',
    unit: 'ngày',
    min: 1,
    max: 365,
    hint: 'Tính từ ngày ghi nợ, áp dụng cho mọi khoản nợ mới.',
  },
  {
    key: 'traffic_fine_processing_fee',
    label: 'Phí xử lý mỗi khoản phạt nguội',
    unit: 'đồng',
    min: 0,
    max: 10_000_000,
    hint: 'Cộng vào tiền phạt khi quét tự động và khi nhập tay. Khoản nợ đã ghi giữ nguyên.',
  },
];

export default function SystemSettingsPage() {
  const toast = useToast();
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [draft, setDraft] = useState<Partial<Record<SettingKey, string>>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const show = (next: SystemSettings) => {
    setSettings(next);
    setDraft({});
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      show(await fetchSystemSettings());
    } catch (err: any) {
      setSettings(null);
      setLoadError(err.message || 'Không tải được cấu hình');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Đang sửa dở thì không thay số trên form; lưu trùng lúc người khác sửa đã có cảnh báo 409
  useLiveRefresh(
    ['settings'],
    async () => show(await fetchSystemSettings()),
    loading || saving || Object.keys(draft).length > 0,
  );

  const changed = settings
    ? SETTING_FIELDS.filter(({ key }) => draft[key] !== undefined && Number(draft[key]) !== settings[key])
    : [];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings || changed.length === 0) return;
    setSaving(true);
    try {
      show(
        await updateSystemSettings({
          ...Object.fromEntries(changed.map(({ key }) => [key, Number(draft[key])])),
          updated_at: settings.updated_at,
        }),
      );
      toast.success('Đã lưu cấu hình', changed.map((f) => f.label).join(', '));
    } catch (err: any) {
      // Có người vừa sửa: tải bản mới để không ghi đè thay đổi của họ
      if (err instanceof ApiError && err.status === 409) {
        toast.warning('Cấu hình vừa được người khác thay đổi', 'Trang đã tải giá trị mới. Hãy xem lại rồi sửa tiếp.');
        await loadData();
      } else {
        toast.error('Không lưu được cấu hình', err.message);
      }
    } finally {
      setSaving(false);
    }
  };

  const renderField = (field: SettingField) => (
    <div key={field.key} className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-x-6 gap-y-2 px-5 py-4 sm:items-center">
      <div>
        <label htmlFor={field.key} className="text-sm font-medium text-ink">
          {field.label}
        </label>
        <p id={`${field.key}-hint`} className="text-xs text-muted mt-0.5">
          {field.hint}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <NumberInput
          id={field.key}
          required
          min={field.min}
          max={field.max}
          disabled={saving}
          aria-describedby={`${field.key}-hint`}
          value={draft[field.key] ?? String(settings?.[field.key] ?? '')}
          onChange={(v) => setDraft((prev) => ({ ...prev, [field.key]: v?.toString() ?? '' }))}
          className="w-32 h-9 px-3 border border-hairline rounded-sm text-right text-sm font-mono tabular-nums text-ink bg-canvas disabled:bg-surface-soft disabled:text-muted"
        />
        <span className="w-10 text-xs text-muted">{field.unit}</span>
      </div>
    </div>
  );

  return (
    <div className="space-y-6 font-sans max-w-3xl">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-medium text-ink tracking-tight">Cấu hình hệ thống</h1>
          <p className="text-sm text-muted mt-0.5">Thay đổi có hiệu lực ngay và được ghi vào nhật ký thao tác</p>
        </div>
        <button
          onClick={loadData}
          disabled={loading || saving}
          className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
          <span>Làm mới</span>
        </button>
      </div>

      {loadError && (
        <AlertBanner variant="danger" title="Không tải được cấu hình">
          {loadError}
        </AlertBanner>
      )}

      {settings && (
        <form onSubmit={handleSubmit} className="space-y-6">
          <section className="bg-canvas border border-hairline rounded-md shadow-subtle divide-y divide-hairline">
            {SETTING_FIELDS.map(renderField)}
            <div className="flex items-center justify-between gap-3 px-5 py-4">
              <span className="text-xs text-muted">
                Sửa lần cuối: {new Date(settings.updated_at).toLocaleString('vi-VN')}
              </span>
              <button
                type="submit"
                disabled={saving || changed.length === 0}
                className="h-10 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Đang lưu...' : 'Lưu thay đổi'}</span>
              </button>
            </div>
          </section>
        </form>
      )}
    </div>
  );
}
