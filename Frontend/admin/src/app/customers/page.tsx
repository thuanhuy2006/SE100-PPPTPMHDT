'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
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
  ScanLine,
  Images,
} from 'lucide-react';
import {
  fetchCustomers,
  createCustomer,
  updateCustomer,
  deleteCustomer,
  verifyCustomerOriginal,
  extractCustomerOcr,
  toggleCustomerRestriction,
  fetchCustomerKycImages,
  type CustomerKycImages,
} from '@/services/customer.service';
import { getAdminUser } from '@/services/api-client';
import { KYC_STATUS_META, StatusBadge } from '@/lib/labels';
import ConfirmModal from '@/components/ConfirmModal';
import Modal from '@/components/Modal';
import RowActionMenu, { type RowActionItem } from '@/components/RowActionMenu';
import { AlertBanner } from '@/components/AlertBanner';
import { useToast } from '@/components/ToastProvider';
import {
  EMAIL_PATTERN,
  EMAIL_TITLE,
  ID_RULES,
  idNumberChars,
  latestAdultBirthDate,
  LICENSE_PATTERN,
  LICENSE_TITLE,
  licenseChars,
  NAME_PATTERN,
  NAME_TITLE,
  normalizePhone,
  PHONE_PATTERN,
  PHONE_TITLE,
  phoneChars,
} from '@/lib/input-rules';
import { moreAccentedName, OPEN_CAMERA_CHOICE } from '@/lib/ocr-image';
import type { Customer, KycStatus, LicenseClass, OcrExtractResponse } from '@shared/types';
import { useLiveRefresh } from '@/lib/realtime';

const KYC_IMAGES: { key: keyof CustomerKycImages; label: string }[] = [
  { key: 'id_front_url', label: 'CCCD mặt trước / Hộ chiếu' },
  { key: 'id_back_url', label: 'CCCD mặt sau' },
  { key: 'license_url', label: 'Giấy phép lái xe' },
];

const openedFromWalkIn = () => new URLSearchParams(window.location.search).get('new') === 'walkin';

