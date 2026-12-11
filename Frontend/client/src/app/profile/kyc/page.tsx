'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, ShieldCheck, UploadCloud } from 'lucide-react';
import type {
  Customer,
  KycStatus,
  LicenseClass,
  ReceivableDebt,
  UpdateCustomerDto,
} from '@shared/types';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { useAuth } from '@/context/auth-context';
import { useToast } from '@/components/ToastProvider';
import { fetchCustomerProfile, fetchMyDebts, updateCustomerKyc } from '@/services/api';
import { IS_DEMO_MODE } from '@/services/demo-store';
import { formatDebtType } from '@/lib/rental-format';

type IdType = 'CCCD' | 'PASSPORT';
type ImgKey = 'front' | 'back' | 'license';

interface ImgState {
  url: string;
  preview: string;
}

const MAX_BYTES = 5 * 1024 * 1024;
const LICENSE_OPTIONS: { value: LicenseClass; label: string }[] = [
  { value: 'A1', label: 'Hạng A1 (đến 125cc / Xe điện)' },
  { value: 'A', label: 'Hạng A (tất cả phân khối)' },
  { value: 'A2', label: 'Hạng A2 (mô tô phân khối lớn)' },
  { value: 'INTERNATIONAL', label: 'Bằng quốc tế (IDP 1968)' },
];
const KYC_UI: Record<KycStatus, { label: string; badge: string; done: number }> = {
  PENDING: { label: 'Chờ duyệt', badge: 'bg-[#ffc709]/25 text-[#7A5100]', done: 1 },
  PRE_VERIFIED: { label: 'Đã xác minh online', badge: 'bg-[#ff8800]/15 text-[#ff8800]', done: 2 },
  ORIGINAL_VERIFIED: { label: 'Đã xác minh đầy đủ', badge: 'bg-[#12a05c]/15 text-[#0F884E]', done: 3 },
};
const KYC_STEPS = [
  { title: 'Gửi hồ sơ online', sub: 'Tải ảnh CCCD/Hộ chiếu và bằng lái' },
  { title: 'Xác minh sơ bộ', sub: 'Nhân viên kiểm tra tính hợp lệ' },
  { title: 'Đối chiếu bản gốc', sub: 'Kiểm tra nhanh tại quầy khi nhận xe' },
];

const inputCls =
  'min-h-[44px] px-3.5 border border-[#ced4da] rounded-xl text-sm font-medium text-[#141419] bg-[#fafafa] focus:bg-white focus:outline-none focus:border-[#ffc709] focus:ring-2 focus:ring-[#ffc709]/30 w-full transition';
const labelCls = 'text-xs font-bold text-[#141419]';
const btn =
  'inline-flex items-center justify-center gap-2 h-11 px-6 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold text-sm transition';

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#fafafa] text-[#141419] flex flex-col">
      <Navbar />
      <main className="flex-1 max-w-[1100px] w-full mx-auto px-4 sm:px-6 py-10 sm:py-12 space-y-6">
        {children}
      </main>
      <Footer />
    </div>
  );
}

