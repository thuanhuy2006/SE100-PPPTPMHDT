'use client';

import React, { useEffect, useState } from 'react';
import { RefreshCw, CheckCircle2 } from 'lucide-react';
import {
  fetchSurchargePolicies,
  updateSurchargePolicy,
} from '@/services/settings.service';
import { StatusBadge } from '@/lib/labels';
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
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
              <tr>
                <th className="px-4 py-3 text-left whitespace-nowrap">Mã chính sách</th>
                <th className="px-4 py-3 text-left">Tên khoản phụ thu</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Đơn giá (VNĐ)</th>
                <th className="px-4 py-3 text-center whitespace-nowrap">Trạng thái</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {policies.map((p) => (
                <tr key={p.policy_id} className="hover:bg-surface-soft/60 transition-colors">
                  <td className="px-4 py-3 text-left whitespace-nowrap">
                    <span className="inline-block font-mono text-xs text-ink font-semibold bg-surface-soft border border-border-strong px-2 py-0.5 rounded-xs">
                      {p.policy_code}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-left text-xs">
                    <div className="font-medium text-ink">{p.policy_name}</div>
                    <div className="text-[11px] text-subtle mt-0.5">{p.description}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-right whitespace-nowrap">
                    <input
                      type="number"
                      value={amounts[p.policy_id] ?? p.amount}
                      onChange={(e) =>
                        setAmounts((prev) => ({ ...prev, [p.policy_id]: Number(e.target.value) }))
                      }
                      className="w-28 h-8 px-2 border border-hairline rounded-xs text-right font-mono tabular-nums text-ink bg-canvas"
                    />
                  </td>
                  <td className="px-4 py-3 text-xs text-center whitespace-nowrap">
                    <StatusBadge
                      meta={
                        p.is_active
                          ? {
                              label: 'Đang áp dụng',
                              className: 'bg-success-bg text-success border-success-border',
                              dotClass: 'bg-success-border',
                            }
                          : {
                              label: 'Tạm ngưng',
                              className: 'bg-slate-100 text-slate-600 border-slate-300',
                              dotClass: 'bg-slate-400',
                            }
                      }
                    />
                  </td>
                  <td className="px-4 py-3 text-xs text-right whitespace-nowrap">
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
    </div>
  );
}
