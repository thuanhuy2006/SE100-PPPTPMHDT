'use client';

import React, { useEffect, useState } from 'react';
import { RefreshCw, CheckCircle2 } from 'lucide-react';
import {
  fetchSurchargePolicies,
  updateSurchargePolicy,
} from '@/services/settings.service';
import type { SurchargePolicy } from '@shared/types';

export default function SurchargesSettingsPage() {
  const [policies, setPolicies] = useState<SurchargePolicy[]>([]);
  const [amounts, setAmounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const list = (await fetchSurchargePolicies()) || [];
      setPolicies(list);
      const map: Record<string, number> = {};
      list.forEach((p) => (map[p.policy_id] = p.amount));
      setAmounts(map);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSave = async (policy: SurchargePolicy) => {
    await updateSurchargePolicy(policy.policy_id, {
      amount: Number(amounts[policy.policy_id] ?? policy.amount),
    });
    setSavedMsg(`Đã cập nhật biểu phí ${policy.policy_code} — sẽ áp dụng trực tiếp khi Check-in!`);
    setTimeout(() => setSavedMsg(null), 3500);
    loadData();
  };

  return (
    <div className="space-y-6 font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-medium text-ink tracking-tight">
            Cấu hình biểu phí phụ thu Check-in
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Thiết lập đơn giá phạt mất phụ kiện và vệ sinh xe chuyên sâu áp dụng tại quầy trả xe
          </p>
        </div>
        <button
          onClick={loadData}
          className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
          <span>Làm mới</span>
        </button>
      </div>

      {savedMsg && (
        <div className="p-3 bg-success-bg border border-success-border text-success text-xs rounded-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{savedMsg}</span>
        </div>
      )}

      <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle">
        <table className="w-full text-left text-sm">
          <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
            <tr>
              <th className="px-4 py-3">Mã chính sách</th>
              <th className="px-4 py-3">Tên khoản phụ thu</th>
              <th className="px-4 py-3 text-right">Đơn giá (VNĐ)</th>
              <th className="px-4 py-3">Trạng thái</th>
              <th className="px-4 py-3 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {policies.map((p) => (
              <tr key={p.policy_id} className="hover:bg-surface-soft/60">
                <td className="px-4 py-3 font-mono text-xs text-ink font-medium">{p.policy_code}</td>
                <td className="px-4 py-3 text-xs">
                  <div className="font-medium text-ink">{p.policy_name}</div>
                  <div className="text-[11px] text-subtle">{p.description}</div>
                </td>
                <td className="px-4 py-3 text-xs text-right">
                  <input
                    type="number"
                    value={amounts[p.policy_id] ?? p.amount}
                    onChange={(e) =>
                      setAmounts((prev) => ({ ...prev, [p.policy_id]: Number(e.target.value) }))
                    }
                    className="w-28 h-8 px-2 border border-hairline rounded-xs text-right font-mono tabular-nums text-ink bg-canvas"
                  />
                </td>
                <td className="px-4 py-3 text-xs">
                  <span className="px-2 py-0.5 rounded-sm bg-success-bg text-success border border-success-border font-medium">
                    {p.is_active ? 'Đang áp dụng' : 'Tạm ngưng'}
                  </span>
                </td>
                <td className="px-4 py-3 text-xs text-right">
                  <button
                    onClick={() => handleSave(p)}
                    className="px-3 py-1 rounded-sm bg-primary text-on-primary hover:bg-primary-active text-xs font-medium"
                  >
                    Lưu mức phí
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
