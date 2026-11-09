'use client';

import React, { useEffect, useState } from 'react';
import {
  Percent,
  RefreshCw,
  Plus,
  Calendar,
  Tag,
  CheckCircle2,
} from 'lucide-react';
import { fetchPromotions } from '@/services/promotion.service';
import type { Promotion } from '@shared/types';

export default function PromotionsAdminPage() {
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    setLoading(true);
    try {
      const data = await fetchPromotions();
      setPromotions(data || []);
    } catch (err: any) {
      console.warn('Lỗi tải danh mục khuyến mãi:', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  return (
    <div className="space-y-6 font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-medium text-ink tracking-tight">
            Quản lý mã khuyến mãi & Voucher
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Dữ liệu trực tiếp: thiết lập chiến dịch giảm giá và theo dõi số lượt áp dụng voucher
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={loadData}
            disabled={loading}
            className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle">
        <table className="w-full text-left text-sm">
          <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
            <tr>
              <th className="px-4 py-3">Mã Code</th>
              <th className="px-4 py-3">Mức giảm giá</th>
              <th className="px-4 py-3 text-right">Đơn tối thiểu</th>
              <th className="px-4 py-3 text-right">Lượt đã dùng</th>
              <th className="px-4 py-3">Thời hạn áp dụng</th>
              <th className="px-4 py-3">Trạng thái</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-xs text-subtle">
                  <RefreshCw className="w-5 h-5 text-muted animate-spin mx-auto mb-2" />
                  <span>Đang tải danh sách voucher từ Backend...</span>
                </td>
              </tr>
            ) : promotions.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-xs text-subtle">
                  Hiện chưa có mã khuyến mãi nào trong hệ thống.
                </td>
              </tr>
            ) : (
              promotions.map((p) => (
                <tr key={p.promotion_id} className="hover:bg-surface-soft/60 transition-colors">
                  <td className="px-4 py-3">
                    <span className="font-mono font-medium text-ink text-xs px-2 py-0.5 bg-canvas border border-border-strong rounded-xs inline-block">
                      {p.code}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-ink font-medium">
                    {p.discount_type === 'PERCENTAGE'
                      ? `${p.discount_value}% ${p.max_discount_amount ? `(Tối đa ${Number(p.max_discount_amount).toLocaleString('vi-VN')} đ)` : ''}`
                      : `${Number(p.discount_value).toLocaleString('vi-VN')} đ`}
                  </td>
                  <td className="px-4 py-3 text-xs text-right font-mono tabular-nums text-muted">
                    {p.min_rental_amount ? `${Number(p.min_rental_amount).toLocaleString('vi-VN')} đ` : 'Không giới hạn'}
                  </td>
                  <td className="px-4 py-3 text-xs text-right font-mono tabular-nums text-body">
                    {p.used_count || 0} {p.usage_limit ? `/ ${p.usage_limit}` : ''}
                  </td>
                  <td className="px-4 py-3 text-xs text-subtle">
                    {new Date(p.start_date).toLocaleDateString('vi-VN')} - {new Date(p.end_date).toLocaleDateString('vi-VN')}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {p.status === 'ACTIVE' ? (
                      <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-success-bg text-success border border-success-border">
                        Đang hoạt động
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-surface-strong text-muted">
                        {p.status}
                      </span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
