'use client';

import React, { useEffect, useState } from 'react';
import {
  Building2,
  RefreshCw,
  Phone,
  MapPin,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import { fetchBranches, fetchBranchCapacity } from '@/services/branch.service';
import type { Branch, BranchCapacityResponse } from '@shared/types';

interface BranchWithCapacity extends Branch {
  capacityData?: BranchCapacityResponse;
}

export default function FleetBranchesPage() {
  const [branches, setBranches] = useState<BranchWithCapacity[]>([]);
  const [loading, setLoading] = useState(true);

  const loadBranches = async () => {
    setLoading(true);
    try {
      const branchList = await fetchBranches();
      if (!branchList || branchList.length === 0) {
        setBranches([]);
        return;
      }

      // Fetch capacity for each branch in parallel
      const enriched = await Promise.all(
        branchList.map(async (branch) => {
          try {
            const cap = await fetchBranchCapacity(branch.branch_id);
            return { ...branch, capacityData: cap };
          } catch {
            return {
              ...branch,
              capacityData: {
                canAccept: true,
                currentCount: 0,
                maxCapacity: branch.max_capacity,
                remainingSlots: branch.max_capacity,
              },
            };
          }
        }),
      );

      setBranches(enriched);
    } catch (err: any) {
      console.warn('Lỗi tải danh sách chi nhánh:', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBranches();
  }, []);

  return (
    <div className="space-y-6 font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-medium text-ink tracking-tight">
            Chi nhánh & Sức chứa bãi đỗ xe
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Dữ liệu trực tiếp: giám sát sức chứa tối đa và tỷ lệ lấp đầy mục tiêu của từng trạm
          </p>
        </div>

        <button
          onClick={loadBranches}
          disabled={loading}
          className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
          <span>Làm mới</span>
        </button>
      </div>

      {/* Grid of Live Branches */}
      {loading ? (
        <div className="p-12 text-center text-xs text-subtle bg-canvas border border-hairline rounded-md">
          <RefreshCw className="w-5 h-5 text-muted animate-spin mx-auto mb-2" />
          <span>Đang tải danh sách chi nhánh từ Backend NestJS...</span>
        </div>
      ) : branches.length === 0 ? (
        <div className="p-10 text-center text-xs text-subtle bg-canvas border border-hairline rounded-md">
          Chưa có chi nhánh nào được cấu hình trong hệ thống.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {branches.map((b) => {
            const current = b.capacityData?.currentCount ?? 0;
            const max = b.max_capacity || b.capacityData?.maxCapacity || 50;
            const percent = Math.min(100, Math.round((current / Math.max(1, max)) * 100));
            const isNearFull = percent >= (b.target_capacity_rate || 85);

            return (
              <div
                key={b.branch_id}
                className="bg-canvas p-5 rounded-md border border-hairline shadow-subtle space-y-4 flex flex-col justify-between"
              >
                <div className="space-y-2">
                  <div className="flex justify-between items-start gap-2">
                    <h3 className="font-medium text-ink text-sm">
                      {b.branch_name}
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-xs text-[11px] font-medium border ${
                        b.status === 'ACTIVE'
                          ? 'bg-success-bg text-success border-success-border'
                          : 'bg-surface-strong text-muted border-hairline'
                      }`}
                    >
                      {b.status === 'ACTIVE' ? 'Hoạt động' : 'Tạm dừng'}
                    </span>
                  </div>

                  <div className="text-xs text-subtle space-y-1">
                    <p className="flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-muted shrink-0 mt-0.5" />
                      <span>{b.address}</span>
                    </p>
                    {b.phone && (
                      <p className="flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-muted shrink-0" />
                        <span>{b.phone}</span>
                      </p>
                    )}
                  </div>
                </div>

                {/* Capacity Progress Bar */}
                <div className="space-y-2 pt-3 border-t border-hairline">
                  <div className="flex justify-between text-xs">
                    <span className="text-muted font-medium">
                      Sức chứa bãi xe:
                    </span>
                    <span className="font-mono text-ink tabular-nums font-medium">
                      {current} / {max} xe ({percent}%)
                    </span>
                  </div>

                  <div className="w-full h-2 rounded-full bg-surface-strong overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        isNearFull ? 'bg-warning-border' : 'bg-success-border'
                      }`}
                      style={{ width: `${percent}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-subtle pt-1">
                    <span>Ngưỡng mục tiêu: {b.target_capacity_rate || 85}%</span>
                    <span>Còn {b.capacityData?.remainingSlots ?? (max - current)} chỗ</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
