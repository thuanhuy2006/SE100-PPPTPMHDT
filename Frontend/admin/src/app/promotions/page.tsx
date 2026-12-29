'use client';

import React, { useEffect, useState } from 'react';
import { RefreshCw, Plus, X, Pencil, Trash2, Power } from 'lucide-react';
import {
  fetchPromotions,
  createPromotion,
  updatePromotion,
  togglePromotionStatus,
  deletePromotion,
} from '@/services/promotion.service';
import { PROMOTION_STATUS_META, StatusBadge } from '@/lib/labels';
import Modal from '@/components/Modal';
import ConfirmModal from '@/components/ConfirmModal';
import RowActionMenu from '@/components/RowActionMenu';
import { useToast } from '@/components/ToastProvider';
import NumberInput from '@/components/NumberInput';
import { codeChars, MAX_MONEY } from '@/lib/input-rules';
import type { Promotion } from '@shared/types';
import { useLiveRefresh } from '@/lib/realtime';

export default function PromotionsAdminPage() {
  const toast = useToast();
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Promotion | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Promotion | null>(null);

  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'PERCENTAGE' | 'FIXED_AMOUNT'>('PERCENTAGE');
  const [discountValue, setDiscountValue] = useState(10);
  const [maxDiscountAmount, setMaxDiscountAmount] = useState(100000);
  const [minAmount, setMinAmount] = useState(150000);
  const [usageLimit, setUsageLimit] = useState(100);
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('2027-12-31');

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await fetchPromotions();
      setPromotions(data || []);
    } catch (err: any) {
      if (!silent) toast.error('Lỗi tải danh mục khuyến mãi', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useLiveRefresh(['promotions'], () => loadData(true));

  const openCreateModal = () => {
    setEditing(null);
    setCode('');
    setDiscountType('PERCENTAGE');
    setDiscountValue(10);
    setMaxDiscountAmount(100000);
    setMinAmount(150000);
    setUsageLimit(100);
    setStartDate(new Date().toISOString().slice(0, 10));
    setEndDate('2027-12-31');
    setModalOpen(true);
  };

  const openEditModal = (p: Promotion) => {
    setEditing(p);
    setCode(p.code);
    setDiscountType(p.discount_type);
    setDiscountValue(p.discount_value);
    setMaxDiscountAmount(p.max_discount_amount || 0);
    setMinAmount(p.min_rental_amount || 0);
    setUsageLimit(p.usage_limit || 100);
    setStartDate(p.start_date.slice(0, 10));
    setEndDate(p.end_date.slice(0, 10));
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    if (endDate < startDate) {
      toast.error('Ngày kết thúc không hợp lệ', 'Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu.');
      return;
    }
    if (discountType === 'PERCENTAGE' && (discountValue <= 0 || discountValue > 100)) {
      toast.error('Mức giảm phần trăm phải từ 1% đến 100%');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        code: code.trim().toUpperCase(),
        discount_type: discountType,
        discount_value: Number(discountValue),
        max_discount_amount:
          discountType === 'PERCENTAGE' && Number(maxDiscountAmount) > 0
            ? Number(maxDiscountAmount)
            : null,
        min_rental_amount: Number(minAmount) || 0,
        usage_limit: Number(usageLimit) || 100,
        start_date: startDate,
        end_date: endDate,
      };
      if (editing) {
        await updatePromotion(editing.promotion_id, payload);
        toast.success('Đã cập nhật mã khuyến mãi', payload.code);
      } else {
        await createPromotion(payload);
        toast.success('Đã tạo mã khuyến mãi mới', payload.code);
      }
      setModalOpen(false);
      loadData();
    } catch (err: any) {
      toast.error('Không thể lưu mã khuyến mãi', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (p: Promotion) => {
    try {
      await togglePromotionStatus(p.promotion_id, p.status);
      toast.success(
        p.status === 'ACTIVE' ? 'Đã tạm dừng mã khuyến mãi' : 'Đã kích hoạt mã khuyến mãi',
        p.code,
      );
      loadData();
    } catch (err: any) {
      toast.error('Lỗi cập nhật trạng thái', err.message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deletePromotion(deleteTarget.promotion_id);
      toast.success('Đã xóa mã khuyến mãi', deleteTarget.code);
      setDeleteTarget(null);
      loadData();
    } catch (err: any) {
      toast.error('Không thể xóa mã khuyến mãi', err.message);
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-6 font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-medium text-ink tracking-tight">
            Quản lý mã khuyến mãi &amp; Voucher
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Thiết lập chiến dịch giảm giá và theo dõi số lượt áp dụng voucher
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => loadData()}
            disabled={loading}
            className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
          <button
            onClick={openCreateModal}
            className="h-10 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-sm font-medium inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Tạo mã mới</span>
          </button>
        </div>
      </div>

      <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
              <tr>
                <th className="px-3 py-3 text-left whitespace-nowrap">Mã Code</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Mức giảm giá</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Đơn tối thiểu</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Lượt đã dùng</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Thời hạn áp dụng</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">Trạng thái</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-xs text-subtle">
                    <RefreshCw className="w-5 h-5 text-muted animate-spin mx-auto mb-2" />
                    <span>Đang tải danh sách voucher...</span>
                  </td>
                </tr>
              ) : promotions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-xs text-subtle">
                    Hiện chưa có mã khuyến mãi nào trong hệ thống.
                  </td>
                </tr>
              ) : (
                promotions.map((p) => (
                  <tr key={p.promotion_id} className="hover:bg-surface-soft/60 transition-colors">
                    <td className="px-3 py-3 text-left whitespace-nowrap">
                      <span className="font-mono font-semibold text-ink text-xs px-2 py-0.5 bg-surface-soft border border-border-strong rounded-xs inline-block">
                        {p.code}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-left text-xs whitespace-nowrap">
                      <div className="font-semibold text-ink tabular-nums">
                        {p.discount_type === 'PERCENTAGE'
                          ? `Giảm ${p.discount_value}%`
                          : `Giảm ${Number(p.discount_value).toLocaleString('vi-VN')} đ`}
                      </div>
                      {p.discount_type === 'PERCENTAGE' && p.max_discount_amount ? (
                        <div className="text-[11px] text-subtle tabular-nums mt-0.5">
                          Tối đa {Number(p.max_discount_amount).toLocaleString('vi-VN')}&nbsp;đ
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-3 text-xs text-right font-mono tabular-nums text-muted whitespace-nowrap">
                      {p.min_rental_amount
                        ? `${Number(p.min_rental_amount).toLocaleString('vi-VN')} đ`
                        : 'Không giới hạn'}
                    </td>
                    <td className="px-3 py-3 text-xs text-right font-mono tabular-nums text-body whitespace-nowrap">
                      <span className="font-medium text-ink">{p.used_count || 0}</span>
                      {p.usage_limit ? <span className="text-subtle"> / {p.usage_limit}</span> : ''}
                    </td>
                    <td className="px-3 py-3 text-left text-xs text-subtle font-mono tabular-nums whitespace-nowrap">
                      {new Date(p.start_date).toLocaleDateString('vi-VN')} &rarr;{' '}
                      {new Date(p.end_date).toLocaleDateString('vi-VN')}
                    </td>
                    <td className="px-3 py-3 text-xs text-center whitespace-nowrap">
                      <StatusBadge meta={PROMOTION_STATUS_META[p.status]} fallback={p.status} />
                    </td>
                    <td className="px-3 py-3 text-xs text-right whitespace-nowrap">
                      <RowActionMenu
                        header={p.code}
                        ariaLabel={`Thao tác mã ${p.code}`}
                        items={[
                          {
                            key: 'edit',
                            label: 'Sửa mã khuyến mãi',
                            icon: <Pencil className="w-3.5 h-3.5 shrink-0" />,
                            onClick: () => openEditModal(p),
                          },
                          {
                            key: 'toggle',
                            label: p.status === 'ACTIVE' ? 'Tạm dừng mã' : 'Kích hoạt lại',
                            icon: <Power className="w-3.5 h-3.5 shrink-0" />,
                            variant: p.status === 'ACTIVE' ? 'warning' : 'success',
                            onClick: () => handleToggle(p),
                          },
                          {
                            key: 'delete',
                            label: 'Xóa mã khuyến mãi',
                            icon: <Trash2 className="w-3.5 h-3.5 shrink-0" />,
                            variant: 'danger',
                            dividerBefore: true,
                            onClick: () => setDeleteTarget(p),
                          },
                        ]}
                      />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} closeDisabled={saving} maxWidthClass="max-w-md">
        <form
          onSubmit={handleSubmit}
          className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay"
        >
          <div className="flex items-center justify-between pb-3 border-b border-hairline">
            <h3 className="text-base font-medium text-ink">
              {editing ? `Chỉnh sửa mã ${editing.code}` : 'Tạo mã khuyến mãi mới'}
            </h3>
            <button type="button" onClick={() => setModalOpen(false)} className="text-subtle hover:text-ink">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-medium text-muted mb-1">Mã Voucher *</label>
              <input
                required
                maxLength={50}
                value={code}
                onChange={(e) => setCode(codeChars(e.target.value))}
                placeholder="VD: SUMMER2026"
                className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono uppercase"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-muted mb-1">Loại giảm giá</label>
                <select
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value as 'PERCENTAGE' | 'FIXED_AMOUNT')}
                  className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                >
                  <option value="PERCENTAGE">Theo phần trăm (%)</option>
                  <option value="FIXED_AMOUNT">Số tiền cố định (đ)</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-muted mb-1">
                  Giá trị giảm ({discountType === 'PERCENTAGE' ? '%' : 'đ'}) *
                </label>
                <NumberInput
                  min={1}
                  max={discountType === 'PERCENTAGE' ? 100 : MAX_MONEY}
                  required
                  value={discountValue}
                  onChange={(v) => setDiscountValue(v ?? 0)}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
            </div>
            {discountType === 'PERCENTAGE' && (
              <div>
                <label className="block font-medium text-muted mb-1">Giảm tối đa (đ, 0 = không giới hạn)</label>
                <NumberInput
                  min={0}
                  step={5000}
                  max={MAX_MONEY}
                  value={maxDiscountAmount}
                  onChange={(v) => setMaxDiscountAmount(v ?? 0)}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-muted mb-1">Đơn tối thiểu (đ)</label>
                <NumberInput
                  min={0}
                  step={10000}
                  max={MAX_MONEY}
                  value={minAmount}
                  onChange={(v) => setMinAmount(v ?? 0)}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-muted mb-1">Giới hạn lượt dùng</label>
                <NumberInput
                  min={1}
                  value={usageLimit}
                  onChange={(v) => setUsageLimit(v ?? 0)}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-muted mb-1">Ngày bắt đầu *</label>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-muted mb-1">Ngày kết thúc *</label>
                <input
                  type="date"
                  required
                  min={startDate}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-hairline">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="h-9 px-4 rounded-md border border-hairline text-xs font-medium text-ink"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 rounded-md bg-primary text-on-primary text-xs font-medium disabled:opacity-60"
            >
              {saving ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Tạo voucher'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        variant="danger"
        title={`Xóa mã khuyến mãi ${deleteTarget?.code}?`}
        description="Mã khuyến mãi này sẽ bị xóa vĩnh viễn khỏi hệ thống."
        confirmLabel="Xác nhận xóa"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
