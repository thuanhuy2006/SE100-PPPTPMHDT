'use client';

import React, { useEffect, useState } from 'react';
import { Plus, RefreshCw, X } from 'lucide-react';
import { fetchStaffs, createStaff, updateStaff } from '@/services/settings.service';
import { fetchBranches } from '@/services/branch.service';
import { ROLE_META, StatusBadge } from '@/lib/labels';
import ConfirmModal from '@/components/ConfirmModal';
import Modal from '@/components/Modal';
import type { Staff, Branch } from '@shared/types';

export default function StaffsSettingsPage() {
  const [staffs, setStaffs] = useState<Staff[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [toggleTarget, setToggleTarget] = useState<Staff | null>(null);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'ADMIN' | 'MANAGER' | 'STAFF'>('STAFF');
  const [branchId, setBranchId] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const [sList, bList] = await Promise.all([fetchStaffs(), fetchBranches()]);
      setStaffs(sList || []);
      setBranches(bList || []);
      if (!branchId && bList?.length) setBranchId(bList[0].branch_id);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const getBranchName = (bId?: string | null) => {
    if (!bId) return 'Toàn hệ thống';
    return branches.find((b) => b.branch_id === bId)?.branch_name || bId.slice(0, 8);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !phone.trim()) return;
    await createStaff({
      user_id: `u-${Date.now()}`,
      full_name: fullName.trim(),
      phone: phone.trim(),
      email: email.trim() || undefined,
      role,
      branch_id: role === 'ADMIN' ? undefined : branchId,
    });
    setModalOpen(false);
    setFullName('');
    setPhone('');
    setEmail('');
    loadData();
  };

  const handleToggle = async (s: Staff) => {
    await updateStaff(s.staff_id, {
      status: s.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
    });
    loadData();
  };

  return (
    <div className="space-y-6 font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-medium text-ink tracking-tight">
            Tài khoản & Phân quyền nhân sự
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Quản lý nhân viên trạm, quản lý chi nhánh và quản trị viên toàn hệ thống (RBAC)
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            onClick={loadData}
            className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
          <button
            onClick={() => setModalOpen(true)}
            className="h-10 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-sm font-medium inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Thêm nhân sự</span>
          </button>
        </div>
      </div>

      <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
              <tr>
                <th className="px-4 py-3 text-left whitespace-nowrap">Họ và tên</th>
                <th className="px-4 py-3 text-left whitespace-nowrap">Liên hệ</th>
                <th className="px-4 py-3 text-center whitespace-nowrap">Vai trò (RBAC)</th>
                <th className="px-4 py-3 text-left whitespace-nowrap">Chi nhánh trực thuộc</th>
                <th className="px-4 py-3 text-center whitespace-nowrap">Trạng thái</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {staffs.map((s) => (
                <tr key={s.staff_id} className="hover:bg-surface-soft/60 transition-colors">
                  <td className="px-4 py-3 text-left text-xs font-medium text-ink whitespace-nowrap">
                    {s.full_name}
                  </td>
                  <td className="px-4 py-3 text-left text-xs text-subtle whitespace-nowrap">
                    <div className="font-mono tabular-nums text-body">{s.phone}</div>
                    <div className="text-[11px] mt-0.5">{s.email || '--'}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-center whitespace-nowrap">
                    <StatusBadge meta={ROLE_META[s.role]} fallback={s.role} />
                  </td>
                  <td className="px-4 py-3 text-left text-xs text-body whitespace-nowrap">
                    {getBranchName(s.branch_id)}
                  </td>
                  <td className="px-4 py-3 text-xs text-center whitespace-nowrap">
                    <StatusBadge
                      meta={
                        s.status === 'ACTIVE'
                          ? {
                              label: 'Đang làm việc',
                              className: 'bg-success-bg text-success border-success-border',
                              dotClass: 'bg-success-border',
                            }
                          : {
                              label: 'Đã khóa',
                              className: 'bg-danger-bg text-danger border-danger-border',
                              dotClass: 'bg-danger',
                            }
                      }
                    />
                  </td>
                  <td className="px-4 py-3 text-xs text-right whitespace-nowrap">
                    <button
                      onClick={() => setToggleTarget(s)}
                      className="px-2.5 py-1 rounded-sm border border-hairline hover:bg-surface-soft text-xs font-medium text-ink"
                    >
                      {s.status === 'ACTIVE' ? 'Khóa tài khoản' : 'Mở lại'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} maxWidthClass="max-w-md">
        <form
          onSubmit={handleCreate}
          className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay"
        >
            <div className="flex items-center justify-between pb-3 border-b border-hairline">
              <h3 className="text-base font-medium text-ink">Thêm tài khoản nhân sự</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-subtle hover:text-ink">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-muted mb-1">Họ và tên *</label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-muted mb-1">Số điện thoại *</label>
                  <input
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas"
                  />
                </div>
                <div>
                  <label className="block font-medium text-muted mb-1">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-muted mb-1">Vai trò</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as 'ADMIN' | 'MANAGER' | 'STAFF')}
                    className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                  >
                    <option value="STAFF">STAFF (Nhân viên trạm)</option>
                    <option value="MANAGER">MANAGER (Quản lý)</option>
                    <option value="ADMIN">ADMIN (Quản trị viên)</option>
                  </select>
                </div>
                {role !== 'ADMIN' && (
                  <div>
                    <label className="block font-medium text-muted mb-1">Chi nhánh</label>
                    <select
                      value={branchId}
                      onChange={(e) => setBranchId(e.target.value)}
                      className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                    >
                      {branches.map((b) => (
                        <option key={b.branch_id} value={b.branch_id}>
                          {b.branch_name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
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
                className="h-9 px-4 rounded-md bg-primary text-on-primary text-xs font-medium"
              >
                Tạo tài khoản
              </button>
            </div>
          </form>
      </Modal>

      <ConfirmModal
        open={!!toggleTarget}
        variant={toggleTarget?.status === 'ACTIVE' ? 'danger' : 'primary'}
        title={
          toggleTarget?.status === 'ACTIVE'
            ? `Khóa tài khoản nhân sự ${toggleTarget.full_name}?`
            : `Mở lại tài khoản nhân sự ${toggleTarget?.full_name}?`
        }
        description={
          toggleTarget?.status === 'ACTIVE'
            ? 'Nhân sự này sẽ không thể đăng nhập vào hệ thống vận hành cho đến khi được kích hoạt lại.'
            : 'Nhân sự sẽ được khôi phục quyền truy cập vào cổng vận hành.'
        }
        confirmLabel={toggleTarget?.status === 'ACTIVE' ? 'Xác nhận khóa' : 'Mở lại tài khoản'}
        onCancel={() => setToggleTarget(null)}
        onConfirm={async () => {
          if (toggleTarget) await handleToggle(toggleTarget);
          setToggleTarget(null);
        }}
      />
    </div>
  );
}