function MessageCard({
  title,
  text,
  action,
}: {
  title: string;
  text?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="bg-white border border-[#ebebef] rounded-3xl p-10 text-center space-y-3 shadow-sm">
      <h2 className="text-xl font-bold">{title}</h2>
      {text && <p className="text-sm text-[#6a6a74]">{text}</p>}
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

function ImageSlot({
  label,
  img,
  error,
  onPick,
  tall,
}: {
  label: string;
  img: ImgState;
  error?: string;
  onPick: (file: File) => void;
  tall?: boolean;
}) {
  const src = img.preview || (img.url && !img.url.startsWith('demo-upload/') ? img.url : '');
  return (
    <label className="flex flex-col gap-2 cursor-pointer group">
      <span className={labelCls}>{label}</span>
      <span
        className={`relative overflow-hidden rounded-2xl flex flex-col items-center justify-center gap-1.5 text-xs text-[#6a6a74] transition ${
          tall ? 'h-36' : 'aspect-[16/10]'
        } ${
          img.url || img.preview
            ? 'bg-[#fafafa] border border-[#ebebef]'
            : 'border-2 border-dashed border-[#ced4da] hover:border-[#ffc709] bg-[#fafafa]'
        }`}
      >
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={label} className="absolute inset-0 w-full h-full object-cover" />
        ) : img.url ? (
          <span className="inline-flex items-center gap-1.5 text-[#0F884E] font-bold">
            <CheckCircle2 className="w-4 h-4" />
            Đã tải ảnh lên
          </span>
        ) : (
          <>
            <UploadCloud className="w-6 h-6 text-[#8a8a94] group-hover:text-[#ff8800] transition" />
            <span>Chọn ảnh (JPG, PNG ≤ 5MB)</span>
          </>
        )}
        {(img.url || img.preview) && (
          <span className="absolute left-2.5 bottom-2.5 text-xs font-bold text-[#141419] bg-[#ffc709] px-2.5 py-1 rounded-lg shadow-sm">
            Đổi ảnh
          </span>
        )}
      </span>
      {error && (
        <span className="text-xs text-rose-700 font-semibold" role="alert">
          {error}
        </span>
      )}
      <input
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onPick(f);
          e.target.value = '';
        }}
      />
    </label>
  );
}

const emptyImg: ImgState = { url: '', preview: '' };