export default function CustomersAdminPage() {
  const router = useRouter();
  const toast = useToast();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [canRestrict, setCanRestrict] = useState(false);
  const [canDelete, setCanDelete] = useState(false);
  const [ocrLoading, setOcrLoading] = useState(false);
  const qrCard = useRef<OcrExtractResponse | null>(null);

  const [restrictTarget, setRestrictTarget] = useState<Customer | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);

  // [BE3-11] Xem ảnh giấy tờ khách đã nộp
  const [kycTarget, setKycTarget] = useState<Customer | null>(null);
  const [kycImages, setKycImages] = useState<CustomerKycImages | null>(null);
  const [kycError, setKycError] = useState<string | null>(null);

  // Create / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [idType, setIdType] = useState<'CCCD' | 'PASSPORT'>('CCCD');
  const [idNumber, setIdNumber] = useState('');
  const [idExpiryDate, setIdExpiryDate] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [address, setAddress] = useState('');
  const [licenseClass, setLicenseClass] = useState<LicenseClass>('A1');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [licenseIssueDate, setLicenseIssueDate] = useState('');
  const [licenseExpiryDate, setLicenseExpiryDate] = useState('');
  const [kycStatus, setKycStatus] = useState<KycStatus>('PENDING');

  useEffect(() => {
    const role = getAdminUser()?.role;
    setCanRestrict(role === 'ADMIN' || role === 'MANAGER');
    setCanDelete(role === 'ADMIN');
  }, []);

  /** Lần tải mới nhất; kết quả của lần tải cũ hơn (vd. bộ lọc trước) bị bỏ. */
  const latestLoad = useRef(0);
  const loadData = async (silent = false) => {
    const load = ++latestLoad.current;
    if (!silent) setLoading(true);
    try {
      const list = await fetchCustomers(search);
      if (load === latestLoad.current) setCustomers(list || []);
    } catch (err: any) {
      if (!silent) toast.error('Lỗi tải danh sách khách hàng', err.message);
    } finally {
      if (load === latestLoad.current) setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [search]);

  useLiveRefresh(['customers'], () => loadData(true));

  // Mở từ form tạo đơn tại quầy: thêm khách xong thì quay lại tạo đơn với khách đó
  useEffect(() => {
    if (!openedFromWalkIn()) return;
    openCreateModal();
    // Chỉ xét lúc mở trang
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openCreateModal = () => {
    setEditing(null);
    setFullName('');
    setPhone('');
    setEmail('');
    setIdType('CCCD');
    setIdNumber('');
    setIdExpiryDate('');
    setDateOfBirth('');
    setAddress('');
    setLicenseClass('A1');
    setLicenseNumber('');
    setLicenseIssueDate('');
    setLicenseExpiryDate('');
    setKycStatus('PRE_VERIFIED');
    setModalOpen(true);
  };

  const openEditModal = (c: Customer) => {
    setEditing(c);
    setFullName(c.full_name);
    setPhone(c.phone);
    setEmail(c.email || '');
    setIdType(c.id_type);
    setIdNumber(c.id_number || '');
    setIdExpiryDate(c.id_expiry_date?.slice(0, 10) || '');
    setDateOfBirth(c.date_of_birth?.slice(0, 10) || '');
    setAddress(c.address || '');
    setLicenseClass(c.license_class || 'A1');
    setLicenseNumber(c.license_number || '');
    setLicenseIssueDate(c.license_issue_date?.slice(0, 10) || '');
    setLicenseExpiryDate(c.license_expiry_date?.slice(0, 10) || '');
    setKycStatus(c.kyc_status || 'PENDING');
    setModalOpen(true);
  };

  // Link ảnh hết hạn sau vài phút nên lấy lại mỗi lần mở
  useEffect(() => {
    if (!kycTarget) return;
    let stale = false;
    setKycImages(null);
    setKycError(null);
    fetchCustomerKycImages(kycTarget)
      .then((res) => !stale && setKycImages(res))
      .catch((err: any) => !stale && setKycError(err.message || 'Lỗi không xác định'));
    return () => {
      stale = true;
    };
  }, [kycTarget]);

  // Khách đăng ký online có thể chưa nộp giấy tờ, vẫn cho sửa các thông tin khác
  const idNumberRequired = !editing || !!editing.id_number;
  // [FE-ADMIN-17] Backend từ chối đặt xe khi hồ sơ thiếu ngày sinh, hoặc thiếu hạn của bằng quốc tế.
  // Bằng trong nước không thời hạn nên được để trống ngày hết hạn.
  const dateOfBirthRequired = idNumberRequired || !!idNumber.trim() || !!editing?.date_of_birth;
  const licenseExpiryRequired = licenseClass === 'INTERNATIONAL';
  const today = new Date().toLocaleDateString('en-CA');

  // [FE-ADMIN-02] Quet OCR anh giay to de dien san form (nhan vien kiem tra & sua tay)
  const handleOcrFile = async (
    documentType: 'CCCD' | 'PASSPORT' | 'DRIVER_LICENSE',
    file?: File | null,
  ) => {
    if (!file) return;
    setOcrLoading(true);
    try {
      const res = await extractCustomerOcr(documentType, file);
      // Mã QR trên CCCD đúng từng chữ, nên kết quả nhận dạng chữ của cùng người đó không được ghi đè
      if (res.provider === 'cccd-qr') qrCard.current = res;
      const fromQr = res.provider === 'cccd-qr';
      const scannedName = res.full_name;
      if (scannedName) {
        setFullName((current) => {
          const same = moreAccentedName(current, scannedName);
          if (fromQr) return scannedName;
          return same && current === qrCard.current?.full_name ? current : (same ?? scannedName);
        });
      }
      if (res.date_of_birth) setDateOfBirth(res.date_of_birth);
      // issue_date / expiry_date là của giấy tờ vừa quét, nên điền theo đúng loại giấy tờ
      if (documentType === 'DRIVER_LICENSE') {
        if (res.license_number) setLicenseNumber(res.license_number);
        if (res.license_class) setLicenseClass(res.license_class);
        if (res.issue_date) setLicenseIssueDate(res.issue_date);
        if (res.expiry_date) setLicenseExpiryDate(res.expiry_date);
      } else {
        setIdType(documentType);
        if (documentType === 'PASSPORT' && res.expiry_date) setIdExpiryDate(res.expiry_date);
        if (res.id_number) setIdNumber(res.id_number);
        if (res.address) setAddress(res.address);
      }
      if (res.warning) {
        toast.warning('OCR cần kiểm tra lại', res.warning);
      } else {
        toast.success(
          'Đã trích xuất thông tin giấy tờ',
          `Độ tin cậy ${Math.round((res.confidence || 0) * 100)}%. Vui lòng đối chiếu bản gốc.`,
        );
      }
    } catch (err: any) {
      toast.error('Không trích xuất được ảnh giấy tờ', err.message);
    } finally {
      setOcrLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !phone.trim() || (idNumberRequired && !idNumber.trim())) return;
    setSaving(true);
    try {
      const payload = {
        full_name: fullName.trim(),
        phone: normalizePhone(phone),
        email: email.trim() || undefined,
        address: address.trim() || undefined,
        date_of_birth: dateOfBirth || undefined,
        id_type: idType,
        id_number: idNumber.trim(),
        // Đổi sang CCCD thì xóa ngày hết hạn của hộ chiếu cũ
        id_expiry_date: idType === 'PASSPORT' ? idExpiryDate || null : null,
        license_class: licenseClass,
        license_number: licenseNumber.trim() || undefined,
        license_issue_date: licenseIssueDate || undefined,
        license_expiry_date: licenseExpiryDate || undefined,
        kyc_status: kycStatus,
      };
      if (editing) {
        await updateCustomer(editing.customer_id, {
          ...payload,
          id_number: payload.id_number || undefined,
          address: address.trim(),
          license_number: licenseNumber.trim(),
          // Gửi null để xóa giá trị đã lưu
          email: email.trim() || null,
          license_issue_date: licenseIssueDate || null,
          license_expiry_date: licenseExpiryDate || null,
        });
        toast.success('Đã cập nhật hồ sơ khách hàng', payload.full_name);
      } else {
        const created = await createCustomer(payload);
        toast.success('Đã thêm khách hàng mới', payload.full_name);
        if (openedFromWalkIn()) {
          router.push(`/rentals?walkin=${created.customer_id}`);
          return;
        }
      }
      setModalOpen(false);
      loadData();
    } catch (err: any) {
      toast.error('Không thể lưu hồ sơ khách hàng', err.message);
    } finally {
      setSaving(false);
    }
  };

  // [FE-ADMIN-01] PUT /customers/:id/verify-original
  const handleVerifyOriginal = async (c: Customer) => {
    try {
      await verifyCustomerOriginal(c.customer_id);
      toast.success('Đã xác nhận đối chiếu bản gốc', c.full_name);
      loadData();
    } catch (err: any) {
      toast.error('Không thể xác nhận đối chiếu bản gốc', err.message);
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
            onClick={() => loadData()}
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
                      {c.id_number ? (
                        <span className="font-medium">{c.id_number}</span>
                      ) : (
                        <span className="font-sans text-warning font-medium">Chưa nộp</span>
                      )}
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
                                label: 'Xác nhận đối chiếu bản gốc',
                                icon: <ShieldCheck className="w-3.5 h-3.5 shrink-0" />,
                                variant: 'success' as const,
                                onClick: () => handleVerifyOriginal(c),
                              },
                            ]
                          : []),
                        {
                          key: 'kyc-images',
                          label: 'Xem ảnh giấy tờ',
                          icon: <Images className="w-3.5 h-3.5 shrink-0" />,
                          onClick: () => setKycTarget(c),
                        },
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
                            ] as RowActionItem[])
                          : []),
                        ...(canDelete
                          ? ([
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
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} closeDisabled={saving} maxWidthClass="max-w-lg">
        <form
          onSubmit={handleSubmit}
          className="bg-canvas border border-hairline rounded-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-overlay"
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
            <div className="p-3 rounded-sm bg-surface-soft border border-hairline space-y-2">
              <div className="font-medium text-ink flex items-center gap-1.5">
                <ScanLine className="w-3.5 h-3.5 text-info" />
                <span>Quét giấy tờ bằng OCR {ocrLoading && '(đang xử lý...)'}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { type: 'CCCD', label: 'Ảnh CCCD' },
                    { type: 'PASSPORT', label: 'Ảnh hộ chiếu' },
                    { type: 'DRIVER_LICENSE', label: 'Ảnh GPLX' },
                  ] as const
                ).map((d) => (
                  <label
                    key={d.type}
                    className={`h-8 px-2.5 rounded-sm border border-hairline bg-canvas text-ink inline-flex items-center gap-1 cursor-pointer hover:bg-surface-strong ${
                      ocrLoading ? 'opacity-50 pointer-events-none' : ''
                    }`}
                  >
                    <input
                      type="file"
                      accept={`image/*,${OPEN_CAMERA_CHOICE}`}
                      className="hidden"
                      onChange={(e) => {
                        handleOcrFile(d.type, e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                    {d.label}
                  </label>
                ))}
              </div>
              <p className="text-[11px] text-subtle">
                Kết quả OCR chỉ điền sẵn vào form, không tự lưu. Hãy đối chiếu giấy tờ gốc trước khi lưu.
              </p>
            </div>
            <div>
              <label className="block font-medium text-muted mb-1">Họ và tên *</label>
              <input
                required
                pattern={NAME_PATTERN}
                title={NAME_TITLE}
                maxLength={150}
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
                  type="tel"
                  pattern={PHONE_PATTERN}
                  title={PHONE_TITLE}
                  maxLength={20}
                  value={phone}
                  onChange={(e) => setPhone(phoneChars(e.target.value))}
                  placeholder="0901234567"
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-muted mb-1">Email</label>
                <input
                  type="email"
                  pattern={EMAIL_PATTERN}
                  title={EMAIL_TITLE}
                  maxLength={150}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="khach@email.com"
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor="customer-dob" className="block font-medium text-muted mb-1">
                  Ngày sinh {dateOfBirthRequired && '*'}
                </label>
                <input
                  id="customer-dob"
                  type="date"
                  required={dateOfBirthRequired}
                  max={latestAdultBirthDate()}
                  title="Khách phải đủ 18 tuổi"
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                />
              </div>
              <div className="col-span-2">
                <label htmlFor="customer-address" className="block font-medium text-muted mb-1">
                  Địa chỉ
                </label>
                <input
                  id="customer-address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Địa chỉ thường trú"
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
                <label className="block font-medium text-muted mb-1">
                  Số CCCD / Hộ chiếu {idNumberRequired && '*'}
                </label>
                <input
                  required={idNumberRequired}
                  inputMode={idType === 'CCCD' ? 'numeric' : 'text'}
                  // Hồ sơ cũ giữ nguyên số thì không bắt sửa lại định dạng
                  pattern={
                    idType === editing?.id_type && idNumber === editing.id_number
                      ? undefined
                      : ID_RULES[idType].pattern
                  }
                  title={ID_RULES[idType].title}
                  value={idNumber}
                  onChange={(e) => setIdNumber(idNumberChars(idType, e.target.value))}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
            </div>
            {idType === 'PASSPORT' && (
              <div>
                <label htmlFor="customer-id-expiry" className="block font-medium text-muted mb-1">
                  Ngày hết hạn hộ chiếu *
                </label>
                <input
                  id="customer-id-expiry"
                  type="date"
                  required
                  value={idExpiryDate}
                  onChange={(e) => setIdExpiryDate(e.target.value)}
                  className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                />
                <p className="mt-1 text-[11px] text-subtle">
                  Hộ chiếu phải còn hạn sau ngày trả xe thì khách mới thuê được.
                </p>
              </div>
            )}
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
                  pattern={licenseNumber === editing?.license_number ? undefined : LICENSE_PATTERN}
                  title={LICENSE_TITLE}
                  value={licenseNumber}
                  onChange={(e) => setLicenseNumber(licenseChars(e.target.value))}
                  placeholder="Nhập số bằng lái"
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="customer-license-issue" className="block font-medium text-muted mb-1">
                  Ngày cấp GPLX
                </label>
                <input
                  id="customer-license-issue"
                  type="date"
                  max={today}
                  value={licenseIssueDate}
                  onChange={(e) => setLicenseIssueDate(e.target.value)}
                  className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                />
                {licenseClass === 'A1' && (
                  <p className="mt-1 text-[11px] text-subtle">
                    A1 cấp trước 01/01/2025 được lái xe dưới 175cc. Để trống thì chỉ thuê được xe tối đa 125cc.
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="customer-license-expiry" className="block font-medium text-muted mb-1">
                  Ngày hết hạn GPLX {licenseExpiryRequired && '*'}
                </label>
                <input
                  id="customer-license-expiry"
                  type="date"
                  required={licenseExpiryRequired}
                  value={licenseExpiryDate}
                  onChange={(e) => setLicenseExpiryDate(e.target.value)}
                  className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                />
                <p className="mt-1 text-[11px] text-subtle">
                  {licenseExpiryRequired
                    ? 'Bằng quốc tế phải có ngày hết hạn thì mới thuê được xe.'
                    : 'Để trống nếu bằng không thời hạn.'}
                </p>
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
                {/* BE3-21: chỉ đặt được qua nút "Xác nhận đối chiếu bản gốc" */}
                {editing?.kyc_status === 'ORIGINAL_VERIFIED' ? (
                  <option value="ORIGINAL_VERIFIED">Đã đối chiếu bản gốc</option>
                ) : null}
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

      <Modal open={!!kycTarget} onClose={() => setKycTarget(null)} maxWidthClass="max-w-3xl">
        <div className="bg-canvas border border-hairline rounded-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-overlay">
          <div className="flex items-center justify-between pb-3 border-b border-hairline">
            <h3 className="text-base font-medium text-ink">Ảnh giấy tờ của {kycTarget?.full_name}</h3>
            <button
              type="button"
              aria-label="Đóng"
              onClick={() => setKycTarget(null)}
              className="text-subtle hover:text-ink"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          {kycError ? (
            <AlertBanner variant="danger" title="Không tải được ảnh giấy tờ">
              {kycError}
            </AlertBanner>
          ) : !kycImages ? (
            <p className="py-8 text-center text-xs text-subtle">Đang tải ảnh...</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {KYC_IMAGES.map(({ key, label }) => {
                const src = kycImages[key];
                return (
                  <div key={key} className="space-y-1.5">
                    <span className="block text-xs font-medium text-muted">{label}</span>
                    {src ? (
                      <a href={src} target="_blank" rel="noreferrer" title="Mở ảnh gốc" className="block">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={src}
                          alt={label}
                          className="h-44 w-full object-contain rounded-sm border border-hairline bg-surface-soft"
                        />
                      </a>
                    ) : (
                      <div className="h-44 rounded-sm border border-dashed border-hairline bg-surface-soft flex items-center justify-center text-xs text-subtle">
                        Chưa nộp
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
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
