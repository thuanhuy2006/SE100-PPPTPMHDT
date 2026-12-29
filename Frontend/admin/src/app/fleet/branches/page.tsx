'use client';

import React, { useEffect, useState } from 'react';
import {
  RefreshCw,
  Phone,
  MapPin,
  Plus,
  Pencil,
  Trash2,
  Power,
  X,
} from 'lucide-react';
import {
  fetchBranches,
  fetchBranchCapacity,
  createBranch,
  updateBranch,
  deleteBranch,
} from '@/services/branch.service';
import { getAdminUser } from '@/services/api-client';
import Modal from '@/components/Modal';
import ConfirmModal from '@/components/ConfirmModal';
import { useToast } from '@/components/ToastProvider';
import NumberInput from '@/components/NumberInput';
import {
  NOT_BLANK_PATTERN,
  NOT_BLANK_TITLE,
  PHONE_PATTERN,
  PHONE_TITLE,
  phoneChars,
} from '@/lib/input-rules';
import type { Branch, BranchCapacityResponse } from '@shared/types';
import { useLiveRefresh } from '@/lib/realtime';

interface BranchWithCapacity extends Branch {
  capacityData?: BranchCapacityResponse;
}

export default function FleetBranchesPage() {
  const toast = useToast();
  const [branches, setBranches] = useState<BranchWithCapacity[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // Thêm, sửa, dừng, xóa chi nhánh là quyền của ADMIN
  const [isAdmin, setIsAdmin] = useState(false);

  // Create / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Branch | null>(null);
  const [branchName, setBranchName] = useState('');
  const [address, setAddress] = useState('');
  const [branchNameEn, setBranchNameEn] = useState('');
  const [addressEn, setAddressEn] = useState('');
  const [phone, setPhone] = useState('');
  const [maxCapacity, setMaxCapacity] = useState(25);
  const [targetRate, setTargetRate] = useState(85);
  const [status, setStatus] = useState<'ACTIVE' | 'INACTIVE'>('ACTIVE');

  // Delete confirm
  const [deleteTarget, setDeleteTarget] = useState<Branch | null>(null);

  const loadBranches = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const branchList = await fetchBranches(true);
      if (!branchList || branchList.length === 0) {
        setBranches([]);
        return;
      }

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
      if (!silent) toast.error('Lỗi tải danh sách chi nhánh', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setIsAdmin(getAdminUser()?.role === 'ADMIN');
    loadBranches();
  }, []);

  useLiveRefresh(['branches', 'vehicles', 'rentals', 'transfers'], () => loadBranches(true));

  const openCreateModal = () => {
    setEditing(null);
    setBranchName('');
    setAddress('');
    setBranchNameEn('');
    setAddressEn('');
    setPhone('');
    setMaxCapacity(25);
    setTargetRate(85);
    setStatus('ACTIVE');
    setModalOpen(true);
  };

  const openEditModal = (b: Branch) => {
    setEditing(b);
    setBranchName(b.branch_name);
    setAddress(b.address);
    setBranchNameEn(b.branch_name_en || '');
    setAddressEn(b.address_en || '');
    setPhone(b.phone || '');
    setMaxCapacity(b.max_capacity || 25);
    setTargetRate(b.target_capacity_rate || 85);
    setStatus(b.status);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchName.trim() || !address.trim()) return;
    setSaving(true);
    try {
      if (editing) {
        await updateBranch(editing.branch_id, {
          branch_name: branchName.trim(),
          address: address.trim(),
          branch_name_en: branchNameEn.trim(),
          address_en: addressEn.trim(),
          phone: phone.trim(),
          max_capacity: Math.max(1, Number(maxCapacity) || 1),
          target_capacity_rate: Math.min(100, Math.max(10, Number(targetRate) || 85)),
          status,
        });
        toast.success('Đã cập nhật chi nhánh', branchName.trim());
      } else {
        await createBranch({
          branch_name: branchName.trim(),
          address: address.trim(),
          branch_name_en: branchNameEn.trim(),
          address_en: addressEn.trim(),
          phone: phone.trim() || undefined,
          max_capacity: Math.max(1, Number(maxCapacity) || 1),
          target_capacity_rate: Math.min(100, Math.max(10, Number(targetRate) || 85)),
        });
        toast.success('Đã thêm chi nhánh mới', branchName.trim());
      }
      setModalOpen(false);
      loadBranches();
    } catch (err: any) {
      toast.error('Không thể lưu chi nhánh', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (b: Branch) => {
    try {
      const next = b.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
      await updateBranch(b.branch_id, { status: next });
      toast.success(
        next === 'ACTIVE' ? 'Đã kích hoạt chi nhánh' : 'Đã tạm dừng chi nhánh',
        b.branch_name,
      );
      loadBranches();
    } catch (err: any) {
      toast.error('Không thể đổi trạng thái chi nhánh', err.message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteBranch(deleteTarget.branch_id);
      toast.success('Đã xóa chi nhánh', deleteTarget.branch_name);
      setDeleteTarget(null);
      loadBranches();
    } catch (err: any) {
      toast.error('Không thể xóa chi nhánh', err.message);
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-6 font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-medium text-ink tracking-tight">
            Chi nhánh &amp; Sức chứa bãi đỗ xe
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Quản lý điểm trạm, sức chứa tối đa và tỷ lệ lấp đầy mục tiêu
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => loadBranches()}
            disabled={loading}
            className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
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
              <span>Thêm chi nhánh</span>
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="p-12 text-center text-xs text-subtle bg-canvas border border-hairline rounded-md">
          <RefreshCw className="w-5 h-5 text-muted animate-spin mx-auto mb-2" />
          <span>Đang tải danh sách chi nhánh...</span>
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
                    <h3 className="font-medium text-ink text-sm">{b.branch_name}</h3>
                    <span
                      className={`px-2 py-0.5 rounded-xs text-[11px] font-medium border shrink-0 ${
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

                <div className="space-y-3 pt-3 border-t border-hairline">
                  <div className="space-y-2">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted font-medium">Sức chứa bãi xe:</span>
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

                    <div className="flex items-center justify-between text-[11px] text-subtle">
                      <span>Ngưỡng mục tiêu: {b.target_capacity_rate || 85}%</span>
                      <span>
                        Còn {b.capacityData?.remainingSlots ?? Math.max(0, max - current)} chỗ
                        {b.capacityData?.incomingCount ? `, ${b.capacityData.incomingCount} xe đang tới` : ''}
                      </span>
                    </div>
                  </div>

                  {isAdmin && (
                    <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-hairline/70">
                      <button
                        type="button"
                        onClick={() => openEditModal(b)}
                        className="px-2.5 py-1 rounded-sm border border-hairline bg-canvas hover:bg-surface-soft text-xs font-medium text-ink inline-flex items-center gap-1"
                      >
                        <Pencil className="w-3 h-3" />
                        Sửa
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleStatus(b)}
                        className="px-2.5 py-1 rounded-sm border border-hairline bg-canvas hover:bg-surface-soft text-xs font-medium text-muted hover:text-ink inline-flex items-center gap-1"
                      >
                        <Power className="w-3 h-3" />
                        {b.status === 'ACTIVE' ? 'Tạm dừng' : 'Kích hoạt'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(b)}
                        aria-label={`Xóa chi nhánh ${b.branch_name}`}
                        className="p-1.5 rounded-sm border border-hairline text-muted hover:text-danger hover:border-danger-border hover:bg-danger-bg/50 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} closeDisabled={saving} maxWidthClass="max-w-md">
        <form
          onSubmit={handleSubmit}
          className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay"
        >
          <div className="flex items-center justify-between pb-3 border-b border-hairline">
            <h3 className="text-base font-medium text-ink">
              {editing ? 'Chỉnh sửa chi nhánh' : 'Thêm chi nhánh mới'}
            </h3>
            <button type="button" onClick={() => setModalOpen(false)} className="text-subtle hover:text-ink">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-medium text-muted mb-1">Tên chi nhánh *</label>
              <input
                required
                maxLength={150}
                pattern={NOT_BLANK_PATTERN}
                title={NOT_BLANK_TITLE}
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                placeholder="VD: Trạm Chợ Đêm Đà Lạt"
                className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas"
              />
            </div>
            <div>
              <label className="block font-medium text-muted mb-1">Địa chỉ *</label>
              <input
                required
                pattern={NOT_BLANK_PATTERN}
                title={NOT_BLANK_TITLE}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Số nhà, tên đường, phường, TP. Đà Lạt"
                className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas"
              />
            </div>
            <div>
              <label htmlFor="branch-name-en" className="block font-medium text-muted mb-1">Tên trạm (tiếng Anh)</label>
              <input
                id="branch-name-en"
                value={branchNameEn}
                onChange={(e) => setBranchNameEn(e.target.value)}
                className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas"
              />
            </div>
            <div>
              <label htmlFor="branch-address-en" className="block font-medium text-muted mb-1">Địa chỉ (tiếng Anh)</label>
              <input
                id="branch-address-en"
                value={addressEn}
                onChange={(e) => setAddressEn(e.target.value)}
                className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas"
              />
            </div>
            <div>
              <label className="block font-medium text-muted mb-1">Số điện thoại trạm</label>
              <input
                type="tel"
                pattern={PHONE_PATTERN}
                title={PHONE_TITLE}
                maxLength={20}
                value={phone}
                onChange={(e) => setPhone(phoneChars(e.target.value))}
                placeholder="0263 382 1234"
                className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-muted mb-1">Sức chứa tối đa (xe)</label>
                <NumberInput
                  min={1}
                  required
                  value={maxCapacity}
                  onChange={(v) => setMaxCapacity(v ?? 0)}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-muted mb-1">Ngưỡng cảnh báo (%)</label>
                <NumberInput
                  min={10}
                  max={100}
                  required
                  value={targetRate}
                  onChange={(v) => setTargetRate(v ?? 0)}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
            </div>
            {editing && (
              <div>
                <label className="block font-medium text-muted mb-1">Trạng thái</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'ACTIVE' | 'INACTIVE')}
                  className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                >
                  <option value="ACTIVE">Đang hoạt động</option>
                  <option value="INACTIVE">Tạm dừng</option>
                </select>
              </div>
            )}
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
              {saving ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Tạo chi nhánh'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        variant="danger"
        title={`Xóa chi nhánh ${deleteTarget?.branch_name}?`}
        description="Chi nhánh chỉ có thể xóa khi không còn xe vật lý trực thuộc. Nếu đang có xe, hãy tạm dừng chi nhánh."
        confirmLabel="Xác nhận xóa"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