export default function KycPage() {
  const { user, isAuthenticated, isLoading, updateUser } = useAuth();
  const toast = useToast();
  const customerId = user?.type === 'CUSTOMER' ? user.id : null;

  const [profile, setProfile] = useState<Customer | null>(null);
  const [unpaidDebts, setUnpaidDebts] = useState<ReceivableDebt[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [nationality, setNationality] = useState('Việt Nam');
  const [idType, setIdType] = useState<IdType>('CCCD');
  const [idNumber, setIdNumber] = useState('');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [licenseClass, setLicenseClass] = useState<LicenseClass | ''>('');
  const [issueDate, setIssueDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [imgs, setImgs] = useState<Record<ImgKey, ImgState>>({
    front: emptyImg,
    back: emptyImg,
    license: emptyImg,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const applyProfile = useCallback((c: Customer) => {
    setProfile(c);
    setFullName(c.full_name ?? '');
    setPhone(c.phone ?? '');
    setEmail(c.email ?? '');
    setAddress(c.address ?? '');
    setNationality(c.nationality ?? 'Việt Nam');
    setIdType(c.id_type ?? 'CCCD');
    setIdNumber(c.id_number ?? '');
    setLicenseNumber(c.license_number ?? '');
    setLicenseClass(c.license_class ?? '');
    setIssueDate(c.license_issue_date?.slice(0, 10) ?? '');
    setExpiryDate(c.license_expiry_date?.slice(0, 10) ?? '');
    setImgs({
      front: { url: c.id_front_image_url ?? '', preview: '' },
      back: { url: c.id_back_image_url ?? '', preview: '' },
      license: { url: c.license_image_url ?? '', preview: '' },
    });
  }, []);

  const load = useCallback(() => {
    if (!customerId) return;
    setLoadError(null);
    setProfile(null);
    Promise.all([
      fetchCustomerProfile(customerId),
      fetchMyDebts(customerId).catch(() => [] as ReceivableDebt[]),
    ])
      .then(([cust, debts]) => {
        applyProfile(cust);
        setUnpaidDebts((debts || []).filter((d) => d.status === 'UNPAID'));
      })
      .catch((e: unknown) => setLoadError(e instanceof Error ? e.message : 'Không thể tải hồ sơ'));
  }, [customerId, applyProfile]);

  useEffect(load, [load]);

  const imgsRef = useRefValue(imgs);
  useEffect(
    () => () => {
      Object.values(imgsRef.current).forEach((i) => i.preview && URL.revokeObjectURL(i.preview));
    },
    [],
  );

  const pickFile = (key: ImgKey, file: File) => {
    if (!file.type.startsWith('image/')) {
      setErrors((e) => ({ ...e, [key]: 'Vui lòng chọn tệp ảnh' }));
      return;
    }
    if (file.size > MAX_BYTES) {
      setErrors((e) => ({ ...e, [key]: 'Ảnh vượt quá 5MB' }));
      return;
    }
    setErrors((e) => ({ ...e, [key]: '' }));
    setSuccess(false);
    setImgs((prev) => {
      if (prev[key].preview) URL.revokeObjectURL(prev[key].preview);
      return {
        ...prev,
        [key]: {
          // TODO [KYC-UPLOAD]: upload to Supabase Storage when Backend exposes an endpoint
          url: IS_DEMO_MODE ? `demo-upload/${file.name}` : prev[key].url,
          preview: URL.createObjectURL(file),
        },
      };
    });
  };

  const validate = (): Record<string, string> => {
    const e: Record<string, string> = {};
    if (!fullName.trim()) e.fullName = 'Vui lòng nhập họ và tên';
    if (!phone.trim() || phone.trim().length < 9) e.phone = 'Số điện thoại tối thiểu 9 chữ số';
    if (email.trim() && !email.includes('@')) e.email = 'Địa chỉ email không hợp lệ';
    const id = idNumber.trim();
    if (idType === 'CCCD' && !/^\d{12}$/.test(id)) e.idNumber = 'CCCD phải gồm đúng 12 chữ số';
    if (idType === 'PASSPORT' && !/^[A-Za-z0-9]{6,9}$/.test(id))
      e.idNumber = 'Số hộ chiếu gồm 6–9 chữ cái hoặc chữ số';
    if (!licenseNumber.trim()) e.licenseNumber = 'Vui lòng nhập số bằng lái';
    if (!licenseClass) e.licenseClass = 'Vui lòng chọn hạng bằng lái';
    if (expiryDate && issueDate && expiryDate <= issueDate)
      e.expiryDate = 'Ngày hết hạn phải sau ngày cấp';
    return e;
  };

  const onSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!customerId) return;
    const e = validate();
    setErrors((prev) => ({
      ...prev,
      fullName: '',
      phone: '',
      email: '',
      idNumber: '',
      licenseNumber: '',
      licenseClass: '',
      expiryDate: '',
      ...e,
    }));
    if (Object.keys(e).length) return;
    setSubmitting(true);
    setSuccess(false);
    setSubmitError(null);
    const dto: UpdateCustomerDto = {
      full_name: fullName.trim(),
      phone: phone.trim(),
      email: email.trim() || undefined,
      address: address.trim() || undefined,
      nationality: nationality.trim() || undefined,
      id_type: idType,
      id_number: idNumber.trim(),
      id_front_image_url: imgs.front.url || undefined,
      id_back_image_url: idType === 'CCCD' ? imgs.back.url || undefined : undefined,
      license_number: licenseNumber.trim(),
      license_class: licenseClass || undefined,
      license_issue_date: issueDate || undefined,
      license_expiry_date: expiryDate || undefined,
      license_image_url: imgs.license.url || undefined,
    };
    try {
      const updated = await updateCustomerKyc(customerId, dto);
      setProfile(updated);
      updateUser({
        fullName: updated.full_name,
        phone: updated.phone,
        email: updated.email ?? email.trim(),
        address: updated.address,
        idNumber: updated.id_number,
        licenseClass: updated.license_class,
        licenseNumber: updated.license_number,
      });
      setSuccess(true);
      toast.success(
        'Đã gửi hồ sơ định danh thành công',
        'Nhân viên trạm sẽ xác minh hồ sơ của bạn trong thời gian sớm nhất.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gửi hồ sơ thất bại';
      setSubmitError(msg);
      toast.error('Gửi hồ sơ thất bại', msg);
    } finally {
      setSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <Shell>
        <div className="space-y-4 animate-pulse">
          <div className="h-9 w-64 bg-zinc-200 rounded-xl" />
          <div className="h-64 bg-zinc-200 rounded-2xl" />
        </div>
      </Shell>
    );
  }
  if (!isAuthenticated) {
    return (
      <Shell>
        <MessageCard
          title="Đăng nhập để xác minh hồ sơ"
          text="Cập nhật CCCD/Hộ chiếu và bằng lái một lần để nhận xe nhanh tại mọi trạm MotoRental."
          action={
            <Link href="/login?redirect=/profile/kyc" className={btn}>
              Đăng nhập ngay
              <ArrowRight className="w-4 h-4" />
            </Link>
          }
        />
      </Shell>
    );
  }
  if (!customerId) {
    return (
      <Shell>
        <MessageCard
          title="Khu vực dành cho khách hàng"
          text="Hồ sơ định danh chỉ áp dụng cho tài khoản khách hàng."
        />
      </Shell>
    );
  }
  if (loadError) {
    return (
      <Shell>
        <MessageCard
          title="Không tải được hồ sơ"
          text={loadError}
          action={
            <button type="button" onClick={load} className={btn}>
              Thử lại
            </button>
          }
        />
      </Shell>
    );
  }
  if (!profile) {
    return (
      <Shell>
        <div className="space-y-4 animate-pulse">
          <div className="h-9 w-64 bg-zinc-200 rounded-xl" />
          <div className="h-64 bg-zinc-200 rounded-2xl" />
        </div>
      </Shell>
    );
  }

  const kyc = KYC_UI[profile.kyc_status ?? 'PENDING'];
  const fieldErr = (k: string) =>
    errors[k] ? (
      <span className="text-xs text-rose-700 font-semibold" role="alert">
        {errors[k]}
      </span>
    ) : null;
  const fieldset =
    'border border-[#ebebef] rounded-2xl bg-white p-6 space-y-5 shadow-sm [&>*:not(legend)]:clear-both';

  return (
    <Shell>
      <div className="space-y-1">
        <span className="text-xs font-bold uppercase tracking-wider text-[#ff8800]">
          Xác minh tài khoản
        </span>
        <h1 className="text-3xl font-bold tracking-tight text-[#141419]">Hồ sơ định danh (KYC)</h1>
        <p className="text-sm text-[#6a6a74]">
          Xác minh một lần để nhận xe nhanh gọn tại mọi trạm MotoRental.
        </p>
      </div>

      <div className="flex flex-wrap gap-6 items-start">
        <form onSubmit={onSubmit} noValidate className="flex-[999_1_560px] min-w-0 space-y-5">
          {success && (
            <div
              role="status"
              className="bg-[#12a05c]/10 border border-[#12a05c]/30 text-[#0F884E] text-sm font-bold rounded-2xl px-5 py-4"
            >
              Đã gửi hồ sơ thành công. Nhân viên sẽ xác minh trong thời gian sớm nhất.
            </div>
          )}
          {submitError && (
            <div
              role="alert"
              className="bg-rose-50 border border-rose-200 text-rose-900 text-sm font-semibold rounded-2xl px-5 py-4"
            >
              {submitError}
            </div>
          )}

          <fieldset className={fieldset}>
            <legend className="float-left w-full text-lg font-bold text-[#141419]">
              Thông tin cá nhân
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="fname" className={labelCls}>
                  Họ và tên <span className="text-rose-500">*</span>
                </label>
                <input
                  id="fname"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  aria-invalid={!!errors.fullName}
                  placeholder="Nhập họ và tên"
                  className={inputCls}
                />
                {fieldErr('fullName')}
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="fphone" className={labelCls}>
                  Số điện thoại <span className="text-rose-500">*</span>
                </label>
                <input
                  id="fphone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  aria-invalid={!!errors.phone}
                  placeholder="VD: 0912 345 678"
                  className={inputCls}
                />
                {fieldErr('phone')}
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="femail" className={labelCls}>
                  Email
                </label>
                <input
                  id="femail"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-invalid={!!errors.email}
                  placeholder="VD: email@domain.com"
                  className={inputCls}
                />
                {fieldErr('email')}
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="fnat" className={labelCls}>
                  Quốc tịch
                </label>
                <input
                  id="fnat"
                  type="text"
                  value={nationality}
                  onChange={(e) => setNationality(e.target.value)}
                  placeholder="VD: Việt Nam"
                  className={inputCls}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="faddr" className={labelCls}>
                Địa chỉ liên hệ
              </label>
              <input
                id="faddr"
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Nhập địa chỉ thường trú / tạm trú"
                className={inputCls}
              />
            </div>
          </fieldset>

          <fieldset className={fieldset}>
            <legend className="float-left w-full text-lg font-bold text-[#141419]">
              Giấy tờ tùy thân
            </legend>
            <div
              role="radiogroup"
              aria-label="Loại giấy tờ"
              className="inline-flex gap-1 p-1 bg-[#fafafa] border border-[#ebebef] rounded-xl"
            >
              {([
                ['CCCD', 'CCCD'],
                ['PASSPORT', 'Hộ chiếu'],
              ] as [IdType, string][]).map(([v, l]) => (
                <label
                  key={v}
                  className={`min-h-[40px] px-4 rounded-lg text-sm font-bold cursor-pointer inline-flex items-center transition ${
                    idType === v ? 'bg-[#141419] text-[#ffc709] shadow-sm' : 'text-[#6a6a74]'
                  }`}
                >
                  <input
                    type="radio"
                    name="id_type"
                    value={v}
                    checked={idType === v}
                    onChange={() => {
                      setIdType(v);
                      setErrors((e) => ({ ...e, idNumber: '' }));
                    }}
                    className="sr-only"
                  />
                  {l}
                </label>
              ))}
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="idn" className={labelCls}>
                {idType === 'CCCD' ? 'Số CCCD (12 chữ số)' : 'Số hộ chiếu'}
              </label>
              <input
                id="idn"
                type="text"
                inputMode={idType === 'CCCD' ? 'numeric' : 'text'}
                value={idNumber}
                onChange={(e) => setIdNumber(e.target.value)}
                aria-invalid={!!errors.idNumber}
                className={inputCls}
              />
              {fieldErr('idNumber')}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <ImageSlot
                label="Mặt trước"
                img={imgs.front}
                error={errors.front}
                onPick={(f) => pickFile('front', f)}
              />
              {idType === 'CCCD' && (
                <ImageSlot
                  label="Mặt sau"
                  img={imgs.back}
                  error={errors.back}
                  onPick={(f) => pickFile('back', f)}
                />
              )}
            </div>
          </fieldset>

          <fieldset className={fieldset}>
            <legend className="float-left w-full text-lg font-bold text-[#141419]">
              Giấy phép lái xe
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="lic" className={labelCls}>
                  Số bằng lái
                </label>
                <input
                  id="lic"
                  type="text"
                  value={licenseNumber}
                  onChange={(e) => setLicenseNumber(e.target.value)}
                  aria-invalid={!!errors.licenseNumber}
                  className={inputCls}
                />
                {fieldErr('licenseNumber')}
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="cls" className={labelCls}>
                  Hạng bằng lái
                </label>
                <select
                  id="cls"
                  value={licenseClass}
                  onChange={(e) => {
                    setLicenseClass(e.target.value as LicenseClass | '');
                    setErrors((prev) => ({ ...prev, licenseClass: '' }));
                  }}
                  aria-invalid={!!errors.licenseClass}
                  className={inputCls}
                >
                  <option value="">-- Chọn hạng bằng lái --</option>
                  {LICENSE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                {fieldErr('licenseClass')}
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="iss" className={labelCls}>
                  Ngày cấp
                </label>
                <input
                  id="iss"
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="exp" className={labelCls}>
                  Ngày hết hạn
                </label>
                <input
                  id="exp"
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  aria-invalid={!!errors.expiryDate}
                  className={inputCls}
                />
                {fieldErr('expiryDate') ?? (
                  <span className="text-xs text-[#8a8a94]">Để trống nếu bằng không thời hạn.</span>
                )}
              </div>
            </div>
            <ImageSlot
              tall
              label="Ảnh mặt trước bằng lái"
              img={imgs.license}
              error={errors.license}
              onPick={(f) => pickFile('license', f)}
            />
          </fieldset>

          <div className="flex flex-wrap justify-end gap-3">
            <Link
              href="/my-rentals"
              className="inline-flex items-center justify-center h-12 px-5 rounded-xl border border-[#ced4da] bg-white hover:border-[#141419] font-bold text-sm transition"
            >
              Quay lại
            </Link>
            <button
              type="submit"
              disabled={submitting}
              className="h-12 px-7 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] disabled:opacity-60 text-[#141419] font-bold text-sm transition shadow-sm"
            >
              {submitting ? 'Đang gửi…' : 'Gửi xác minh hồ sơ'}
            </button>
          </div>
        </form>

        <aside className="flex-1 basis-80 min-w-0 space-y-5">
          <div className="bg-white border border-[#ebebef] rounded-2xl p-6 space-y-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-bold text-base">Trạng thái xác minh</h2>
              <span
                className={`shrink-0 whitespace-nowrap text-xs font-bold px-2.5 py-1 rounded-full ${kyc.badge}`}
              >
                {kyc.label}
              </span>
            </div>
            <ol className="space-y-3.5 list-none">
              {KYC_STEPS.map((s, i) => (
                <li key={s.title} className="flex gap-3">
                  <span
                    className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center flex-none ${
                      i < kyc.done ? 'bg-[#ffc709] text-[#141419]' : 'bg-[#ebebef] text-[#6a6a74]'
                    }`}
                  >
                    {i + 1}
                  </span>
                  <span className="flex flex-col gap-0.5">
                    <span className="text-sm font-bold text-[#141419]">{s.title}</span>
                    <span className="text-xs text-[#6a6a74]">{s.sub}</span>
                  </span>
                </li>
              ))}
            </ol>
            {(profile.is_restricted || unpaidDebts.length > 0) && (
              <div className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 space-y-2">
                <p className="text-xs font-bold text-rose-800">
                  Tài khoản đang tạm khóa đặt xe do còn khoản phí chưa hoàn tất.
                </p>
                {unpaidDebts.length > 0 && (
                  <ul className="space-y-1 text-xs text-rose-900">
                    {unpaidDebts.map((d) => (
                      <li key={d.debt_id} className="flex justify-between gap-2">
                        <span className="truncate">{d.description || formatDebtType(d.debt_type)}</span>
                        <span className="font-bold shrink-0">
                          {Number(d.amount).toLocaleString('vi-VN')}đ
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div className="bg-[#141419] text-white rounded-2xl p-5 space-y-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#ffc709]">
              <ShieldCheck className="w-4 h-4" />
              Quy định hạng bằng lái
            </span>
            <p className="text-xs leading-relaxed text-white/80">
              Xe đến 125cc (hoặc xe điện đến 11kW) cần bằng A1; xe trên 125cc cần bằng A hoặc A2. Thông tin giấy tờ của bạn được bảo mật và chỉ dùng để đối chiếu khi nhận xe.
            </p>
          </div>
        </aside>
      </div>
    </Shell>
  );
}

function useRefValue<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}
