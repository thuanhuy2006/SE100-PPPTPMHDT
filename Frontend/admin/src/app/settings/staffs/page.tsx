'use client';

import React, { useEffect, useState } from 'react';
import { Plus, RefreshCw, X, Pencil, Trash2, Lock, Unlock } from 'lucide-react';
import {
  fetchStaffs,
  createStaff,
  updateStaff,
  deleteStaff,
} from '@/services/settings.service';
import { fetchBranches } from '@/services/branch.service';
import { getAdminUser } from '@/services/api-client';
import { ROLE_META, StatusBadge } from '@/lib/labels';
import ConfirmModal from '@/components/ConfirmModal';
import Modal from '@/components/Modal';
import RowActionMenu, { type RowActionItem } from '@/components/RowActionMenu';
import { useToast } from '@/components/ToastProvider';
import {
  EMAIL_PATTERN,
  EMAIL_TITLE,
  NAME_PATTERN,
  NAME_TITLE,
  normalizePhone,
  PHONE_PATTERN,
  PHONE_TITLE,
  phoneChars,
} from '@/lib/input-rules';
import type { Staff, Branch } from '@shared/types';
import { useLiveRefresh } from '@/lib/realtime';

export default function StaffsSettingsPage() {
  const toast = useToast();
  const [staffs, setStaffs] = useState<Staff[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currentUser, setCurrentUser] = useState<any | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Staff | null>(null);
  const [toggleTarget, setToggleTarget] = useState<Staff | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Staff | null>(null);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'ADMIN' | 'MANAGER' | 'STAFF'>('STAFF');
  const [branchId, setBranchId] = useState('');

  useEffect(() => {
    setCurrentUser(getAdminUser());
  }, []);

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [sList, bList] = await Promise.all([fetchStaffs(), fetchBranches()]);
      setStaffs(sList || []);
      setBranches(bList || []);
      if (!silent && !branchId && bList?.length) setBranchId(bList[0].branch_id);
    } catch (err: any) {
      if (!silent) toast.error('Lỗi tải danh sách nhân sự', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useLiveRefresh(['staffs', 'branches'], () => loadData(true));

  const isCurrentUser = (s: Staff) => {
    if (!currentUser) return false;
    return (
      s.staff_id === currentUser.id ||
      s.user_id === currentUser.id ||
      (currentUser.email && s.email?.toLowerCase() === currentUser.email.toLowerCase())
    );
  };

  const getBranchName = (bId?: string | null) => {
    if (!bId) return 'Toàn hệ thống';
    return branches.find((b) => b.branch_id === bId)?.branch_name || bId.slice(0, 8);
  };

  const openCreateModal = () => {
    setEditing(null);
    setFullName('');
    setPhone('');
    setEmail('');
    setPassword('');
    setRole('STAFF');
    setBranchId(branches[0]?.branch_id || '');
    setModalOpen(true);
  };

  const openEditModal = (s: Staff) => {
    setEditing(s);
    setFullName(s.full_name);
    setPhone(s.phone);
    setEmail(s.email || '');
    setRole(s.role);
    setBranchId(s.branch_id || branches[0]?.branch_id || '');
    setModalOpen(true);
  };

  // Email là tài khoản đăng nhập: đổi được nhưng không xóa trắng được
  const emailRequired = !editing || !!editing.email;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !phone.trim()) return;
    setSaving(true);
    try {
      if (editing) {
        await updateStaff(editing.staff_id, {
          full_name: fullName.trim(),
          phone: normalizePhone(phone),
          email: email.trim() || undefined,
          role,
          branch_id: role === 'ADMIN' ? undefined : branchId,
        });
        toast.success('Đã cập nhật thông tin nhân sự', fullName.trim());
      } else {
        await createStaff({
          full_name: fullName.trim(),
          phone: normalizePhone(phone),
          email: email.trim(),
          password,
          role,
          branch_id: role === 'ADMIN' ? undefined : branchId,
        });
        toast.success('Đã tạo tài khoản nhân sự mới', fullName.trim());
      }
      setModalOpen(false);
      loadData();
    } catch (err: any) {
      toast.error('Không thể lưu tài khoản nhân sự', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (s: Staff) => {
    try {
      const next = s.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
      await updateStaff(s.staff_id, { status: next });
      toast.success(
        next === 'ACTIVE' ? 'Đã mở lại tài khoản' : 'Đã khóa tài khoản nhân sự',
        s.full_name,
      );
      loadData();
    } catch (err: any) {
      toast.error('Lỗi cập nhật trạng thái tài khoản', err.message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteStaff(deleteTarget.staff_id);
      toast.success('Đã xóa tài khoản nhân sự', deleteTarget.full_name);
      setDeleteTarget(null);
      loadData();
    } catch (err: any) {
      toast.error('Không thể xóa tài khoản', err.message);
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-6 font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-medium text-ink tracking-tight">
            Tài khoản &amp; Phân quyền nhân sự
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Quản lý nhân viên trạm, quản lý chi nhánh và quản trị viên toàn hệ thống (RBAC)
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
          <button
            onClick={openCreateModal}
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
                <th className="px-3 py-3 text-left whitespace-nowrap">Họ và tên</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Liên hệ</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">Vai trò (RBAC)</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Chi nhánh</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">Trạng thái</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {staffs.map((s) => {
                const isSelf = isCurrentUser(s);
                return (
                  <tr key={s.staff_id} className="hover:bg-surface-soft/60 transition-colors">
                    <td className="px-3 py-3 text-left text-xs font-medium text-ink whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span>{s.full_name}</span>
                        {isSelf && (
                          <span className="px-1.5 py-0.5 rounded-xs text-[10px] font-medium bg-info-bg text-info border border-info-border">
                            Bạn
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-left text-xs text-subtle whitespace-nowrap">
                      <div className="font-mono tabular-nums text-body">{s.phone}</div>
                      <div className="text-[11px] mt-0.5">{s.email || '--'}</div>
                    </td>
                    <td className="px-3 py-3 text-xs text-center whitespace-nowrap">
                      <StatusBadge meta={ROLE_META[s.role]} fallback={s.role} />
                    </td>
                    <td className="px-3 py-3 text-left text-xs text-body whitespace-nowrap">
                      {getBranchName(s.branch_id)}
                    </td>
                    <td className="px-3 py-3 text-xs text-center whitespace-nowrap">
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
                    <td className="px-3 py-3 text-xs text-right whitespace-nowrap">
                      <RowActionMenu
                        header={s.full_name}
                        ariaLabel={`Thao tác nhân sự ${s.full_name}`}
                        items={[
                          {
                            key: 'edit',
                            label: 'Sửa thông tin & quyền',
                            icon: <Pencil className="w-3.5 h-3.5 shrink-0" />,
                            onClick: () => openEditModal(s),
                          },
                          ...(!isSelf
                            ? ([
                                {
                                  key: 'toggle',
                                  label: s.status === 'ACTIVE' ? 'Khóa tài khoản' : 'Mở lại tài khoản',
                                  icon:
                                    s.status === 'ACTIVE' ? (
                                      <Lock className="w-3.5 h-3.5 shrink-0" />
                                    ) : (
                                      <Unlock className="w-3.5 h-3.5 shrink-0" />
                                    ),
                                  variant: s.status === 'ACTIVE' ? 'warning' : 'success',
                                  onClick: () => setToggleTarget(s),
                                },
                                {
                                  key: 'delete',
                                  label: 'Xóa tài khoản',
                                  icon: <Trash2 className="w-3.5 h-3.5 shrink-0" />,
                                  variant: 'danger',
                                  dividerBefore: true,
                                  onClick: () => setDeleteTarget(s),
                                },
                              ] as RowActionItem[])
                            : []),
                        ]}
                      />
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
          onSubmit={handleSubmit}
          className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay"
        >
          <div className="flex items-center justify-between pb-3 border-b border-hairline">
            <h3 className="text-base font-medium text-ink">
              {editing ? 'Chỉnh sửa nhân sự' : 'Thêm tài khoản nhân sự'}
            </h3>
            <button type="button" onClick={() => setModalOpen(false)} className="text-subtle hover:text-ink">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-medium text-muted mb-1">Họ và tên *</label>
              <input
                required
                maxLength={150}
                pattern={NAME_PATTERN}
                title={NAME_TITLE}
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
                  type="tel"
                  pattern={PHONE_PATTERN}
                  title={PHONE_TITLE}
                  maxLength={20}
                  value={phone}
                  onChange={(e) => setPhone(phoneChars(e.target.value))}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-muted mb-1">Email {emailRequired && '*'}</label>
                <input
                  type="email"
                  required={emailRequired}
                  maxLength={150}
                  pattern={EMAIL_PATTERN}
                  title={EMAIL_TITLE}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@motorental.vn"
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas"
                />
              </div>
            </div>
            {!editing && (
              <div>
                <label htmlFor="staff-password" className="block font-medium text-muted mb-1">
                  Mật khẩu tạm *
                </label>
                <input
                  id="staff-password"
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas"
                />
                <p className="mt-1 text-[11px] text-subtle">
                  Ít nhất 6 ký tự. Nhân viên đăng nhập bằng email và mật khẩu này.
                </p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-muted mb-1">Vai trò</label>
                <select
                  value={role}
                  disabled={!!editing && isCurrentUser(editing)}
                  onChange={(e) => setRole(e.target.value as 'ADMIN' | 'MANAGER' | 'STAFF')}
                  className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas disabled:opacity-60"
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
              disabled={saving}
              className="h-9 px-4 rounded-md bg-primary text-on-primary text-xs font-medium disabled:opacity-60"
            >
              {saving ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Tạo tài khoản'}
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

      <ConfirmModal
        open={!!deleteTarget}
        variant="danger"
        title={`Xóa tài khoản ${deleteTarget?.full_name}?`}
        description="Tài khoản nhân sự sẽ bị xóa khỏi hệ thống phân quyền. Thao tác này không thể hoàn tác."
        confirmLabel="Xác nhận xóa"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
