'use client';

import React, { useEffect, useState } from 'react';
import { RefreshCw, Plus, Pencil, Power, X, Save } from 'lucide-react';
import {
  fetchSurchargePolicies,
  createSurchargePolicy,
  updateSurchargePolicy,
} from '@/services/settings.service';
import { fetchBranches } from '@/services/branch.service';
import { getAdminUser, getLockedBranchId } from '@/services/api-client';
import { StatusBadge } from '@/lib/labels';
import Modal from '@/components/Modal';
import RowActionMenu from '@/components/RowActionMenu';
import { useToast } from '@/components/ToastProvider';
import NumberInput from '@/components/NumberInput';
import { codeChars, MAX_MONEY, NOT_BLANK_PATTERN, NOT_BLANK_TITLE } from '@/lib/input-rules';
import type { Branch, SurchargeCategory, SurchargePolicy } from '@shared/types';
import { useLiveRefresh } from '@/lib/realtime';

const CATEGORY_LABELS: Record<SurchargeCategory, string> = {
  ACCESSORY: 'Phụ kiện',
  CLEANING: 'Vệ sinh',
  DAMAGE: 'Hư hỏng',
};

export default function SurchargesSettingsPage() {
  const toast = useToast();
  const [policies, setPolicies] = useState<SurchargePolicy[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [ownBranchId, setOwnBranchId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SurchargePolicy | null>(null);

  const [policyCode, setPolicyCode] = useState('');
  const [policyName, setPolicyName] = useState('');
  const [category, setCategory] = useState<SurchargeCategory>('DAMAGE');
  const [branchId, setBranchId] = useState('');
  const [chargeType, setChargeType] = useState<'FIXED_AMOUNT' | 'PERCENT_DAILY_PRICE'>('FIXED_AMOUNT');
  const [amount, setAmount] = useState(50000);
  const [description, setDescription] = useState('');

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [list, branchList] = await Promise.all([fetchSurchargePolicies(), fetchBranches()]);
      setPolicies(list);
      setBranches(branchList);
      // Làm mới ngầm: giữ ô giá đang sửa dở (khác giá đang hiện)
      const editing = silent
        ? policies.filter((p) => amounts[p.policy_id] !== undefined && amounts[p.policy_id] !== String(p.amount))
        : [];
      setAmounts((prev) => ({
        ...Object.fromEntries(list.map((p) => [p.policy_id, String(p.amount)])),
        ...Object.fromEntries(editing.map((p) => [p.policy_id, prev[p.policy_id]])),
      }));
    } catch (err: any) {
      if (!silent) toast.error('Lỗi tải biểu phí phụ thu', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setIsAdmin(getAdminUser()?.role === 'ADMIN');
    setOwnBranchId(getLockedBranchId());
    loadData();
  }, []);

  useLiveRefresh(['surcharges', 'branches'], () => loadData(true), saving);

  const canEditPolicy = (p: SurchargePolicy) => isAdmin || (!!ownBranchId && p.branch_id === ownBranchId);

  const openCreateModal = () => {
    setEditing(null);
    setPolicyCode('');
    setPolicyName('');
    setCategory('DAMAGE');
    setBranchId('');
    setChargeType('FIXED_AMOUNT');
    setAmount(50000);
    setDescription('');
    setModalOpen(true);
  };

  const openEditModal = (p: SurchargePolicy) => {
    setEditing(p);
    setPolicyCode(p.policy_code);
    setPolicyName(p.policy_name);
    setCategory(p.category);
    setBranchId(p.branch_id || '');
    setChargeType(p.charge_type);
    setAmount(p.amount);
    setDescription(p.description || '');
    setModalOpen(true);
  };

  const amountText = (p: SurchargePolicy) => amounts[p.policy_id] ?? String(p.amount);
  const isAmountValid = (text: string) =>
    text.trim() !== '' && Number(text) >= 0 && Number(text) <= MAX_MONEY;

  const handleSaveInline = async (policy: SurchargePolicy) => {
    const text = amountText(policy);
    if (!isAmountValid(text)) {
      toast.error('Mức phí chưa hợp lệ', `Nhập số từ 0 trở lên cho ${policy.policy_code}.`);
      return;
    }
    try {
      await updateSurchargePolicy(policy.policy_id, { amount: Number(text) });
      toast.success(
        `Đã cập nhật biểu phí ${policy.policy_code}`,
        'Mức phí mới sẽ áp dụng trực tiếp khi Check-in.',
      );
      loadData();
    } catch (err: any) {
      toast.error('Không thể lưu mức phí', err.message);
    }
  };

  const handleSubmitModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!policyCode.trim() || !policyName.trim()) return;
    setSaving(true);
    try {
      if (editing) {
        await updateSurchargePolicy(editing.policy_id, {
          policy_name: policyName.trim(),
          category,
          charge_type: chargeType,
          amount: Math.max(0, Number(amount)),
          description: description.trim(),
        });
        toast.success('Đã cập nhật chính sách phụ thu', policyName.trim());
      } else {
        await createSurchargePolicy({
          policy_code: policyCode.trim().toUpperCase(),
          policy_name: policyName.trim(),
          category,
          charge_type: chargeType,
          amount: Math.max(0, Number(amount)),
          branch_id: branchId || null,
          description: description.trim() || undefined,
          is_active: true,
        });
        toast.success('Đã thêm chính sách phụ thu mới', policyName.trim());
      }
      setModalOpen(false);
      loadData();
    } catch (err: any) {
      toast.error('Không thể lưu chính sách phụ thu', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (p: SurchargePolicy) => {
    try {
      await updateSurchargePolicy(p.policy_id, { is_active: !p.is_active });
      toast.success(
        !p.is_active ? 'Đã bật áp dụng chính sách' : 'Đã tạm ngưng chính sách',
        p.policy_name,
      );
      loadData();
    } catch (err: any) {
      toast.error('Lỗi cập nhật trạng thái', err.message);
    }
  };

  const branchLabel = (id?: string | null) =>
    id ? branches.find((b) => b.branch_id === id)?.branch_name || 'Một trạm' : 'Mọi trạm';

  return (
    <div className="space-y-6 font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-medium text-ink tracking-tight">
            Cấu hình biểu phí phụ thu Check-in
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Đơn giá phụ kiện, vệ sinh và hư hỏng nhẹ áp dụng tại quầy trả xe. Giá riêng của trạm thay cho giá chung
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => loadData()}
            className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
          {isAdmin && (
            <button
              onClick={openCreateModal}
              className="h-10 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-sm font-medium inline-flex items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>Thêm biểu phí</span>
            </button>
          )}
        </div>
      </div>

      <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
              <tr>
                <th className="px-3 py-3 text-left whitespace-nowrap">Mã chính sách</th>
                <th className="px-3 py-3 text-left">Tên khoản phụ thu</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Loại</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Áp dụng tại</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Đơn giá</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">Trạng thái</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {policies.map((p) => {
                const editable = canEditPolicy(p);
                return (
                <tr key={p.policy_id} className="hover:bg-surface-soft/60 transition-colors">
                  <td className="px-3 py-3 text-left whitespace-nowrap">
                    <span className="inline-block font-mono text-xs text-ink font-semibold bg-surface-soft border border-border-strong px-2 py-0.5 rounded-xs">
                      {p.policy_code}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-left text-xs">
                    <div className="font-medium text-ink">{p.policy_name}</div>
                    <div className="text-[11px] text-subtle mt-0.5">{p.description || '--'}</div>
                  </td>
                  <td className="px-3 py-3 text-xs text-ink whitespace-nowrap">{CATEGORY_LABELS[p.category]}</td>
                  <td className="px-3 py-3 text-xs text-ink">{branchLabel(p.branch_id)}</td>
                  <td className="px-3 py-3 text-xs text-right whitespace-nowrap">
                    {editable ? (
                      <NumberInput
                        min={0}
                        max={MAX_MONEY}
                        aria-invalid={!isAmountValid(amountText(p))}
                        value={amountText(p)}
                        onChange={(v) =>
                          setAmounts((prev) => ({ ...prev, [p.policy_id]: v?.toString() ?? '' }))
                        }
                        className="w-28 h-8 px-2 border border-hairline rounded-xs text-right font-mono tabular-nums text-ink bg-canvas"
                      />
                    ) : (
                      <span className="font-mono tabular-nums text-ink">
                        {Number(p.amount).toLocaleString('vi-VN')}
                      </span>
                    )}
                    <span className="ml-1.5 text-subtle">
                      {p.charge_type === 'PERCENT_DAILY_PRICE' ? '% ngày' : 'đ'}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-xs text-center whitespace-nowrap">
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
                  <td className="px-3 py-3 text-xs text-right whitespace-nowrap">
                    {editable ? (
                      <RowActionMenu
                        header={p.policy_code}
                        ariaLabel={`Thao tác biểu phí ${p.policy_code}`}
                        items={[
                          {
                            key: 'save',
                            label: 'Lưu mức phí mới',
                            icon: <Save className="w-3.5 h-3.5 shrink-0" />,
                            variant: 'primary',
                            onClick: () => handleSaveInline(p),
                          },
                          {
                            key: 'edit',
                            label: 'Sửa chi tiết chính sách',
                            icon: <Pencil className="w-3.5 h-3.5 shrink-0" />,
                            onClick: () => openEditModal(p),
                          },
                          {
                            key: 'toggle',
                            label: p.is_active ? 'Tạm ngưng áp dụng' : 'Kích hoạt áp dụng',
                            icon: <Power className="w-3.5 h-3.5 shrink-0" />,
                            variant: p.is_active ? 'warning' : 'success',
                            onClick: () => handleToggleActive(p),
                          },
                        ]}
                      />
                    ) : (
                      <span className="text-subtle px-2">--</span>
                    )}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} closeDisabled={saving} maxWidthClass="max-w-md">
        <form
          onSubmit={handleSubmitModal}
          className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay"
        >
          <div className="flex items-center justify-between pb-3 border-b border-hairline">
            <h3 className="text-base font-medium text-ink">
              {editing ? `Chỉnh sửa biểu phí ${editing.policy_code}` : 'Thêm chính sách phụ thu mới'}
            </h3>
            <button type="button" onClick={() => setModalOpen(false)} className="text-subtle hover:text-ink">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-medium text-muted mb-1">Mã chính sách *</label>
              <input
                required
                disabled={!!editing}
                maxLength={50}
                value={policyCode}
                onChange={(e) => setPolicyCode(codeChars(e.target.value))}
                placeholder="VD: KEY_LOST"
                className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono uppercase disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block font-medium text-muted mb-1">Tên khoản phụ thu *</label>
              <input
                required
                maxLength={150}
                pattern={NOT_BLANK_PATTERN}
                title={NOT_BLANK_TITLE}
                value={policyName}
                onChange={(e) => setPolicyName(e.target.value)}
                placeholder="VD: Mất chìa khóa Smartkey"
                className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-muted mb-1">Loại biểu phí *</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as SurchargeCategory)}
                  className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                >
                  {(Object.keys(CATEGORY_LABELS) as SurchargeCategory[]).map((key) => (
                    <option key={key} value={key}>
                      {CATEGORY_LABELS[key]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-muted mb-1">Áp dụng tại</label>
                <select
                  value={branchId}
                  disabled={!!editing}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas disabled:opacity-60"
                >
                  <option value="">Mọi trạm</option>
                  {branches.map((b) => (
                    <option key={b.branch_id} value={b.branch_id}>
                      {b.branch_name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-muted mb-1">Cách tính phí</label>
                <select
                  value={chargeType}
                  onChange={(e) =>
                    setChargeType(e.target.value as 'FIXED_AMOUNT' | 'PERCENT_DAILY_PRICE')
                  }
                  className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                >
                  <option value="FIXED_AMOUNT">Số tiền cố định (VNĐ)</option>
                  <option value="PERCENT_DAILY_PRICE">% Đơn giá thuê/ngày</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-muted mb-1">Đơn giá *</label>
                <NumberInput
                  min={0}
                  required
                  max={MAX_MONEY}
                  value={amount}
                  onChange={(v) => setAmount(v ?? 0)}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-muted mb-1">Mô tả áp dụng</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full p-2 border border-hairline rounded-sm text-ink bg-canvas"
              />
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
              {saving ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Tạo biểu phí'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
