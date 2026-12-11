'use client';

import React, { useEffect, useState } from 'react';
import {
  Search,
  RefreshCw,
  ShieldCheck,
  Lock,
  Unlock,
  Plus,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import {
  fetchCustomers,
  createCustomer,
  updateCustomer,
  deleteCustomer,
  updateCustomerKyc,
  toggleCustomerRestriction,
} from '@/services/customer.service';
import { getAdminUser } from '@/services/api-client';
import { KYC_STATUS_META, StatusBadge } from '@/lib/labels';
import ConfirmModal from '@/components/ConfirmModal';
import Modal from '@/components/Modal';
import RowActionMenu, { type RowActionItem } from '@/components/RowActionMenu';
import { useToast } from '@/components/ToastProvider';
import type { Customer, KycStatus, LicenseClass } from '@shared/types';

export default function CustomersAdminPage() {
  const toast = useToast();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [canRestrict, setCanRestrict] = useState(false);

  const [restrictTarget, setRestrictTarget] = useState<Customer | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);

  // Create / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [idType, setIdType] = useState<'CCCD' | 'PASSPORT'>('CCCD');
  const [idNumber, setIdNumber] = useState('');
  const [licenseClass, setLicenseClass] = useState<LicenseClass>('A1');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [kycStatus, setKycStatus] = useState<KycStatus>('PENDING');

  useEffect(() => {
    const role = getAdminUser()?.role;
    setCanRestrict(role === 'ADMIN' || role === 'MANAGER');
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      setCustomers((await fetchCustomers(search)) || []);
    } catch (err: any) {
      toast.error('Lỗi tải danh sách khách hàng', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [search]);

  const openCreateModal = () => {
    setEditing(null);
    setFullName('');
    setPhone('');
    setEmail('');
    setIdType('CCCD');
    setIdNumber('');
    setLicenseClass('A1');
    setLicenseNumber('');
    setKycStatus('ORIGINAL_VERIFIED');
    setModalOpen(true);
  };

  const openEditModal = (c: Customer) => {
    setEditing(c);
    setFullName(c.full_name);
    setPhone(c.phone);
    setEmail(c.email || '');
    setIdType(c.id_type);
    setIdNumber(c.id_number);
    setLicenseClass(c.license_class || 'A1');
    setLicenseNumber(c.license_number || '');
    setKycStatus(c.kyc_status || 'PENDING');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !phone.trim() || !idNumber.trim()) return;
    setSaving(true);
    try {
      const payload = {
        full_name: fullName.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        id_type: idType,
        id_number: idNumber.trim(),
        license_class: licenseClass,
        license_number: licenseNumber.trim() || undefined,
        kyc_status: kycStatus,
      };
      if (editing) {
        await updateCustomer(editing.customer_id, payload);
        toast.success('Đã cập nhật hồ sơ khách hàng', payload.full_name);
      } else {
        await createCustomer(payload);
        toast.success('Đã thêm khách hàng mới', payload.full_name);
      }
      setModalOpen(false);
      loadData();
    } catch (err: any) {
      toast.error('Không thể lưu hồ sơ khách hàng', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyKyc = async (c: Customer, nextStatus: KycStatus) => {
    try {
      await updateCustomerKyc(c.customer_id, nextStatus);
      toast.success('Đã duyệt KYC bản gốc', c.full_name);
      loadData();
    } catch (err: any) {
      toast.error('Lỗi cập nhật KYC', err.message);
    }
  };

  const handleToggleRestrict = async (c: Customer) => {
    try {
      await toggleCustomerRestriction(c.customer_id, !c.is_restricted);
      toast.success(
        !c.is_restricted ? 'Đã tạm khóa quyền thuê xe' : 'Đã mở khóa quyền thuê xe',
        c.full_name,
      );
      loadData();
    } catch (err: any) {
      toast.error('Lỗi cập nhật trạng thái khách hàng', err.message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteCustomer(deleteTarget.customer_id);
      toast.success('Đã xóa hồ sơ khách hàng', deleteTarget.full_name);
      setDeleteTarget(null);
      loadData();
    } catch (err: any) {
      toast.error('Không thể xóa khách hàng', err.message);
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-6 font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-medium text-ink tracking-tight">
            Khách hàng &amp; Xác minh KYC
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Đối chiếu CCCD/Hộ chiếu, hạng bằng lái xe và kiểm soát trạng thái hạn chế công nợ
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-60">
            <Search className="w-4 h-4 text-subtle absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm tên, SĐT, số CCCD..."
              className="w-full h-10 pl-9 pr-3 text-xs bg-canvas border border-hairline rounded-md text-ink"
            />
          </div>
          <button
            onClick={loadData}
            aria-label="Làm mới danh sách khách hàng"
            title="Làm mới"
            className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={openCreateModal}
            className="h-10 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-sm font-medium inline-flex items-center gap-1.5 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Thêm khách hàng</span>
          </button>
        </div>
      </div>

      <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
              <tr>
                <th className="px-3 py-3 text-left whitespace-nowrap">Khách hàng</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Giấy tờ (CCCD / GPLX)</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">Trạng thái KYC</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">Quyền thuê xe</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {customers.map((c) => (
                <tr key={c.customer_id} className="hover:bg-surface-soft/60 transition-colors">
                  <td className="px-3 py-3 text-left text-xs max-w-[220px]">
                    <div className="font-medium text-ink truncate" title={c.full_name}>
                      {c.full_name}
                    </div>
                    <div className="text-[11px] text-subtle truncate mt-0.5" title={`${c.phone} · ${c.email || '--'}`}>
                      <span className="font-mono tabular-nums text-body">{c.phone}</span> &middot; {c.email || '--'}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-left text-xs whitespace-nowrap">
                    <div className="text-ink font-mono tabular-nums">
                      <span className="font-sans text-muted">{c.id_type === 'PASSPORT' ? 'Hộ chiếu' : 'CCCD'}:</span>{' '}
                      <span className="font-medium">{c.id_number}</span>
                    </div>
                    <div className="text-[11px] text-subtle font-mono tabular-nums mt-0.5">
                      <span className="font-sans">
                        GPLX {c.license_class === 'INTERNATIONAL' ? 'Quốc tế (IDP)' : c.license_class || '--'}:
                      </span>{' '}
                      {c.license_number ? (
                        <span className="text-body">{c.license_number}</span>
                      ) : (
                        <span className="font-sans text-warning font-medium">Chưa nộp</span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-xs text-center whitespace-nowrap">
                    <StatusBadge meta={KYC_STATUS_META[c.kyc_status || 'PENDING']} />
                  </td>
                  <td className="px-3 py-3 text-xs text-center whitespace-nowrap">
                    {c.is_restricted ? (
                      <StatusBadge
                        meta={{
                          label: 'Đang bị khóa',
                          className: 'bg-danger-bg text-danger border-danger-border',
                          dotClass: 'bg-danger',
                        }}
                      />
                    ) : (
                      <StatusBadge
                        meta={{
                          label: 'Hợp lệ',
                          className: 'bg-success-bg text-success border-success-border',
                          dotClass: 'bg-success-border',
                        }}
                      />
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs text-right whitespace-nowrap">
                    <RowActionMenu
                      header={c.full_name}
                      ariaLabel={`Thao tác khách hàng ${c.full_name}`}
                      items={[
                        ...(c.kyc_status !== 'ORIGINAL_VERIFIED'
                          ? [
                              {
                                key: 'verify',
                                label: 'Duyệt KYC bản gốc',
                                icon: <ShieldCheck className="w-3.5 h-3.5 shrink-0" />,
                                variant: 'success' as const,
                                onClick: () => handleVerifyKyc(c, 'ORIGINAL_VERIFIED'),
                              },
                            ]
                          : []),
                        {
                          key: 'edit',
                          label: 'Sửa hồ sơ & giấy tờ',
                          icon: <Pencil className="w-3.5 h-3.5 shrink-0" />,
                          onClick: () => openEditModal(c),
                        },
                        ...(canRestrict
                          ? ([
                              {
                                key: 'restrict',
                                label: c.is_restricted ? 'Mở khóa quyền thuê' : 'Tạm khóa quyền thuê',
                                icon: c.is_restricted ? (
                                  <Unlock className="w-3.5 h-3.5 shrink-0" />
                                ) : (
                                  <Lock className="w-3.5 h-3.5 shrink-0" />
                                ),
                                variant: c.is_restricted ? 'primary' : 'warning',
                                onClick: () => setRestrictTarget(c),
                              },
                              {
                                key: 'delete',
                                label: 'Xóa khách hàng',
                                icon: <Trash2 className="w-3.5 h-3.5 shrink-0" />,
                                variant: 'danger',
                                dividerBefore: true,
                                onClick: () => setDeleteTarget(c),
                              },
                            ] as RowActionItem[])
                          : []),
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Customer Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} closeDisabled={saving} maxWidthClass="max-w-md">
        <form
          onSubmit={handleSubmit}
          className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay"
        >
          <div className="flex items-center justify-between pb-3 border-b border-hairline">
            <h3 className="text-base font-medium text-ink">
              {editing ? 'Chỉnh sửa hồ sơ khách hàng' : 'Thêm khách hàng mới'}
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
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Nguyễn Văn A"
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
                  placeholder="0901234567"
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-muted mb-1">Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="khach@email.com"
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-muted mb-1">Loại giấy tờ</label>
                <select
                  value={idType}
                  onChange={(e) => setIdType(e.target.value as 'CCCD' | 'PASSPORT')}
                  className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                >
                  <option value="CCCD">CCCD</option>
                  <option value="PASSPORT">Hộ chiếu</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="block font-medium text-muted mb-1">Số CCCD / Hộ chiếu *</label>
                <input
                  required
                  value={idNumber}
                  onChange={(e) => setIdNumber(e.target.value)}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-muted mb-1">Hạng GPLX</label>
                <select
                  value={licenseClass}
                  onChange={(e) => setLicenseClass(e.target.value as LicenseClass)}
                  className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                >
                  <option value="A1">A1</option>
                  <option value="A">A</option>
                  <option value="A2">A2</option>
                  <option value="INTERNATIONAL">Quốc tế (IDP)</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="block font-medium text-muted mb-1">Số GPLX</label>
                <input
                  value={licenseNumber}
                  onChange={(e) => setLicenseNumber(e.target.value)}
                  placeholder="Nhập số bằng lái"
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-muted mb-1">Trạng thái KYC</label>
              <select
                value={kycStatus}
                onChange={(e) => setKycStatus(e.target.value as KycStatus)}
                className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
              >
                <option value="PENDING">Chờ xác minh</option>
                <option value="PRE_VERIFIED">Đã duyệt online</option>
                <option value="ORIGINAL_VERIFIED">Đã đối chiếu bản gốc</option>
              </select>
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
              {saving ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Tạo khách hàng'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!restrictTarget}
        variant={restrictTarget?.is_restricted ? 'primary' : 'danger'}
        title={
          restrictTarget?.is_restricted
            ? `Mở khóa quyền thuê xe cho ${restrictTarget.full_name}?`
            : `Tạm khóa quyền thuê xe của ${restrictTarget?.full_name}?`
        }
        description={
          restrictTarget?.is_restricted
            ? 'Khách hàng sẽ được phép đặt xe và nhận bàn giao xe trở lại.'
            : 'Khách hàng sẽ bị chặn đặt xe mới và chặn bàn giao tại quầy cho đến khi được mở khóa.'
        }
        confirmLabel={restrictTarget?.is_restricted ? 'Mở khóa ngay' : 'Xác nhận khóa'}
        onCancel={() => setRestrictTarget(null)}
        onConfirm={async () => {
          if (restrictTarget) await handleToggleRestrict(restrictTarget);
          setRestrictTarget(null);
        }}
      />

      <ConfirmModal
        open={!!deleteTarget}
        variant="danger"
        title={`Xóa khách hàng ${deleteTarget?.full_name}?`}
        description="Khách hàng đang có hợp đồng hoạt động hoặc công nợ chưa thanh toán sẽ không thể xóa."
        confirmLabel="Xác nhận xóa"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
